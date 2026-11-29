"use client";

import { useEffect, useState } from "react";
import { useUser } from "@clerk/nextjs";
import { Allotment } from "allotment";

import { cn } from "@/lib/utils";
import { EditorView } from "@/features/editor/components/editor-view";
import {
  hydrateEditorStoreForUser,
  useEditorStore,
} from "@/features/editor/store/use-editor-store";
import { useFiles } from "@/features/projects/hooks/use-files";
import { useProjects } from "@/features/projects/hooks/use-projects";

import { FileExplorer } from "./file-explorer";
import { Id } from "../../../../convex/_generated/dataModel";
import { PreviewView } from "./preview-view";
import { ExportPopover } from "./export-popover";

const MIN_SIDEBAR_WIDTH = 200;
const MAX_SIDEBAR_WIDTH = 800;
const DEFAULT_SIDEBAR_WIDTH = 350;
const DEFAULT_MAIN_SIZE = 1000;

const Tab = ({
  label,
  isActive,
  onClick
}: {
  label: string;
  isActive: boolean;
  onClick: () => void;
}) => {
  return (
    <div
      onClick={onClick}
      className={cn(
        "flex items-center gap-2 h-full px-3 cursor-pointer text-muted-foreground border-r hover:bg-accent/30",
        isActive && "bg-background text-foreground"
      )}
    >
      <span className="text-sm">{label}</span>
    </div>
  );
};

export const ProjectIdView = ({ 
  projectId
}: { 
  projectId: Id<"projects">
}) => {
  const [activeView, setActiveView] = useState<"editor" | "preview">("editor");
  const { isLoaded, user } = useUser();
  const userId = user?.id;
  const projects = useProjects();
  const hasProjectAccess = projects?.some((project) => project._id === projectId);
  const files = useFiles(hasProjectAccess ? projectId : null);
  const [readyUserId, setReadyUserId] = useState<string | null>(null);
  const [restoreError, setRestoreError] = useState<{
    userId: string;
    message: string;
  } | null>(null);

  useEffect(() => {
    if (!isLoaded || !userId || !projects || (hasProjectAccess && !files)) return;

    let active = true;
    hydrateEditorStoreForUser(userId)
      .then(() => {
        if (!active) return;

        const store = useEditorStore.getState();
        store.pruneProjects(new Set(projects.map((project) => project._id)));

        if (hasProjectAccess) {
          store.pruneProjectTabs(
            projectId,
            new Set((files ?? []).map((file) => file._id))
          );
        }

        setRestoreError(null);
        setReadyUserId(userId);
      })
      .catch((error: unknown) => {
        console.error("Unable to restore editor tabs:", error);
        if (active) {
          setRestoreError(
            {
              userId,
              message:
                error instanceof Error
                  ? error.message
                  : "Unable to restore editor tabs",
            }
          );
        }
      });

    return () => {
      active = false;
    };
  }, [files, hasProjectAccess, isLoaded, projectId, projects, userId]);

  const userRestoreError =
    userId && restoreError?.userId === userId ? restoreError.message : null;

  if (!isLoaded || !userId || userRestoreError || readyUserId !== userId) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
        {userRestoreError ?? "Restoring workspace..."}
      </div>
    );
  }

  if (!hasProjectAccess) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
        This project is no longer available.
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col">
      <nav className="h-8.75 flex items-center bg-sidebar border-b">
        <Tab
          label="Code"
          isActive={activeView === "editor"}
          onClick={() => setActiveView("editor")}
        />
        <Tab
          label="Preview"
          isActive={activeView === "preview"}
          onClick={() => setActiveView("preview")}
        />
        <div className="flex-1 flex justify-end h-full">
          <ExportPopover projectId={projectId} />
        </div>
      </nav>
      <div className="flex-1 relative">
        <div className={cn(
          "absolute inset-0",
          activeView === "editor" ? "visible" : "invisible"
        )}>
          <Allotment defaultSizes={[DEFAULT_SIDEBAR_WIDTH, DEFAULT_MAIN_SIZE]}>
            <Allotment.Pane
              snap
              minSize={MIN_SIDEBAR_WIDTH}
              maxSize={MAX_SIDEBAR_WIDTH}
              preferredSize={DEFAULT_SIDEBAR_WIDTH}
            >
              <FileExplorer projectId={projectId} />
            </Allotment.Pane>
            <Allotment.Pane>
              <EditorView projectId={projectId} />
            </Allotment.Pane>
          </Allotment>
        </div>
        <div className={cn(
          "absolute inset-0",
          activeView === "preview" ? "visible" : "invisible"
        )}>
          <PreviewView projectId={projectId} />
        </div>
      </div>
    </div>
  );
};
