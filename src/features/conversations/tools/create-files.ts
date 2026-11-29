import { tool } from "ai";
import { z } from "zod";

import { convex } from "@/lib/convex-client";
import { api } from "../../../../convex/_generated/api";
import { Id } from "../../../../convex/_generated/dataModel";

import {
  MAX_BATCH_BYTES,
  MAX_BATCH_FILES,
  MAX_FILE_BYTES,
  getByteLength,
  validateFileCreate,
  type ProtectedDirCache,
} from "./file-policy";
import { validateFileContent, formatValidationResult } from "./validate-code";

import type { ToolContext } from "./types";

const filesSchema = z.object({
  parentId: z.string(),
  files: z
    .array(
      z.object({
        name: z.string().min(1, "File name cannot be empty"),
        content: z.string(),
      })
    )
    .min(1, "Provide at least one file to create"),
});

export const createCreateFilesTool = ({
  internalKey,
  projectId,
}: ToolContext) =>
  tool({
    description:
      "Create multiple files at once in the same folder. Use this to batch create files that share the same parent folder. More efficient than creating files one by one.",
    inputSchema: z.object({
      parentId: z
        .string()
        .describe(
          "The ID of the parent folder. Use empty string for root level. Must be a valid folder ID from listFiles."
        ),
      files: z
        .array(
          z.object({
            name: z.string().describe("The file name including extension"),
            content: z.string().describe("The file content"),
          })
        )
        .describe("Array of files to create"),
    }),
    execute: async (input) => {
      const parsed = filesSchema.safeParse(input);
      if (!parsed.success) {
        return `Error: ${parsed.error.issues[0].message}`;
      }

      const { parentId, files } = parsed.data;

      try {
        let resolvedParentId: Id<"files"> | undefined;

        if (parentId && parentId !== "") {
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

        if (files.length > MAX_BATCH_FILES) {
          return `Error: too many files in one call (${files.length}). Max ${MAX_BATCH_FILES}; split into multiple calls.`;
        }

        let totalBytes = 0;
        for (const file of files) {
          const bytes = getByteLength(file.content);
          if (bytes > MAX_FILE_BYTES) {
            return `Error: "${file.name}" is too large (${bytes} bytes). Max ${MAX_FILE_BYTES} bytes per file.`;
          }
          totalBytes += bytes;
        }
        if (totalBytes > MAX_BATCH_BYTES) {
          return `Error: batch content is too large (${totalBytes} bytes). Max ${MAX_BATCH_BYTES} bytes per call; split it up.`;
        }

        // 同一批文件的 parentId 相同、祖先链完全相同，整批复用一个缓存
        const dirCache: ProtectedDirCache = new Map();

        for (const file of files) {
          const validation = await validateFileCreate({
            internalKey,
            fileName: file.name,
            parentId: resolvedParentId || undefined,
            cache: dirCache,
          });
          if (!validation.valid) {
            return `Error: ${validation.error}`;
          }

          const syntaxValidation = validateFileContent(file.name, file.content);
          if (!syntaxValidation.valid) {
            const errorMessage = formatValidationResult(
              file.name,
              syntaxValidation
            );
            return `Validation failed for "${file.name}":\n\n${errorMessage}\n\nPlease fix the errors above and retry with corrected code.`;
          }
        }

        const results = await convex.mutation(api.system.createFiles, {
          internalKey,
          projectId,
          parentId: resolvedParentId,
          files,
        });

        const created = results.filter((result) => !result.error);
        const failed = results.filter((result) => result.error);

        let response = `Created ${created.length} file(s)`;
        if (created.length > 0) {
          response += `: ${created.map((result) => result.name).join(", ")}`;
        }
        if (failed.length > 0) {
          response += `. Failed: ${failed
            .map((result) => `${result.name} (${result.error})`)
            .join(", ")}`;
        }

        return response;
      } catch (error) {
        return `Error creating files: ${
          error instanceof Error ? error.message : "Unknown error"
        }`;
      }
    },
  });