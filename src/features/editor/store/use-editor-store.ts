import { create } from "zustand";
import { Id } from "../../../../convex/_generated/dataModel";

interface TabState {
  openTabs: Id<"files">[];
  activeTabId: Id<"files"> | null;
  previewTabId: Id<"files"> | null;
}

const defaultTabState: TabState = {
  openTabs: [],
  activeTabId: null,
  previewTabId: null,
};

type ProjectTabRecord = Record<string, TabState>;

interface EditorStore {
  tabs: ProjectTabRecord;
  getTabState: (projectId: Id<"projects">) => TabState;
  openFile: (
    projectId: Id<"projects">,
    fileId: Id<"files">,
    options: { pinned: boolean }
  ) => void;
  closeTab: (projectId: Id<"projects">, fileId: Id<"files">) => void;
  closeAllTabs: (projectId: Id<"projects">) => void;
  setActiveTab: (projectId: Id<"projects">, fileId: Id<"files">) => void;
}

export const useEditorStore = create<EditorStore>()((set, get) => ({
  tabs: {},

  getTabState: (projectId) => {
    const key = projectId.toString();
    return get().tabs[key] ?? defaultTabState;
  },

  openFile: (projectId, fileId, { pinned }) => {
    const key = projectId.toString();
    const prevTabs = get().tabs;
    const state = prevTabs[key] ?? defaultTabState;
    const { openTabs, previewTabId } = state;
    const isOpen = openTabs.includes(fileId);

    const nextTabs = { ...prevTabs };

    if (!isOpen && !pinned) {
      let newOpenTabs: Id<"files">[];
      if (previewTabId) {
        newOpenTabs = openTabs.map((id) =>
          id === previewTabId ? fileId : id
        );
      } else {
        newOpenTabs = [...openTabs, fileId];
      }

      nextTabs[key] = {
        ...state,
        openTabs: newOpenTabs,
        activeTabId: fileId,
        previewTabId: fileId,
      };
      set({ tabs: nextTabs });
      return;
    }

    if (!isOpen && pinned) {
      nextTabs[key] = {
        ...state,
        openTabs: [...openTabs, fileId],
        activeTabId: fileId,
      };
      set({ tabs: nextTabs });
      return;
    }

    const shouldUnPreview = pinned && previewTabId === fileId;
    nextTabs[key] = {
      ...state,
      activeTabId: fileId,
      previewTabId: shouldUnPreview ? null : previewTabId,
    };
    set({ tabs: nextTabs });
  },

  closeTab: (projectId, fileId) => {
    const key = projectId.toString();
    const prevTabs = get().tabs;
    const state = prevTabs[key] ?? defaultTabState;
    const { openTabs, activeTabId, previewTabId } = state;
    const tabIndex = openTabs.indexOf(fileId);

    if (tabIndex === -1) return;

    const newOpenTabs = openTabs.filter((id) => id !== fileId);
    let newActiveTabId: Id<"files"> | null = activeTabId;

    if (activeTabId === fileId) {
      if (newOpenTabs.length === 0) {
        newActiveTabId = null;
      } else {
        const nextIdx = Math.min(tabIndex, newOpenTabs.length - 1);
        newActiveTabId = newOpenTabs[nextIdx];
      }
    }

    set(state => ({
      tabs: {
        ...state.tabs,
        [key]: {
          openTabs: newOpenTabs,
          activeTabId: newActiveTabId,
          previewTabId: previewTabId === fileId ? null : previewTabId,
        }
      }
    }));
  },

  closeAllTabs: (projectId) => {
    const key = projectId.toString();
    set((state) => ({
      tabs: {
        ...state.tabs,
        [key]: defaultTabState,
      },
    }));
  },

  setActiveTab: (projectId, fileId) => {
    const key = projectId.toString();
    set((state) => {
      const current = state.tabs[key] ?? defaultTabState;
      return {
        tabs: {
          ...state.tabs,
          [key]: {
            ...current,
            activeTabId: fileId,
          },
        },
      };
    });
  },
}));
