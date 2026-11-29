"use client";

import { useState } from "react";
import { FileDiffIcon } from "lucide-react";

import { Button } from "@/components/ui/button";

import { usePendingChanges } from "../hooks/use-pending-changes";
import { PendingChangesDialog } from "./pending-changes-dialog";

import { Id } from "../../../../convex/_generated/dataModel";

export const PendingChangesBar = ({
  projectId,
}: {
  projectId: Id<"projects">;
}) => {
  const changes = usePendingChanges(projectId);
  const [open, setOpen] = useState(false);

  if (!changes?.length) {
    return null;
  }

  return (
    <>
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-500/10 px-3 text-xs">
        <span className="flex min-w-0 items-center gap-1.5 text-amber-700 dark:text-amber-300">
          <FileDiffIcon className="size-3.5 shrink-0" />
          <span className="truncate">
            AI 有 {changes.length} 处改动待审阅
          </span>
        </span>

        <Button
          size="sm"
          variant="outline"
          className="h-6 shrink-0 px-2 text-[11px]"
          onClick={() => setOpen(true)}
        >
          查看 diff
        </Button>
      </div>

      <PendingChangesDialog
        projectId={projectId}
        open={open}
        onOpenChange={setOpen}
      />
    </>
  );
};