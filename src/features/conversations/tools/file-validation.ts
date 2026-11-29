/**
 * 纯输入校验，不再包含任何“哪个文件名不能碰”的白名单。
 *
 * 安全边界已经转移到审批：修改/删除/重命名都会生成 pending change，
 * 由用户确认。这里只负责：
 * - 名称格式（不能带路径分隔符、不能为空/超长）
 * - 文本工具的二进制扩展名提示
 * - 单文件/单批/单次读取的大小上限
 */

export const MAX_FILE_BYTES = 512 * 1024;
export const MAX_BATCH_FILES = 30;
export const MAX_BATCH_BYTES = 1024 * 1024;
export const MAX_READ_FILES = 8;
export const MAX_READ_CHARS = 60_000;
export const MAX_LISTED_FILES = 2_000;

export const getByteLength = (value: string): number =>
  new TextEncoder().encode(value).byteLength;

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

export const hasBinaryExtension = (fileName: string): boolean => {
  const lower = fileName.toLowerCase();
  return BINARY_EXTENSIONS.some((extension) => lower.endsWith(extension));
};

export const validateEntryName = (name: string): string | null => {
  if (!name.trim()) return "名称不能为空";
  if (name.length > 255) return "名称过长（最多 255 字符）";
  if (name === "." || name === "..") return `名称 "${name}" 不合法`;
  if (/[\/\\\0]/.test(name)) {
    return "名称不能包含路径分隔符；请使用叶子名称，并把文件夹 ID 作为 parentId";
  }
  if (/[\u0000-\u001f]/.test(name)) return "名称不能包含控制字符";
  return null;
};
