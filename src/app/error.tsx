"use client";

import { useEffect } from "react";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("App error:", error);
  }, [error]);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 p-8 text-center">
      <h2 className="text-base font-medium">页面出错了</h2>
      <p className="max-w-md text-sm text-muted-foreground">
        {error.message || "请刷新页面重试。"}
      </p>
      <button
        onClick={() => reset()}
        className="mt-2 rounded-md border px-3 py-1.5 text-sm hover:bg-accent"
      >
        重试
      </button>
    </div>
  );
}