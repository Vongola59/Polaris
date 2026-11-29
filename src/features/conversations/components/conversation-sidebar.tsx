"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowUpIcon,
  CheckIcon,
  HistoryIcon,
  Loader2Icon,
  PlusIcon,
  SquareIcon,
  XIcon,
} from "lucide-react";
import { toast } from "sonner";

import {
  useConversation,
  useConversations,
  useCreateConversation,
  useMessages,
} from "../hooks/use-conversations";
import { useChatStream } from "../hooks/use-chat-stream";
import { ChatMessage } from "./chat-message";

import { Id } from "../../../../convex/_generated/dataModel";
import {
  DEFAULT_CONVERSATION_TITLE,
  INITIAL_PROMPT_STORAGE_KEY,
} from "../constants";
import { PastConversationsDialog } from "./past-conversations-dialog";

const TOOL_LABELS: Record<string, string> = {
  listFiles: "查看文件结构",
  readFiles: "读取文件",
  createFiles: "创建文件",
  createFolder: "创建文件夹",
  updateFile: "修改文件",
  renameFile: "重命名文件",
  deleteFiles: "删除文件",
};

const getToolLabel = (name: string) => TOOL_LABELS[name] ?? name;

interface ConversationSidebarProps {
  projectId: Id<"projects">;
}

