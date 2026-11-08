import { Id } from "../../../../../convex/_generated/dataModel";
import { convex } from "@/lib/convex-client";
import { api } from "../../../../../convex/_generated/api";

export const PROTECTED_FILE_PATTERNS = [
  /^package\.json$/,
  /^package-lock\.json$/,
  /^yarn\.lock$/,
  /^pnpm-lock\.yaml$/,
  /^\.env(\..+)?$/,
  /^tsconfig\.json$/,
  /^next\.config\.(js|ts|mjs)$/,
  /^vite\.config\.(js|ts)$/,
  /^\.eslintrc(\..+)?$/,
  /^README\.md$/,
  /^\.gitignore$/,
];

export const PROTECTED_DIR_NAMES = [
  'node_modules',
  '.next',
  'dist',
  'build',
  '.git',
  '.cache',
  '.husky',
];

export const ALLOWED_FILE_EXTENSIONS = [
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.json',
  '.md',
  '.css',
  '.scss',
  '.sass',
  '.html',
  '.svg',
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.txt',
];

export const isFileExtensionAllowed = (fileName: string): boolean => {
  const ext = fileName.includes('.') ? fileName.split('.').pop()?.toLowerCase() : null;
  if (!ext || !fileName.includes('.')) {
    return false;
  }
  return ALLOWED_FILE_EXTENSIONS.some(allowedExt => fileName.endsWith(allowedExt));
};

export const isFileNameProtected = (fileName: string): boolean => {
  return PROTECTED_FILE_PATTERNS.some(pattern => pattern.test(fileName));
};

export const isDirNameProtected = (dirName: string): boolean => {
  return PROTECTED_DIR_NAMES.includes(dirName);
};

/**
 * 每次递归都要查一次数据库，所以调用方可以传一个 Map 来复用结果。
 *
 * 为什么需要缓存：批量操作（一次建 10 个文件、一次删 10 个文件）里，
 * 所有目标的 parentId 往往是同一个，祖先链完全相同。
 * 不做缓存的话，深度 d、数量 n 的一批操作要查 d × n 次，其中 (n-1) × d 次是纯重复。
 *
 * 缓存的正确性前提：**仅在单次工具调用内复用**。
 * 作用域不能跨调用——因为文件树本身会被增删改，缓存会变陈旧。
 * 所以由调用方创建、用完即弃，不放在模块级别。
 */
export type ProtectedDirCache = Map<Id<"files">, boolean>;

export const asyncCheckPathInProtectedDir = async (
  internalKey: string,
  parentId: Id<"files"> | undefined,
  cache?: ProtectedDirCache
): Promise<boolean> => {
  if (!parentId) {
    return false;
  }

  const cached = cache?.get(parentId);
  if (cached !== undefined) {
    return cached;
  }

  try {
    const parent = await convex.query(api.system.getFileById, {
      internalKey,
      fileId: parentId,
    });

    if (!parent) {
      cache?.set(parentId, false);
      return false;
    }

    let result: boolean;

    if (isDirNameProtected(parent.name)) {
      result = true;
    } else if (parent.parentId) {
      // 递归时把缓存继续往下传，让整条链路上的每一层都写入缓存
      result = await asyncCheckPathInProtectedDir(internalKey, parent.parentId, cache);
    } else {
      result = false;
    }

    cache?.set(parentId, result);
    return result;
  } catch {
    cache?.set(parentId, false);
    return false;
  }
};

// ---------------------------------------------------------------------------
// 统一校验管道
// ---------------------------------------------------------------------------

export type FileOperation = "write" | "delete";

export interface ValidationResult {
  valid: boolean;
  error?: string;
  isProtected?: boolean;
}

/**
 * 按操作类型生成给模型看的措辞。
 * 这段文案不是给人看的提示，而是发给 LLM 的 tool 消息内容，
 * 所以必须说清楚"不要重试 + 应该让用户手动处理"。
 */
const OPERATION_WORDING: Record<FileOperation, { past: string; gerund: string }> = {
  write: { past: "modified", gerund: "editing" },
  delete: { past: "deleted", gerund: "deletion" },
};

/**
 * 祖先目录检查：沿 parentId 向上，命中 PROTECTED_DIR_NAMES 就拒绝。
 *
 * 文件操作和目录操作共用这一段，避免两处各写一遍导致规则漂移。
 * 注意这是唯一一个需要查数据库的检查（异步、逐层递归），
 * 所以调用方必须把它放在同步检查之后，让便宜的检查先失败。
 */
