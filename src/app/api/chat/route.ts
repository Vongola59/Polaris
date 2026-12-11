import { z } from "zod";
import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { generateText, stepCountIs, streamText, type ModelMessage } from "ai";

import {
  CHAT_SYSTEM_PROMPT,
  CODING_AGENT_SYSTEM_PROMPT,
  TITLE_GENERATOR_SYSTEM_PROMPT,
} from "@/features/conversations/prompt";
import { DEFAULT_CONVERSATION_TITLE } from "@/features/conversations/constants";
import {
  createProjectTools,
  createReadOnlyTools,
} from "@/features/conversations/tools";
import { activeStreams } from "@/features/conversations/server/active-streams";
import { getBailianModel } from "@/lib/ai";
import { convex } from "@/lib/convex-client";

import { api } from "../../../../convex/_generated/api";
import { Id } from "../../../../convex/_generated/dataModel";

// 流式响应在 Vercel 上需要更长的函数时限
export const maxDuration = 120;

const requestSchema = z.object({
  conversationId: z.string(),
  projectId: z.string(),
  message: z.string().min(1),
  // 显式模式：问答不挂工具，编辑强制工具。默认编辑，兼容旧客户端。
  mode: z.enum(["chat", "edit"]).default("edit"),
});

// createFolder 只是准备动作，不算“写完了”；要等到真正写内容才放开 auto
const WRITE_TOOL_NAMES = new Set([
  "createFiles",
  "updateFile",
  "deleteFiles",
  "renameFile",
]);

const TOOL_PROGRESS_LABELS: Record<string, string> = {
  listFiles: "查看文件结构",
  readFiles: "读取文件",
  createFiles: "创建文件",
  createFolder: "创建文件夹",
  updateFile: "修改文件",
  renameFile: "重命名文件",
  deleteFiles: "删除文件",
};

const isWriteSuccess = (toolName: string, output: unknown): boolean => {
  const text = String(output ?? "");

  if (!text || text.startsWith("Error")) return false;

  switch (toolName) {
    case "createFiles":
      return /Proposed [1-9]\d* file/.test(text);
    case "updateFile":
      return text.startsWith("Proposal created") || text.startsWith("Proposal for");
    case "deleteFiles":
      return text.startsWith("Deletion proposals created") || text.startsWith("Draft items were removed");
    case "renameFile":
      return text.startsWith("Rename proposed") || text.startsWith("Draft renamed");
    default:
      return false;
  }
};

type StreamEvent =
  | { type: "text"; delta: string }
  | { type: "tool"; name: string; status: "start" | "done" | "error" }
  | {
      type: "done";
      messageId: string;
      wrote: boolean;
      // 本轮是否被硬边界截断：20 步上限或单步输出长度上限
      truncated: boolean;
      finishReason: string | null;
      stepCount: number;
    }
  | { type: "error"; message: string };

