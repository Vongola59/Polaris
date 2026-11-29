"use client";

import { Children, isValidElement, memo, useDeferredValue } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

/**
 * 代码块：不引语法高亮库，保持包体小；语言标签 + 横向滚动就够聊天用。
 * 真正的代码阅读在 CodeMirror 里，聊天里的代码块只承担“看懂”的职责。
 */
const CodeBlock = ({ language, code }: { language?: string; code: string }) => (
  <div className="my-2 overflow-hidden rounded-md border bg-background">
    {language && (
      <div className="border-b px-3 py-1 text-[10px] uppercase tracking-wide text-muted-foreground">
        {language}
      </div>
    )}
    <pre className="overflow-x-auto p-3 text-xs leading-relaxed">
      <code className="whitespace-pre font-mono">{code}</code>
    </pre>
  </div>
);

/**
 * 自定义元素映射。
 *
 * 放在模块级而不是组件内：react-markdown 每次渲染都会读这个对象，
 * 写成内联对象会让所有节点类型每帧都变一次，白白增加 diff 成本。
 */
const MARKDOWN_COMPONENTS: Components = {
  // 代码块在 <pre> 这一层处理：从子 <code> 元素上取语言和原文。
  // 这样即使围栏代码块没写语言（没有 language-* class），也能正确识别为块。
  pre: ({ children }) => {
    const first = Children.toArray(children)[0];

    if (
      isValidElement<{ className?: string; children?: React.ReactNode }>(first)
    ) {
      const className = first.props.className ?? "";
      const language = /language-([\w-]+)/.exec(className)?.[1];
      const code = String(first.props.children ?? "").replace(/\n$/, "");

      return <CodeBlock language={language} code={code} />;
    }

    return <pre className="overflow-x-auto p-3 text-xs">{children}</pre>;
  },

  // 行内代码（块级代码已经在 pre 里消费掉，不会走到这里）
  code: ({ children }) => (
    <code className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">
      {children}
    </code>
  ),

  p: ({ children }) => (
    <p className="whitespace-pre-wrap break-words">{children}</p>
  ),

  h1: ({ children }) => (
    <h1 className="mt-3 mb-1 text-base font-semibold">{children}</h1>
  ),
  h2: ({ children }) => (
    <h2 className="mt-3 mb-1 text-sm font-semibold">{children}</h2>
  ),
  h3: ({ children }) => (
    <h3 className="mt-2 mb-1 text-sm font-medium">{children}</h3>
  ),
  h4: ({ children }) => (
    <h4 className="mt-2 mb-1 text-sm font-medium">{children}</h4>
  ),

  ul: ({ children }) => (
    <ul className="my-1 list-disc space-y-0.5 pl-5">{children}</ul>
  ),
  ol: ({ children }) => (
    <ol className="my-1 list-decimal space-y-0.5 pl-5">{children}</ol>
  ),
  li: ({ children }) => <li className="pl-0.5">{children}</li>,

  blockquote: ({ children }) => (
    <blockquote className="my-2 border-l-2 border-border pl-3 text-muted-foreground">
      {children}
    </blockquote>
  ),

  a: ({ href, children }) => (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="text-primary underline underline-offset-2"
    >
      {children}
    </a>
  ),

  strong: ({ children }) => (
    <strong className="font-semibold">{children}</strong>
  ),
  em: ({ children }) => <em className="italic">{children}</em>,
  del: ({ children }) => <del className="line-through opacity-70">{children}</del>,

  hr: () => <hr className="my-3 border-border" />,

  table: ({ children }) => (
    <div className="my-2 overflow-x-auto">
      <table className="w-full border-collapse text-xs">{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead className="bg-muted/50">{children}</thead>,
  th: ({ children }) => (
    <th className="border border-border px-2 py-1 text-left font-medium">
      {children}
    </th>
  ),
  td: ({ children }) => (
    <td className="border border-border px-2 py-1 align-top">{children}</td>
  ),

  img: ({ src, alt }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt ?? ""} className="my-2 max-w-full rounded-md" />
  ),
};

/**
 * 流式 Markdown。
 *
 * 每个 token 都会让 content 变一次；useDeferredValue 让 Markdown 解析
 * 落后于 token 更新一帧，输入和滚动不会被解析卡住。
 */
export const Markdown = memo(({ content }: { content: string }) => {
  const deferredContent = useDeferredValue(content);

  return (
    <div className="space-y-2 text-sm leading-relaxed">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={MARKDOWN_COMPONENTS}
      >
        {deferredContent}
      </ReactMarkdown>
    </div>
  );
});

Markdown.displayName = "Markdown";