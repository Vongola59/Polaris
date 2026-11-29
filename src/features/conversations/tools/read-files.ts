import { tool } from "ai";
import { z } from "zod";

import { convex } from "@/lib/convex-client";
import { api } from "../../../../convex/_generated/api";
import { Id } from "../../../../convex/_generated/dataModel";

import {
  MAX_READ_CHARS,
  MAX_READ_FILES,
  validateFileRead,
} from "./file-policy";

import type { ToolContext } from "./types";

interface ReadResult {
  id: string;
  name: string;
  content: string;
  pendingReview: boolean;
}

export const createReadFilesTool = ({ internalKey }: ToolContext) =>
  tool({
    description:
      "Read the content of files from the project. Returns file contents. Secret files (.env*) and protected directories are refused.",
    inputSchema: z.object({
      fileIds: z
        .array(z.string().min(1, "File ID cannot be empty"))
        .min(1, "Provide at least one file ID")
        .describe("Array of file IDs to read"),
    }),
    execute: async ({ fileIds }) => {
      try {
        if (fileIds.length > MAX_READ_FILES) {
          return `Error: too many files in one call (${fileIds.length}). Max ${MAX_READ_FILES}; read them in batches.`;
        }

        const results: ReadResult[] = [];

        for (const fileId of fileIds) {
          const file = await convex.query(api.system.getFileById, {
            internalKey,
            fileId: fileId as Id<"files">,
          });

          if (!file) continue;

          // 先过读策略，再取内容：.env* 连读都不允许
          const validation = await validateFileRead({
            internalKey,
            fileName: file.name,
            parentId: file.parentId || undefined,
          });

          if (!validation.valid) {
            results.push({
              id: file._id,
              name: file.name,
              content: `Error: ${validation.error}`,
              pendingReview: false,
            });
            continue;
          }

          // 有未审提案时返回提案内容：模型刚改完还没被接受，
          // 再读一次应该看到自己改后的版本，否则会基于旧内容重复修改。
          const pending = await convex.query(api.pending_changes.getByFile, {
            internalKey,
            fileId: fileId as Id<"files">,
          });

          let content = pending?.afterContent ?? file.content ?? "";

          if (content.length > MAX_READ_CHARS) {
            content =
              content.slice(0, MAX_READ_CHARS) +
              `\n... (truncated: ${content.length} chars total, showing first ${MAX_READ_CHARS})`;
          }

          if (content) {
            results.push({
              id: file._id,
              name: file.name,
              content,
              pendingReview: !!pending,
            });
          }
        }

        if (results.length === 0) {
          return "Error: No readable files found with provided IDs. Use listFiles to get valid file IDs.";
        }

        return JSON.stringify(results);
      } catch (error) {
        return `Error reading files: ${
          error instanceof Error ? error.message : "Unknown error"
        }`;
      }
    },
  });
