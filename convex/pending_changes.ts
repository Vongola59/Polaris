import { v } from "convex/values";

import { mutation, query, type MutationCtx } from "./_generated/server";
import { verifyAuth } from "./auth";
import { Doc, Id } from "./_generated/dataModel";

const validateInternalKey = (key: string) => {
  const internalKey = process.env.POLARIS_CONVEX_INTERNAL_KEY;

  if (!internalKey) {
    throw new Error("POLARIS_CONVEX_INTERNAL_KEY is not configured");
  }

  if (key !== internalKey) {
    throw new Error("Invalid internal key");
  }
};

const kindOf = (change: {
  kind?: "create" | "update" | "delete" | "rename";
}) => change.kind ?? "update";

const validateEntryName = (name: string): string | null => {
  if (!name.trim()) return "名称不能为空";
  if (name.length > 255) return "名称过长";
  if (name === "." || name === "..") return "名称不合法";
  if (/[\/\\\0]/.test(name)) return "名称不能包含路径分隔符";
  if (/[\u0000-\u001f]/.test(name)) return "名称不能包含控制字符";
  return null;
};

/** 同一个文件只保留一条提案：写新提案前把它已有的（含待审）全部删掉 */
const removeProposalForFile = async (
  ctx: MutationCtx,
  fileId: Id<"files">
) => {
  const existing = await ctx.db
    .query("pendingChanges")
    .withIndex("by_file_status", (q) => q.eq("fileId", fileId))
    .collect();

  for (const change of existing) {
    await ctx.db.delete(change._id);
  }
};

/** 删除一个 draft 文件/子树，连同它的提案与 storage。draft 对用户不可见，不需要审批。 */
const deleteDraftRecursive = async (
  ctx: MutationCtx,
  fileId: Id<"files">
): Promise<number> => {
  const item = await ctx.db.get("files", fileId);

  if (!item) return 0;

  let count = 1;

  if (item.type === "folder") {
    const children = await ctx.db
      .query("files")
      .withIndex("by_project_parent", (q) =>
        q.eq("projectId", item.projectId).eq("parentId", fileId)
      )
      .collect();

    for (const child of children) {
      count += await deleteDraftRecursive(ctx, child._id);
    }
  }

  const pending = await ctx.db
    .query("pendingChanges")
    .withIndex("by_file_status", (q) => q.eq("fileId", fileId))
    .collect();

  for (const change of pending) {
    await ctx.db.delete(change._id);
  }

  if (item.storageId) {
    await ctx.storage.delete(item.storageId);
  }

  await ctx.db.delete(fileId);

  return count;
};

const markDeleted = async (
  ctx: MutationCtx,
  fileId: Id<"files">,
  deletedAt: number
) => {
  const item = await ctx.db.get("files", fileId);

  if (!item || item.deletedAt) return;

  if (item.type === "folder") {
    const children = await ctx.db
      .query("files")
      .withIndex("by_project_parent", (q) =>
        q.eq("projectId", item.projectId).eq("parentId", fileId)
      )
      .collect();

    for (const child of children) {
      await markDeleted(ctx, child._id, deletedAt);
    }
  }

  await ctx.db.patch("files", fileId, { deletedAt });
};

/**
 * Agent 侧：创建 draft 文件 + create 提案。
 * draft 对 UI 不可见，但 AI 的 listFiles/readFiles 能看到，便于自我校验。
 */
export const proposeCreate = mutation({
  args: {
    internalKey: v.string(),
    projectId: v.id("projects"),
    parentId: v.optional(v.id("files")),
    name: v.string(),
    content: v.string(),
    type: v.union(v.literal("file"), v.literal("folder")),
    conversationId: v.optional(v.id("conversations")),
    batchId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    const nameError = validateEntryName(args.name);
    if (nameError) {
      throw new Error(nameError);
    }

    if (args.parentId) {
      const parent = await ctx.db.get("files", args.parentId);

      if (!parent || parent.deletedAt || parent.type !== "folder") {
        throw new Error("Parent folder not found");
      }
    }

    const siblings = await ctx.db
      .query("files")
      .withIndex("by_project_parent", (q) =>
        q.eq("projectId", args.projectId).eq("parentId", args.parentId)
      )
      .collect();

    const existing = siblings.find(
      (file) =>
        !file.deletedAt && file.name === args.name && file.type === args.type
    );

    if (existing) {
      throw new Error(
        existing.draft
          ? `"${args.name}" 已在待审提案中`
          : `"${args.name}" 已存在`
      );
    }

    const now = Date.now();
    const fileId = await ctx.db.insert("files", {
      projectId: args.projectId,
      name: args.name,
      type: args.type,
      parentId: args.parentId,
      content: args.type === "file" ? args.content : undefined,
      updatedAt: now,
      version: 1,
      draft: true,
    });

    const pendingId = await ctx.db.insert("pendingChanges", {
      projectId: args.projectId,
      fileId,
      conversationId: args.conversationId,
      kind: "create",
      baseVersion: 1,
      afterContent: args.type === "file" ? args.content : "",
      affectedCount: 1,
      batchId: args.batchId,
      status: "pending",
      createdAt: now,
    });

    return { ok: true as const, id: pendingId, fileId };
  },
});