const rejectIfAncestorProtected = async (
  internalKey: string,
  parentId: Id<"files"> | undefined | null,
  wording: { past: string; gerund: string },
  cache?: ProtectedDirCache
): Promise<ValidationResult | null> => {
  if (!parentId) {
    return null;
  }

  const inProtectedDir = await asyncCheckPathInProtectedDir(
    internalKey,
    parentId,
    cache
  );
  if (!inProtectedDir) {
    return null;
  }

  return {
    valid: false,
    isProtected: true,
    error: `Cannot ${wording.past} files in protected directories. This is a security restriction. DO NOT retry - inform the user that manual ${wording.gerund} is required.`,
  };
};

/**
 * 文件级操作的统一校验管道。
 *
 * 改内容 / 新建 / 重命名 / 删除 —— 所有针对"某个具体文件"的写操作都必须走这里，
 * 不允许某个工具自己拼一套检查。
 *
 * 为什么合并（修复点）：
 *   此前 validateFilePath 走了扩展名白名单，validateFileDeletion 没走，
 *   结果是 AI 改不了 .sh 脚本、却能把它删掉 —— 删除比修改更不可逆，
 *   规则反而更松。合并成一条管道后，三类检查对所有文件操作一致生效。
 *
 * 校验顺序按成本从低到高：
 *   ① 文件名黑名单  —— 同步正则，成本≈0
 *   ② 扩展名白名单  —— 同步字符串，成本≈0
 *   ③ 祖先目录黑名单 —— 异步递归查库，最贵，放最后
 * 这样 package.json 这类请求在第一层就被拦下，不会白跑数据库。
 */
export const validateFileOperation = async ({
  internalKey,
  fileName,
  parentId,
  operation,
  cache,
}: {
  internalKey: string;
  fileName: string;
  parentId?: Id<"files"> | null;
  operation: FileOperation;
  /** 批量操作时传入，用于复用祖先目录查询结果 */
  cache?: ProtectedDirCache;
}): Promise<ValidationResult> => {
  const wording = OPERATION_WORDING[operation];

  // ① 文件名黑名单
  if (isFileNameProtected(fileName)) {
    return {
      valid: false,
      isProtected: true,
      error: `File "${fileName}" is protected and cannot be ${wording.past}. This is a critical system file. DO NOT retry - inform the user that manual ${wording.gerund} is required.`,
    };
  }

  // ② 扩展名白名单（删除同样必须校验）
  if (!isFileExtensionAllowed(fileName)) {
    return {
      valid: false,
      error: `File extension not allowed, so this file cannot be ${wording.past}. Allowed extensions: ${ALLOWED_FILE_EXTENSIONS.join(', ')}`,
    };
  }

  // ③ 祖先目录黑名单
  const ancestorRejection = await rejectIfAncestorProtected(
    internalKey,
    parentId,
    wording,
    cache
  );

  return ancestorRejection ?? { valid: true };
};

/**
 * 写入 / 修改文件内容 / 重命名。
 * 保留原函数名，调用方（update-file、create-files、rename-file）无需改动。
 */
export const validateFilePath = async (
  internalKey: string,
  fileName: string,
  parentId?: Id<"files"> | null,
  cache?: ProtectedDirCache
): Promise<ValidationResult> =>
  validateFileOperation({ internalKey, fileName, parentId, operation: "write", cache });

/**
 * 删除文件。
 * 与写入共用同一条管道 —— 这是本次修复的核心：删除不再比修改更宽松。
 */
export const validateFileDeletion = async (
  internalKey: string,
  fileName: string,
  parentId?: Id<"files"> | null,
  cache?: ProtectedDirCache
): Promise<ValidationResult> =>
  validateFileOperation({ internalKey, fileName, parentId, operation: "delete", cache });

/**
 * 新建目录 / 重命名目录。
 *
 * 目录没有扩展名，因此不走扩展名白名单；但"目录名黑名单"和"祖先目录检查"
 * 与文件操作共用同一套实现（rejectIfAncestorProtected）。
 */
export const validateFolderPath = async (
  internalKey: string,
  folderName: string,
  parentId?: Id<"files"> | null,
  cache?: ProtectedDirCache
): Promise<ValidationResult> => {
  if (isDirNameProtected(folderName)) {
    return {
      valid: false,
      isProtected: true,
      error: `Folder "${folderName}" is protected and cannot be created. This is a security restriction. DO NOT retry - inform the user that manual editing is required.`,
    };
  }

  const ancestorRejection = await rejectIfAncestorProtected(internalKey, parentId, {
    past: "create folders in",
    gerund: "editing",
  }, cache);

  return ancestorRejection ?? { valid: true };
};