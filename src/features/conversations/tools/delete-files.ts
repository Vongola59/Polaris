import { tool } from "ai";
import { z } from "zod";

import { convex } from "@/lib/convex-client";
import { api } from "../../../../convex/_generated/api";
import { Id } from "../../../../convex/_generated/dataModel";

import { validateFileDeletion, type ProtectedDirCache } from "./path-whitelist";

import type { ToolContext } from "./types";

export const createDeleteFilesTool = ({ internalKey }: ToolContext) =>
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

        const validation = await validateFileDeletion(
          internalKey,
          file.name,
          file.parentId || undefined,
          dirCache
        );
        if (!validation.valid) {
          return `Error: ${validation.error}`;
        }

        filesToDelete.push({
          id: file._id,
          name: file.name,
          type: file.type,
        });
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