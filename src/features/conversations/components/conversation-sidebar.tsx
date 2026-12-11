"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowDownIcon,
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
  StickToBottom,
  useStickToBottomContext,
  type StickToBottomContext,
} from "use-stick-to-bottom";

import { Button } from "@/components/ui/button";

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

const ScrollToBottomButton = () => {
  const { isAtBottom, scrollToBottom } = useStickToBottomContext();

  if (isAtBottom) return null;

  return (
    <button
      type="button"
      onClick={() => void scrollToBottom()}
      className="absolute bottom-3 left-1/2 z-10 -translate-x-1/2 rounded-full border border-border bg-background p-1.5 shadow-md transition-colors hover:bg-accent"
      title="回到底部"
    >
      <ArrowDownIcon className="size-4" />
    </button>
  );
};

interface ConversationSidebarProps {
  projectId: Id<"projects">;
}

export const ConversationSidebar = ({ projectId }: ConversationSidebarProps) => {
  const [input, setInput] = useState("");
  const [selectedConversationId, setSelectedConversationId] =
    useState<Id<"conversations"> | null>(null);
  const [pastConversationsOpen, setPastConversationsOpen] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [mode, setMode] = useState<"chat" | "edit">("edit");
  const stickToBottomRef = useRef<StickToBottomContext>(null);
  /** 本地先渲染的用户消息：发出即显示，等 Convex 回包后隐藏 */
  const [pendingMessage, setPendingMessage] = useState<{
    content: string;
    conversationId: Id<"conversations">;
    baseline: number;
  } | null>(null);

  const createConversation = useCreateConversation();
  const conversations = useConversations(projectId);

  const activeConversationId =
    selectedConversationId ?? conversations?.[0]?._id ?? null;

  const activeConversation = useConversation(activeConversationId);
  const conversationMessages = useMessages(activeConversationId);

  const stream = useChatStream();

  // 用户主动发消息时强制贴底：use-stick-to-bottom 默认不会在用户上翻后
  // 抢回滚动位置，但“发送”是明确的意图，必须让新消息可见。
  useEffect(() => {
    if (!pendingMessage) return;

    const frame = requestAnimationFrame(() => {
      void stickToBottomRef.current?.scrollToBottom("smooth");
    });

    return () => cancelAnimationFrame(frame);
  }, [pendingMessage]);

  // 切换会话时直接落到底部
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      void stickToBottomRef.current?.scrollToBottom("instant");
    });

    return () => cancelAnimationFrame(frame);
  }, [activeConversationId]);

  const isProcessing =
    stream.isStreaming ||
    !!conversationMessages?.some((message) => message.status === "processing");

  const activeTool =
    [...stream.tools].reverse().find((tool) => tool.status === "start") ?? null;

  const claimsChange =
    /(已(创建|新增|修改|删除|重命名|完成)|created|updated|deleted|renamed|ready to use)/i.test(
      stream.text
    );

  const handleCreateConversation = useCallback(async () => {
    stream.stop();
    stream.reset();
    setPendingMessage(null);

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
      setPendingMessage(null);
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
    const wasNewConversation = !conversationId;

    if (!conversationId) {
      conversationId = await handleCreateConversation();
      if (!conversationId) return;
    }

    // 乐观插入：用户消息立刻出现，assistant 的 Thinking 排在它后面
    setPendingMessage({
      content: message,
      conversationId,
      baseline: wasNewConversation ? 0 : conversationMessages?.length ?? 0,
    });

    setInput("");
    await stream.send({ conversationId, projectId, message, mode });
  }, [
    input,
    activeConversationId,
    handleCreateConversation,
    projectId,
    stream,
    conversationMessages,
    mode,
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
      setPendingMessage({
        content: data.prompt,
        conversationId: data.conversationId,
        baseline: 0,
      });
      void stream.send({
        conversationId: data.conversationId,
        projectId,
        message: data.prompt,
        mode: "edit",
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
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() => setPastConversationsOpen(true)}
              title="历史对话"
            >
              <HistoryIcon className="size-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() => void handleCreateConversation()}
              title="新建对话"
            >
              <PlusIcon className="size-3.5" />
            </Button>
          </div>
        </div>

        <StickToBottom
          className="relative min-h-0 flex-1"
          contextRef={stickToBottomRef}
          resize="smooth"
          initial="smooth"
        >
          <StickToBottom.Content scrollClassName="h-full overflow-y-auto p-3">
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

            {pendingMessage &&
              activeConversationId === pendingMessage.conversationId &&
              (conversationMessages?.length ?? 0) <= pendingMessage.baseline && (
                <ChatMessage
                  role="user"
                  content={pendingMessage.content}
                />
              )}

            {stream.isStreaming && (
              <ChatMessage
                role="assistant"
                content={stream.text}
                streaming
                thinkingLabel={
                  activeTool
                    ? `正在${getToolLabel(activeTool.name)}…`
                    : undefined
                }
              />
            )}

            {stream.tools.length > 0 && stream.isStreaming && (
              <div className="ml-8 flex flex-col gap-1 border-l border-border pl-2">
                {stream.tools.map((tool) => (
                  <div
                    key={tool.id}
                    className="flex items-center gap-1.5 text-xs text-muted-foreground"
                  >
                    {tool.status === "start" ? (
                      <Loader2Icon className="size-3 animate-spin" />
                    ) : tool.status === "done" ? (
                      <CheckIcon className="size-3 text-emerald-500" />
                    ) : (
                      <XIcon className="size-3 text-destructive" />
                    )}
                    <span>{getToolLabel(tool.name)}</span>
                  </div>
                ))}
              </div>
            )}

            {!stream.isStreaming && stream.truncated && !stream.error && (
              <div className="ml-8 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
                {stream.finishReason === "length"
                  ? "本轮输出达到长度上限，内容可能被截断，任务可能未完成。"
                  : "已达到本轮执行步数上限，任务可能未完成。可发送“继续”接着做。"}
                {" "}已生成的提案仍可在上方审阅。
              </div>
            )}

            {!stream.isStreaming &&
              !stream.truncated &&
              stream.lastMode === "edit" &&
              stream.didWrite === false &&
              !stream.error && (
                <div className="ml-8 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
                  {claimsChange
                    ? "AI 声称已修改，但本次没有调用写工具，文件未变更。"
                    : "本次没有调用写工具，未修改任何文件。"}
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

            </div>
          </StickToBottom.Content>

          <ScrollToBottomButton />
        </StickToBottom>

        <div className="border-t p-3">
          <div className="mb-1.5 flex items-center gap-1">
            <Button
              type="button"
              size="sm"
              variant={mode === "edit" ? "primary" : "subtle"}
              className="h-6 px-2 text-[11px]"
              onClick={() => setMode("edit")}
              disabled={stream.isStreaming}
            >
              编辑
            </Button>
            <Button
              type="button"
              size="sm"
              variant={mode === "chat" ? "primary" : "subtle"}
              className="h-6 px-2 text-[11px]"
              onClick={() => setMode("chat")}
              disabled={stream.isStreaming}
            >
              问答
            </Button>
            <span className="ml-1 text-[10px] text-muted-foreground">
              {mode === "edit"
                ? "调用工具修改项目，改动需审阅"
                : "可读文件，不修改项目"}
            </span>
          </div>

          <div className="flex items-end gap-2 rounded-lg border bg-background p-2 transition-shadow focus-within:ring-1 focus-within:ring-ring">
            <textarea
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  void handleSubmit();
                }
              }}
              placeholder={
                mode === "edit" ? "描述你想改的代码…" : "问点关于项目的问题…"
              }
              rows={2}
              disabled={stream.isStreaming}
              className="max-h-40 min-h-12 flex-1 resize-none bg-transparent px-1 py-1 text-sm outline-none disabled:opacity-60"
            />

            {isProcessing ? (
              <Button
                type="button"
                variant="toolbar"
                size="icon-sm"
                onClick={() => void handleStop()}
                disabled={isCancelling}
                title="停止生成"
              >
                {isCancelling ? (
                  <Loader2Icon className="size-3.5 animate-spin" />
                ) : (
                  <SquareIcon className="size-3.5" />
                )}
              </Button>
            ) : (
              <Button
                type="button"
                variant="primary"
                size="icon-sm"
                onClick={() => void handleSubmit()}
                disabled={!input.trim()}
                title="发送"
              >
                <ArrowUpIcon className="size-4" />
              </Button>
            )}
          </div>

          <p className="mt-1.5 px-1 text-[10px] text-muted-foreground">
            {isProcessing
              ? "生成中，可随时停止"
              : mode === "edit"
                ? "编辑模式 · Enter 发送"
                : "问答模式 · Enter 发送"}
          </p>
        </div>
      </div>
    </>
  );
};