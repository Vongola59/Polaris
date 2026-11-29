"use client";

import { useState } from "react";
import { formatDistanceToNow } from "date-fns";
import { FileIcon, FolderIcon, RotateCcwIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

import {
  useDeletedRoots,
  useEmptyTrash,
  useRestoreFile,
} from "../../hooks/use-files";

import { Id } from "../../../../../convex/_generated/dataModel";

interface TrashDialogProps {
  projectId: Id<"projects">;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export const TrashDialog = ({
  projectId,
  open,
  onOpenChange,
}: TrashDialogProps) => {
  const deletedRoots = useDeletedRoots(projectId);
  const restoreFile = useRestoreFile();
  const emptyTrash = useEmptyTrash();
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [confirmEmpty, setConfirmEmpty] = useState(false);
  const [emptying, setEmptying] = useState(false);

  const handleRestore = async (fileId: Id<"files">) => {
    setRestoringId(fileId);

    try {
      await restoreFile({ id: fileId });
      toast.success("已恢复");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "恢复失败，请重试"
      );
    } finally {
      setRestoringId(null);
    }
  };

  const handleEmpty = async () => {
    setEmptying(true);

    try {
      const result = await emptyTrash({ projectId });
      toast.success(`已永久删除 ${result.deleted} 项`);
      setConfirmEmpty(false);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "清空失败，请重试"
      );
    } finally {
      setEmptying(false);
    }
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setConfirmEmpty(false);
    }
    onOpenChange(nextOpen);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Trash2Icon className="size-4" />
            回收站
          </DialogTitle>
          <DialogDescription>
            删除的文件和文件夹会保留在这里，恢复后回到原来的位置。
          </DialogDescription>
        </DialogHeader>

        {confirmEmpty ? (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              将永久删除回收站中的 {deletedRoots?.length ?? 0} 项，连同文件内容与
              storage 一起删除，无法恢复。
            </p>
            <div className="flex justify-end gap-2">
              <Button
                variant="subtle"
                size="sm"
                disabled={emptying}
                onClick={() => setConfirmEmpty(false)}
              >
                取消
              </Button>
              <Button
                variant="danger"
                size="sm"
                disabled={emptying}
                onClick={() => void handleEmpty()}
              >
                {emptying ? "删除中…" : "彻底删除"}
              </Button>
            </div>
          </div>
        ) : deletedRoots === undefined ? (
          <div className="py-8 text-center text-sm text-muted-foreground">
            正在加载…
          </div>
        ) : deletedRoots.length === 0 ? (
          <div className="py-8 text-center text-sm text-muted-foreground">
            回收站是空的
          </div>
        ) : (
          <div className="space-y-2">
            <ul className="flex max-h-80 flex-col gap-1 overflow-y-auto">
              {deletedRoots.map((item) => (
                <li
                  key={item._id}
                  className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    {item.type === "folder" ? (
                      <FolderIcon className="size-4 shrink-0 text-muted-foreground" />
                    ) : (
                      <FileIcon className="size-4 shrink-0 text-muted-foreground" />
                    )}
                    <div className="min-w-0">
                      <div className="truncate text-sm">{item.name}</div>
                      <div className="text-[11px] text-muted-foreground">
                        {item.deletedAt
                          ? `${formatDistanceToNow(new Date(item.deletedAt), {
                              addSuffix: true,
                            })}删除`
                          : "已删除"}
                      </div>
                    </div>
                  </div>

                  <Button
                    variant="subtle"
                    size="sm"
                    disabled={restoringId === item._id}
                    onClick={() => void handleRestore(item._id)}
                  >
                    <RotateCcwIcon className="size-3.5" />
                    恢复
                  </Button>
                </li>
              ))}
            </ul>

            <div className="flex justify-end border-t pt-2">
              <Button
                variant="danger"
                size="sm"
                onClick={() => setConfirmEmpty(true)}
              >
                <Trash2Icon className="size-3.5" />
                清空回收站
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};