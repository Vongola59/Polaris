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
  useAcceptAllPendingChanges,
  useAcceptPendingChange,
  usePendingChanges,
  useRejectAllPendingChanges,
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
  const acceptAllChanges = useAcceptAllPendingChanges();
  const rejectAllChanges = useRejectAllPendingChanges();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [conflictMessage, setConflictMessage] = useState<string | null>(null);

  const dirtyFileIds = useEditorSaveStore((state) => state.dirtyFileIds);
  const flushPendingSave = useEditorSaveStore((state) => state.flush);

  const selected =
    changes?.find((change) => change._id === selectedId) ?? changes?.[0];

  const selectedKind = selected?.kind ?? "update";
  const isDelete = selectedKind === "delete";
  const isRename = selectedKind === "rename";
  const isCreate = selectedKind === "create";

  const diff = useMemo(() => {
    if (!selected) return [];
    if (selected.kind === "delete" || selected.kind === "rename") return [];

    // 对比基准的选取规则：
    // - 新建：从空文件算起，得到完整的“新增”diff。
    // - 修改：用文件当前内容做基准，展示“接受后文件实际会变成什么样”。
    //   提案基于的版本落后时，这里也就自然包含了用户后来的改动（会被覆盖）。
    const baseContent = isCreate ? "" : selected.currentContent;

    return computeLineDiff(baseContent, selected.afterContent);
  }, [selected, isCreate]);

  const stats = useMemo(() => getDiffStats(diff), [diff]);

  const selectedIsDirty = Boolean(
    selected && selectedKind === "update" && dirtyFileIds.has(selected.fileId)
  );
  const hasDirtyFiles = dirtyFileIds.size > 0;

  const handleAccept = async () => {
    if (!selected || busy) return;

    setBusy(true);
    setConflictMessage(null);

    try {
      // 先把本地 debounce 中的内容保存，再重新计算 diff。
      // 不直接接受：用户需要看到「最新保存版 → AI 提案」的差异后再决定。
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

        toast.success("已保存你的修改，请确认最新 diff 后再接受");
        return;
      }

      const result = await acceptChange({
        changeId: selected._id,
        // 只应用用户看到的那一版；期间文件又被保存过就让用户重新看 diff。
        expectedVersion: selected.currentVersion,
      });

      if (!result.ok) {
        if (result.reason === "stale") {
          setConflictMessage(
            "文件在审阅期间又被修改，diff 已刷新为最新版本，请确认后再接受。"
          );
          return;
        }

        setConflictMessage(
          result.reason === "name-exists"
            ? "同名文件已经存在，请先重命名或删除现有文件，再重试。"
            : "应用失败，请重试。"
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

  const handleAcceptAll = async () => {
    if (!changes?.length || bulkBusy) return;

    setBulkBusy(true);

    try {
      const result = await acceptAllChanges({
        projectId,
        expectedVersions: (changes ?? []).map((change) => ({
          changeId: change._id,
          version: change.currentVersion,
        })),
      });

      const skipped = [
        result.stale > 0
          ? `${result.stale} 项在审阅期间被修改，已跳过`
          : null,
        result.failed > 0 ? `${result.failed} 项冲突` : null,
      ]
        .filter(Boolean)
        .join("；");

      if (skipped) {
        toast.warning(`已接受 ${result.accepted} 项；${skipped}`);
      } else {
        toast.success(`已接受 ${result.accepted} 项`);
      }

      if (result.failed === 0 && result.stale === 0) {
        onOpenChange(false);
      }
    } catch {
      toast.error("批量接受失败，请重试");
    } finally {
      setBulkBusy(false);
    }
  };

  const handleRejectAll = async () => {
    if (!changes?.length || bulkBusy) return;

    setBulkBusy(true);

    try {
      const result = await rejectAllChanges({ projectId });
      toast.success(`已拒绝 ${result.rejected} 项`);
      onOpenChange(false);
    } catch {
      toast.error("批量拒绝失败，请重试");
    } finally {
      setBulkBusy(false);
    }
  };

  const visibleDiff = diff.slice(0, MAX_RENDER_LINES);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[85vh] max-w-6xl flex-col gap-3 sm:max-w-6xl">
        <DialogHeader>
          <DialogTitle>审阅 AI 改动</DialogTitle>
          <DialogDescription>
            接受后才会写入文件；拒绝则丢弃这次提案。若文件在生成提案后被改过，
            下方 diff 会以当前最新版本为基准；若接受时文件又变了，会提示你重新确认。
          </DialogDescription>
        </DialogHeader>

        {changes && changes.length > 1 && (
          <div className="flex items-center justify-end gap-2">
            <Button
              size="sm"
              variant="subtle"
              disabled={bulkBusy || busy}
              onClick={() => void handleRejectAll()}
            >
              全部拒绝
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={bulkBusy || busy || hasDirtyFiles}
              onClick={() => void handleAcceptAll()}
              title={
                hasDirtyFiles
                  ? "请先在编辑器中保存未提交的修改"
                  : undefined
              }
            >
              {bulkBusy ? "处理中…" : `全部接受（${changes.length}）`}
            </Button>
          </div>
        )}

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
                      <div className="flex items-center gap-1">
                        <span className="shrink-0 rounded bg-muted px-1 text-[9px] text-muted-foreground">
                          {{
                            create: "新建",
                            update: "修改",
                            delete: "删除",
                            rename: "重命名",
                          }[change.kind]}
                        </span>
                        <span className="truncate font-medium">
                          {change.kind === "rename" && change.newName
                            ? `${change.fileName} → ${change.newName}`
                            : change.fileName}
                        </span>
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
                    {isRename
                      ? `${selected?.fileName} → ${selected?.newName}`
                      : selected?.fileName}
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    {isDelete ? (
                      `将删除 ${selected?.affectedCount ?? 1} 项，可在回收站恢复`
                    ) : isRename ? (
                      "重命名提案"
                    ) : (
                      <>
                        {selected &&
                          selected.currentVersion !== selected.baseVersion && (
                            <span className="mr-2 rounded bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-600 dark:text-amber-400">
                              提案基于 v{selected.baseVersion}，文件已到 v
                              {selected.currentVersion}；diff 以最新版为基准
                            </span>
                          )}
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
                      </>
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
                    variant={isDelete ? "danger" : "primary"}
                    onClick={() => void handleAccept()}
                    disabled={busy}
                  >
                    {busy ? (
                      <Loader2Icon className="size-3.5 animate-spin" />
                    ) : (
                      <CheckIcon className="size-3.5" />
                    )}
                    {isCreate
                      ? "创建"
                      : isDelete
                        ? "删除"
                        : isRename
                          ? "重命名"
                          : selectedIsDirty
                            ? "保存并查看"
                            : "接受"}
                  </Button>
                </div>
              </div>

              {selectedIsDirty && (
                <div className="mb-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
                  该文件有未保存修改。先保存并查看最新 diff，再决定是否接受。
                </div>
              )}

              {conflictMessage && (
                <div className="mb-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                  {conflictMessage}
                </div>
              )}

              {isDelete || isRename ? (
                <div className="flex min-h-0 flex-1 items-center justify-center rounded-md border bg-background p-6 text-center text-sm text-muted-foreground">
                  {isDelete
                    ? `接受后会将 ${selected?.affectedCount ?? 1} 项移入回收站，可在回收站恢复。`
                    : `接受后会把「${selected?.fileName}」重命名为「${selected?.newName}」。`}
                </div>
              ) : (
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
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};