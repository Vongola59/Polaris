import { v } from "convex/values";

import { internalMutation, mutation, query } from "./_generated/server";

const validateInternalKey = (key: string) => {
  const internalKey = process.env.POLARIS_CONVEX_INTERNAL_KEY;

  if (!internalKey) {
    throw new Error("POLARIS_CONVEX_INTERNAL_KEY is not configured");
  }

  if (key !== internalKey) {
    throw new Error("Invalid internal key");
  }
};

export const getConversationById = query({
  args: {
    conversationId: v.id("conversations"),
    internalKey: v.string(),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    return await ctx.db.get(args.conversationId);
  },
});

export const getProjectById = query({
  args: {
    internalKey: v.string(),
    projectId: v.id("projects"),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    return await ctx.db.get("projects", args.projectId);
  },
});

export const createMessage = mutation({
  args: {
    internalKey: v.string(),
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
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    const messageId = await ctx.db.insert("messages", {
      conversationId: args.conversationId,
      projectId: args.projectId,
      role: args.role,
      content: args.content,
      status: args.status,
    });

    // Update conversation's updatedAt
    await ctx.db.patch(args.conversationId, {
      updatedAt: Date.now(),
    });

    return messageId;
  },
});

export const updateMessageContent = mutation({
  args: {
    internalKey: v.string(),
    messageId: v.id("messages"),
    content: v.string(),
    // 流式写入时传 "processing"，结束时传 "completed"，中断时传 "cancelled"。
    // 不传则保持旧行为（完成），兼容性更好。
    status: v.optional(
      v.union(
        v.literal("processing"),
        v.literal("completed"),
        v.literal("cancelled")
      )
    ),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    const message = await ctx.db.get("messages", args.messageId);

    if (!message) {
      return;
    }

    // 用户已经取消的请求，服务端晚到的写入不能把它“复活”
    if (message.status === "cancelled" && args.status !== "cancelled") {
      return;
    }

    await ctx.db.patch(args.messageId, {
      content: args.content,
      status: args.status ?? ("completed" as const),
    });
  },
});

export const updateMessageStatus = mutation({
  args: {
    internalKey: v.string(),
    messageId: v.id("messages"),
    status: v.union(
      v.literal("processing"),
      v.literal("completed"),
      v.literal("cancelled")
    ),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    await ctx.db.patch(args.messageId, {
      status: args.status,
    });
  },
});

export const cancelProcessingMessages = mutation({
  args: {
    internalKey: v.string(),
    projectId: v.id("projects"),
    conversationId: v.optional(v.id("conversations")),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    const processing = await ctx.db
      .query("messages")
      .withIndex("by_project_status", (q) =>
        q.eq("projectId", args.projectId).eq("status", "processing")
      )
      .collect();

    const targets = args.conversationId
      ? processing.filter(
          (message) => message.conversationId === args.conversationId
        )
      : processing;

    for (const message of targets) {
      await ctx.db.patch(message._id, { status: "cancelled" });
    }

    return targets.length;
  },
});

export const getProcessingMessages = query({
  args: {
    internalKey: v.string(),
    projectId: v.id("projects"),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    return await ctx.db
      .query("messages")
      .withIndex("by_project_status", (q) =>
        q
          .eq("projectId", args.projectId)
          .eq("status", "processing")
      )
      .collect();
  },
});

// Used for Agent conversation context
export const getRecentMessages = query({
  args: {
    internalKey: v.string(),
    conversationId: v.id("conversations"),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    const messages = await ctx.db
      .query("messages")
      .withIndex("by_conversation", (q) =>
        q.eq("conversationId", args.conversationId)
      )
      .order("asc")
      .collect();

    const limit = args.limit ?? 10;
    return messages.slice(-limit);
  },
});

// Used for Agent to update conversation title
export const updateConversationTitle = mutation({
  args: {
    internalKey: v.string(),
    conversationId: v.id("conversations"),
    title: v.string(),
  },
   handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    await ctx.db.patch(args.conversationId, {
      title: args.title,
      updatedAt: Date.now(),
    });
   },
});

// Used for Agent "ListFiles" tool
export const getProjectFiles = query({
  args: {
    internalKey: v.string(),
    projectId: v.id("projects"),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    const files = await ctx.db
      .query("files")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .collect();

    return files.filter((file) => !file.deletedAt);
  },
});

// Used for Agent "ReadFiles" tool
export const getFileById = query({
  args: {
    internalKey: v.string(),
    fileId: v.id("files"),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    const file = await ctx.db.get(args.fileId);

    return file && !file.deletedAt ? file : null;
  },
});

// Used for Agent "UpdateFile" tool
export const updateFile = mutation({
  args: {
    internalKey: v.string(),
    fileId: v.id("files"),
    content: v.string(),
    version: v.number(),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    const file = await ctx.db.get(args.fileId);

    if (!file || file.deletedAt) {
      throw new Error("File not found");
    }

    // 版本冲突不再抛异常：改成返回结构化结果。
    // 原因有两个：
    // ① 调用方（AI 工具）需要拿到"当前版本号"，才能把最新内容回喂给模型重新生成修改；
    // ② 用异常做流程控制依赖 message 文本匹配，改个文案就失效，
    //    而且 Convex 对普通 Error 的 message 在生产环境可能被脱敏。
    const currentVersion = file.version ?? 1;

    if (currentVersion !== args.version) {
      return {
        ok: false as const,
        conflict: true as const,
        currentVersion,
      };
    }

    const nextVersion = currentVersion + 1;

    await ctx.db.patch(args.fileId, {
      content: args.content,
      updatedAt: Date.now(),
      version: nextVersion,
    });

    return {
      ok: true as const,
      conflict: false as const,
      currentVersion: nextVersion,
    };
  },
});

// Used for Agent "CreateFile" tool
export const createProjectWithConversation = mutation({
  args: {
    internalKey: v.string(),
    projectName: v.string(),
    conversationTitle: v.string(),
    ownerId: v.string(),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    const now = Date.now();

    const projectId = await ctx.db.insert("projects", {
      name: args.projectName,
      ownerId: args.ownerId,
      updatedAt: now,
    });

    const conversationId = await ctx.db.insert("conversations", {
      projectId,
      title: args.conversationTitle,
      updatedAt: now,
    });

    return { projectId, conversationId };
  },
});

/**
 * 一次性迁移：把早期没有 version 字段的 files 补成 1。
 * 运行：npx convex run system:backfillFileVersions '{"internalKey":"..."}'
 */
export const reapStaleProcessing = internalMutation({
  args: {},
  handler: async (ctx) => {
    const cutoff = Date.now() - 5 * 60 * 1000;

    const processing = await ctx.db
      .query("messages")
      .withIndex("by_status", (q) => q.eq("status", "processing"))
      .collect();

    const stale = processing.filter(
      (message) => message._creationTime < cutoff
    );

    for (const message of stale) {
      await ctx.db.patch(message._id, { status: "cancelled" });
    }

    return { cancelled: stale.length };
  },
});