/**
 * Agent 侧：修改提案。
 *
 * 不做版本冲突校验：提案总是以「写入这一刻」的文件内容为基准，
 * 是否覆盖用户在提案生成后的修改，交给 diff 审阅由用户判断。
 * 这样工具不会因为并发保存而失败或触发重试。
 *
 * 同一个文件只保留一条提案：每次写入都先删旧的（含待审），再按文件当前状态重建一条。
 * 草稿文件重建为 create，接受时才会去掉 draft 标记；其余重建为 update。
 */
export const upsert = mutation({
  args: {
    internalKey: v.string(),
    projectId: v.id("projects"),
    fileId: v.id("files"),
    conversationId: v.optional(v.id("conversations")),
    batchId: v.optional(v.string()),
    afterContent: v.string(),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    const file = await ctx.db.get("files", args.fileId);

    if (!file || file.deletedAt || file.projectId !== args.projectId) {
      throw new Error("File not found in this project");
    }

    // 旧提案（不论状态）直接删掉，同一文件只留接下来这一条。
    await removeProposalForFile(ctx, args.fileId);

    // 还没被用户接受的草稿：新提案仍然是 create，接受后才对用户可见。
    const isDraft = Boolean(file.draft);

    if (isDraft && file.type === "file") {
      await ctx.db.patch(file._id, {
        content: args.afterContent,
        updatedAt: Date.now(),
      });
    }

    const id = await ctx.db.insert("pendingChanges", {
      projectId: args.projectId,
      fileId: args.fileId,
      conversationId: args.conversationId,
      // 基准在 mutation 内读取，避免「工具先查一次、提交前文件又被改」的窗口。
      kind: isDraft ? "create" : "update",
      baseVersion: isDraft ? 1 : (file.version ?? 1),
      afterContent: args.afterContent,
      affectedCount: 1,
      batchId: args.batchId,
      status: "pending",
      createdAt: Date.now(),
    });

    return { ok: true as const, id, created: true };
  },
});

/** Agent 侧：删除提案（接受后软删除，进回收站） */
export const proposeDelete = mutation({
  args: {
    internalKey: v.string(),
    projectId: v.id("projects"),
    fileId: v.id("files"),
    conversationId: v.optional(v.id("conversations")),
    batchId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    const file = await ctx.db.get("files", args.fileId);

    if (!file || file.deletedAt || file.projectId !== args.projectId) {
      throw new Error("File not found in this project");
    }

    // draft 对用户不可见，直接删掉即可，不需要审批
    if (file.draft) {
      const affectedCount = await deleteDraftRecursive(ctx, file._id);
      return { ok: true as const, draft: true as const, affectedCount };
    }

    const allFiles = await ctx.db
      .query("files")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .collect();

    const childrenByParent = new Map<string, typeof allFiles>();
    for (const item of allFiles) {
      if (item.deletedAt) continue;
      const key = item.parentId ?? "root";
      const list = childrenByParent.get(key) ?? [];
      list.push(item);
      childrenByParent.set(key, list);
    }

    const countSubtree = (fileId: string): number => {
      const children = childrenByParent.get(fileId) ?? [];
      return (
        1 +
        children.reduce((total, child) => total + countSubtree(child._id), 0)
      );
    };

    await removeProposalForFile(ctx, args.fileId);

    const id = await ctx.db.insert("pendingChanges", {
      projectId: args.projectId,
      fileId: args.fileId,
      conversationId: args.conversationId,
      kind: "delete",
      baseVersion: file.version ?? 1,
      afterContent: "",
      affectedCount: countSubtree(args.fileId),
      batchId: args.batchId,
      status: "pending",
      createdAt: Date.now(),
    });

    return {
      ok: true as const,
      draft: false as const,
      id,
      affectedCount: countSubtree(args.fileId),
    };
  },
});

