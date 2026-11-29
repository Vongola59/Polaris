import { Id } from "../../../../convex/_generated/dataModel";
import { convex } from "@/lib/convex-client";
import { api } from "../../../../convex/_generated/api";

/**
 * AI 文件操作的边界策略。
 *
 * 核心思想：**按操作分策，而不是一张全局黑名单**。
 * 旧实现把所有“配置文件”一律拉黑，结果新项目连 package.json 都建不出来。
 * 现在区分 create / update / delete / rename / read：
 *
 * - create / update：允许创建和修改构建配置（package.json、tsconfig、next.config…），
 *   因为新项目必须要有；修改仍会经过 updateFile 的 diff 审阅。
 * - delete / rename：这些文件受保护，避免 AI 误删/改名把项目搞坏。
 * - read：允许读构建配置，但永远禁止读 .env*。
 * - 所有操作：禁止 .env*、lockfile、依赖目录、二进制扩展名。
 */

export type FileOperation = "create" | "update" | "delete" | "rename" | "read";

export const PROTECTED_DIR_NAMES = [
  "node_modules",
  ".git",
  ".next",
  "dist",
  "build",
  ".cache",
  ".husky",
  ".turbo",
  ".vercel",
];

const SECRET_FILE_PATTERNS = [/^\.env(\..+)?$/i];

const LOCK_FILE_NAMES = [
  "package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "bun.lockb",
  "bun.lock",
];

/** 创建/修改允许，删除/重命名禁止 */
const BUILD_FILE_PATTERNS = [
  /^package\.json$/i,
  /^tsconfig(\..+)?\.json$/i,
  /^next\.config\.(js|ts|mjs|cjs)$/i,
  /^vite\.config\.(js|ts|mjs|cjs)$/i,
  /^postcss\.config\.(js|ts|mjs|cjs)$/i,
  /^tailwind\.config\.(js|ts|mjs|cjs)$/i,
  /^eslint\.config\.(js|ts|mjs|cjs)$/i,
  /^\.eslintrc(\..+)?$/i,
  /^README\.md$/i,
  /^\.gitignore$/i,
];

/** 这些扩展名代表二进制内容，createFiles/updateFile 只接受文本 */
const BINARY_EXTENSIONS = [
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".ico",
  ".bmp",
  ".pdf",
  ".zip",
  ".gz",
  ".tar",
  ".rar",
  ".7z",
  ".exe",
  ".dll",
  ".so",
  ".dylib",
  ".bin",
  ".wasm",
  ".woff",
  ".woff2",
  ".ttf",
  ".otf",
  ".eot",
  ".mp3",
  ".mp4",
  ".mov",
  ".avi",
  ".jar",
  ".class",
];

export const MAX_FILE_BYTES = 512 * 1024;
export const MAX_BATCH_FILES = 30;
export const MAX_BATCH_BYTES = 1024 * 1024;
export const MAX_READ_FILES = 8;
export const MAX_READ_CHARS = 60_000;
export const MAX_LISTED_FILES = 2_000;

export const getByteLength = (value: string): number =>
  new TextEncoder().encode(value).byteLength;

export const isSecretFileName = (fileName: string): boolean =>
  SECRET_FILE_PATTERNS.some((pattern) => pattern.test(fileName));

export const isLockFileName = (fileName: string): boolean =>
  LOCK_FILE_NAMES.includes(fileName.toLowerCase());

export const isBuildFileName = (fileName: string): boolean =>
  BUILD_FILE_PATTERNS.some((pattern) => pattern.test(fileName));

/** 删除 / 重命名时需要保护的文件（构建配置 + 密钥 + lockfile） */
export const isProtectedFromDelete = (fileName: string): boolean =>
  isSecretFileName(fileName) ||
  isLockFileName(fileName) ||
  isBuildFileName(fileName);

export const isDirNameProtected = (dirName: string): boolean =>
  PROTECTED_DIR_NAMES.includes(dirName.toLowerCase());

export const hasBinaryExtension = (fileName: string): boolean => {
  const lower = fileName.toLowerCase();
  return BINARY_EXTENSIONS.some((extension) => lower.endsWith(extension));
};

