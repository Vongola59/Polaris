"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type ToolStatus = {
  name: string;
  status: "start" | "done" | "error";
};

type StreamEvent =
  | { type: "text"; delta: string }
  | { type: "tool"; name: string; status: ToolStatus["status"] }
  | { type: "done"; messageId: string }
  | { type: "error"; message: string };

interface SendOptions {
  conversationId: string;
  projectId: string;
  message: string;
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
  const [tool, setTool] = useState<ToolStatus | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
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
    setTool(null);
    setError(null);
  }, []);

  const send = useCallback(async ({ conversationId, projectId, message }: SendOptions) => {
    // 同一时间只允许一条流；新请求先中止旧的
    abortRef.current?.abort();

    const controller = new AbortController();
    abortRef.current = controller;

    setText("");
    textRef.current = "";
    setTool(null);
    setError(null);
    setIsStreaming(true);

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId, projectId, message }),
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
              setTool({ name: event.name, status: event.status });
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

  return { text, tool, isStreaming, error, send, stop, reset };
};