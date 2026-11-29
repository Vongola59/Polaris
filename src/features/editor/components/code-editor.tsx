import { useEffect, useMemo, useRef } from "react"
import { Annotation, Transaction } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { oneDark } from "@codemirror/theme-one-dark";
import { indentWithTab } from "@codemirror/commands";
import { indentationMarkers } from "@replit/codemirror-indentation-markers";

import { minimap } from "../extensions/minimap";
import { customTheme } from "../extensions/theme";
import { getLanguageExtension } from "../extensions/language-extension";
import { customSetup } from "../extensions/custom-setup";
import { suggestion } from "../extensions/suggestion";
import { quickEdit } from "../extensions/quick-edit";
import { selectionTooltip } from "../extensions/selection-tooltip";

interface Props {
  fileName: string;
  initialValue?: string;
  /**
   * 外部写入（AI / 其他写者）推来的最新内容。
   * null 表示这次内容变化是本编辑器自己保存的回包，编辑器不应该动。
   */
  externalValue?: string | null;
  onChange: (value: string) => void;
}

/**
 * 标记「由外部内容推回触发的 transaction」。
 *
 * 场景：AI / 其他写者改了文件 → 父组件把新内容作为 externalValue 传下来
 * → 编辑器 dispatch 合并。这次合并本身不该再触发 onChange，
 * 否则会把推回来的内容再写一遍库（而且可能带着旧的 version，反而制造冲突）。
 */
const externalSync = Annotation.define<boolean>();

export const CodeEditor = ({ 
  fileName, 
  initialValue = "",
  externalValue,
  onChange
}: Props) => {
  const editorRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);

  // 创建编辑器时读一次初始内容；之后内容更新走下面的同步 effect，
  // 不能再把 initialValue 放进创建 effect 的依赖里。
  const initialValueRef = useRef(initialValue);

  // Keep onChange ref up to date without triggering re-render
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  // 保持 ref 最新，供「切换文件重建」时读取当前内容
  useEffect(() => {
    initialValueRef.current = initialValue;
  }, [initialValue]);

  const languageExtension = useMemo(() => {
    return getLanguageExtension(fileName)
  }, [fileName])

  // ① 创建：只认「文件身份」，不认内容。
  //    依赖里一旦有 initialValue，每次保存回流都会 destroy + 重建，
  //    用户停手 1.5 秒就会丢光标和撤销栈。
  useEffect(() => {
    if (!editorRef.current) return;

    const view = new EditorView({
      doc: initialValueRef.current,
      parent: editorRef.current,
      extensions: [
        oneDark,
        customTheme,
        customSetup,
        languageExtension,
        suggestion(fileName),
        quickEdit(fileName),
        selectionTooltip(),
        keymap.of([indentWithTab]),
        minimap(),
        indentationMarkers(),
        EditorView.updateListener.of((update) => {
          if (!update.docChanged) return;

          // 外部同步进来的内容不再回写数据库
          const isExternalSync = update.transactions.some((transaction) =>
            transaction.annotation(externalSync)
          );
          if (isExternalSync) return;

          onChangeRef.current(update.state.doc.toString());
        })
      ],
    });

    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, [fileName, languageExtension]);

  // ② 同步：只处理「真正的外部写入」。
  //    externalValue === null 表示这次变化是本编辑器自己保存的回包，直接跳过；
  //    外部内容与文档相同也跳过；不同才 dispatch 替换，view 不重建。
  useEffect(() => {
    if (externalValue == null) return;

    const view = viewRef.current;
    if (!view) return;

    const current = view.state.doc.toString();
    if (externalValue === current) return;

    const selection = view.state.selection.main;
    const max = externalValue.length;

    view.dispatch({
      changes: { from: 0, to: current.length, insert: externalValue },
      selection: {
        anchor: Math.min(selection.anchor, max),
        head: Math.min(selection.head, max),
      },
      // 同步动作不进撤销栈：用户按 Cmd+Z 应该撤销自己敲的字，
      // 而不是撤销一次「AI 改文件」。
      annotations: [externalSync.of(true), Transaction.addToHistory.of(false)],
    });
  }, [externalValue]);

  return (
    <div ref={editorRef} className="size-full pl-4 bg-background" />
  );
};
