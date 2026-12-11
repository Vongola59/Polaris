import { tool } from "ai";
import { z } from "zod";

import { convex } from "@/lib/convex-client";
import { api } from "../../../../convex/_generated/api";
import { Id } from "../../../../convex/_generated/dataModel";

import { MAX_FILE_BYTES, getByteLength } from "./file-validation";
import { validateFileContent, formatValidationResult } from "./validate-code";

import type { ToolContext } from "./types";

export const createUpdateFileTool = ({
  internalKey,
  projectId,
  batchId,
}: ToolContext) => {
  return tool({
    description: "Update the content of an existing file",
    inputSchema: z.object({
      fileId: z.string().min(1).describe("The ID of the file to update"),
      content: z.string().describe("The new content for the file"),
    }),
    execute: async ({ fileId, content }) => {
      if (getByteLength(content) > MAX_FILE_BYTES) {
        return `Error: content is too large (${getByteLength(content)} bytes). Max ${MAX_FILE_BYTES} bytes per file.`;
      }

      try {
        const file = await convex.query(api.system.getFileById, {
          internalKey,
          fileId: fileId as Id<"files">,
        });

        if (!file) {
          return `Error: File with ID "${fileId}" not found. Use listFiles to get valid file IDs.`;
        }

        if (file.type === "folder") {
          return `Error: "${fileId}" is a folder, not a file. You can only update file contents.`;
        }

        // 写入前语法校验：错的代码不让落库
        const syntaxValidation = validateFileContent(file.name, content);
        if (!syntaxValidation.valid) {
          const errorMessage = formatValidationResult(file.name, syntaxValidation);
          return `Validation failed for "${file.name}":\n\n${errorMessage}\n\nPlease fix the errors above and retry with corrected code.`;
        }

        const result = await convex.mutation(api.pending_changes.upsert, {
          internalKey,
          projectId,
          fileId: fileId as Id<"files">,
          afterContent: content,
          batchId,
        });

        return result.created
          ? [
              `Proposal created for "${file.name}".`,
              `The change is NOT applied yet — the user must review and accept the diff.`,
              `Do not call updateFile again for this file unless you need to revise the proposal.`,
              `Tell the user which file is waiting for review.`,
            ].join(" ")
          : [
              `Proposal for "${file.name}" updated.`,
              `It is still waiting for the user to review and accept the diff.`,
              `Never claim the file has already been changed.`,
            ].join(" ");
      } catch (error) {
        return `Error updating file: ${
          error instanceof Error ? error.message : "Unknown error"
        }`;
      }
    },
  });
};