import { v } from "convex/values";

import { mutation, query } from "./_generated/server";
import { verifyAuth } from "./auth";

const validateInternalKey = (key: string) => {
  const internalKey = process.env.POLARIS_CONVEX_INTERNAL_KEY;

  if (!internalKey) {
    throw new Error("POLARIS_CONVEX_INTERNAL_KEY is not configured");
  }

  if (key !== internalKey) {
    throw new Error("Invalid internal key");
  }
};

/**
 * Agent 侧：写入 / 更新一条待审提案。
 *
 * 同一个文件只保留一条 pending：
 * 模型在一轮对话里连续改同一个文件时，保留最初的 beforeContent / baseVersion，
 * 只替换 afterContent —— 这样用户看到的始终是「磁盘版本 → 最终提案」的完整 diff，
 * 而不是两次 AI 改动之间的增量。
 */
export const upsert = mutation({
  args: {
    internalKey: v.string(),
    projectId: v.id("projects"),
    fileId: v.id("files"),
    conversationId: v.optional(v.id("conversations")),
    baseVersion: v.number(),
    beforeContent: v.string(),
    afterContent: v.string(),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    const file = await ctx.db.get("files", args.fileId);

    if (!file || file.deletedAt || file.projectId !== args.projectId) {
      throw new Error("File not found in this project");
    }

    // 提案基于的版本必须还是最新版本，否则先把最新内容交给模型重写
    const currentVersion = file.version ?? 1;

    if (currentVersion !== args.baseVersion) {
      return {
        ok: false as const,
        conflict: true as const,
        currentVersion,
      };
    }

    const existing = await ctx.db
      .query("pendingChanges")
      .withIndex("by_file_status", (q) =>
        q.eq("fileId", args.fileId).eq("status", "pending")
      )
      .first();

    if (existing) {
      await ctx.db.patch(existing._id, {
        afterContent: args.afterContent,
        conversationId: args.conversationId ?? existing.conversationId,
        createdAt: Date.now(),
      });

      return { ok: true as const, id: existing._id, created: false };
    }

    const id = await ctx.db.insert("pendingChanges", {
      projectId: args.projectId,
      fileId: args.fileId,
      conversationId: args.conversationId,
      baseVersion: args.baseVersion,
      beforeContent: args.beforeContent,
      afterContent: args.afterContent,
      status: "pending",
      createdAt: Date.now(),
    });

    return { ok: true as const, id, created: true };
  },
});

/** Agent 侧：readFiles 用它把「待审内容」当成当前内容读回去 */
export const getByFile = query({
  args: {
    internalKey: v.string(),
    fileId: v.id("files"),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    const change = await ctx.db
      .query("pendingChanges")
      .withIndex("by_file_status", (q) =>
        q.eq("fileId", args.fileId).eq("status", "pending")
      )
      .first();

    if (!change) return null;

    const file = await ctx.db.get("files", change.fileId);

    return file && !file.deletedAt ? change : null;
  },
});

/** 客户端：项目内所有待审提案（带文件名，直接给 diff 面板用） */
export const getByProject = query({
  args: {
    projectId: v.id("projects"),
  },
  handler: async (ctx, args) => {
    const identity = await verifyAuth(ctx);

    const project = await ctx.db.get("projects", args.projectId);

    if (!project) {
      throw new Error("Project not found");
    }

    if (project.ownerId !== identity.subject) {
      throw new Error("Unauthorized to access this project");
    }

    const changes = await ctx.db
      .query("pendingChanges")
      .withIndex("by_project_status", (q) =>
        q.eq("projectId", args.projectId).eq("status", "pending")
      )
      .order("desc")
      .collect();

    const result = await Promise.all(
      changes.map(async (change) => {
        const file = await ctx.db.get("files", change.fileId);

        if (!file || file.deletedAt) {
          return null;
        }

        return {
          _id: change._id,
          fileId: change.fileId,
          fileName: file.name,
          baseVersion: change.baseVersion,
          beforeContent: change.beforeContent,
          afterContent: change.afterContent,
          createdAt: change.createdAt,
        };
      })
    );

    return result.filter((change) => change !== null);
  },
});

/**
 * 客户端：接受提案。
 *
 * 接受时再校验一次版本：从提案生成到用户点「接受」之间，
 * 用户可能已经在编辑器里改过同一个文件。版本不一致就拒绝落库，
 * 让用户拒绝提案、重新让 AI 基于最新内容生成。
 */
export const accept = mutation({
  args: {
    changeId: v.id("pendingChanges"),
  },
  handler: async (ctx, args) => {
    const identity = await verifyAuth(ctx);

    const change = await ctx.db.get("pendingChanges", args.changeId);

    if (!change || change.status !== "pending") {
      throw new Error("Pending change not found");
    }

    const file = await ctx.db.get("files", change.fileId);

    if (!file || file.deletedAt) {
      throw new Error("File not found");
    }

    const project = await ctx.db.get("projects", file.projectId);

    if (!project) {
      throw new Error("Project not found");
    }

    if (project.ownerId !== identity.subject) {
      throw new Error("Unauthorized to access this project");
    }

    const currentVersion = file.version ?? 1;

    if (currentVersion !== change.baseVersion) {
      return {
        ok: false as const,
        conflict: true as const,
        currentVersion,
      };
    }

    const nextVersion = currentVersion + 1;
    const now = Date.now();

    await ctx.db.patch("files", file._id, {
      content: change.afterContent,
      version: nextVersion,
      updatedAt: now,
    });

    await ctx.db.patch("pendingChanges", change._id, {
      status: "accepted",
    });

    await ctx.db.patch("projects", file.projectId, {
      updatedAt: now,
    });

    return { ok: true as const, version: nextVersion };
  },
});

export const reject = mutation({
  args: {
    changeId: v.id("pendingChanges"),
  },
  handler: async (ctx, args) => {
    const identity = await verifyAuth(ctx);

    const change = await ctx.db.get("pendingChanges", args.changeId);

    if (!change || change.status !== "pending") {
      throw new Error("Pending change not found");
    }

    const file = await ctx.db.get("files", change.fileId);

    if (!file || file.deletedAt) {
      throw new Error("File not found");
    }

    const project = await ctx.db.get("projects", file.projectId);

    if (!project) {
      throw new Error("Project not found");
    }

    if (project.ownerId !== identity.subject) {
      throw new Error("Unauthorized to access this project");
    }

    await ctx.db.patch("pendingChanges", change._id, {
      status: "rejected",
    });
  },
});