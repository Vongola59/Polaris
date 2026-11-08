import { z } from "zod";
import { createTool } from "@inngest/agent-kit";

import { convex } from "@/lib/convex-client";

import { api } from "../../../../../convex/_generated/api";
import { Id } from "../../../../../convex/_generated/dataModel";
import { validateFilePath } from "./path-whitelist";
import { validateFileContent, formatValidationResult } from "./validate-code";

interface UpdateFileToolOptions {
  internalKey: string;
}

const paramsSchema = z.object({
  fileId: z.string().min(1, "File ID is required"),
  content: z.string(),
});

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

interface UpdateFileResult {
  ok: boolean;
  conflict: boolean;
  currentVersion: number;
}

export const createUpdateFileTool = ({
  internalKey,
}: UpdateFileToolOptions) => {
  /**
   * 每个文件的连续冲突次数。
   *
   * 作用域 = 本次 Agent 运行：工具工厂每次对话创建一次实例，
   * 所以这个 Map 的生命周期正好是一次 process-message。
   * 不能提到模块级别 —— 否则下一次对话会继承上次的计数，
   * 导致模型还没尝试就被要求"让路"。
   */
  const conflictCounts = new Map<string, number>();

  /**
   * 单调递增的调用序号，专门用来生成 Inngest step id。
   *
   * 这里踩过一个坑：最初用"冲突次数"当 step id 后缀，
   * 结果一次成功把计数清零后，下一次冲突又回到 `update-file-0`——
   * 而 Inngest 按 step id 记忆执行结果，会直接返回上一次的缓存，
   * 导致工具看起来执行了、实际什么都没写。
   *
   * 所以 step id 必须在本轮运行内单调递增、永不重复。
   */
  let stepSeq = 0;

  return createTool({
    name: "updateFile",
    description: "Update the content of an existing file",
    parameters: z.object({
      fileId: z.string().describe("The ID of the file to update"),
      content: z.string().describe("The new content for the file"),
    }),
    handler: async (params, { step: toolStep }) => {
      const parsed = paramsSchema.safeParse(params);
      if (!parsed.success) {
        return `Error: ${parsed.error.issues[0].message}`;
      }

      const { fileId, content } = parsed.data;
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

      const validation = await validateFilePath(
        internalKey,
        file.name,
        file.parentId || undefined
      );
      if (!validation.valid) {
        return `Error: ${validation.error}`;
      }

      // 写入前语法校验：错的代码不让落库
      const syntaxValidation = validateFileContent(file.name, content);
      if (!syntaxValidation.valid) {
        const errorMessage = formatValidationResult(file.name, syntaxValidation);
        return `Validation failed for "${file.name}":\n\n${errorMessage}\n\nPlease fix the errors above and retry with corrected code.`;
      }

      if (syntaxValidation.warnings && syntaxValidation.warnings.length > 0) {
        console.warn(`Code validation warnings for ${file.name}:`, syntaxValidation.warnings);
      }

      try {
        // step id 必须在本轮运行内唯一（用递增序号，不用冲突次数）。
        // 否则一旦出现「冲突 → 成功 → 再冲突」，id 会回到 update-file-0，
        // Inngest 直接返回上次的缓存结果，工具静默失效。
        return await toolStep?.run(`update-file-${stepSeq++}`, async () => {
          const result = (await convex.mutation(api.system.updateFile, {
            internalKey,
            fileId: fileId as Id<"files">,
            content,
            version: file.version,
          })) as UpdateFileResult | null;

          // ── 冲突：把最新内容 + 最新版本号交给模型，让它基于新内容重写 ──
          if (result && result.ok === false) {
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
              `Latest version: ${latest.version}`,
              `Latest content:`,
              "```",
              truncateForContext(latest.content ?? ""),
              "```",
              ``,
              `Do this now: re-apply your intended change ON TOP OF the latest content above`,
              `(do not submit the old version again), then call updateFile for fileId="${fileId}".`,
            ].join("\n");
          }

          // ── 成功：清空该文件的冲突计数 ──
          conflictCounts.delete(fileId);
          return `File "${file.name}" updated successfully`;
        });
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : "Unknown error";
        return `Error updating file: ${errorMessage}`;
      }
    },
  });
};