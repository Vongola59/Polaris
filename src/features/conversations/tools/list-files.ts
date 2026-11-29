import { tool } from "ai";
import { z } from "zod";

import { convex } from "@/lib/convex-client";
import { api } from "../../../../convex/_generated/api";

import { MAX_LISTED_FILES } from "./file-validation";

import type { ToolContext } from "./types";

export const createListFilesTool = ({ internalKey, projectId }: ToolContext) =>
  tool({
    description:
      "List all files and folders in the project. Returns names, IDs, types, and parentId for each item. Items with parentId: null are at root level. Use the parentId to understand the folder structure - items with the same parentId are in the same folder.",
    inputSchema: z.object({}),
    execute: async () => {
      try {
        const files = await convex.query(api.system.getProjectFiles, {
          internalKey,
          projectId,
        });

        // 文件夹在前，同级按名称排序，方便模型读结构
        const sorted = [...files].sort((a, b) => {
          if (a.type !== b.type) {
            return a.type === "folder" ? -1 : 1;
          }
          return a.name.localeCompare(b.name);
        });

        const listed = sorted.slice(0, MAX_LISTED_FILES).map((file) => ({
          id: file._id,
          name: file.name,
          type: file.type,
          parentId: file.parentId ?? null,
        }));

        // 文件特别多时只回前 N 条，并明确告诉模型被截断了
        if (sorted.length > MAX_LISTED_FILES) {
          return JSON.stringify({
            total: sorted.length,
            truncated: true,
            files: listed,
          });
        }

        return JSON.stringify(listed);
      } catch (error) {
        return `Error listing files: ${
          error instanceof Error ? error.message : "Unknown error"
        }`;
      }
    },
  });