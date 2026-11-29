import { memo, useCallback, useMemo, useState, useRef, useEffect } from "react";

import { ChevronRightIcon } from "lucide-react";
import { toast } from "sonner";
import { FileIcon, FolderIcon } from "@react-symbols/icons/utils";

import { cn } from "@/lib/utils";

import {
  useCreateFile,
  useCreateFolder,
  useFolderContents,
  useRenameFile,
  useDeleteFile,
} from "@/features/projects/hooks/use-files";
import { useEditor } from "@/features/editor/hooks/use-editor";

import { getItemPadding } from "./constants";
import { LoadingRow } from "./loading-row";
import { CreateInput } from "./create-input";
import { RenameInput } from "./rename-input";
import { TreeItemWrapper } from "./tree-item-wrapper";
import { Doc, Id } from "../../../../../convex/_generated/dataModel";

const RENAME_DEBOUNCE_DELAY = 300;

interface TreeProps {
  item: Doc<"files">;
  level?: number;
  projectId: Id<"projects">;
}

const TreeInternal = ({
  item,
  level = 0,
  projectId,
}: TreeProps) => {
  const [isOpen, setIsOpen] = useState(false);
  const [isRenaming, setIsRenaming] = useState(false);
  const [creating, setCreating] = useState<"file" | "folder" | null>(null);

  const renameDebounceTimer = useRef<number | null>(null);

  const renameFile = useRenameFile({
    projectId,
    parentId: item.parentId,
  });
  const deleteFile = useDeleteFile({
    projectId,
    parentId: item.parentId,
  });
  const createFile = useCreateFile();
  const createFolder = useCreateFolder();

  const { openFile, closeTab, activeTabId } = useEditor(projectId);

  const folderContents = useFolderContents({
    projectId,
    parentId: item._id,
    enabled: item.type === "folder" && isOpen,
  });

  const handleRename = useCallback((newName: string) => {
    setIsRenaming(false);

    if (newName === item.name) {
      return;
    }

    // Cancel any pending rename request
    if (renameDebounceTimer.current !== null) {
      clearTimeout(renameDebounceTimer.current);
    }

    // Debounce the rename to prevent rapid consecutive renames
    renameDebounceTimer.current = window.setTimeout(() => {
      renameFile({ id: item._id, newName });
    }, RENAME_DEBOUNCE_DELAY);
  }, [item._id, item.name, renameFile]);

  // Cleanup debounce timer on unmount
  useEffect(() => {
    return () => {
      if (renameDebounceTimer.current !== null) {
        clearTimeout(renameDebounceTimer.current);
      }
    };
  }, []);

  const handleCreate = useCallback((name: string) => {
    setCreating(null);

    if (creating === "file") {
      createFile({
        projectId,
        name,
        content: "",
        parentId: item._id,
      });
    } else {
      createFolder({
        projectId,
        name,
        parentId: item._id,
      });
    }
  }, [creating, createFile, createFolder, item._id, projectId]);

  const startCreating = useCallback((type: "file" | "folder") => {
    setIsOpen(true);
    setCreating(type);
  }, []);

  // 所有 Hook 必须在任何 early return 之前调用。
  // 之前文件分支里的 useCallback 写在 `if (isRenaming) return` 之后，
  // 重命名一次就会改变 Hook 数量，React 会直接抛错。
  const handleDeleteFile = useCallback(() => {
    closeTab(item._id);
    void deleteFile({ id: item._id })
      .then(() => toast.success("已移到回收站"))
      .catch((error: unknown) =>
        toast.error(error instanceof Error ? error.message : "删除失败")
      );
  }, [closeTab, deleteFile, item._id]);

  const handleOpenFile = useCallback(() => {
    openFile(item._id, { pinned: false });
  }, [openFile, item._id]);

  const handlePinFile = useCallback(() => {
    openFile(item._id, { pinned: true });
  }, [openFile, item._id]);

  const handleOpenRename = useCallback(() => {
    setIsRenaming(true);
  }, []);

  const folderRender = useMemo(
    () => (
      <>
        <div className="flex items-center gap-0.5">
          <ChevronRightIcon
            className={cn(
              "size-4 shrink-0 text-muted-foreground",
              isOpen && "rotate-90"
            )}
          />
          <FolderIcon folderName={item.name} className="size-4" />
        </div>
        <span className="truncate text-sm">{item.name}</span>
      </>
    ),
    [isOpen, item.name]
  );

  const handleToggleOpen = useCallback(() => {
    setIsOpen((value) => !value);
  }, []);

  const handleDeleteFolder = useCallback(() => {
    void deleteFile({ id: item._id })
      .then(() => toast.success("已移到回收站"))
      .catch((error: unknown) =>
        toast.error(error instanceof Error ? error.message : "删除失败")
      );
  }, [deleteFile, item._id]);

  if (item.type === "file") {
    const fileName = item.name;
    const isActive = activeTabId === item._id;

    if (isRenaming) {
      return (
        <RenameInput
          type="file"
          defaultValue={fileName}
          level={level}
          onSubmit={handleRename}
          onCancel={() => setIsRenaming(false)}
        />
      );
    }

    return (
      <TreeItemWrapper
        item={item}
        level={level}
        isActive={isActive}
        onClick={handleOpenFile}
        onDoubleClick={handlePinFile}
        onRename={handleOpenRename}
        onDelete={handleDeleteFile}
      >
        <FileIcon fileName={fileName} autoAssign className="size-4" />
        <span className="truncate text-sm">{fileName}</span>
      </TreeItemWrapper>
    );
  }

  if (creating) {
    return (
      <>
        <button
          onClick={handleToggleOpen}
          className="group flex items-center gap-1 h-5.5 hover:bg-accent/30 w-full"
          style={{ paddingLeft: getItemPadding(level, false) }}
        >
          {folderRender}
        </button>
        {isOpen && (
          <>
            {folderContents === undefined && <LoadingRow level={level + 1} />}
            <CreateInput
              type={creating}
              level={level + 1}
              onSubmit={handleCreate}
              onCancel={() => setCreating(null)}
            />
            {folderContents?.map((subItem) => (
              <Tree
                key={subItem._id}
                item={subItem}
                level={level + 1}
                projectId={projectId}
              />
            ))}
          </>
        )}
      </>
    );
  }

  if (isRenaming) {
    return (
      <>
        <RenameInput
          type="folder"
          defaultValue={item.name}
          isOpen={isOpen}
          level={level}
          onSubmit={handleRename}
          onCancel={() => setIsRenaming(false)}
        />
        {isOpen && (
          <>
            {folderContents === undefined && <LoadingRow level={level + 1} />}
            {folderContents?.map((subItem) => (
              <Tree
                key={subItem._id}
                item={subItem}
                level={level + 1}
                projectId={projectId}
              />
            ))}
          </>
        )}
      </>
    );
  }

  return (
    <>
      <TreeItemWrapper
        item={item}
        level={level}
        onClick={handleToggleOpen}
        onRename={handleOpenRename}
        onDelete={handleDeleteFolder}
        onCreateFile={() => startCreating("file")}
        onCreateFolder={() => startCreating("folder")}
      >
        {folderRender}
      </TreeItemWrapper>
      {isOpen && (
        <>
          {folderContents === undefined && <LoadingRow level={level + 1} />}
          {folderContents?.map((subItem) => (
            <Tree
              key={subItem._id}
              item={subItem}
              level={level + 1}
              projectId={projectId}
            />
          ))}
        </>
      )}
    </>
  );
};

export const Tree = memo(TreeInternal, (prevProps, nextProps) => {
  if (prevProps.item._id !== nextProps.item._id) return false;
  if (prevProps.item.name !== nextProps.item.name) return false;
  if (prevProps.item.type !== nextProps.item.type) return false;
  if (prevProps.level !== nextProps.level) return false;
  if (prevProps.projectId !== nextProps.projectId) return false;
  return true;
});