/** Agent 侧：重命名提案 */
export const proposeRename = mutation({
  args: {
    internalKey: v.string(),
    projectId: v.id("projects"),
    fileId: v.id("files"),
    newName: v.string(),
    conversationId: v.optional(v.id("conversations")),
    batchId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);

    const file = await ctx.db.get("files", args.fileId);

    if (!file || file.deletedAt || file.projectId !== args.projectId) {
      throw new Error("File not found in this project");
    }

    const nameError = validateEntryName(args.newName);
    if (nameError) {
      throw new Error(nameError);
    }

    // draft 改名直接改，不需要审批
    if (file.draft) {
      await ctx.db.patch(file._id, {
        name: args.newName,
        updatedAt: Date.now(),
      });
      return { ok: true as const, draft: true as const };
    }

    await removeProposalForFile(ctx, args.fileId);

    const id = await ctx.db.insert("pendingChanges", {
      projectId: args.projectId,
      fileId: args.fileId,
      conversationId: args.conversationId,
      kind: "rename",
      newName: args.newName,
      baseVersion: file.version ?? 1,
      afterContent: "",
      affectedCount: 1,
      batchId: args.batchId,
      status: "pending",
      createdAt: Date.now(),
    });

    return { ok: true as const, draft: false as const, id };
  },
});

/** Agent 侧：readFiles 只把 update 提案当成当前内容；draft 直接读文件本身 */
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

    if (!change || kindOf(change) !== "update") return null;

    const file = await ctx.db.get("files", change.fileId);

    return file && !file.deletedAt ? change : null;
  },
});

/** 客户端：项目内所有待审提案（带文件名、类型与批次） */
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
          kind: kindOf(change),
          newName: change.newName ?? null,
          affectedCount: change.affectedCount ?? 1,
          batchId: change.batchId ?? null,
          baseVersion: change.baseVersion,
          currentVersion: file.version ?? 1,
          currentContent: file.content ?? "",
          afterContent: change.afterContent,
          createdAt: change.createdAt,
        };
      })
    );

    return result.filter((change) => change !== null);
  },
});

type ChangeContext = {
  change: Doc<"pendingChanges">;
  file: Doc<"files">;
  project: Doc<"projects">;
};

const loadAuthorizedChange = async (
  ctx: MutationCtx,
  changeId: Id<"pendingChanges">
): Promise<ChangeContext> => {
  const identity = await verifyAuth(ctx);

  const change = await ctx.db.get("pendingChanges", changeId);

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

  return { change, file, project };
};

const applyChange = async (
  ctx: MutationCtx,
  { change, file, project }: ChangeContext
) => {
  // 是否过期由调用方（accept / acceptAll）在同一个事务里先用
  // expectedVersion 校验；这里只负责把变更落到文件上。
  const currentVersion = file.version ?? 1;
  const kind = kindOf(change);
  const now = Date.now();

  if (kind === "create") {
    const siblings = await ctx.db
      .query("files")
      .withIndex("by_project_parent", (q) =>
        q.eq("projectId", file.projectId).eq("parentId", file.parentId)
      )
      .collect();

    const conflict = siblings.find(
      (sibling) =>
        sibling._id !== file._id &&
        !sibling.deletedAt &&
        sibling.name === file.name &&
        sibling.type === file.type
    );

    if (conflict) {
      return {
        ok: false as const,
        conflict: true as const,
        reason: "name-exists" as const,
        currentVersion,
      };
    }

    await ctx.db.patch("files", file._id, {
      draft: undefined,
      content:
        file.type === "file" ? change.afterContent : file.content,
      updatedAt: now,
    });

    await ctx.db.patch("pendingChanges", change._id, {
      status: "accepted",
    });

    await ctx.db.patch("projects", project._id, {
      updatedAt: now,
    });

    return { ok: true as const, kind: "create" as const };
  }

  if (kind === "delete") {
    await markDeleted(ctx, file._id, now);

    await ctx.db.patch("pendingChanges", change._id, {
      status: "accepted",
    });

    await ctx.db.patch("projects", project._id, {
      updatedAt: now,
    });

    return { ok: true as const, kind: "delete" as const };
  }

  if (kind === "rename") {
    const newName = change.newName;

    if (!newName) {
      throw new Error("Rename proposal is missing newName");
    }

    const siblings = await ctx.db
      .query("files")
      .withIndex("by_project_parent", (q) =>
        q.eq("projectId", file.projectId).eq("parentId", file.parentId)
      )
      .collect();

    const conflict = siblings.find(
      (sibling) =>
        sibling._id !== file._id &&
        !sibling.deletedAt &&
        sibling.name === newName &&
        sibling.type === file.type
    );

    if (conflict) {
      return {
        ok: false as const,
        conflict: true as const,
        reason: "name-exists" as const,
        currentVersion,
      };
    }

    await ctx.db.patch("files", file._id, {
      name: newName,
      updatedAt: now,
    });

    await ctx.db.patch("pendingChanges", change._id, {
      status: "accepted",
    });

    await ctx.db.patch("projects", project._id, {
      updatedAt: now,
    });

    return { ok: true as const, kind: "rename" as const };
  }

  const nextVersion = currentVersion + 1;

  await ctx.db.patch("files", file._id, {
    content: change.afterContent,
    version: nextVersion,
    updatedAt: now,
  });

  await ctx.db.patch("pendingChanges", change._id, {
    status: "accepted",
  });

  await ctx.db.patch("projects", project._id, {
    updatedAt: now,
  });

  return { ok: true as const, kind: "update" as const, version: nextVersion };
};

