import { v } from "convex/values";

import { mutation, query } from "./_generated/server";
import { verifyAuth } from "./auth";
import { Doc, Id } from "./_generated/dataModel";

export const getFiles = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    const identity = await verifyAuth(ctx);

    const project = await ctx.db.get("projects", args.projectId);

    if (!project) {
      throw new Error("Project not found");
    }

    if (project.ownerId !== identity.subject) {
      throw new Error("Unauthorized to access this project");
    }

    const files = await ctx.db
      .query("files")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .collect();

    return files.filter((file) => !file.deletedAt && !file.draft);
  },
});

export const getFile = query({
  args: { id: v.id("files") },
  handler: async (ctx, args) => {
    const identity = await verifyAuth(ctx);

    const file = await ctx.db.get("files", args.id);

    if (!file || file.deletedAt || file.draft) {
      return null;
    }

    const project = await ctx.db.get("projects", file.projectId);

    if (!project) {
      throw new Error("Project not found");
    }

    if (project.ownerId !== identity.subject) {
      throw new Error("Unauthorized to access this project");
    }

    return file;
  },
});

/**
 * Builds the full path to a file by traversing up the parent chain.
 *
 * Input:  A file ID (e.g., the ID of "button.tsx")
 * Output: Array of ancestors from root to file: [{ _id, name: "src" }, { _id, name: "components" }, { _id, name: "button.tsx" }]
 *
 * Used for: Breadcrumbs navigation (src > components > button.tsx)
 */
export const getFilePath = query({
  args: { id: v.id("files") },
  handler: async (ctx, args) => {
    const identity = await verifyAuth(ctx);

    const file = await ctx.db.get("files", args.id);

    if (!file || file.deletedAt || file.draft) {
      return [];
    }

    const project = await ctx.db.get("projects", file.projectId);

    if (!project) {
      throw new Error("Project not found");
    }

    if (project.ownerId !== identity.subject) {
      throw new Error("Unauthorized to access this project");
    }

    const path: { _id: string; name: string }[] = [];
    let currentId: Id<"files"> | undefined = args.id;

    while (currentId) {
      const file = (await ctx.db.get("files", currentId)) as
        | Doc<"files">
        | undefined;
      if (!file || file.deletedAt || file.draft) return [];

      path.unshift({ _id: file._id, name: file.name });
      currentId = file.parentId;
    }

    return path;
  },
});

export const getFolderContents = query({
  args: { 
    projectId: v.id("projects"),
    parentId: v.optional(v.id("files")),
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

    const files = await ctx.db
      .query("files")
      .withIndex("by_project_parent", (q) =>
        q
          .eq("projectId", args.projectId)
          .eq("parentId", args.parentId)
      )
      .collect();

    // Sort: folders first, then files, alphabetically within each group
    return files
      .filter((file) => !file.deletedAt && !file.draft)
      .sort((a, b) => {
      // Folders come before files
      if (a.type === "folder" && b.type === "file") return -1;
      if (a.type === "file" && b.type === "folder") return 1;

      // Within same type, sort alphabetically by name
      return a.name.localeCompare(b.name);
    });
  },
});

export const createFile = mutation({
  args: { 
    projectId: v.id("projects"),
    parentId: v.optional(v.id("files")),
    name: v.string(),
    content: v.string(),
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

    if (args.parentId) {
      const parent = await ctx.db.get("files", args.parentId);

      if (!parent || parent.deletedAt || parent.type !== "folder") {
        throw new Error("Parent folder not found");
      }
    }

    // Check if file with same name already exists in this parent folder
    const files = await ctx.db
      .query("files")
      .withIndex("by_project_parent", (q) =>
        q
          .eq("projectId", args.projectId)
          .eq("parentId", args.parentId)
      )
      .collect();

    const existing = files.find(
      (file) =>
        !file.deletedAt &&
        file.name === args.name &&
        file.type === "file"
    );

    if (existing) throw new Error("File already exists");

    const now = Date.now();

    await ctx.db.insert("files", {
      projectId: args.projectId,
      name: args.name,
      content: args.content,
      type: "file",
      parentId: args.parentId,
      updatedAt: now,
      version: 1,
    });

    await ctx.db.patch("projects", args.projectId, {
      updatedAt: now,
    });
  },
});

