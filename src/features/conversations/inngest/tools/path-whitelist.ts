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

export const asyncCheckPathInProtectedDir = async (
  internalKey: string,
  parentId: Id<"files"> | undefined
): Promise<boolean> => {
  if (!parentId) {
    return false;
  }

  try {
    const parent = await convex.query(api.system.getFileById, {
      internalKey,
      fileId: parentId,
    });

    if (!parent) {
      return false;
    }

    if (isDirNameProtected(parent.name)) {
      return true;
    }

    if (parent.parentId) {
      return asyncCheckPathInProtectedDir(internalKey, parent.parentId);
    }

    return false;
  } catch {
    return false;
  }
};

export const validateFilePath = async (
  internalKey: string,
  fileName: string,
  parentId?: Id<"files"> | null
): Promise<{ valid: boolean; error?: string; isProtected?: boolean }> => {
  if (isFileNameProtected(fileName)) {
    return {
      valid: false,
      isProtected: true,
      error: `File "${fileName}" is protected and cannot be modified. This is a critical system file. DO NOT retry - inform the user that manual editing is required.`,
    };
  }

  if (!isFileExtensionAllowed(fileName)) {
    return {
      valid: false,
      error: `File extension not allowed. Allowed extensions: ${ALLOWED_FILE_EXTENSIONS.join(', ')}`,
    };
  }

  if (parentId) {
    const inProtectedDir = await asyncCheckPathInProtectedDir(
      internalKey,
      parentId
    );
    if (inProtectedDir) {
      return {
        valid: false,
        isProtected: true,
        error: "Cannot modify files in protected directories. This is a security restriction. DO NOT retry - inform the user that manual editing is required.",
      };
    }
  }

  return { valid: true };
};

export const validateFolderPath = async (
  internalKey: string,
  folderName: string,
  parentId?: Id<"files"> | null
): Promise<{ valid: boolean; error?: string; isProtected?: boolean }> => {
  if (isDirNameProtected(folderName)) {
    return {
      valid: false,
      isProtected: true,
      error: `Folder "${folderName}" is protected and cannot be created. This is a security restriction. DO NOT retry - inform the user that manual editing is required.`,
    };
  }

  if (parentId) {
    const inProtectedDir = await asyncCheckPathInProtectedDir(
      internalKey,
      parentId
    );
    if (inProtectedDir) {
      return {
        valid: false,
        isProtected: true,
        error: "Cannot create folders in protected directories. This is a security restriction. DO NOT retry - inform the user that manual editing is required.",
      };
    }
  }

  return { valid: true };
};

export const validateFileDeletion = async (
  internalKey: string,
  fileName: string,
  parentId?: Id<"files"> | null
): Promise<{ valid: boolean; error?: string; isProtected?: boolean }> => {
  if (isFileNameProtected(fileName)) {
    return {
      valid: false,
      isProtected: true,
      error: `Cannot delete protected file "${fileName}". This is a critical system file. DO NOT retry - inform the user that manual deletion is not allowed.`,
    };
  }

  if (parentId) {
    const inProtectedDir = await asyncCheckPathInProtectedDir(
      internalKey,
      parentId
    );
    if (inProtectedDir) {
      return {
        valid: false,
        isProtected: true,
        error: "Cannot delete files in protected directories. This is a security restriction. DO NOT retry - inform the user that manual deletion is required.",
      };
    }
  }

  return { valid: true };
};