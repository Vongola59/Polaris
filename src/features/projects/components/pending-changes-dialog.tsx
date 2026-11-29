"use client";

import { useMemo, useState } from "react";
import { CheckIcon, Loader2Icon, XIcon } from "lucide-react";
import { toast } from "sonner";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

import { computeLineDiff, getDiffStats } from "../lib/diff";
import {
  useAcceptPendingChange,
  usePendingChanges,
  useRejectPendingChange,
} from "../hooks/use-pending-changes";

import { Id } from "../../../../convex/_generated/dataModel";
import { useEditorSaveStore } from "@/features/editor/store/use-editor-save-store";

const MAX_RENDER_LINES = 2000;

interface PendingChangesDialogProps {
  projectId: Id<"projects">;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export const PendingChangesDialog = ({
  projectId,
  open,
  onOpenChange,
}: PendingChangesDialogProps) => {
  const changes = usePendingChanges(projectId);
  const acceptChange = useAcceptPendingChange();
  const rejectChange = useRejectPendingChange();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [conflictMessage, setConflictMessage] = useState<string | null>(null);

  const dirtyFileIds = useEditorSaveStore((state) => state.dirtyFileIds);
  const flushPendingSave = useEditorSaveStore((state) => state.flush);

  const selected =
    changes?.find((change) => change._id === selectedId) ?? changes?.[0];

  const diff = useMemo(() => {
    if (!selected) return [];
    return computeLineDiff(selected.beforeContent, selected.afterContent);
  }, [selected]);

  const stats = useMemo(() => getDiffStats(diff), [diff]);

  const selectedIsDirty = selected
    ? dirtyFileIds.has(selected.fileId)
    : false;

  const handleAccept = async () => {
    if (!selected || busy) return;

    setBusy(true);
    setConflictMessage(null);

    try {
      // 目标文件还有 debounce 中的本地修改时，先 flush。
      // flush 会推进文件版本，accept 的版本校验随之失败 —— 这是期望行为：
      // 宁可让 AI 提案变成冲突，也不能静默覆盖用户刚写的内容。
      if (selectedIsDirty) {
        if (!flushPendingSave) {
          setConflictMessage("该文件有未保存内容，请先回到编辑器保存。");
          return;
        }

        const saved = await flushPendingSave(selected.fileId);

        if (!saved) {
          setConflictMessage(
            "本地修改保存失败，无法安全接受这次 AI 改动。请先在编辑器里处理冲突。"
          );
          return;
        }
      }

      const result = await acceptChange({ changeId: selected._id });

      if (!result.ok) {
        setConflictMessage(
          "文件在提案生成后又被修改过（版本不一致）。建议拒绝这条提案，让 AI 基于最新内容重新生成。"
        );
        return;
      }

      toast.success(`已应用：${selected.fileName}`);
      setSelectedId(null);

      if ((changes?.length ?? 0) <= 1) {
        onOpenChange(false);
      }
    } catch {
      toast.error("应用失败，请重试");
    } finally {
      setBusy(false);
    }
  };

  const handleReject = async () => {
    if (!selected || busy) return;

    setBusy(true);
    setConflictMessage(null);

    try {
      await rejectChange({ changeId: selected._id });
      toast.success(`已拒绝：${selected.fileName}`);
      setSelectedId(null);

      if ((changes?.length ?? 0) <= 1) {
        onOpenChange(false);
      }
    } catch {
      toast.error("拒绝失败，请重试");
    } finally {
      setBusy(false);
    }
  };

  const visibleDiff = diff.slice(0, MAX_RENDER_LINES);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[85vh] max-w-6xl flex-col gap-3 sm:max-w-6xl">
        <DialogHeader>
          <DialogTitle>审阅 AI 改动</DialogTitle>
          <DialogDescription>
            接受后才会写入文件；拒绝则丢弃这次提案。若期间你自己改过该文件，接受会因版本不一致而失败。
          </DialogDescription>
        </DialogHeader>

        {!changes?.length ? (
          <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
            没有待审阅的改动
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 gap-3">
            <aside className="w-56 shrink-0 overflow-y-auto border-r pr-2">
              <div className="flex flex-col gap-1">
                {changes.map((change) => {
                  const isActive = change._id === selected?._id;

                  return (
                    <button
                      key={change._id}
                      onClick={() => {
                        setSelectedId(change._id);
                        setConflictMessage(null);
                      }}
                      className={`rounded-md px-2 py-2 text-left text-xs transition-colors ${
                        isActive
                          ? "bg-accent text-foreground"
                          : "text-muted-foreground hover:bg-accent/50"
                      }`}
                    >
                      <div className="truncate font-medium">
                        {change.fileName}
                      </div>
                      <div className="mt-0.5 text-[10px] opacity-70">
                        待审阅 · v{change.baseVersion}
                      </div>
                    </button>
                  );
                })}
              </div>
            </aside>

            <div className="flex min-w-0 flex-1 flex-col">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium">
                    {selected?.fileName}
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    <span className="text-emerald-600 dark:text-emerald-400">
                      +{stats.additions}
                    </span>{" "}
                    <span className="text-red-600 dark:text-red-400">
                      −{stats.deletions}
                    </span>
                    {diff.length > MAX_RENDER_LINES && (
                      <span className="ml-2">
                        （diff 过大，仅展示前 {MAX_RENDER_LINES} 行）
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <Button
                    size="sm"
                    variant="subtle"
                    onClick={() => void handleReject()}
                    disabled={busy}
                  >
                    <XIcon className="size-3.5" />
                    拒绝
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => void handleAccept()}
                    disabled={busy}
                  >
                    {busy ? (
                      <Loader2Icon className="size-3.5 animate-spin" />
                    ) : (
                      <CheckIcon className="size-3.5" />
                    )}
                    {selectedIsDirty ? "保存并接受" : "接受"}
                  </Button>
                </div>
              </div>

              {selectedIsDirty && (
                <div className="mb-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
                  该文件有未保存修改。接受时会先保存；如果 AI 提案基于旧版本，会提示冲突。
                </div>
              )}

              {conflictMessage && (
                <div className="mb-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                  {conflictMessage}
                </div>
              )}

              <div className="min-h-0 flex-1 overflow-auto rounded-md border bg-background font-mono text-xs">
                {visibleDiff.map((line, index) => (
                  <div
                    key={`${line.oldNumber ?? "x"}-${line.newNumber ?? "x"}-${index}`}
                    className={`flex ${
                      line.kind === "add"
                        ? "bg-emerald-500/10"
                        : line.kind === "remove"
                          ? "bg-red-500/10"
                          : ""
                    }`}
                  >
                    <span className="w-10 shrink-0 select-none border-r px-1 text-right text-muted-foreground/60">
                      {line.oldNumber ?? ""}
                    </span>
                    <span className="w-10 shrink-0 select-none border-r px-1 text-right text-muted-foreground/60">
                      {line.newNumber ?? ""}
                    </span>
                    <span
                      className={`w-5 shrink-0 select-none text-center ${
                        line.kind === "add"
                          ? "text-emerald-600 dark:text-emerald-400"
                          : line.kind === "remove"
                            ? "text-red-600 dark:text-red-400"
                            : "text-muted-foreground/40"
                      }`}
                    >
                      {line.kind === "add" ? "+" : line.kind === "remove" ? "-" : " "}
                    </span>
                    <span className="whitespace-pre px-2">{line.text || " "}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};