import { tool } from "ai";
import { z } from "zod";

import { convex } from "@/lib/convex-client";
import { api } from "../../../../convex/_generated/api";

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

        return JSON.stringify(
          sorted.map((file) => ({
            id: file._id,
            name: file.name,
            type: file.type,
            parentId: file.parentId ?? null,
          }))
        );
      } catch (error) {
        return `Error listing files: ${
          error instanceof Error ? error.message : "Unknown error"
        }`;
      }
    },
  });