"use client";

import { useEffect } from "react";
import { useUser } from "@clerk/nextjs";
import { Allotment } from "allotment";

import { EditorView } from "@/features/editor/components/editor-view";
import {
  hydrateEditorStoreForUser,
  useEditorStore,
} from "@/features/editor/store/use-editor-store";
import { useFiles } from "@/features/projects/hooks/use-files";
import { useProjects } from "@/features/projects/hooks/use-projects";

import { FileExplorer } from "./file-explorer";
import { PendingChangesBar } from "./pending-changes-bar";
import { ErrorBoundary } from "@/components/error-boundary";
import { Id } from "../../../../convex/_generated/dataModel";

// 和右侧 AI 对话栏用同一套 Allotment：
// - proportionalLayout 默认开启，窗口缩放时两栏按比例自适应
// - maxSize 放宽到 1000px，不再被 55% / 800px 卡住
const MIN_SIDEBAR_WIDTH = 200;
const MAX_SIDEBAR_WIDTH = 1000;
const DEFAULT_SIDEBAR_WIDTH = 350;
const DEFAULT_MAIN_SIZE = 1000;

const WorkspaceMessage = ({
  children,
}: {
  children: React.ReactNode;
}) => (
  <div className="flex h-full items-center justify-center px-6 text-center text-sm text-muted-foreground">
    {children}
  </div>
);

const PaneError = ({ label }: { label: string }) => (
  <div className="flex h-full items-center justify-center px-4 text-center text-xs text-muted-foreground">
    {label}加载失败，请刷新页面重试
  </div>
);

export const ProjectIdView = ({ projectId }: { projectId: Id<"projects"> }) => {
  const { isLoaded, user } = useUser();
  const userId = user?.id;

  const projects = useProjects();
  const hasProjectAccess = projects?.some(
    (project) => project._id === projectId
  );
  const files = useFiles(hasProjectAccess ? projectId : null);

  // 恢复 tab 只是锦上添花：成功就恢复，失败就当作没有 tab。
  // 不再用 “Restoring workspace...” 挡住整个页面 —— 这是之前空白的来源之一。
  useEffect(() => {
    if (!isLoaded || !userId || !projects) return;
    if (hasProjectAccess && !files) return;

    let active = true;

    hydrateEditorStoreForUser(userId)
      .then(() => {
        if (!active) return;

        const store = useEditorStore.getState();
        store.pruneProjects(new Set(projects.map((project) => project._id)));

        if (hasProjectAccess) {
          store.pruneProjectTabs(
            projectId,
            new Set(
              (files ?? [])
                .filter((file) => file.type === "file")
                .map((file) => file._id)
            )
          );
        }
      })
      .catch((error: unknown) => {
        // localStorage 不可用 / 数据损坏都不该阻塞工作区
        console.error("Unable to restore editor tabs:", error);
      });

    return () => {
      active = false;
    };
  }, [files, hasProjectAccess, isLoaded, projectId, projects, userId]);

  if (!isLoaded) {
    return <WorkspaceMessage>正在加载账号…</WorkspaceMessage>;
  }

  if (!userId) {
    return <WorkspaceMessage>请先登录</WorkspaceMessage>;
  }

  if (projects === undefined) {
    return <WorkspaceMessage>正在加载项目…</WorkspaceMessage>;
  }

  if (!hasProjectAccess) {
    return (
      <WorkspaceMessage>
        项目不存在，或当前账号没有访问权限。
      </WorkspaceMessage>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <ErrorBoundary
        fallback={
          <div className="border-b border-destructive/30 bg-destructive/10 px-3 py-1.5 text-xs text-destructive">
            审阅状态加载失败，请刷新页面
          </div>
        }
      >
        <PendingChangesBar projectId={projectId} />
      </ErrorBoundary>

      <div className="min-h-0 flex-1">
        <Allotment
          defaultSizes={[DEFAULT_SIDEBAR_WIDTH, DEFAULT_MAIN_SIZE]}
        >
          <Allotment.Pane
            snap
            minSize={MIN_SIDEBAR_WIDTH}
            maxSize={MAX_SIDEBAR_WIDTH}
            preferredSize={DEFAULT_SIDEBAR_WIDTH}
          >
            <ErrorBoundary fallback={<PaneError label="文件树" />}>
              <FileExplorer projectId={projectId} />
            </ErrorBoundary>
          </Allotment.Pane>

          <Allotment.Pane>
            <ErrorBoundary fallback={<PaneError label="编辑器" />}>
              <EditorView projectId={projectId} />
            </ErrorBoundary>
          </Allotment.Pane>
        </Allotment>
      </div>
    </div>
  );
};