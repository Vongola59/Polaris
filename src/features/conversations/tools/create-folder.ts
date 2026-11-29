import { tool } from "ai";
import { z } from "zod";

import { convex } from "@/lib/convex-client";
import { api } from "../../../../convex/_generated/api";
import { Id } from "../../../../convex/_generated/dataModel";

import { validateEntryName } from "./file-validation";

import type { ToolContext } from "./types";

export const createCreateFolderTool = ({
  internalKey,
  projectId,
  batchId,
}: ToolContext) =>
  tool({
    description: "Propose creating a new folder. It stays a hidden draft until the user accepts it.",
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

        const nameError = validateEntryName(name);
        if (nameError) {
          return `Error: ${nameError}`;
        }

        const proposal = await convex.mutation(
          api.pending_changes.proposeCreate,
          {
            internalKey,
            projectId,
            name,
            content: "",
            type: "folder",
            parentId: resolvedParentId,
            batchId,
          }
        );

        return [
          `Folder creation proposed (fileId: ${proposal.fileId}). Nothing is visible yet — the user must review and accept it.`,
          `If the user asked for files inside this folder, call createFiles now with parentPath or this fileId. Do not stop after creating the folder.`,
        ].join(" ");
      } catch (error) {
        return `Error creating folder: ${
          error instanceof Error ? error.message : "Unknown error"
        }`;
      }
    },
  });