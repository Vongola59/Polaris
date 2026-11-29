import { tool } from "ai";
import { z } from "zod";

import { convex } from "@/lib/convex-client";
import { api } from "../../../../convex/_generated/api";
import { Id } from "../../../../convex/_generated/dataModel";

import { validateFolderCreate } from "./file-policy";

import type { ToolContext } from "./types";

export const createCreateFolderTool = ({
  internalKey,
  projectId,
}: ToolContext) =>
  tool({
    description: "Create a new folder in the project",
    inputSchema: z.object({
      name: z.string().min(1).describe("The name of the folder to create"),
      parentId: z
        .string()
        .describe(
          "The ID (not name!) of the parent folder from listFiles, or empty string for root level"
        ),
    }),
    execute: async ({ name, parentId }) => {
      try {
        let resolvedParentId: Id<"files"> | undefined;

        if (parentId) {
          try {
            resolvedParentId = parentId as Id<"files">;
            const parentFolder = await convex.query(api.system.getFileById, {
              internalKey,
              fileId: resolvedParentId,
            });
            if (!parentFolder) {
              return `Error: Parent folder with ID "${parentId}" not found. Use listFiles to get valid folder IDs.`;
            }
            if (parentFolder.type !== "folder") {
              return `Error: The ID "${parentId}" is a file, not a folder. Use a folder ID as parentId.`;
            }
          } catch {
            return `Error: Invalid parentId "${parentId}". Use listFiles to get valid folder IDs, or use empty string for root level.`;
          }
        }

        const validation = await validateFolderCreate({
          internalKey,
          folderName: name,
          parentId: resolvedParentId || undefined,
        });
        if (!validation.valid) {
          return `Error: ${validation.error}`;
        }

        const folderId = await convex.mutation(api.system.createFolder, {
          internalKey,
          projectId,
          name,
          parentId: resolvedParentId,
        });

        return `Folder created with ID: ${folderId}`;
      } catch (error) {
        return `Error creating folder: ${
          error instanceof Error ? error.message : "Unknown error"
        }`;
      }
    },
  });