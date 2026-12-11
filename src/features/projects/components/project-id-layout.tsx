"use client";

import { Allotment } from "allotment";

import { ConversationSidebar } from "@/features/conversations/components/conversation-sidebar";

import { Navbar } from "./navbar";
import { Id } from "../../../../convex/_generated/dataModel";

// VS Code 式布局：文件树在左，编辑器居中，AI 对话在右。
// 外层 Allotment 只负责「主区域 | 右侧对话栏」，主区域内部再拆文件树和编辑器。
const MIN_CHAT_WIDTH = 280;
const MAX_CHAT_WIDTH = 800;
const DEFAULT_CHAT_WIDTH = 400;
const DEFAULT_MAIN_SIZE = 1000;

export const ProjectIdLayout = ({
  children,
  projectId,
}: {
  children: React.ReactNode;
  projectId: Id<"projects">;
}) => {
  return (
    <div className="w-full h-screen flex flex-col">
      <Navbar projectId={projectId} />
      <div className="flex-1 flex overflow-hidden">
        <Allotment
          className="flex-1"
          defaultSizes={[DEFAULT_MAIN_SIZE, DEFAULT_CHAT_WIDTH]}
        >
          <Allotment.Pane>{children}</Allotment.Pane>
          <Allotment.Pane
            snap
            minSize={MIN_CHAT_WIDTH}
            maxSize={MAX_CHAT_WIDTH}
            preferredSize={DEFAULT_CHAT_WIDTH}
          >
            <ConversationSidebar projectId={projectId} />
          </Allotment.Pane>
        </Allotment>
      </div>
    </div>
  );
};