/**
 * 文件名本身的合法性：不允许路径分隔符、控制字符、"." / ".."、超长。
 * 文件在库里按 ID 存，所以这不是防目录穿越的最后一道锁，
 * 但能挡住 AI 生成 "src/../../x" 这类奇怪名字。
 */
export const validateEntryName = (name: string): string | null => {
  if (!name.trim()) return "Name cannot be empty";
  if (name.length > 255) return "Name is too long (max 255 characters)";
  if (name === "." || name === "..") return `Name "${name}" is not allowed`;
  if (/[\/\\\0]/.test(name)) {
    return "Name cannot contain path separators or null bytes; use a leaf name and pass the folder ID as parentId";
  }
  if (/[\u0000-\u001f]/.test(name)) {
    return "Name cannot contain control characters";
  }
  return null;
};

export type ProtectedDirCache = Map<Id<"files">, boolean>;

export interface ValidationResult {
  valid: boolean;
  error?: string;
  isProtected?: boolean;
}

export const asyncCheckPathInProtectedDir = async (
  internalKey: string,
  parentId: Id<"files"> | undefined,
  cache?: ProtectedDirCache
): Promise<boolean> => {
  if (!parentId) return false;

  const cached = cache?.get(parentId);
  if (cached !== undefined) return cached;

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
      result = await asyncCheckPathInProtectedDir(
        internalKey,
        parent.parentId,
        cache
      );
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

const rejectIfAncestorProtected = async (
  internalKey: string,
  parentId: Id<"files"> | undefined | null,
  operation: FileOperation,
  cache?: ProtectedDirCache
): Promise<ValidationResult | null> => {
  if (!parentId) return null;

  const inProtectedDir = await asyncCheckPathInProtectedDir(
    internalKey,
    parentId,
    cache
  );

  if (!inProtectedDir) return null;

  return {
    valid: false,
    isProtected: true,
    error: `Cannot ${operation} files in protected directories (node_modules, .git, .next, dist, build, .cache). DO NOT retry - tell the user to do it manually.`,
  };
};

const checkName = (fileName: string): ValidationResult | null => {
  const nameError = validateEntryName(fileName);
  if (!nameError) return null;

  return { valid: false, error: `Invalid file name: ${nameError}` };
};

/**
 * 创建文件：允许构建配置，禁止密钥 / lockfile / 二进制扩展名。
 * 这是新项目能正常生成 package.json、tsconfig.json 的关键。
 */
export const validateFileCreate = async ({
  internalKey,
  fileName,
  parentId,
  cache,
}: {
  internalKey: string;
  fileName: string;
  parentId?: Id<"files"> | null;
  cache?: ProtectedDirCache;
}): Promise<ValidationResult> => {
  const nameError = checkName(fileName);
  if (nameError) return nameError;

  if (isSecretFileName(fileName)) {
    return {
      valid: false,
      isProtected: true,
      error: `"${fileName}" is a secret file and cannot be created by AI. DO NOT retry - tell the user to create it manually.`,
    };
  }

  if (isLockFileName(fileName)) {
    return {
      valid: false,
      isProtected: true,
      error: `"${fileName}" is a lockfile and must be generated by the package manager, not by AI. DO NOT retry.`,
    };
  }

  if (hasBinaryExtension(fileName)) {
    return {
      valid: false,
      error: `"${fileName}" looks like a binary file. createFiles only stores text; ask the user to upload binary assets.`,
    };
  }

  const ancestorRejection = await rejectIfAncestorProtected(
    internalKey,
    parentId,
    "create",
    cache
  );

  return ancestorRejection ?? { valid: true };
};

/** 修改文件：与创建同一套策略，但实际写入还要经过 pending change 审阅 */
export const validateFileUpdate = async ({
  internalKey,
  fileName,
  parentId,
  cache,
}: {
  internalKey: string;
  fileName: string;
  parentId?: Id<"files"> | null;
  cache?: ProtectedDirCache;
}): Promise<ValidationResult> => {
  const result = await validateFileCreate({
    internalKey,
    fileName,
    parentId,
    cache,
  });

  if (!result.valid) {
    return {
      ...result,
      error: result.error?.replace("cannot be created", "cannot be modified"),
    };
  }

  return result;
};

/** 删除文件：构建配置、密钥、lockfile 一律保护 */
export const validateFileDelete = async ({
  internalKey,
  fileName,
  parentId,
  cache,
}: {
  internalKey: string;
  fileName: string;
  parentId?: Id<"files"> | null;
  cache?: ProtectedDirCache;
}): Promise<ValidationResult> => {
  const nameError = checkName(fileName);
  if (nameError) return nameError;

  if (isProtectedFromDelete(fileName) || isDirNameProtected(fileName)) {
    return {
      valid: false,
      isProtected: true,
      error: `"${fileName}" is protected and cannot be deleted by AI. DO NOT retry - tell the user to delete it manually if they really want to.`,
    };
  }

  if (hasBinaryExtension(fileName)) {
    return {
      valid: false,
      error: `"${fileName}" is a binary asset; ask the user to remove it manually.`,
    };
  }

  const ancestorRejection = await rejectIfAncestorProtected(
    internalKey,
    parentId,
    "delete",
    cache
  );

  return ancestorRejection ?? { valid: true };
};

/** 重命名：旧名字受保护时拒绝，新名字走创建策略 */
export const validateFileRename = async ({
  internalKey,
  oldName,
  newName,
  parentId,
}: {
  internalKey: string;
  oldName: string;
  newName: string;
  parentId?: Id<"files"> | null;
}): Promise<ValidationResult> => {
  if (isProtectedFromDelete(oldName)) {
    return {
      valid: false,
      isProtected: true,
      error: `"${oldName}" is protected and cannot be renamed by AI. DO NOT retry - tell the user to rename it manually.`,
    };
  }

  return validateFileCreate({
    internalKey,
    fileName: newName,
    parentId,
  });
};

/** 读取文件：允许读配置，但永远禁止读 .env*；同时限制在受保护目录内读取 */
export const validateFileRead = async ({
  internalKey,
  fileName,
  parentId,
  cache,
}: {
  internalKey: string;
  fileName: string;
  parentId?: Id<"files"> | null;
  cache?: ProtectedDirCache;
}): Promise<ValidationResult> => {
  const nameError = checkName(fileName);
  if (nameError) return nameError;

  if (isSecretFileName(fileName)) {
    return {
      valid: false,
      isProtected: true,
      error: `"${fileName}" contains secrets and cannot be read by AI. DO NOT retry - ask the user for the specific non-secret value you need.`,
    };
  }

  const ancestorRejection = await rejectIfAncestorProtected(
    internalKey,
    parentId,
    "read",
    cache
  );

  return ancestorRejection ?? { valid: true };
};
/** 新建目录：禁止受保护目录名与密钥名，其余放行 */
export const validateFolderCreate = async ({
  internalKey,
  folderName,
  parentId,
  cache,
}: {
  internalKey: string;
  folderName: string;
  parentId?: Id<"files"> | null;
  cache?: ProtectedDirCache;
}): Promise<ValidationResult> => {
  const nameError = checkName(folderName);
  if (nameError) return nameError;

  if (isDirNameProtected(folderName)) {
    return {
      valid: false,
      isProtected: true,
      error: `Folder "${folderName}" is a protected dependency/build directory. DO NOT retry.`,
    };
  }

  if (isSecretFileName(folderName)) {
    return {
      valid: false,
      isProtected: true,
      error: `Folder "${folderName}" looks like a secret path. DO NOT retry.`,
    };
  }

  const ancestorRejection = await rejectIfAncestorProtected(
    internalKey,
    parentId,
    "create",
    cache
  );

  return ancestorRejection ?? { valid: true };
};

/** 重命名目录：旧目录名受保护时拒绝，新名字走目录创建策略 */
export const validateFolderRename = async ({
  internalKey,
  oldName,
  newName,
  parentId,
}: {
  internalKey: string;
  oldName: string;
  newName: string;
  parentId?: Id<"files"> | null;
}): Promise<ValidationResult> => {
  if (isDirNameProtected(oldName)) {
    return {
      valid: false,
      isProtected: true,
      error: `Folder "${oldName}" is protected and cannot be renamed. DO NOT retry.`,
    };
  }

  return validateFolderCreate({
    internalKey,
    folderName: newName,
    parentId,
  });
};
