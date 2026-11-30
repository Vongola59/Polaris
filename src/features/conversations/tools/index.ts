import { createCreateFilesTool } from "./create-files";
import { createCreateFolderTool } from "./create-folder";
import { createDeleteFilesTool } from "./delete-files";
import { createListFilesTool } from "./list-files";
import { createReadFilesTool } from "./read-files";
import { createRenameFileTool } from "./rename-file";
import { createUpdateFileTool } from "./update-file";

import type { ToolContext } from "./types";

/**
 * 一轮对话可用的工具集合。
 *
 * 这里刻意不做成模块级单例：工具内部持有「本次请求的冲突计数」，
 * 每次请求新建一份，才能保证状态不跨对话泄漏。
 */
export const createProjectTools = (context: ToolContext) => ({
  listFiles: createListFilesTool(context),
  readFiles: createReadFilesTool(context),
  createFiles: createCreateFilesTool(context),
  createFolder: createCreateFolderTool(context),
  updateFile: createUpdateFileTool(context),
  renameFile: createRenameFileTool(context),
  deleteFiles: createDeleteFilesTool(context),
});

/** 聊天模式：只读工具，不暴露任何写操作 */
export const createReadOnlyTools = (context: ToolContext) => ({
  listFiles: createListFilesTool(context),
  readFiles: createReadFilesTool(context),
});
