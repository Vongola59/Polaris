"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type ToolStatus = {
  id: string;
  name: string;
  status: "start" | "done" | "error";
};

type StreamEvent =
  | { type: "text"; delta: string }
  | { type: "tool"; name: string; status: ToolStatus["status"] }
  | {
      type: "done";
      messageId: string;
      wrote: boolean;
      truncated?: boolean;
      finishReason?: string | null;
      stepCount?: number;
    }
  | { type: "error"; message: string };

export type ChatMode = "chat" | "edit";

interface SendOptions {
  conversationId: string;
  projectId: string;
  message: string;
  mode: ChatMode;
}

/**
 * 一个最小的流式对话 Hook。
 *
 * 只依赖浏览器原生能力：fetch + ReadableStream + TextDecoder + AbortController。
 * 不引入 @ai-sdk/react，是为了让「流怎么进来、怎么中止、怎么清理」都可见，
 * 面试时能逐行讲清楚。
 */
export const useChatStream = (options?: { onDone?: () => void }) => {
  const [text, setText] = useState("");
  const [tools, setTools] = useState<ToolStatus[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** 本次请求的模式；用于判断“编辑模式却没写入” */
  const [lastMode, setLastMode] = useState<ChatMode | null>(null);
  /** 以服务端工具结果为准：是否真的产生了写入/提案 */
  const [didWrite, setDidWrite] = useState<boolean | null>(null);
  /** 本轮是否被硬边界截断：20 步上限或单步输出长度上限 */
  const [truncated, setTruncated] = useState(false);
  const [finishReason, setFinishReason] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const toolSeqRef = useRef(0);
  const textRef = useRef("");
  const onDoneRef = useRef(options?.onDone);

  useEffect(() => {
    onDoneRef.current = options?.onDone;
  }, [options?.onDone]);

  const stop = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const reset = useCallback(() => {
    setText("");
    textRef.current = "";
    setTools([]);
    setError(null);
    setDidWrite(null);
    setLastMode(null);
    setTruncated(false);
    setFinishReason(null);
  }, []);

  const send = useCallback(async ({ conversationId, projectId, message, mode }: SendOptions) => {
    // 同一时间只允许一条流；新请求先中止旧的
    abortRef.current?.abort();

    const controller = new AbortController();
    abortRef.current = controller;

    setText("");
    textRef.current = "";
    setTools([]);
    toolSeqRef.current = 0;
    setError(null);
    setDidWrite(null);
    setLastMode(mode);
    setTruncated(false);
    setFinishReason(null);
    setIsStreaming(true);

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId, projectId, message, mode }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(data?.error ?? `请求失败（${response.status}）`);
      }

      if (!response.body) {
        throw new Error("当前浏览器不支持流式响应");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });

        // SSE 以空行分隔事件；最后一段可能不完整，留在 buffer 里等下一块
        let boundary = buffer.indexOf("\n\n");
        while (boundary !== -1) {
          const chunk = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);

          for (const line of chunk.split("\n")) {
            if (!line.startsWith("data:")) continue;

            const event = JSON.parse(line.slice(5).trim()) as StreamEvent;

            if (event.type === "text") {
              textRef.current += event.delta;
              setText(textRef.current);
            } else if (event.type === "tool") {
              if (event.status === "start") {
                toolSeqRef.current += 1;
                const id = `tool-${toolSeqRef.current}`;
                setTools((prev) => [
                  ...prev,
                  { id, name: event.name, status: "start" },
                ]);
              } else {
                setTools((prev) => {
                  let index = -1;

                  for (let i = prev.length - 1; i >= 0; i -= 1) {
                    if (
                      prev[i].name === event.name &&
                      prev[i].status === "start"
                    ) {
                      index = i;
                      break;
                    }
                  }

                  if (index === -1) return prev;

                  const next = [...prev];
                  next[index] = { ...next[index], status: event.status };
                  return next;
                });
              }
            } else if (event.type === "done") {
              setDidWrite(event.wrote);
              setTruncated(event.truncated ?? false);
              setFinishReason(event.finishReason ?? null);
            } else if (event.type === "error") {
              setError(event.message);
            }
          }

          boundary = buffer.indexOf("\n\n");
        }
      }
    } catch (caught) {
      // 主动中止不算错误
      if (!controller.signal.aborted) {
        setError(caught instanceof Error ? caught.message : "请求失败");
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setIsStreaming(false);
        onDoneRef.current?.();
      }
    }
  }, []);

  return {
    text,
    tools,
    tool: tools[tools.length - 1] ?? null,
    isStreaming,
    error,
    lastMode,
    didWrite,
    truncated,
    finishReason,
    send,
    stop,
    reset,
  };
};