export async function POST(request: Request) {
  const { userId } = await auth();

  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const internalKey = process.env.POLARIS_CONVEX_INTERNAL_KEY;

  if (!internalKey) {
    return NextResponse.json(
      { error: "Internal key not configured" },
      { status: 500 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0].message },
      { status: 400 }
    );
  }

  const { conversationId, projectId, message, mode } = parsed.data;

  // 模型未配置时尽早失败，避免留下一条永远 processing 的占位消息
  let model;
  try {
    model = getBailianModel();
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Model not configured" },
      { status: 500 }
    );
  }
  try {
    const conversation = await convex.query(api.system.getConversationById, {
      internalKey,
      conversationId: conversationId as Id<"conversations">,
    });

    if (!conversation || conversation.projectId !== projectId) {
      return NextResponse.json(
        { error: "Conversation not found" },
        { status: 404 }
      );
    }

    // 内部 key 会绕过 Convex 的 auth，这里必须自己校验项目归属
    const project = await convex.query(api.system.getProjectById, {
      internalKey,
      projectId: projectId as Id<"projects">,
    });

    if (!project || project.ownerId !== userId) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    // 同一会话里上一次没跑完的任务：先 abort 同进程的旧 stream，
    // 再改库状态。只改状态的话，旧模型仍会继续调工具、继续写文件。
    const previousProcessing = await convex.query(
      api.system.getProcessingMessages,
      { internalKey, projectId: projectId as Id<"projects"> }
    );

    for (const message of previousProcessing) {
      if (message.conversationId === conversationId) {
        activeStreams.get(message._id)?.abort();
      }
    }

    await convex.mutation(api.system.cancelProcessingMessages, {
      internalKey,
      projectId: projectId as Id<"projects">,
      conversationId: conversationId as Id<"conversations">,
    });

    await convex.mutation(api.system.createMessage, {
      internalKey,
      conversationId: conversationId as Id<"conversations">,
      projectId: projectId as Id<"projects">,
      role: "user",
      content: message,
    });

    const assistantMessageId = await convex.mutation(
      api.system.createMessage,
      {
        internalKey,
        conversationId: conversationId as Id<"conversations">,
        projectId: projectId as Id<"projects">,
        role: "assistant",
        content: "",
        status: "processing",
      }
    );

    const history = await convex.query(api.system.getRecentMessages, {
      internalKey,
      conversationId: conversationId as Id<"conversations">,
      limit: 20,
    });

    const messages: ModelMessage[] = history
      .filter(
        (item) =>
          item._id !== assistantMessageId && item.content.trim().length > 0
      )
      .map((item) => ({
        role: item.role,
        content: item.content,
      }));

    // 首条消息后异步生成标题，不阻塞主链路；失败也不影响对话
    if (conversation.title === DEFAULT_CONVERSATION_TITLE) {
      void (async () => {
        try {
          const { text } = await generateText({
            model,
            system: TITLE_GENERATOR_SYSTEM_PROMPT,
            prompt: message,
            maxOutputTokens: 24,
          });

          const title = text
            .trim()
            .replace(/^["'“”]+|["'“”]+$/g, "")
            .slice(0, 60);

          if (title) {
            await convex.mutation(api.system.updateConversationTitle, {
              internalKey,
              conversationId: conversationId as Id<"conversations">,
              title,
            });
          }
        } catch {
          // 标题只是锦上添花，失败静默
        }
      })();
    }

    const toolContext = {
      internalKey,
      projectId: projectId as Id<"projects">,
      batchId: assistantMessageId,
    };

    const tools =
      mode === "edit"
        ? createProjectTools(toolContext)
        : createReadOnlyTools(toolContext);

    // 客户端断开、跑满 120s、或用户点「停止」都会中止。
    // maxDuration 只在 Vercel 生效，自托管时靠 timeout + 取消接口兜底。
    const streamController = new AbortController();
    activeStreams.set(assistantMessageId, streamController);

    const abortSignal = AbortSignal.any([
      request.signal,
      AbortSignal.timeout(120_000),
      streamController.signal,
    ]);

    const result = streamText({
      model,
      system: mode === "edit" ? CODING_AGENT_SYSTEM_PROMPT : CHAT_SYSTEM_PROMPT,
      messages,
      tools,
      stopWhen: stepCountIs(20),
      maxOutputTokens: 4096,
      temperature: 0.2,
      // qwen-plus 在 auto 模式下经常“叙述”工具调用而不真正调用。
      // 在出现第一个写工具之前强制 required；之后恢复 auto 让它总结。
      prepareStep:
        mode === "edit"
          ? ({ stepNumber, steps }) => {
              const hasWrite = steps.some((step) =>
                step.toolResults.some(
                  (result) =>
                    WRITE_TOOL_NAMES.has(result.toolName) &&
                    isWriteSuccess(result.toolName, result.output)
                )
              );

              if (hasWrite || stepNumber >= 6) {
                return {};
              }

              return { toolChoice: "required" as const };
            }
          : ({ stepNumber, steps }) => {
              // 只读模式：强制先看文件结构，再允许读一个文件；
              // 之后恢复 auto，让模型自己决定是否继续读。
              const hasRead = steps.some((step) =>
                step.toolResults.some(
                  (result) =>
                    result.toolName === "readFiles" &&
                    !String(result.output ?? "").startsWith("Error")
                )
              );

              if (hasRead || stepNumber >= 2) {
                return {};
              }

              return { toolChoice: "required" as const };
            },
      abortSignal,
    });

    const encoder = new TextEncoder();

    // 流式内容按 700ms 节流写库：既让刷新/切页后能看到进度，
    // 又不会每个 token 都打一次 Convex mutation。
    let persistQueue: Promise<unknown> = Promise.resolve();
    const persist = (
      content: string,
      status: "processing" | "completed" | "cancelled"
    ) => {
      persistQueue = persistQueue
        .then(() =>
          convex.mutation(api.system.updateMessageContent, {
            internalKey,
            messageId: assistantMessageId,
            content,
            status,
          })
        )
        .catch(() => undefined);
      return persistQueue;
    };

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        let text = "";
        let toolResultCount = 0;
        let didWrite = false;
        let lastPersistedAt = 0;
        let finished = false;
        let stepCount = 0;
        let finishReason: string | null = null;

        const send = (event: StreamEvent) => {
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify(event)}\n\n`)
          );
        };

        try {
          for await (const part of result.fullStream) {
            switch (part.type) {
              case "text-delta": {
                text += part.text;
                send({ type: "text", delta: part.text });

                if (Date.now() - lastPersistedAt > 700) {
                  lastPersistedAt = Date.now();
                  await persist(text, "processing");
                }
                break;
              }
              case "tool-call": {
                send({
                  type: "tool",
                  name: part.toolName,
                  status: "start",
                });

                // 模型只调工具、还没写正文时，把进度落库：
                // 页面刷新后至少能看到“正在创建文件”，而不是永久 Thinking
                if (!text.trim()) {
                  await persist(
                    `_正在${TOOL_PROGRESS_LABELS[part.toolName] ?? "处理"}…_`,
                    "processing"
                  );
                }
                break;
              }
              case "tool-result": {
                toolResultCount += 1;

                if (
                  WRITE_TOOL_NAMES.has(part.toolName) &&
                  isWriteSuccess(part.toolName, part.output)
                ) {
                  didWrite = true;
                }

                send({
                  type: "tool",
                  name: part.toolName,
                  status: "done",
                });

                if (!text.trim()) {
                  await persist(
                    `_已完成${TOOL_PROGRESS_LABELS[part.toolName] ?? "工具调用"}，继续处理…_`,
                    "processing"
                  );
                }
                break;
              }
              case "tool-error": {
                send({
                  type: "tool",
                  name: part.toolName,
                  status: "error",
                });
                break;
              }
              case "finish-step": {
                stepCount += 1;
                break;
              }
              case "finish": {
                finishReason = part.finishReason ?? null;
                break;
              }
              case "error": {
                send({
                  type: "error",
                  message:
                    part.error instanceof Error
                      ? part.error.message
                      : "模型调用失败",
                });
                break;
              }
              default:
                break;
            }
          }

          // 硬边界：20 步上限，或单步输出了 maxOutputTokens。
          const truncated = stepCount >= 20 || finishReason === "length";

          // 模型只调工具、没写总结时，补一句可见的收尾，避免出现空气泡。
          // 被截断时不再说“已完成”，避免把半截任务说成成功。
          const finalText =
            text.trim() ||
            (truncated
              ? "已达到本轮执行上限，任务可能未完成。"
              : toolResultCount > 0
                ? `已完成 ${toolResultCount} 个文件操作。`
                : "模型没有返回内容，请重试。");

          if (!text.trim()) {
            send({ type: "text", delta: finalText });
          }

          await persist(
            finalText,
            abortSignal.aborted ? "cancelled" : "completed"
          );
          finished = true;
          send({
            type: "done",
            messageId: assistantMessageId,
            wrote: didWrite,
            truncated,
            finishReason,
            stepCount,
          });
        } catch (error) {
          const aborted = abortSignal.aborted;
          const fallback = aborted
            ? text
            : text || "生成失败，请稍后重试。";

          await persist(fallback, aborted ? "cancelled" : "completed");

          if (!aborted && !finished) {
            send({
              type: "error",
              message:
                error instanceof Error ? error.message : "生成失败，请稍后重试。",
            });
            send({
              type: "done",
              messageId: assistantMessageId,
              wrote: didWrite,
              truncated: false,
              finishReason: "error",
              stepCount,
            });
          }
        } finally {
          activeStreams.delete(assistantMessageId);
          controller.close();
        }
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      },
    });
  } catch (error) {
    console.error("API/chat error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}