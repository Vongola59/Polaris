import {
  Decoration,
  DecorationSet,
  EditorView,
  ViewPlugin,
  ViewUpdate,
  WidgetType,
  keymap,
} from "@codemirror/view";
import { StateEffect, StateField } from "@codemirror/state";

import { fetcher } from "./fetcher";

// StateEffect: A way to send "messages" to update state.
// We define one effect type for setting the suggestion text.
const setSuggestionEffect = StateEffect.define<string | null>();

// StateField: Holds our suggestion state in the editor.
// - create(): Returns the initial value when the editor loads
// - update(): Called on every transaction (keystroke, etc.) to potentially update the value
const suggestionState = StateField.define<string | null>({
  create() {
    return null;
  },
  update(value, transaction) {
    // Check each effect in this transaction
    // If we find our setSuggestionEffect, return its new value
    // Otherwise, keep the current value unchanged
    for (const effect of transaction.effects) {
      if (effect.is(setSuggestionEffect)) {
        return effect.value;
      }
    }
    return value;
  },
});

// WidgetType: Creates custom DOM elements to display in the editor.
// toDOM() is called by CodeMirror to create the actual HTML element.
class SuggestionWidget extends WidgetType {
  constructor(readonly text: string) {
    super();
  }

  toDOM() {
    const span = document.createElement("span");
    span.textContent = this.text;
    span.style.opacity = "0.4"; // Ghost text appearance
    span.style.pointerEvents = "none"; // Don't interfere with clicks
    return span;
  }
}

const DEBOUNCE_DELAY = 300;

const generatePayload = (view: EditorView, fileName: string) => {
  const code = view.state.doc.toString();
  if (!code || code.trim().length === 0) return null;

  const cursorPosition = view.state.selection.main.head;
  const currentLine = view.state.doc.lineAt(cursorPosition);
  const cursorInLine = cursorPosition - currentLine.from;

  const previousLines: string[] = [];
  const previousLinesToFetch = Math.min(5, currentLine.number - 1);
  for (let i = previousLinesToFetch; i >= 1; i--) {
    previousLines.push(view.state.doc.line(currentLine.number - i).text);
  }

  const nextLines: string[] = [];
  const totalLines = view.state.doc.lines;
  const linesToFetch = Math.min(5, totalLines - currentLine.number);
  for (let i = 1; i <= linesToFetch; i++) {
    nextLines.push(view.state.doc.line(currentLine.number + i).text);
  }

  return {
    fileName,
    code,
    currentLine: currentLine.text,
    previousLines: previousLines.join("\n"),
    textBeforeCursor: currentLine.text.slice(0, cursorInLine),
    textAfterCursor: currentLine.text.slice(cursorInLine),
    nextLines: nextLines.join("\n"),
    lineNumber: currentLine.number,
  };
};

/**
 * 补全请求的「控制器」，每个编辑器一个实例。
 *
 * 之前这些状态（防抖 timer、在途请求的 AbortController、等待标记）都写在**模块作用域**，
 * 意味着同一页面里挂两个编辑器时，它们会共享同一个 timer 和 AbortController：
 * 在 A 编辑器打字会 abort 掉 B 编辑器正在飞的请求，反之亦然。
 *
 * 现在把它抽成普通对象，由 suggestion() 工厂在每次创建扩展时 new 一个，
 * 生命周期跟随编辑器（destroy 时清理）。两个 ViewPlugin（驱动 + 渲染）共享同一个实例。
 */
class SuggestionController {
  /** 有请求在途 —— 渲染层要暂时隐藏旧建议，避免"刚敲了字建议却没变"的观感 */
  pending = false;

  private view: EditorView | null = null;
  private timer: number | null = null;
  private abortController: AbortController | null = null;
  private disposed = false;

  constructor(private readonly fileName: string) {}

  attach(view: EditorView) {
    this.view = view;
  }

