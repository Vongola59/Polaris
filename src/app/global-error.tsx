"use client";

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body>
        <div className="flex min-h-screen flex-col items-center justify-center gap-4 p-8">
          <h1 className="text-lg font-medium">Something went wrong</h1>
          <p className="max-w-md text-center text-sm text-muted-foreground">
            An unexpected error occurred. You can try again, or go back to the
            projects page.
          </p>
          <button
            onClick={() => reset()}
            className="rounded-md border px-3 py-1.5 text-sm hover:bg-accent"
          >
            Try again
          </button>
        </div>
      </body>
    </html>
  );
}