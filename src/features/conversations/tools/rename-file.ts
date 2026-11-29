import { tool } from "ai";
import { z } from "zod";

import { convex } from "@/lib/convex-client";
import { api } from "../../../../convex/_generated/api";
import { Id } from "../../../../convex/_generated/dataModel";

import { validateEntryName } from "./file-validation";

import type { ToolContext } from "./types";

export const createRenameFileTool = ({
  internalKey,
  projectId,
  batchId,
}: ToolContext) =>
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

      const nameError = validateEntryName(newName);
      if (nameError) {
        return `Error: ${nameError}`;
      }

      try {
        const proposal = await convex.mutation(
          api.pending_changes.proposeRename,
          {
            internalKey,
            projectId,
            fileId: fileId as Id<"files">,
            newName,
            batchId,
          }
        );

        if (proposal.draft) {
          return `Draft renamed to "${newName}". It is still a pending creation; the user has not seen it yet.`;
        }

        return [
          `Rename proposed: "${file.name}" → "${newName}".`,
          `Nothing has been renamed yet — the user must review and accept it.`,
          `Tell the user which item is waiting for review.`,
        ].join(" ");
      } catch (error) {
        return `Error proposing rename: ${
          error instanceof Error ? error.message : "Unknown error"
        }`;
      }
    },
  });