import {
  Tooltip,
  showTooltip,
  keymap,
  EditorView,
  ViewPlugin,
} from "@codemirror/view";
import { StateField, EditorState, StateEffect } from "@codemirror/state";

import { fetcher } from "./fetcher";

export const showQuickEditEffect = StateEffect.define<boolean>();

/**
 * quickEditState 只描述"快速编辑面板是否打开"，不含任何逐编辑器的可变状态，
 * 所以可以放在模块作用域共享（StateField 本身就是跨编辑器复用的描述）。
 */
export const quickEditState = StateField.define<boolean>({
  create() {
    return false;
  },

  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(showQuickEditEffect)) {
        return effect.value;
      }
    }
    if (transaction.selection) {
      const selection = transaction.state.selection.main;
      if (selection.empty) {
        return false;
      }
    }
    return value;
  },
});

/**
 * 每个编辑器一个实例：只负责管理「在途请求」。
 *
 * 之前 `editorView` 和 `currentAbortController` 都写在模块作用域，
 * 两个编辑器同时挂载时会互相打断——在 A 里提交改写会 abort 掉 B 的请求，
 * 而且 editorView 会被最后挂载的那个覆盖，导致操作到错误的视图。
 *
 * 另外原来的 `captureViewExtension` 靠 updateListener 去"顺便"记录 view，
 * 是个 hack；现在视图直接从 Tooltip.create(view) 参数拿，不再需要全局记录。
 */
class QuickEditController {
  private abortController: AbortController | null = null;

  cancel() {
    this.abortController?.abort();
    this.abortController = null;
  }

  /**
   * 提交一次改写请求。
   * 返回 null 表示被取消 / 失败 / 无结果，调用方据此恢复按钮状态。
   */
  async submit(
    view: EditorView,
    params: { selectedCode: string; instruction: string }
  ): Promise<string | null> {
    this.cancel();

    const controller = new AbortController();
    this.abortController = controller;

    try {
      const edited = await fetcher(
        {
          selectedCode: params.selectedCode,
          fullCode: view.state.doc.toString(),
          instruction: params.instruction,
        },
        controller.signal
      );

      if (controller.signal.aborted) return null;
      return edited || null;
    } catch {
      return null;
    } finally {
      if (this.abortController === controller) {
        this.abortController = null;
      }
    }
  }

  dispose() {
    this.cancel();
  }
}

const createQuickEditTooltip = (
  state: EditorState,
  controller: QuickEditController
): readonly Tooltip[] => {
  const selection = state.selection.main;

  if (selection.empty) {
    return [];
  }

  const isQuickEditActive = state.field(quickEditState);
  if (!isQuickEditActive) {
    return [];
  }

  return [
    {
      pos: selection.to,
      above: false,
      strictSide: false,
      // create(view) 直接拿到当前编辑器视图 —— 不再依赖模块级 editorView
      create(view: EditorView) {
        const dom = document.createElement("div");
        dom.className =
          "bg-popover text-popover-foreground z-50 rounded-sm border border-input p-2 shadow-md flex flex-col gap-2 text-sm";

        const form = document.createElement("form");
        form.className = "flex flex-col gap-2";

        const input = document.createElement("input");
        input.type = "text";
        input.placeholder = "Edit selected code";
        input.className =
          "bg-transparent border-none outline-none px-2 py-1 font-sans w-100";
        input.autofocus = true;

        const buttonContainer = document.createElement("div");
        buttonContainer.className =
          "flex items-center justify-between gap-2";

        const cancelButton = document.createElement("button");
        cancelButton.type = "button";
        cancelButton.textContent = "Cancel";
        cancelButton.className =
          "font-sans p-1 px-2 text-muted-foreground hover:text-foreground hover:bg-foreground/10 rounded-sm";
        cancelButton.onclick = () => {
          controller.cancel();
          view.dispatch({
            effects: showQuickEditEffect.of(false),
          });
        };

        const submitButton = document.createElement("button");
        submitButton.type = "submit";
        submitButton.textContent = "Submit";
        submitButton.className =
          "font-sans p-1 px-2 text-muted-foreground hover:text-foreground hover:bg-foreground/10 rounded-sm";

        form.onsubmit = async (e) => {
          e.preventDefault();

          const instruction = input.value.trim();
          if (!instruction) return;

          const currentSelection = view.state.selection.main;
          const selectedCode = view.state.doc.sliceString(
            currentSelection.from,
            currentSelection.to
          );

          submitButton.disabled = true;
          submitButton.textContent = "Editing...";

          const editedCode = await controller.submit(view, {
            selectedCode,
            instruction,
          });

          if (editedCode) {
            view.dispatch({
              changes: {
                from: currentSelection.from,
                to: currentSelection.to,
                insert: editedCode,
              },
              selection: { anchor: currentSelection.from + editedCode.length },
              effects: showQuickEditEffect.of(false),
            });
          } else {
            submitButton.disabled = false;
            submitButton.textContent = "Submit";
          }
        };

        buttonContainer.appendChild(cancelButton);
        buttonContainer.appendChild(submitButton);

        form.appendChild(input);
        form.appendChild(buttonContainer);

        dom.appendChild(form);

        setTimeout(() => {
          input.focus();
        }, 0);

        return { dom };
      },
    },
  ];
};

const createQuickEditTooltipField = (controller: QuickEditController) =>
  StateField.define<readonly Tooltip[]>({
    create(state) {
      return createQuickEditTooltip(state, controller);
    },

    update(tooltips, transaction) {
      if (transaction.docChanged || transaction.selection) {
        return createQuickEditTooltip(transaction.state, controller);
      }
      for (const effect of transaction.effects) {
        if (effect.is(showQuickEditEffect)) {
          return createQuickEditTooltip(transaction.state, controller);
        }
      }
      return tooltips;
    },

    provide: (field) =>
      showTooltip.computeN([field], (state) => state.field(field)),
  });

const quickEditKeymap = keymap.of([
  {
    key: "Mod-k",
    run: (view) => {
      const selection = view.state.selection.main;
      if (selection.empty) {
        return false;
      }

      view.dispatch({
        effects: showQuickEditEffect.of(true),
      });
      return true;
    },
  },
]);

export const quickEdit = (fileName: string) => {
  void fileName;

  // 每个编辑器一份 controller + 一份 tooltip field
  const controller = new QuickEditController();

  // 视图销毁时取消在途请求，避免 dispatch 到已销毁的视图
  const lifecycle = ViewPlugin.fromClass(
    class {
      destroy() {
        controller.dispose();
      }
    }
  );

  return [
    quickEditState,
    createQuickEditTooltipField(controller),
    quickEditKeymap,
    lifecycle,
  ];
};