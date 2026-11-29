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
  hasBinaryExtension,
  validateEntryName,
} from "./file-validation";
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
  batchId,
}: ToolContext) =>
  tool({
    description:
      "Propose creating multiple files in the same folder. Nothing is visible to the user until they review and accept the batch. Use this to batch-create files that share the same parent folder.",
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

        for (const file of files) {
          const nameError = validateEntryName(file.name);
          if (nameError) {
            return `Error: ${nameError}`;
          }

          if (hasBinaryExtension(file.name)) {
            return `Error: "${file.name}" looks like a binary file. createFiles only stores text; ask the user to upload binary assets.`;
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

        const created: string[] = [];
        const failed: string[] = [];
        const projectFiles = await convex.query(api.system.getProjectFiles, {
          internalKey,
          projectId,
        });

        for (const file of files) {
          const existing = projectFiles.find(
            (item) =>
              !item.deletedAt &&
              item.name === file.name &&
              item.parentId === resolvedParentId
          );

          // 同名文件已经存在（包括上一轮创建的 draft）：转成 update 提案，
          // 而不是直接报“已存在”让模型误以为已经写好了。
          if (existing) {
            if (existing.type === "folder") {
              failed.push(`${file.name} (同名文件夹已存在)`);
              continue;
            }

            try {
              const result = await convex.mutation(api.pending_changes.upsert, {
                internalKey,
                projectId,
                fileId: existing._id,
                baseVersion: existing.version ?? 1,
                beforeContent: existing.content ?? "",
                afterContent: file.content,
                batchId,
              });

              if (result.ok) {
                created.push(`${file.name}（更新）`);
              } else {
                failed.push(`${file.name}（版本冲突，请重新读取）`);
              }
            } catch (error) {
              failed.push(
                `${file.name} (${
                  error instanceof Error ? error.message : "Unknown error"
                })`
              );
            }

            continue;
          }

          try {
            await convex.mutation(api.pending_changes.proposeCreate, {
              internalKey,
              projectId,
              name: file.name,
              content: file.content,
              type: "file",
              parentId: resolvedParentId,
              batchId,
            });
            created.push(file.name);
          } catch (error) {
            failed.push(
              `${file.name} (${
                error instanceof Error ? error.message : "Unknown error"
              })`
            );
          }
        }

        let response = `Proposed ${created.length} file(s)`;
        if (created.length > 0) {
          response += `: ${created.join(", ")}`;
        }
        if (failed.length > 0) {
          response += `. Failed: ${failed.join(", ")}`;
        }

        response +=
          ". Nothing is visible to the user yet — they must review and accept the batch.";

        return response;
      } catch (error) {
        return `Error creating files: ${
          error instanceof Error ? error.message : "Unknown error"
        }`;
      }
    },
  });