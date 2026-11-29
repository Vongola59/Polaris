import { create, type StateCreator } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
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
  pruneProjectTabs: (
    projectId: Id<"projects">,
    validFileIds: ReadonlySet<string>
  ) => void;
  pruneProjects: (validProjectIds: ReadonlySet<string>) => void;
}

let suppressStorageWrites = false;
let hydratedUserId: string | null = null;
let hydrationQueue: Promise<void> = Promise.resolve();

const editorStoreCreator: StateCreator<EditorStore> = (set, get) => ({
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
      const newOpenTabs = previewTabId
        ? openTabs.map((id) => (id === previewTabId ? fileId : id))
        : [...openTabs, fileId];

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
    const state = get().tabs[key] ?? defaultTabState;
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

    set((current) => ({
      tabs: {
        ...current.tabs,
        [key]: {
          openTabs: newOpenTabs,
          activeTabId: newActiveTabId,
          previewTabId: previewTabId === fileId ? null : previewTabId,
        },
      },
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

  pruneProjectTabs: (projectId, validFileIds) => {
    const key = projectId.toString();
    const current = get().tabs[key];
    if (!current) return;

    const openTabs = current.openTabs.filter((fileId) =>
      validFileIds.has(fileId)
    );
    const activeTabId =
      current.activeTabId && openTabs.includes(current.activeTabId)
        ? current.activeTabId
        : openTabs.at(-1) ?? null;
    const previewTabId =
      current.previewTabId && openTabs.includes(current.previewTabId)
        ? current.previewTabId
        : null;

    if (
      openTabs.length === current.openTabs.length &&
      activeTabId === current.activeTabId &&
      previewTabId === current.previewTabId
    ) {
      return;
    }

    set((state) => ({
      tabs: {
        ...state.tabs,
        [key]: { openTabs, activeTabId, previewTabId },
      },
    }));
  },

  pruneProjects: (validProjectIds) => {
    set((state) => {
      const tabs = Object.fromEntries(
        Object.entries(state.tabs).filter(([projectId]) =>
          validProjectIds.has(projectId)
        )
      );
      if (Object.keys(tabs).length === Object.keys(state.tabs).length) {
        return state;
      }
      return { tabs };
    });
  },
});

export const useEditorStore = create<EditorStore>()(
  persist(editorStoreCreator, {
    name: "polaris-editor-tabs",
    storage: createJSONStorage(() => ({
      getItem: (name) => window.localStorage.getItem(name),
      setItem: (name, value) => {
        if (!suppressStorageWrites) {
          window.localStorage.setItem(name, value);
        }
      },
      removeItem: (name) => window.localStorage.removeItem(name),
    })),
    partialize: (state) => ({ tabs: state.tabs }),
    skipHydration: true,
  })
);

export const hydrateEditorStoreForUser = (userId: string): Promise<void> => {
  const hydrate = async () => {
    if (hydratedUserId === userId && useEditorStore.persist.hasHydrated()) {
      return;
    }

    suppressStorageWrites = true;
    useEditorStore.persist.setOptions({
      name: `polaris-editor-tabs:${encodeURIComponent(userId)}`,
    });
    useEditorStore.setState(useEditorStore.getInitialState(), true);

    try {
      await useEditorStore.persist.rehydrate();
      if (!useEditorStore.persist.hasHydrated()) {
        throw new Error("Unable to restore saved editor tabs");
      }
      hydratedUserId = userId;
    } finally {
      suppressStorageWrites = false;
    }
  };

  const nextHydration = hydrationQueue.then(hydrate);
  hydrationQueue = nextHydration.catch(() => undefined);
  return nextHydration;
};
