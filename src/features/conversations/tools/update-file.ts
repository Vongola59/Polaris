import { tool } from "ai";
import { z } from "zod";

import { convex } from "@/lib/convex-client";
import { api } from "../../../../convex/_generated/api";
import { Id } from "../../../../convex/_generated/dataModel";

import {
  MAX_FILE_BYTES,
  getByteLength,
  validateFileUpdate,
} from "./file-policy";
import { validateFileContent, formatValidationResult } from "./validate-code";

import type { ToolContext } from "./types";

/**
 * 允许模型因版本冲突重试的次数。
 * 冲突 1 次、2 次 → 把最新内容喂回去让它重写；
 * 第 3 次 → 让路（说明用户正在持续编辑这个文件，AI 强上是错的）。
 */
const MAX_CONFLICT_RETRIES = 2;

/**
 * 冲突时回喂给模型的最新内容上限（行）。
 * 用户可能正在编辑几千行的大文件，整份塞回上下文会挤占窗口，
 * 所以超过上限只给前 N 行 + 截断说明。
 */
const MAX_CONTEXT_LINES = 300;

const truncateForContext = (content: string): string => {
  const lines = content.split("\n");
  if (lines.length <= MAX_CONTEXT_LINES) {
    return content;
  }
  return (
    lines.slice(0, MAX_CONTEXT_LINES).join("\n") +
    `\n... (truncated: ${lines.length} lines total, showing first ${MAX_CONTEXT_LINES})`
  );
};

export const createUpdateFileTool = ({
  internalKey,
  projectId,
}: ToolContext) => {
  /**
   * 每个文件的连续冲突次数。
   *
   * 作用域 = 本次请求：工具工厂每次对话创建一次实例，
   * 所以这个 Map 的生命周期正好是一次流式请求。
   * 不能提到模块级别 —— 否则下一次对话会继承上次的计数，
   * 导致模型还没尝试就被要求"让路"。
   */
  const conflictCounts = new Map<string, number>();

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

      const attempt = conflictCounts.get(fileId) ?? 0;

      // 连续冲突已达上限：不再尝试，明确交回用户
      if (attempt >= MAX_CONFLICT_RETRIES) {
        return [
          `GIVE_UP: "${fileId}" has changed underneath you ${attempt} times in a row,`,
          `which means someone is actively editing it right now.`,
          `Your edit was NOT applied. Do not call updateFile for this file again.`,
          `Tell the user that the file is being modified elsewhere and ask them to merge the change manually.`,
        ].join(" ");
      }

      // 每次都重新读：重试时必须拿到最新 version，否则还会冲突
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

      const validation = await validateFileUpdate({
        internalKey,
        fileName: file.name,
        parentId: file.parentId || undefined,
      });
      if (!validation.valid) {
        return `Error: ${validation.error}`;
      }

      // 写入前语法校验：错的代码不让落库
      const syntaxValidation = validateFileContent(file.name, content);
      if (!syntaxValidation.valid) {
        const errorMessage = formatValidationResult(file.name, syntaxValidation);
        return `Validation failed for "${file.name}":\n\n${errorMessage}\n\nPlease fix the errors above and retry with corrected code.`;
      }

      try {
        const result = await convex.mutation(api.pending_changes.upsert, {
          internalKey,
          projectId,
          fileId: fileId as Id<"files">,
          baseVersion: file.version ?? 1,
          beforeContent: file.content ?? "",
          afterContent: content,
        });

        // ── 冲突：把最新内容 + 最新版本号交给模型，让它基于新内容重写 ──
        if (!result.ok) {
          conflictCounts.set(fileId, attempt + 1);

          const latest = await convex.query(api.system.getFileById, {
            internalKey,
            fileId: fileId as Id<"files">,
          });

          if (!latest) {
            return `Error: File "${file.name}" was deleted while you were editing it. Nothing was written.`;
          }

          return [
            `CONFLICT: "${file.name}" changed while you were editing. Your edit was NOT applied.`,
            ``,
            `Latest version: ${latest.version ?? 1}`,
            `Latest content:`,
            "```",
            truncateForContext(latest.content ?? ""),
            "```",
            ``,
            `Do this now: re-apply your intended change ON TOP OF the latest content above`,
            `(do not submit the old version again), then call updateFile for fileId="${fileId}".`,
          ].join("\n");
        }

        // ── 成功：清空该文件的冲突计数，并明确告诉模型「还没落库」 ──
        conflictCounts.delete(fileId);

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