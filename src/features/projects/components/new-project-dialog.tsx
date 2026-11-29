"use client";

import { useState } from "react";
import ky from "ky";
import { toast } from "sonner";
import { useRouter } from "next/navigation";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

import { INITIAL_PROMPT_STORAGE_KEY } from "@/features/conversations/constants";

import { Id } from "../../../../convex/_generated/dataModel";

interface NewProjectDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export const NewProjectDialog = ({
  open,
  onOpenChange,
}: NewProjectDialogProps) => {
  const router = useRouter();
  const [input, setInput] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async () => {
    const prompt = input.trim();
    if (!prompt || isSubmitting) return;

    setIsSubmitting(true);

    try {
      const { projectId, conversationId } = await ky
        .post("/api/projects/create-with-prompt", {
          json: { prompt },
        })
        .json<{
          projectId: Id<"projects">;
          conversationId: Id<"conversations">;
        }>();

      // 项目页侧栏读到后会自动发送这条 prompt
      sessionStorage.setItem(
        INITIAL_PROMPT_STORAGE_KEY,
        JSON.stringify({ projectId, conversationId, prompt })
      );

      onOpenChange(false);
      setInput("");
      router.push(`/projects/${projectId}`);
    } catch {
      toast.error("Unable to create project");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>What do you want to build?</DialogTitle>
          <DialogDescription>
            Describe the project, Polaris will create the files for you.
          </DialogDescription>
        </DialogHeader>

        <Textarea
          autoFocus
          value={input}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              void handleSubmit();
            }
          }}
          placeholder="Ask Polaris to build..."
          rows={4}
          disabled={isSubmitting}
          className="resize-none"
        />

        <div className="flex justify-end">
          <Button
            onClick={() => void handleSubmit()}
            disabled={!input.trim() || isSubmitting}
          >
            {isSubmitting ? "Creating..." : "Create project"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};