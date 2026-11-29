import { tool } from "ai";
import { z } from "zod";

import { convex } from "@/lib/convex-client";
import { api } from "../../../../convex/_generated/api";
import { Doc, Id } from "../../../../convex/_generated/dataModel";

import {
  isProtectedFromDelete,
  validateFileDelete,
  type ProtectedDirCache,
} from "./file-policy";

import type { ToolContext } from "./types";

type ProjectFile = Doc<"files">;

export const createDeleteFilesTool = ({
  internalKey,
  projectId,
}: ToolContext) =>
  tool({
    description:
      "Delete files or folders from the project. If deleting a folder, all contents will be deleted recursively.",
    inputSchema: z.object({
      fileIds: z
        .array(z.string().min(1, "File ID cannot be empty"))
        .min(1, "Provide at least one file ID")
        .describe("Array of file or folder IDs to delete"),
    }),
    execute: async ({ fileIds }) => {
      // 先全部校验、再统一删除：避免删到一半才发现某个文件没权限
      const filesToDelete: { id: string; name: string; type: string }[] = [];
      const dirCache: ProtectedDirCache = new Map();

      for (const fileId of fileIds) {
        const file = await convex.query(api.system.getFileById, {
          internalKey,
          fileId: fileId as Id<"files">,
        });

        if (!file) {
          return `Error: File with ID "${fileId}" not found. Use listFiles to get valid file IDs.`;
        }

        const validation = await validateFileDelete({
          internalKey,
          fileName: file.name,
          parentId: file.parentId || undefined,
          cache: dirCache,
        });
        if (!validation.valid) {
          return `Error: ${validation.error}`;
        }

        filesToDelete.push({
          id: file._id,
          name: file.name,
          type: file.type,
        });
      }

      // 删除目录是递归的：如果目录里躺着 package.json / .env / lockfile，
      // 只校验目录名本身会漏掉，必须在删除前把整棵子树检查一遍。
      const deletingFolder = filesToDelete.some((file) => file.type === "folder");
      if (deletingFolder) {
        const allFiles = await convex.query(api.system.getProjectFiles, {
          internalKey,
          projectId,
        });

        const childrenByParent = new Map<string, ProjectFile[]>();
        for (const item of allFiles) {
          const key = item.parentId ?? "root";
          const list = childrenByParent.get(key) ?? [];
          list.push(item);
          childrenByParent.set(key, list);
        }

        const collectDescendants = (
          folderId: string,
          result: ProjectFile[] = []
        ): ProjectFile[] => {
          for (const child of childrenByParent.get(folderId) ?? []) {
            result.push(child);
            if (child.type === "folder") {
              collectDescendants(child._id, result);
            }
          }
          return result;
        };

        for (const file of filesToDelete) {
          if (file.type !== "folder") continue;

          const protectedChild = collectDescendants(file.id).find((child) =>
            isProtectedFromDelete(child.name)
          );

          if (protectedChild) {
            return `Error: cannot delete folder "${file.name}" because it contains protected file "${protectedChild.name}". DO NOT retry - ask the user to remove it manually.`;
          }
        }
      }

      try {
        const results: string[] = [];

        for (const file of filesToDelete) {
          await convex.mutation(api.system.deleteFile, {
            internalKey,
            fileId: file.id as Id<"files">,
          });

          results.push(`Deleted ${file.type} "${file.name}" successfully`);
        }

        return results.join("\n");
      } catch (error) {
        return `Error deleting files: ${
          error instanceof Error ? error.message : "Unknown error"
        }`;
      }
    },
  });