export const createFolder = mutation({
  args: { 
    projectId: v.id("projects"),
    parentId: v.optional(v.id("files")),
    name: v.string(),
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

    if (args.parentId) {
      const parent = await ctx.db.get("files", args.parentId);

      if (!parent || parent.deletedAt || parent.type !== "folder") {
        throw new Error("Parent folder not found");
      }
    }

    // Check if folder with same name already exists in this parent folder
    const files = await ctx.db
      .query("files")
      .withIndex("by_project_parent", (q) =>
        q
          .eq("projectId", args.projectId)
          .eq("parentId", args.parentId)
      )
      .collect();

    const existing = files.find(
      (file) =>
        !file.deletedAt &&
        file.name === args.name &&
        file.type === "folder"
    );

    if (existing) throw new Error("Folder already exists");

    const now = Date.now();

    await ctx.db.insert("files", {
      projectId: args.projectId,
      name: args.name,
      type: "folder",
      parentId: args.parentId,
      updatedAt: now,
      version: 1,
    });

    await ctx.db.patch("projects", args.projectId, {
      updatedAt: now,
    });
  },
});

export const renameFile = mutation({
  args: {
    id: v.id("files"),
    newName: v.string(),
  },
  handler: async (ctx, args) => {
    const identity = await verifyAuth(ctx);

    const file = await ctx.db.get("files", args.id);

    if (!file || file.deletedAt) throw new Error("File not found");

    const project = await ctx.db.get("projects", file.projectId);

    if (!project) {
      throw new Error("Project not found");
    }

    if (project.ownerId !== identity.subject) {
      throw new Error("Unauthorized to access this project");
    }

    // Check if a file with the new name already exists in the same parent folder
    const siblings = await ctx.db
      .query("files")
      .withIndex("by_project_parent", (q) =>
        q
          .eq("projectId", file.projectId)
          .eq("parentId", file.parentId)
      )
      .collect();

    const existing = siblings.find(
      (sibling) =>
        !sibling.deletedAt &&
        sibling.name === args.newName &&
        sibling.type === file.type &&
        sibling._id !== args.id
    );

    if (existing) {
      throw new Error(
        `A ${file.type} with this name already exists in this location`
      );
    }

    const now = Date.now();

    // Update the file's name
    await ctx.db.patch("files", args.id, {
      name: args.newName,
      updatedAt: now,
    });

    await ctx.db.patch("projects", file.projectId, {
      updatedAt: now,
    });
  }
});

export const deleteFile = mutation({
  args: {
    id: v.id("files"),
  },
  handler: async (ctx, args) => {
    const identity = await verifyAuth(ctx);

    const file = await ctx.db.get("files", args.id);

    if (!file || file.deletedAt) throw new Error("File not found");

    const project = await ctx.db.get("projects", file.projectId);

    if (!project) {
      throw new Error("Project not found");
    }

    if (project.ownerId !== identity.subject) {
      throw new Error("Unauthorized to access this project");
    }

    // 软删除：保留文档和 storage，只打 deletedAt。
    // 这样“删除”可恢复，也不会因为误删让用户永久丢内容。
    const deletedAt = Date.now();

    const markDeleted = async (fileId: Id<"files">) => {
      const item = await ctx.db.get("files", fileId);

      if (!item || item.deletedAt) {
        return;
      }

      if (item.type === "folder") {
        const children = await ctx.db
          .query("files")
          .withIndex("by_project_parent", (q) =>
            q.eq("projectId", item.projectId).eq("parentId", fileId)
          )
          .collect();

        for (const child of children) {
          await markDeleted(child._id);
        }
      }

      await ctx.db.patch("files", fileId, { deletedAt });
    };

    await markDeleted(args.id);

    await ctx.db.patch("projects", file.projectId, {
      updatedAt: deletedAt,
    });

    return { deletedAt };
  },
});

