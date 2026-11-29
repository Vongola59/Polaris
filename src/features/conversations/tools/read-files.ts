import { tool } from "ai";
import { z } from "zod";

import { convex } from "@/lib/convex-client";
import { api } from "../../../../convex/_generated/api";
import { Id } from "../../../../convex/_generated/dataModel";

import type { ToolContext } from "./types";

export const createReadFilesTool = ({ internalKey }: ToolContext) =>
  tool({
    description:
      "Read the content of files from the project. Returns file contents.",
    inputSchema: z.object({
      fileIds: z
        .array(z.string().min(1, "File ID cannot be empty"))
        .min(1, "Provide at least one file ID")
        .describe("Array of file IDs to read"),
    }),
    execute: async ({ fileIds }) => {
      try {
        const results: {
          id: string;
          name: string;
          content: string;
          pendingReview: boolean;
        }[] = [];

        for (const fileId of fileIds) {
          const file = await convex.query(api.system.getFileById, {
            internalKey,
            fileId: fileId as Id<"files">,
          });

          if (!file) continue;

          // 有未审提案时返回提案内容：模型刚改完还没被接受，
          // 再读一次应该看到自己改后的版本，否则会基于旧内容重复修改。
          const pending = await convex.query(api.pending_changes.getByFile, {
            internalKey,
            fileId: fileId as Id<"files">,
          });

          if (file.content || pending) {
            results.push({
              id: file._id,
              name: file.name,
              content: pending?.afterContent ?? file.content ?? "",
              pendingReview: !!pending,
            });
          }
        }

        if (results.length === 0) {
          return "Error: No files found with provided IDs. Use listFiles to get valid fileIDs.";
        }

        return JSON.stringify(results);
      } catch (error) {
        return `Error reading files: ${
          error instanceof Error ? error.message : "Unknown error"
        }`;
      }
    },
  });