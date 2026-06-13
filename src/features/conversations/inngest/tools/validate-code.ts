import { z } from "zod";
import { createTool } from "@inngest/agent-kit";
import { convex } from "@/lib/convex-client";
import { api } from "../../../../../convex/_generated/api";
import { Id } from "../../../../../convex/_generated/dataModel";

interface ValidationResult {
  valid: boolean;
  errors?: string[];
  warnings?: string[];
}

// TypeScript/JavaScript syntax validation using acorn
export const validateJSSyntax = (code: string): ValidationResult => {
  // Basic JavaScript syntax check using Function constructor
  try {
    new Function(code);
    return { valid: true };
  } catch (error) {
    return {
      valid: false,
      errors: [error instanceof Error ? error.message : "Invalid JS syntax"],
    };
  }
};

// JSON validation
export const validateJSON = (code: string): ValidationResult => {
  try {
    JSON.parse(code);
    return { valid: true };
  } catch (error) {
    if (error instanceof SyntaxError) {
      return {
        valid: false,
        errors: [error.message],
      };
    }
    return {
      valid: false,
      errors: ["Invalid JSON format"],
    };
  }
};

// TypeScript type checking (basic validation)
export const validateTypeScript = (code: string): ValidationResult => {
  const errors: string[] = [];
  const warnings: string[] = [];

  // Check for common TypeScript issues
  const lines = code.split("\n");

  lines.forEach((line, index) => {
    const lineNum = index + 1;

    // Check for unused interfaces
    if (line.includes("interface ") && !line.includes("export")) {
      warnings.push(`Line ${lineNum}: Non-exported interface detected - consider exporting or using 'type' instead`);
    }

    // Check for any type
    if (line.includes(": any") || line.includes(":any")) {
      warnings.push(`Line ${lineNum}: Avoid using 'any' type - use specific types instead`);
    }

    // Check for unsafe equality
    if (line.includes("==") && !line.includes("===") && !line.includes("!==") && !line.includes("!=")) {
      warnings.push(`Line ${lineNum}: Use '===' instead of '==' for strict equality`);
    }

    // Check for console.log in production code (optional warning)
    if (line.includes("console.log") || line.includes("console.warn") || line.includes("console.error")) {
      warnings.push(`Line ${lineNum}: Console statement detected - remove for production code`);
    }

    // Check for TODO/FIXME without proper handling
    if (line.includes("TODO") || line.includes("FIXME")) {
      warnings.push(`Line ${lineNum}: TODO/FIXME comment detected - ensure this is tracked`);
    }

    // Check for empty catch blocks
    if (line.includes("catch") && lines[index + 1]?.trim() === "}") {
      warnings.push(`Line ${lineNum}: Empty catch block - add error handling logic`);
    }

    // Check for commented out code
    if (line.trim().startsWith("//") && (line.includes("code") || line.includes("function") || line.includes("const") || line.includes("let"))) {
      warnings.push(`Line ${lineNum}: Commented out code detected - remove if not needed`);
    }
  });

  // Check for mismatched brackets (basic check)
  const openBrackets = (code.match(/[{[(]/g) || []).length;
  const closeBrackets = (code.match(/[}\])]/g) || []).length;
  if (openBrackets !== closeBrackets) {
    errors.push(`Mismatched brackets: ${openBrackets} opening vs ${closeBrackets} closing`);
  }

  // Check for missing exports in TypeScript files (warning for files with components)
  if (code.includes("function ") && !code.includes("export")) {
    warnings.push("File contains non-exported functions - consider exporting for reusability");
  }

  // Basic TypeScript syntax check using Function constructor
  // Note: This won't catch TypeScript-specific errors, just basic JS syntax
  try {
    // Strip TypeScript-specific syntax for basic JS parsing
    const jsCode = code
      .replace(/:\s*\w+/g, "") // Remove type annotations
      .replace(/interface\s+\w+\s*{[^}]*}/g, "") // Remove interface declarations
      .replace(/type\s+\w+\s*=[^;]+;/g, ""); // Remove type declarations

    new Function(jsCode);
  } catch (error) {
    // Only report syntax errors that are real JS errors
    const errorMsg = error instanceof Error ? error.message : "Unknown syntax error";
    if (!errorMsg.includes("Unexpected token ':'")) {
      errors.push(`Syntax error: ${errorMsg}`);
    }
  }

  return {
    valid: errors.length === 0,
    errors: errors.length > 0 ? errors : undefined,
    warnings: warnings.length > 0 ? warnings : undefined,
  };
};

// Validate file content based on extension
export const validateFileContent = (
  fileName: string,
  content: string
): ValidationResult => {
  const ext = fileName.includes(".") ? fileName.split(".").pop()?.toLowerCase() : "";

  switch (ext) {
    case "json":
      return validateJSON(content);

    case "ts":
    case "tsx":
      return validateTypeScript(content);

    case "js":
    case "jsx":
    case "mjs":
      return validateJSSyntax(content);

    case "md":
    case "html":
    case "css":
    case "scss":
    case "svg":
    case "txt":
      // These formats don't need validation
      return { valid: true };

    default:
      return {
        valid: true,
        warnings: [`Unknown file extension: .${ext}`],
      };
  }
};

// Format validation errors into readable message
export const formatValidationResult = (
  fileName: string,
  result: ValidationResult
): string => {
  if (result.valid) {
    if (result.warnings && result.warnings.length > 0) {
      return `${fileName} passed validation with warnings:\n${result.warnings.join("\n")}`;
    }
    return `${fileName} passed validation successfully`;
  }

  const errors = result.errors || [];
  const warnings = result.warnings || [];

  let message = `${fileName} has validation errors:\n${errors.join("\n")}`;

  if (warnings.length > 0) {
    message += `\n\nAdditional warnings:\n${warnings.join("\n")}`;
  }

  return message;
};

// Create the validate-code tool for AI agent
export const createValidateCodeTool = () => {
  return createTool({
    name: "validateCode",
    description:
      "Validate the syntax and basic correctness of code files. Use this to check TypeScript, JavaScript, JSON files before finalizing changes.",
    parameters: z.object({
      files: z.array(
        z.object({
          fileId: z.string().describe("The ID of the file to validate"),
        })
      ).describe("Array of file IDs to validate"),
    }),
    handler: async (params) => {
      const { files } = params;

      if (!files || files.length === 0) {
        return "No files provided for validation";
      }

      const results: string[] = [];

      for (const file of files) {
        try {
          const fileData = await convex.query(api.system.getFileById, {
            internalKey: process.env.POLARIS_CONVEX_INTERNAL_KEY!,
            fileId: file.fileId as Id<"files">,
          });

          if (!fileData) {
            results.push(`[ERROR] File ${file.fileId} not found`);
            continue;
          }

          if (fileData.type === "folder") {
            results.push(`[SKIP] ${fileData.name} is a folder`);
            continue;
          }

          if (!fileData.content) {
            results.push(`[SKIP] ${fileData.name} has no content to validate`);
            continue;
          }

          const validationResult = validateFileContent(
            fileData.name,
            fileData.content
          );
          const message = formatValidationResult(fileData.name, validationResult);
          results.push(message);
        } catch (error) {
          results.push(
            `[ERROR] Failed to validate ${file.fileId}: ${error instanceof Error ? error.message : "Unknown error"
            }`
          );
        }
      }

      return results.join("\n\n");
    },
  });
};
