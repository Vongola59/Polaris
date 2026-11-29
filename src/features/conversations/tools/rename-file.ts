import { tool } from "ai";
import { z } from "zod";

import { convex } from "@/lib/convex-client";
import { api } from "../../../../convex/_generated/api";
import { Id } from "../../../../convex/_generated/dataModel";

import { validateFileRename, validateFolderRename } from "./file-policy";

import type { ToolContext } from "./types";

export const createRenameFileTool = ({ internalKey }: ToolContext) =>
  tool({
    description: "Rename a file or folder",
    inputSchema: z.object({
      fileId: z
        .string()
        .min(1)
        .describe("The ID of the file or folder to rename"),
      newName: z
        .string()
        .min(1)
        .describe("The new name for the file or folder"),
    }),
    execute: async ({ fileId, newName }) => {
      const file = await convex.query(api.system.getFileById, {
        internalKey,
        fileId: fileId as Id<"files">,
      });

      if (!file) {
        return `Error: File with ID "${fileId}" not found. Use listFiles to get valid file IDs.`;
      }

      const validation =
        file.type === "file"
          ? await validateFileRename({
              internalKey,
              oldName: file.name,
              newName,
              parentId: file.parentId || undefined,
            })
          : await validateFolderRename({
              internalKey,
              oldName: file.name,
              newName,
              parentId: file.parentId || undefined,
            });

      if (!validation.valid) {
        return `Error: ${validation.error}`;
      }

      try {
        await convex.mutation(api.system.renameFile, {
          internalKey,
          fileId: fileId as Id<"files">,
          newName,
        });

        return `Renamed "${file.name}" to "${newName}" successfully`;
      } catch (error) {
        return `Error renaming file: ${
          error instanceof Error ? error.message : "Unknown error"
        }`;
      }
    },
  });