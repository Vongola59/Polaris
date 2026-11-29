"use client";

import { useEffect } from "react";
import { RotateCcwIcon } from "lucide-react";

export default function ProjectError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Project route error:", error);
  }, [error]);

  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
      <h2 className="text-base font-medium">项目加载失败</h2>
      <p className="max-w-md text-sm text-muted-foreground">
        {error.message || "发生了未知错误，可以重试或返回项目列表。"}
      </p>
      <button
        onClick={() => reset()}
        className="mt-2 inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm hover:bg-accent"
      >
        <RotateCcwIcon className="size-3.5" />
        重试
      </button>
    </div>
  );
}