  trigger() {
    this.clearTimer();
    this.abortController?.abort();
    this.abortController = null;

    // pending 只是普通字段，不 dispatch —— 触发点可能位于 update() 里，
    // 而 CodeMirror 不允许在更新过程中 dispatch。
    // 渲染插件会在本轮更新的 update()（或构造）里读到这个值。
    this.pending = true;

    this.timer = window.setTimeout(() => {
      void this.run();
    }, DEBOUNCE_DELAY);
  }

  destroy() {
    this.disposed = true;
    this.clearTimer();
    this.abortController?.abort();
    this.abortController = null;
    this.view = null;
  }

  private clearTimer() {
    if (this.timer !== null) {
      window.clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private async run() {
    this.timer = null;

    const view = this.view;
    if (this.disposed || !view) return;

    const payload = generatePayload(view, this.fileName);
    if (!payload) {
      this.pending = false;
      view.dispatch({ effects: setSuggestionEffect.of(null) });
      return;
    }

    const controller = new AbortController();
    this.abortController = controller;

    try {
      const suggestion = await fetcher(payload, controller.signal);

      // 被新一轮请求取代（EditorView 可能已销毁）→ 直接放弃，
      // 不要重置 pending，新一轮会接管。
      if (this.disposed || controller.signal.aborted || !this.view) return;

      this.pending = false;
      this.view.dispatch({ effects: setSuggestionEffect.of(suggestion) });
    } catch {
      if (this.disposed || controller.signal.aborted) return;

      this.pending = false;
      this.view?.dispatch({ effects: setSuggestionEffect.of(null) });
    }
  }
}

/**
 * 创建这一份编辑器专属的两个插件：
 *   driver   —— 监听文档/光标变化，节流触发请求
 *   renderer —— 把建议渲染成光标后的灰色文字
 * 两者共享同一个 SuggestionController 实例。
 */
const createSuggestionPlugins = (fileName: string) => {
  const controller = new SuggestionController(fileName);

  const driver = ViewPlugin.fromClass(
    class {
      constructor(view: EditorView) {
        controller.attach(view);
        controller.trigger();
      }

      update(update: ViewUpdate) {
        if (update.docChanged || update.selectionSet) {
          controller.trigger();
        }
      }

      destroy() {
        controller.destroy();
      }
    }
  );

  const buildDecorations = (view: EditorView): DecorationSet => {
    if (controller.pending) {
      return Decoration.none;
    }

    const suggestion = view.state.field(suggestionState);
    if (!suggestion) {
      return Decoration.none;
    }

    const cursor = view.state.selection.main.head;
    return Decoration.set([
      Decoration.widget({
        widget: new SuggestionWidget(suggestion),
        side: 1, // Render after cursor (side: 1), not before (side: -1)
      }).range(cursor),
    ]);
  };

  const renderer = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;

      constructor(view: EditorView) {
        this.decorations = buildDecorations(view);
      }

      update(update: ViewUpdate) {
        const suggestionChanged = update.transactions.some((transaction) =>
          transaction.effects.some((effect) => effect.is(setSuggestionEffect))
        );

        if (update.docChanged || update.selectionSet || suggestionChanged) {
          this.decorations = buildDecorations(update.view);
        }
      }
    },
    { decorations: (plugin) => plugin.decorations }
  );

  return [driver, renderer];
};

const acceptSuggestionKeymap = keymap.of([
  {
    key: "Tab",
    run: (view) => {
      const suggestion = view.state.field(suggestionState);
      if (!suggestion) {
        return false; // No suggestion? Let Tab do its normal thing (indent)
      }

      const cursor = view.state.selection.main.head;
      view.dispatch({
        changes: { from: cursor, insert: suggestion }, // Insert the suggestion text
        selection: { anchor: cursor + suggestion.length }, // Move cursor to end
        effects: setSuggestionEffect.of(null), // Clear the suggestion
      });
      return true; // We handled Tab, don't indent
    },
  },
]);

export const suggestion = (fileName: string) => [
  suggestionState,
  ...createSuggestionPlugins(fileName),
  acceptSuggestionKeymap,
];