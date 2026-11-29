import { memo, useState } from "react"
import {
  ChevronRightIcon,
  CopyMinusIcon,
  FilePlusCornerIcon,
  FolderPlusIcon,
  Trash2Icon,
} from "lucide-react"

import { cn } from "@/lib/utils"
import { ScrollArea } from "@/components/ui/scroll-area"

import { useProject } from "../../hooks/use-projects"
import { Id } from "../../../../../convex/_generated/dataModel"
import { 
  useCreateFile,
  useCreateFolder,
  useFolderContents
} from "../../hooks/use-files"
import { CreateInput } from "./create-input"
import { LoadingRow } from "./loading-row"
import { Tree } from "./tree"
import { TrashDialog } from "./trash-dialog"

export const FileExplorer = memo(({
  projectId
}: {
  projectId: Id<"projects">
}) => {
  const [isOpen, setIsOpen] = useState(true);
  const [creating, setCreating] = useState<"file" | "folder" | null>(null);
  const [trashOpen, setTrashOpen] = useState(false);

  const project = useProject(projectId);
  const rootFiles = useFolderContents({
    projectId,
    enabled: isOpen,
  });

  const createFile = useCreateFile();
  const createFolder = useCreateFolder();
  const handleCreate = (name: string) => {
    setCreating(null);

    if (creating === "file") {
      createFile({
        projectId,
        name,
        content: "",
        parentId: undefined,
      });
    } else {
      createFolder({
        projectId,
        name,
        parentId: undefined,
      });
    }
  };

  const handleToggleCreateFile = (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    setIsOpen(true);
    setCreating("file");
  };

  const handleToggleCreateFolder = (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    setIsOpen(true);
    setCreating("folder");
  };

  const handleCollapseAll = (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    setIsOpen(false);
  };

  return (
    <div className="h-full bg-sidebar">
      <ScrollArea>
        <div
          role="button"
          onClick={() => setIsOpen((value) => !value)}
          className="group/project cursor-pointer w-full text-left flex items-center gap-0.5 h-5.5 bg-accent font-bold"
        >
          <ChevronRightIcon
            className={cn(
              "size-4 shrink-0 text-muted-foreground",
              isOpen && "rotate-90"
            )}
          />
          <p className="text-xs uppercase line-clamp-1">
            {project?.name ?? "Loading..."}
          </p>
          <div
            className="opacity-0 group-hover/project:opacity-100 transition-none duration-0 flex items-center gap-0.5 ml-auto"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              onClick={handleToggleCreateFile}
              className="w-7 h-5 flex items-center justify-center"
            >
              <FilePlusCornerIcon className="size-3.5" />
            </button>
            <button
              onClick={handleToggleCreateFolder}
              className="w-7 h-5  flex items-center justify-center"
            >
              <FolderPlusIcon className="size-3.5" />
            </button>
            <button
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                setTrashOpen(true);
              }}
              className="w-7 h-5 flex items-center justify-center"
              title="回收站"
            >
              <Trash2Icon className="size-3.5" />
            </button>
            <button
              onClick={handleCollapseAll}
              className="w-7 h-5 flex items-center justify-center"
            >
              <CopyMinusIcon className="size-3.5" />
            </button>
          </div>
        </div>
        {isOpen && (
          <>
            {rootFiles === undefined && <LoadingRow level={0} />}
            {creating && (
              <CreateInput
                type={creating}
                level={0}
                onSubmit={handleCreate}
                onCancel={() => setCreating(null)}
              />
            )}
            {rootFiles?.map((item) => (
              <Tree
                key={item._id}
                item={item}
                level={0}
                projectId={projectId}
              />
            ))}
          </>
        )}
      </ScrollArea>

      <TrashDialog
        projectId={projectId}
        open={trashOpen}
        onOpenChange={setTrashOpen}
      />
    </div>
  )
})

FileExplorer.displayName = "FileExplorer";
