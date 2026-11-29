import { useCallback } from "react";

import { useShallow } from "zustand/react/shallow";

import { useEditorStore } from "../store/use-editor-store";
import { Id } from "../../../../convex/_generated/dataModel";

export const useEditor = (projectId: Id<"projects">) => {
  const tabState = useEditorStore(
    useShallow((state) => state.getTabState(projectId))
  );

  // actions 在 store 创建时就是稳定引用，单独 select 不会因为 tabs 变化而重渲染
  const openFileAction = useEditorStore((state) => state.openFile);
  const closeTabAction = useEditorStore((state) => state.closeTab);
  const closeAllTabsAction = useEditorStore((state) => state.closeAllTabs);
  const setActiveTabAction = useEditorStore((state) => state.setActiveTab);

  const openFile = useCallback(
    (fileId: Id<"files">, options: { pinned: boolean }) => {
      openFileAction(projectId, fileId, options);
    },
    [openFileAction, projectId]
  );

  const closeTab = useCallback(
    (fileId: Id<"files">) => {
      closeTabAction(projectId, fileId);
    },
    [closeTabAction, projectId]
  );

  const closeAllTabs = useCallback(() => {
    closeAllTabsAction(projectId);
  }, [closeAllTabsAction, projectId]);

  const setActiveTab = useCallback(
    (fileId: Id<"files">) => {
      setActiveTabAction(projectId, fileId);
    },
    [setActiveTabAction, projectId]
  );

  return {
    openTabs: tabState.openTabs,
    activeTabId: tabState.activeTabId,
    previewTabId: tabState.previewTabId,
    openFile,
    closeTab,
    closeAllTabs,
    setActiveTab,
  };
};
