import { create } from "zustand";

/**
 * 编辑器的“未保存”状态与 flush 入口。
 *
 * EditorView 写入，PendingChangesDialog 读取：
 * 接受 AI 提案前，如果目标文件还有 debounce 中的本地修改，
 * 先 flush 保存；这样 accept 的版本校验会因版本变化而失败，
 * 而不是把用户的本地修改静默覆盖掉。
 */
interface EditorSaveStore {
  dirtyFileIds: ReadonlySet<string>;
  /**
   * 由当前挂载的 EditorView 注册；调用后会把 debounce 中的内容立即写库。
   * 没有挂载编辑器时为 null。
   */
  flush: ((fileId: string) => Promise<boolean>) | null;
  markDirty: (fileId: string) => void;
  markClean: (fileId: string) => void;
  setFlush: (flush: ((fileId: string) => Promise<boolean>) | null) => void;
}

export const useEditorSaveStore = create<EditorSaveStore>((set) => ({
  dirtyFileIds: new Set(),

  flush: null,

  markDirty: (fileId) =>
    set((state) => {
      if (state.dirtyFileIds.has(fileId)) return state;
      const next = new Set(state.dirtyFileIds);
      next.add(fileId);
      return { dirtyFileIds: next };
    }),

  markClean: (fileId) =>
    set((state) => {
      if (!state.dirtyFileIds.has(fileId)) return state;
      const next = new Set(state.dirtyFileIds);
      next.delete(fileId);
      return { dirtyFileIds: next };
    }),

  setFlush: (flush) => set({ flush }),
}));