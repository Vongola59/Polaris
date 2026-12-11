import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  projects: defineTable({
    name: v.string(),
    ownerId: v.string(),
    updatedAt: v.number(),
  }).index("by_owner", ["ownerId"]),

  files: defineTable({
    projectId: v.id("projects"),
    parentId: v.optional(v.id("files")),
    name: v.string(),
    type: v.union(v.literal("file"), v.literal("folder")),
    content: v.optional(v.string()), // Text files only
    storageId: v.optional(v.id("_storage")), // Binary files only
    updatedAt: v.number(),
    version: v.optional(v.number()),
    // 软删除：非空表示在回收站里，所有读取路径都要过滤掉
    deletedAt: v.optional(v.number()),
    // AI 新建但尚未被用户接受的文件；UI 查询过滤，AI 工具可见
    draft: v.optional(v.boolean()),
  })
    .index("by_project", ["projectId"])
    .index("by_parent", ["parentId"])
    .index("by_project_parent", ["projectId", "parentId"]),

  conversations: defineTable({
    projectId: v.id("projects"),
    title: v.string(),
    updatedAt: v.number(),
  }).index("by_project", ["projectId"]),

  // AI 提案层：updateFile 先写这里，用户在 UI 里接受后才落到 files。
  pendingChanges: defineTable({
    projectId: v.id("projects"),
    fileId: v.id("files"),
    conversationId: v.optional(v.id("conversations")),
    // 缺省视为 update，兼容旧数据
    kind: v.optional(
      v.union(
        v.literal("create"),
        v.literal("update"),
        v.literal("delete"),
        v.literal("rename")
      )
    ),
    newName: v.optional(v.string()),
    affectedCount: v.optional(v.number()),
    // 同一轮/同一批提案，用于“全部接受/拒绝”
    batchId: v.optional(v.string()),
    baseVersion: v.number(),
    afterContent: v.string(),
    status: v.union(
      v.literal("pending"),
      v.literal("accepted"),
      v.literal("rejected")
    ),
    createdAt: v.number(),
  })
    .index("by_project_status", ["projectId", "status"])
    .index("by_file_status", ["fileId", "status"])
    .index("by_batch_status", ["batchId", "status"]),

  messages: defineTable({
    conversationId: v.id("conversations"),
    projectId: v.id("projects"),
    role: v.union(v.literal("user"), v.literal("assistant")),
    content: v.string(),
    status: v.optional(
      v.union(
        v.literal("processing"),
        v.literal("completed"),
        v.literal("cancelled")
      )
    ),
  })
    .index("by_conversation", ["conversationId"])
    .index("by_project_status", ["projectId", "status"])
    .index("by_status", ["status"]),
});
