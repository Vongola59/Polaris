import { memo } from "react";
import { BotIcon, UserIcon } from "lucide-react";

import { Markdown } from "./markdown";

interface ChatMessageProps {
  role: "user" | "assistant";
  content: string;
  streaming?: boolean;
  thinkingLabel?: string;
}

export const ChatMessage = memo(({
  role,
  content,
  streaming = false,
  thinkingLabel,
}: ChatMessageProps) => {
  const isUser = role === "user";

  return (
    <div className={`flex gap-2 ${isUser ? "justify-end" : "justify-start"}`}>
      {!isUser && (
        <div className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md border bg-background">
          <BotIcon className="size-3.5" />
        </div>
      )}

      <div
        className={`min-w-0 max-w-[85%] rounded-lg px-3 py-2 text-sm ${
          isUser
            ? "bg-primary text-primary-foreground"
            : "border border-border bg-sidebar"
        }`}
      >
        {content ? (
          isUser ? (
            // 用户输入按纯文本显示：避免把用户写的 * 或 # 当成 Markdown
            <p className="whitespace-pre-wrap break-words">{content}</p>
          ) : (
            <Markdown content={content} />
          )
        ) : (
          <span className="text-muted-foreground">
            {streaming ? (thinkingLabel ?? "Thinking...") : "（无内容）"}
          </span>
        )}

        {streaming && content && (
          <span className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse bg-foreground align-middle" />
        )}
      </div>

      {isUser && (
        <div className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md border bg-background">
          <UserIcon className="size-3.5" />
        </div>
      )}
    </div>
  );
});

ChatMessage.displayName = "ChatMessage";