import { useState } from "react";
import { ChevronRightIcon } from "lucide-react";
import { FileIcon, FolderIcon } from "@react-symbols/icons/utils";
import { getItemPadding } from "./constants";

export const CreateInput = ({
  type,
  level,
  onSubmit,
  onCancel
}: {
  type: "file" | "folder",
  level: number,
  onSubmit: (name: string) => void;
  onCancel: () => void;
}) => {
  const [value, setValue] = useState("");

  const handleSubmit = () => {
    const trimmedValue = value.trim();
    if (trimmedValue) {
      onSubmit(trimmedValue);
    } else {
      onCancel();
    }
  }

  return (
    <div
      className="w-full flex items-center gap-1.5 h-7 bg-accent/30 pr-2"
      style={{ paddingLeft: getItemPadding(level, type === "file") }}
    >
      {type === "folder" && (
        <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
      )}
      <div className="w-4 h-4 flex items-center justify-center shrink-0">
        {type === "file" ? (
          <FileIcon fileName={value} autoAssign className="size-4" />
        ) : (
          <FolderIcon className="size-4" folderName={value} />
        )}
      </div>
      <input
        autoFocus
        type="text"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        className="flex-1 bg-transparent text-sm outline-none focus:ring-1 focus:ring-inset focus:ring-ring"
        onBlur={handleSubmit}
        onKeyDown={(e) => {
          if (e.key === "Enter") handleSubmit();
          if (e.key === "Escape") onCancel();
        }}
      />
    </div>
  );
};
