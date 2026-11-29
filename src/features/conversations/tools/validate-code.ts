import ts from "typescript";

/**
 * 写入前的语法门禁。
 *
 * 职责边界（很重要，别扩大）：
 *   ✅ 只做**语法**校验 —— 这段代码能不能被解析
 *   ❌ 不做**类型**检查 —— 那需要整个项目的类型信息（tsc Program + 全部 .d.ts），
 *      单文件、每次写入都跑一次，成本几百毫秒起步，而且此时依赖的文件可能还没生成
 *
 * 为什么必须留这道门禁：
 *   LLM 的输出会被 max_tokens 截断，或者生成到一半失败。
 *   如果不校验就落库，坏文件会一路传到 WebContainer，表现为"预览启动失败"，
 *   用户根本不知道是哪个文件的哪一行。有了门禁，错误直接回给模型让它自己修。
 *
 * 为什么用 typescript 而不是正则/new Function：
 *   旧实现用「剥类型注解 + new Function」+「括号计数」，会误杀正确代码：
 *     - `const x = flag ? 1 : 2`  被剥成 `const x = flag ? 1 2` → 报语法错
 *     - `const re = /[{]/`        花括号被计入括号配对 → 报不配对
 *   误杀比漏检更糟：AI 会去修一个不存在的问题。
 *   ts.transpileModule 是真正的 TS 解析器，只报语法诊断（DiagnosticCategory.Error），
 *   不会碰类型错误，正好符合这里的需求。
 */

export interface ValidationResult {
  valid: boolean;
  errors?: string[];
}

/** 只回传前几条错误，避免一次报上百行把上下文刷爆 */
const MAX_DIAGNOSTICS = 5;

const formatDiagnostic = (diagnostic: ts.Diagnostic): string => {
  const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n");

  if (diagnostic.file && diagnostic.start !== undefined) {
    const { line, character } = diagnostic.file.getLineAndCharacterOfPosition(
      diagnostic.start
    );
    return `Line ${line + 1}, Col ${character + 1}: ${message}`;
  }

  return message;
};

/**
 * 用 TypeScript 自己的解析器做语法校验。
 *
 * transpileModule 只做"解析 + 擦除类型 + 输出 JS"，因此它的 diagnostics
 * 只包含**语法**问题，不会报 `Type 'number' is not assignable to 'string'` 这类类型错——
 * 这正是我们要的：类型检查留给 CI 的 `tsc --noEmit`。
 */
const validateWithTypeScript = (
  fileName: string,
  code: string
): ValidationResult => {
  const result = ts.transpileModule(code, {
    fileName,
    reportDiagnostics: true,
    compilerOptions: {
      jsx: ts.JsxEmit.Preserve,
      target: ts.ScriptTarget.ESNext,
      module: ts.ModuleKind.ESNext,
      allowJs: true,
    },
  });

  const errors = (result.diagnostics ?? [])
    .filter((d) => d.category === ts.DiagnosticCategory.Error)
    .slice(0, MAX_DIAGNOSTICS)
    .map(formatDiagnostic);

  return errors.length > 0 ? { valid: false, errors } : { valid: true };
};

const validateJSON = (code: string): ValidationResult => {
  try {
    JSON.parse(code);
    return { valid: true };
  } catch (error) {
    return {
      valid: false,
      errors: [error instanceof Error ? error.message : "Invalid JSON"],
    };
  }
};

/**
 * 按扩展名分发。未列出的类型（.css/.md/.svg/图片等）直接放行——
 * 它们不是 JS 生态的语法，没有"解析"这回事。
 */
export const validateFileContent = (
  fileName: string,
  content: string
): ValidationResult => {
  const ext = fileName.includes(".")
    ? fileName.split(".").pop()?.toLowerCase()
    : "";

  switch (ext) {
    case "json":
      return validateJSON(content);

    case "ts":
    case "tsx":
    case "js":
    case "jsx":
    case "mjs":
    case "cjs":
      return validateWithTypeScript(fileName, content);

    default:
      return { valid: true };
  }
};

/** 把校验结果拼成给模型看的文本 */
export const formatValidationResult = (
  fileName: string,
  result: ValidationResult
): string => {
  if (result.valid) {
    return `${fileName} passed syntax validation`;
  }

  const errors = result.errors ?? ["Unknown syntax error"];

  return [
    `${fileName} has syntax errors:`,
    ...errors.map((e) => `- ${e}`),
  ].join("\n");
};