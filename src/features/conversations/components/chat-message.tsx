import { memo } from "react";
import { BotIcon, UserIcon } from "lucide-react";

/**
 * 极简 Markdown：只处理 ``` 代码块，其余按纯文本保留换行。
 *
 * 不引 markdown 库是刻意的：聊天里 90% 的内容是代码/短句，
 * 一个 30 行的解析器足够，而且不会把 AI 输出里的 HTML 当标签渲染。
 */
const renderContent = (content: string) => {
  const segments = content.split(/```/);

  return segments.map((segment, index) => {
    // 奇数段是代码块内容
    if (index % 2 === 1) {
      const firstLineBreak = segment.indexOf("\n");
      const language =
        firstLineBreak === -1 ? "" : segment.slice(0, firstLineBreak).trim();
      const code =
        firstLineBreak === -1 ? segment : segment.slice(firstLineBreak + 1);

      return (
        <pre
          key={index}
          className="my-2 overflow-x-auto rounded-md border border-border bg-background p-3 text-xs"
        >
          {language && (
            <div className="mb-2 text-[10px] uppercase tracking-wide text-muted-foreground">
              {language}
            </div>
          )}
          <code className="whitespace-pre">{code}</code>
        </pre>
      );
    }

    if (!segment) return null;

    return (
      <p key={index} className="whitespace-pre-wrap break-words">
        {segment}
      </p>
    );
  });
};

interface ChatMessageProps {
  role: "user" | "assistant";
  content: string;
  streaming?: boolean;
}

export const ChatMessage = memo(({
  role,
  content,
  streaming = false,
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
        <div className="space-y-1">
          {content ? (
            renderContent(content)
          ) : (
            <span className="text-muted-foreground">
              {streaming ? "Thinking..." : "（无内容）"}
            </span>
          )}
          {streaming && (
            <span className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse bg-foreground align-middle" />
          )}
        </div>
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