export const restoreFile = mutation({
  args: {
    id: v.id("files"),
  },
  handler: async (ctx, args) => {
    const identity = await verifyAuth(ctx);

    const file = await ctx.db.get("files", args.id);

    if (!file) throw new Error("File not found");

    const project = await ctx.db.get("projects", file.projectId);

    if (!project) {
      throw new Error("Project not found");
    }

    if (project.ownerId !== identity.subject) {
      throw new Error("Unauthorized to access this project");
    }

    if (!file.deletedAt) {
      return { restored: false };
    }

    // 父目录还在回收站里时不能单独恢复子项，否则恢复后不可见
    if (file.parentId) {
      const parent = await ctx.db.get("files", file.parentId);

      if (!parent || parent.deletedAt) {
        throw new Error("请先恢复上级文件夹");
      }
    }

    // 同名文件可能已经在删除期间被重新创建，避免恢复出两个同名项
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
      throw new Error("同名文件已存在，请先重命名或删除现有文件");
    }

    const restoreRecursive = async (fileId: Id<"files">) => {
      const item = await ctx.db.get("files", fileId);

      if (!item) return;

      if (item.type === "folder") {
        const children = await ctx.db
          .query("files")
          .withIndex("by_project_parent", (q) =>
            q.eq("projectId", item.projectId).eq("parentId", fileId)
          )
          .collect();

        for (const child of children) {
          await restoreRecursive(child._id);
        }
      }

      if (item.deletedAt) {
        await ctx.db.patch("files", fileId, { deletedAt: undefined });
      }
    };

    await restoreRecursive(args.id);

    await ctx.db.patch("projects", file.projectId, {
      updatedAt: Date.now(),
    });

    return { restored: true };
  },
});

/** 回收站列表：只返回“根”删除项，子项随根项一起恢复 */
export const getDeletedRoots = query({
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

    const files = await ctx.db
      .query("files")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .collect();

    const deleted = files.filter((file) => file.deletedAt);
    const deletedIds = new Set(deleted.map((file) => file._id));

    return deleted
      .filter((file) => !file.parentId || !deletedIds.has(file.parentId))
      .sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0))
      .map((file) => ({
        _id: file._id,
        name: file.name,
        type: file.type,
        deletedAt: file.deletedAt,
      }));
  },
});

export const updateFile = mutation({
  args: {
    id: v.id("files"),
    content: v.string(),
    version: v.number(), // Version number for conflict detection
  },
  handler: async (ctx, args) => {
    const identity = await verifyAuth(ctx);

    const file = await ctx.db.get("files", args.id);

    if (!file || file.deletedAt) throw new Error("File not found");

    const project = await ctx.db.get("projects", file.projectId);

    if (!project) {
      throw new Error("Project not found");
    }

    if (project.ownerId !== identity.subject) {
      throw new Error("Unauthorized to access this project");
    }

    // Check for version conflict
    const currentVersion = file.version ?? 1;

    if (currentVersion !== args.version) {
      throw new Error("File has been modified by another user. Please refresh and try again.");
    }

    const now = Date.now();

    await ctx.db.patch("files", args.id, {
      content: args.content,
      updatedAt: now,
      version: currentVersion + 1,
    });

    await ctx.db.patch("projects", file.projectId, {
      updatedAt: now,
    });
  },
});
/**
 * 清空回收站：真正删除文档和 storage。
 * 同时清掉这些文件关联的 pendingChanges，避免留下孤儿提案。
 */
export const emptyTrash = mutation({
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

    const files = await ctx.db
      .query("files")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .collect();

    const deleted = files.filter((file) => file.deletedAt);

    for (const file of deleted) {
      const pending = await ctx.db
        .query("pendingChanges")
        .withIndex("by_file_status", (q) => q.eq("fileId", file._id))
        .collect();

      for (const change of pending) {
        await ctx.db.delete(change._id);
      }

      if (file.storageId) {
        await ctx.storage.delete(file.storageId);
      }

      await ctx.db.delete(file._id);
    }

    if (deleted.length > 0) {
      await ctx.db.patch("projects", args.projectId, {
        updatedAt: Date.now(),
      });
    }

    return { deleted: deleted.length };
  },
});
