import { z } from "zod";
import { createTool } from "@inngest/agent-kit";

import { convex } from "@/lib/convex-client";

import { api } from "../../../../../convex/_generated/api";
import { Id } from "../../../../../convex/_generated/dataModel";
import { validateFilePath } from "./path-whitelist";
import { validateFileContent, formatValidationResult } from "./validate-code";

interface UpdateFileToolOptions {
  internalKey: string;
}

const paramsSchema = z.object({
  fileId: z.string().min(1, "File ID is required"),
  content: z.string(),
});

export const createUpdateFileTool = ({
  internalKey,
}: UpdateFileToolOptions) => {
  return createTool({
    name: "updateFile",
    description: "Update the content of an existing file",
    parameters: z.object({
      fileId: z.string().describe("The ID of the file to update"),
      content: z.string().describe("The new content for the file"),
    }),
    handler: async (params, { step: toolStep }) => {
      const parsed = paramsSchema.safeParse(params);
      if (!parsed.success) {
        return `Error: ${parsed.error.issues[0].message}`;
      }

      const { fileId, content } = parsed.data;

      // Validate file exists before running the step
      const file = await convex.query(api.system.getFileById, {
        internalKey,
        fileId: fileId as Id<"files">,
      });


      if (!file) {
        return `Error: File with ID "${fileId}" not found. Use listFiles to get valid file IDs.`;
      }

      if (file.type === "folder") {
        return `Error: "${fileId}" is a folder, not a file. You can only update file contents.`;
      }

      const validation = await validateFilePath(
        internalKey,
        file.name,
        file.parentId || undefined
      );
      if (!validation.valid) {
        return `Error: ${validation.error}`;
      }

      // Validate code syntax before updating
      const syntaxValidation = validateFileContent(file.name, content);
      if (!syntaxValidation.valid) {
        const errorMessage = formatValidationResult(file.name, syntaxValidation);
        return `Validation failed for "${file.name}":\n\n${errorMessage}\n\nPlease fix the errors above and retry with corrected code.`;
      }

      // If there are warnings, log them but still proceed
      if (syntaxValidation.warnings && syntaxValidation.warnings.length > 0) {
        console.warn(`Code validation warnings for ${file.name}:`, syntaxValidation.warnings);
      }

      try {
        return await toolStep?.run("update-file", async () => {
          await convex.mutation(api.system.updateFile, {
            internalKey,
            fileId: fileId as Id<"files">,
            content,
            version: file.version,
          });

          return `File "${file.name}" updated successfully`;
        })
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : "Unknown error";
        
        // Check for version conflict
        if (errorMessage.includes("modified by another user")) {
          return `Error: File "${file.name}" has been modified by another user. Please fetch the latest version and retry.`;
        }
        
        return `Error updating file: ${errorMessage}`;
      }
    }
  });
};
