import { tool } from "ai";
import { z } from "zod";

import { convex } from "@/lib/convex-client";
import { api } from "../../../../convex/_generated/api";
import { Doc, Id } from "../../../../convex/_generated/dataModel";

import type { ToolContext } from "./types";

type ProjectFile = Doc<"files">;

export const createDeleteFilesTool = ({
  internalKey,
  projectId,
  batchId,
}: ToolContext) =>
  tool({
    description:
      "Propose deleting files or folders. Nothing is deleted until the user reviews and accepts the proposal. Deleting a folder affects its whole subtree.",
    inputSchema: z.object({
      fileIds: z
        .array(z.string().min(1, "File ID cannot be empty"))
        .min(1, "Provide at least one file ID")
        .describe("Array of file or folder IDs to delete"),
    }),
    execute: async ({ fileIds }) => {
      // 先全部校验、再统一提案：避免只提案成功一半
      const candidates: ProjectFile[] = [];

      for (const fileId of fileIds) {
        const file = await convex.query(api.system.getFileById, {
          internalKey,
          fileId: fileId as Id<"files">,
        });

        if (!file) {
          return `Error: File with ID "${fileId}" not found. Use listFiles to get valid file IDs.`;
        }

        candidates.push(file);
      }

      // 同时删除父目录和子项时，只保留父目录这一条提案
      const allFiles = (await convex.query(api.system.getProjectFiles, {
        internalKey,
        projectId,
      })) as ProjectFile[];

      const byId = new Map(allFiles.map((file) => [file._id, file]));

      const isDescendantOf = (fileId: string, ancestorId: string): boolean => {
        let current = byId.get(fileId as Id<"files">)?.parentId;

        while (current) {
          if (current === ancestorId) return true;
          current = byId.get(current)?.parentId;
        }

        return false;
      };

      const roots = candidates.filter(
        (candidate) =>
          !candidates.some(
            (other) =>
              other._id !== candidate._id &&
              isDescendantOf(candidate._id, other._id)
          )
      );

      const results: string[] = [];

      for (const file of roots) {
        const proposal = await convex.mutation(
          api.pending_changes.proposeDelete,
          {
            internalKey,
            projectId,
            fileId: file._id,
            batchId,
          }
        );

        results.push(
          proposal.draft
            ? `- "${file.name}" (draft removed immediately; it was never visible to the user)`
            : `- "${file.name}" (${file.type === "folder" ? `${proposal.affectedCount} 项` : "1 项"})`
        );
      }

      return [
        "Deletion proposals created:",
        ...results,
        "Draft items were removed immediately. Everything else is waiting for the user to review and accept.",
        "Tell the user which items are waiting for review.",
      ].join("\n");
    },
  });
