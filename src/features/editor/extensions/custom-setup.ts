import {
  keymap,
  highlightSpecialChars,
  drawSelection,
  dropCursor,
  lineNumbers,
} from "@codemirror/view";
import { Extension, EditorState } from "@codemirror/state";
import {
  defaultHighlightStyle,
  syntaxHighlighting,
  indentOnInput,
  bracketMatching,
} from "@codemirror/language";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";

/**
 * 最小编辑器配置：行号、语法高亮、括号匹配、撤销/重做。
 * 不包含自动补全、搜索面板、lint、折叠、Minimap 等装饰性扩展。
 */
export const customSetup: Extension = [
  lineNumbers(),
  highlightSpecialChars(),
  history(),
  drawSelection(),
  dropCursor(),
  EditorState.allowMultipleSelections.of(true),
  indentOnInput(),
  syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
  bracketMatching(),
  keymap.of([...defaultKeymap, ...historyKeymap]),
];