export const accept = mutation({
  args: {
    changeId: v.id("pendingChanges"),
    // 用户看到 diff 时的文件版本；审阅期间文件又被保存过则拒绝应用。
    expectedVersion: v.number(),
  },
  handler: async (ctx, args) => {
    const context = await loadAuthorizedChange(ctx, args.changeId);
    const currentVersion = context.file.version ?? 1;

    if (currentVersion !== args.expectedVersion) {
      return {
        ok: false as const,
        reason: "stale" as const,
        currentVersion,
      };
    }

    return applyChange(ctx, context);
  },
});

/** 批量接受：按 batchId，或整个项目当前所有 pending */
export const acceptAll = mutation({
  args: {
    projectId: v.id("projects"),
    batchId: v.optional(v.string()),
    // 与 accept 同理：只应用审阅时看到的版本，期间被改过的项跳过。
    expectedVersions: v.optional(
      v.array(
        v.object({
          changeId: v.id("pendingChanges"),
          version: v.number(),
        })
      )
    ),
  },
  handler: async (ctx, args) => {
    const identity = await verifyAuth(ctx);

    const project = await ctx.db.get("projects", args.projectId);

    if (!project) throw new Error("Project not found");
    if (project.ownerId !== identity.subject) {
      throw new Error("Unauthorized to access this project");
    }

    const expectedVersionByChange = new Map<string, number>(
      (args.expectedVersions ?? []).map((item) => [
        item.changeId as string,
        item.version,
      ])
    );

    const changes = args.batchId
      ? await ctx.db
          .query("pendingChanges")
          .withIndex("by_batch_status", (q) =>
            q.eq("batchId", args.batchId).eq("status", "pending")
          )
          .collect()
      : await ctx.db
          .query("pendingChanges")
          .withIndex("by_project_status", (q) =>
            q.eq("projectId", args.projectId).eq("status", "pending")
          )
          .collect();

    let accepted = 0;
    let failed = 0;
    let stale = 0;

    for (const change of changes) {
      try {
        const file = await ctx.db.get("files", change.fileId);

        if (!file || file.deletedAt) {
          failed += 1;
          continue;
        }

        const contextProject = await ctx.db.get("projects", file.projectId);

        if (!contextProject || contextProject.ownerId !== identity.subject) {
          failed += 1;
          continue;
        }

        const expectedVersion = expectedVersionByChange.get(change._id as string);

        if (
          expectedVersion !== undefined &&
          (file.version ?? 1) !== expectedVersion
        ) {
          stale += 1;
          continue;
        }

        const result = await applyChange(ctx, {
          change,
          file,
          project: contextProject,
        });

        if (result.ok) accepted += 1;
        else failed += 1;
      } catch {
        failed += 1;
      }
    }

    return { accepted, failed, stale };
  },
});

export const reject = mutation({
  args: {
    changeId: v.id("pendingChanges"),
  },
  handler: async (ctx, args) => {
    const { change, file } = await loadAuthorizedChange(ctx, args.changeId);

    // 拒绝 create：draft 直接删掉
    if (kindOf(change) === "create" && file.draft) {
      await deleteDraftRecursive(ctx, file._id);
      return { ok: true as const };
    }

    await ctx.db.patch("pendingChanges", change._id, {
      status: "rejected",
    });

    return { ok: true as const };
  },
});

export const rejectAll = mutation({
  args: {
    projectId: v.id("projects"),
    batchId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const identity = await verifyAuth(ctx);

    const project = await ctx.db.get("projects", args.projectId);

    if (!project) throw new Error("Project not found");
    if (project.ownerId !== identity.subject) {
      throw new Error("Unauthorized to access this project");
    }

    const changes = args.batchId
      ? await ctx.db
          .query("pendingChanges")
          .withIndex("by_batch_status", (q) =>
            q.eq("batchId", args.batchId).eq("status", "pending")
          )
          .collect()
      : await ctx.db
          .query("pendingChanges")
          .withIndex("by_project_status", (q) =>
            q.eq("projectId", args.projectId).eq("status", "pending")
          )
          .collect();

    let rejected = 0;

    for (const change of changes) {
      const file = await ctx.db.get("files", change.fileId);

      if (!file) {
        await ctx.db.patch("pendingChanges", change._id, {
          status: "rejected",
        });
        rejected += 1;
        continue;
      }

      if (kindOf(change) === "create" && file.draft) {
        await deleteDraftRecursive(ctx, file._id);
      } else {
        await ctx.db.patch("pendingChanges", change._id, {
          status: "rejected",
        });
      }

      rejected += 1;
    }

    return { rejected };
  },
});