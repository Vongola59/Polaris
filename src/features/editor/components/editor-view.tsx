import Image from "next/image";
import { useEffect, useRef, useState } from "react";

import {
  useFile,
  useFiles,
  useUpdateFile,
} from "@/features/projects/hooks/use-files";

import { CodeEditor } from "./code-editor";
import { useEditor } from "../hooks/use-editor";
import { TopNavigation } from "./top-navigation";
import { FileBreadcrumbs } from "./file-breadcrumbs";
import { Id } from "../../../../convex/_generated/dataModel";
import { AlertTriangleIcon, RefreshCwIcon } from "lucide-react";

const DEBOUNCE_MS = 1500;
// 记住最近几次自己保存的内容，用来识别订阅回包（回包可能乱序/晚到）
const MAX_REMEMBERED_SAVES = 3;

export const EditorView = ({ projectId }: { projectId: Id<"projects"> }) => {
  const { activeTabId, openFile } = useEditor(projectId);
  const activeFile = useFile(activeTabId);
  const projectFiles = useFiles(projectId);
  const updateFile = useUpdateFile();
  const timeoutRef = useRef<NodeJS.Timeout | null>(null);

  // 每个文件最近几次由本编辑器提交保存的内容。
  // 订阅推回其中任意一条，都说明是本编辑器的回包，不能当成外部更新。
  // 为什么不只记最近一次：保存 C2 后、回包到达前，服务端内容还是 C1，
  // 只记最后一次会让 C1 看起来像"外部内容"，反而把正在编辑的文档覆盖掉。
  // 为什么不用"内容 === 当前 doc"：回包可能在用户继续输入之后才到。
  const [lastSavedByFile, setLastSavedByFile] = useState<Record<string, string[]>>({});
  const [conflictError, setConflictError] = useState<{
    fileId: Id<"files">;
    message: string;
  } | null>(null);

  // 文件夹不应该进编辑器：历史 tab 里可能残留文件夹 ID，
  // 不挡住的话 CodeMirror 会挂载一个空文档，看起来就是“编辑器空白”。
  const isActiveFileBinary =
    activeFile?.type === "file" && Boolean(activeFile.storageId);
  const isActiveFileText = activeFile?.type === "file" && !activeFile.storageId;

  // 没有打开任何 tab 时自动打开第一个文件：
  // 否则 AI 刚生成完文件，右侧仍然是一块空白，用户会以为没生成成功。
  useEffect(() => {
    if (activeTabId) return;

    const firstFile = projectFiles?.find((file) => file.type === "file");
    if (firstFile) {
      openFile(firstFile._id, { pinned: false });
    }
  }, [activeTabId, openFile, projectFiles]);

  // Cleanup pending debounced updates on unmount or file change
  useEffect(() => {
    return () => {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }
    };
  }, [activeTabId]);

  const handleUpdateFile = (fileId: Id<"files">, content: string) => {
    if (!activeFile) return;

    // 先记账再发请求：订阅回包可能比 mutation 的 resolve 先到
    setLastSavedByFile((prev) => {
      const saved = prev[fileId] ?? [];
      if (saved[saved.length - 1] === content) return prev;
      return { ...prev, [fileId]: [...saved, content].slice(-MAX_REMEMBERED_SAVES) };
    });
    setConflictError(null);

    updateFile(
      { id: fileId, content, version: activeFile.version ?? 1 }
    ).catch((error) => {
      const errorMessage = error instanceof Error ? error.message : "Unknown error";
      
      // Check for version conflict
      if (errorMessage.includes("modified by another user")) {
        setConflictError({
          fileId,
          message: "File has been modified by AI. Please refresh to see the latest version.",
        });
      }
    });
  };

  return (
    <div className="h-full flex flex-col">
      <div className="flex items-center">
        <TopNavigation projectId={projectId} />
      </div>
      {activeTabId && <FileBreadcrumbs projectId={projectId} />}
      <div className="flex-1 min-h-0 bg-background">
        {!activeFile && (
          <div className="flex size-full flex-col items-center justify-center gap-3">
            <Image
              src="/logo-alt.svg"
              alt="Polaris"
              width={50}
              height={50}
              className="opacity-25"
            />
            <p className="text-xs text-muted-foreground">
              {projectFiles === undefined
                ? "正在加载文件…"
                : projectFiles.length === 0
                  ? "还没有文件，让右侧 AI 创建第一个文件"
                  : "正在打开文件…"}
            </p>
          </div>
        )}
        {isActiveFileText && (
          <>
            {conflictError?.fileId === activeFile._id && (
              <div className="flex items-center justify-between px-4 py-2 bg-yellow-500/10 border-b border-yellow-500/20">
                <div className="flex items-center gap-2 text-sm text-yellow-600 dark:text-yellow-400">
                  <AlertTriangleIcon className="size-4" />
                  <span>{conflictError.message}</span>
                </div>
                <button
                  onClick={() => window.location.reload()}
                  className="flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-yellow-700 dark:text-yellow-300 bg-yellow-500/20 hover:bg-yellow-500/30 rounded-md transition-colors"
                >
                  <RefreshCwIcon className="size-3" />
                  Refresh
                </button>
              </div>
            )}
            <CodeEditor
              key={activeFile._id}
              fileName={activeFile.name}
              initialValue={activeFile.content}
              externalValue={
                activeFile.content != null &&
                lastSavedByFile[activeFile._id]?.includes(activeFile.content)
                  ? null
                  : activeFile.content
              }
              onChange={(content: string) => {
                if (timeoutRef.current) {
                  clearTimeout(timeoutRef.current);
                }

                timeoutRef.current = setTimeout(() => {
                  handleUpdateFile(activeFile._id, content);
                }, DEBOUNCE_MS);
              }}
            />
          </>
        )}
        {activeFile?.type === "folder" && (
          <div className="flex size-full flex-col items-center justify-center gap-2">
            <p className="text-sm text-muted-foreground">
              这是一个文件夹，请从左侧选择一个文件
            </p>
          </div>
        )}
        {isActiveFileBinary && (
          <div className="size-full flex items-center justify-center">
            <div className="flex flex-col items-center gap-2.5 max-w-md text-center">
              <AlertTriangleIcon className="size-10 text-yellow-500" />
              <p className="text-sm">
                The file is not displayed in the text editor because it is either binary or uses an unsupported text encoding.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
