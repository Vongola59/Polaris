import { Id } from "../../../../convex/_generated/dataModel";

/**
 * 一次对话请求内所有工具共享的上下文。
 *
 * 工具工厂在每次请求里创建一次，因此这里的状态（例如冲突计数）
 * 天然只属于本次请求，不会被下一次对话继承。
 */
export interface ToolContext {
  internalKey: string;
  projectId: Id<"projects">;
  /** 同一轮对话的提案批次，用于“全部接受/拒绝” */
  batchId?: string;
}