export const ConversationSidebar = ({ projectId }: ConversationSidebarProps) => {
  const [input, setInput] = useState("");
  const [selectedConversationId, setSelectedConversationId] =
    useState<Id<"conversations"> | null>(null);
  const [pastConversationsOpen, setPastConversationsOpen] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);

  const bottomRef = useRef<HTMLDivElement>(null);

  const createConversation = useCreateConversation();
  const conversations = useConversations(projectId);

  const activeConversationId =
    selectedConversationId ?? conversations?.[0]?._id ?? null;

  const activeConversation = useConversation(activeConversationId);
  const conversationMessages = useMessages(activeConversationId);

  const stream = useChatStream();

  const isProcessing =
    stream.isStreaming ||
    !!conversationMessages?.some((message) => message.status === "processing");

  // 新消息 / 流式 token 到达时贴底
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [stream.text, conversationMessages?.length, activeConversationId]);

  const handleCreateConversation = useCallback(async () => {
    stream.stop();
    stream.reset();

    try {
      const conversationId = await createConversation({
        projectId,
        title: DEFAULT_CONVERSATION_TITLE,
      });
      setSelectedConversationId(conversationId);
      return conversationId;
    } catch {
      toast.error("无法新建对话");
      return null;
    }
  }, [createConversation, projectId, stream]);

  const handleSelectConversation = useCallback(
    (conversationId: Id<"conversations">) => {
      stream.stop();
      stream.reset();
      setSelectedConversationId(conversationId);
    },
    [stream]
  );

  const handleStop = useCallback(async () => {
    if (isCancelling) return;

    setIsCancelling(true);

    // 先断本地流，再通知服务端：即使服务端进程已经不在了，
    // cancel 接口也能把 Convex 里卡住的 processing 标成 cancelled。
    stream.stop();

    try {
      const response = await fetch("/api/chat/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId,
          conversationId: activeConversationId ?? undefined,
        }),
      });

      if (!response.ok) {
        throw new Error("cancel failed");
      }

      toast.success("已停止生成");
    } catch {
      toast.error("停止失败，请重试");
    } finally {
      setIsCancelling(false);
    }
  }, [activeConversationId, isCancelling, projectId, stream]);

  const handleSubmit = useCallback(async () => {
    const message = input.trim();
    if (!message || stream.isStreaming) return;

    let conversationId = activeConversationId;

    if (!conversationId) {
      conversationId = await handleCreateConversation();
      if (!conversationId) return;
    }

    setInput("");
    await stream.send({ conversationId, projectId, message });
  }, [
    input,
    activeConversationId,
    handleCreateConversation,
    projectId,
    stream,
  ]);

  // 「用一句话新建项目」跳转过来后，自动发第一条消息
  useEffect(() => {
    const raw = sessionStorage.getItem(INITIAL_PROMPT_STORAGE_KEY);
    if (!raw) return;

    try {
      const data = JSON.parse(raw) as {
        projectId: string;
        conversationId: Id<"conversations">;
        prompt: string;
      };

      if (data.projectId !== projectId) return;

      sessionStorage.removeItem(INITIAL_PROMPT_STORAGE_KEY);
      // 从 sessionStorage 同步一次外部状态，属于 mount 时的一次性同步
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSelectedConversationId(data.conversationId);
      void stream.send({
        conversationId: data.conversationId,
        projectId,
        message: data.prompt,
      });
    } catch {
      sessionStorage.removeItem(INITIAL_PROMPT_STORAGE_KEY);
    }
    // 只在挂载 / 项目切换时尝试一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  return (
    <>
      <PastConversationsDialog
        projectId={projectId}
        open={pastConversationsOpen}
        onOpenChange={setPastConversationsOpen}
        onSelect={handleSelectConversation}
      />

      <div className="flex h-full flex-col bg-sidebar">
        <div className="flex h-8.75 items-center justify-between border-b">
          <div className="truncate pl-3 text-sm">
            {activeConversation?.title ?? "New conversation"}
          </div>
          <div className="flex items-center gap-1 px-1">
            <button
              className="flex size-8 items-center justify-center"
              onClick={() => setPastConversationsOpen(true)}
              title="历史对话"
            >
              <HistoryIcon className="size-3.5" />
            </button>
            <button
              className="flex size-8 items-center justify-center"
              onClick={() => void handleCreateConversation()}
              title="新建对话"
            >
              <PlusIcon className="size-3.5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-3">
          <div className="flex flex-col gap-3">
            {conversationMessages
              ?.filter(
                (message) =>
                  !(message.status === "processing" && stream.isStreaming)
              )
              .map((message) => {
                if (message.status === "cancelled") {
                  return (
                    <div key={message._id} className="space-y-1">
                      {message.content ? (
                        <ChatMessage
                          role={message.role}
                          content={message.content}
                        />
                      ) : (
                        <div className="text-sm italic text-muted-foreground">
                          请求已取消
                        </div>
                      )}
                      <div className="pl-8 text-[11px] text-muted-foreground">
                        已停止
                      </div>
                    </div>
                  );
                }

                return (
                  <ChatMessage
                    key={message._id}
                    role={message.role}
                    content={message.content}
                    streaming={message.status === "processing"}
                  />
                );
              })}

            {stream.isStreaming && (
              <ChatMessage
                role="assistant"
                content={stream.text}
                streaming
              />
            )}

            {stream.tool && stream.isStreaming && (
              <div className="flex items-center gap-1.5 pl-8 text-xs text-muted-foreground">
                {stream.tool.status === "start" ? (
                  <Loader2Icon className="size-3 animate-spin" />
                ) : stream.tool.status === "done" ? (
                  <CheckIcon className="size-3 text-emerald-500" />
                ) : (
                  <XIcon className="size-3 text-destructive" />
                )}
                <span>{getToolLabel(stream.tool.name)}</span>
              </div>
            )}

            {stream.error && (
              <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                {stream.error}
              </div>
            )}

            {!conversationMessages?.length && !stream.isStreaming && (
              <p className="px-1 pt-6 text-center text-xs text-muted-foreground">
                描述你想改的代码，AI 会读取文件并给出修改。
              </p>
            )}

            <div ref={bottomRef} />
          </div>
        </div>

        <div className="border-t p-3">
          <div className="flex items-end gap-2 rounded-lg border bg-background p-2">
            <textarea
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  void handleSubmit();
                }
              }}
              placeholder="Ask Polaris anything..."
              rows={2}
              disabled={stream.isStreaming}
              className="max-h-40 min-h-12 flex-1 resize-none bg-transparent px-1 py-1 text-sm outline-none disabled:opacity-60"
            />

            {isProcessing ? (
              <button
                onClick={() => void handleStop()}
                disabled={isCancelling}
                className="flex size-8 shrink-0 items-center justify-center rounded-md border bg-background hover:bg-accent disabled:opacity-50"
                title="停止生成"
              >
                {isCancelling ? (
                  <Loader2Icon className="size-3.5 animate-spin" />
                ) : (
                  <SquareIcon className="size-3.5" />
                )}
              </button>
            ) : (
              <button
                onClick={() => void handleSubmit()}
                disabled={!input.trim()}
                className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground disabled:opacity-40"
                title="发送"
              >
                <ArrowUpIcon className="size-4" />
              </button>
            )}
          </div>

          <p className="mt-1.5 px-1 text-[10px] text-muted-foreground">
            {isProcessing ? "生成中，可随时停止" : "Enter 发送 · Shift+Enter 换行"}
          </p>
        </div>
      </div>
    </>
  );
};