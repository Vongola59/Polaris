import { useCallback, useEffect, useRef, useState } from "react";
import { WebContainer } from "@webcontainer/api";

import { 
  buildFileTree,
  getFilePath
} from "@/features/preview/utils/file-tree";
import { useFiles } from "@/features/projects/hooks/use-files";

import { Id } from "../../../../convex/_generated/dataModel";

// Singleton WebContainer instance
let webcontainerInstance: WebContainer | null = null;
let bootPromise: Promise<WebContainer> | null = null;

// Terminal output maximum length (50KB)
const MAX_TERMINAL_OUTPUT = 50 * 1024;

// File sync debounce delay (300ms)
const FILE_SYNC_DEBOUNCE_MS = 300;

const isExpectedAbort = (error: unknown): boolean => {
  if (!(error instanceof Error)) return false;
  const message = error.message.toLowerCase();
  return error.name === "AbortError" || message.includes("aborted");
};

const getWebContainer = async (): Promise<WebContainer> => {
  if (webcontainerInstance) {
    return webcontainerInstance;
  }

  if (!bootPromise) {
    bootPromise = WebContainer.boot({ coep: "credentialless" });
  }

  webcontainerInstance = await bootPromise;
  return webcontainerInstance;
};

const teardownWebContainer = () => {
  if (webcontainerInstance) {
    webcontainerInstance.teardown();
    webcontainerInstance = null;
  }
  bootPromise = null;
};

interface UseWebContainerProps {
  projectId: Id<"projects">;
  enabled: boolean;
  settings?: {
    installCommand?: string;
    devCommand?: string;
  };
};

export const useWebContainer = ({
  projectId,
  enabled,
  settings,
}: UseWebContainerProps) => {
  const [status, setStatus] = useState<
    "idle" | "booting" | "installing" | "running" | "error"
  >("idle");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [restartKey, setRestartKey] = useState(0);
  const [terminalOutput, setTerminalOutput] = useState("");

  const containerRef = useRef<WebContainer | null>(null);
  const hasStartedRef = useRef(false);
  const syncTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastFileContentsRef = useRef<Map<string, string>>(new Map());

  // Fetch files from Convex (auto-updates on changes)
  const files = useFiles(projectId);

  // Safely append terminal output with length limit
  const appendOutput = useCallback((data: string) => {
    setTerminalOutput((prev) => {
      const combined = prev + data;
      if (combined.length > MAX_TERMINAL_OUTPUT) {
        // Keep only the last MAX_TERMINAL_OUTPUT bytes
        const overflow = combined.length - MAX_TERMINAL_OUTPUT;
        const cutIndex = combined.indexOf("\n", overflow) || overflow;
        return combined.slice(cutIndex);
      }
      return combined;
    });
  }, []);

  // Initial boot and mount
  useEffect(() => {
    if (!enabled || !files || files.length === 0 || hasStartedRef.current) {
      return;
    }

    hasStartedRef.current = true;
    let disposed = false;

    const start = async () => {
      try {
        if (disposed) return;

        // Check browser compatibility before booting
        const hasSharedArrayBuffer = typeof SharedArrayBuffer !== "undefined";
        const hasWasm = typeof WebAssembly === "object";
        const hasServiceWorker = "serviceWorker" in navigator;
        if (!hasSharedArrayBuffer || !hasWasm || !hasServiceWorker) {
          if (disposed) return;
          setError(
            "WebContainer is not supported in this browser. Please use Chrome or Edge for the best experience."
          );
          setStatus("error");
          return;
        }

        setStatus("booting");
        setError(null);
        setTerminalOutput("");
        lastFileContentsRef.current.clear();

        const container = await getWebContainer();
        containerRef.current = container;

        const fileTree = buildFileTree(files);
        await container.mount(fileTree);

        // Cache initial file contents for later comparison
        for (const file of files) {
          if (file.type === "file" && file.content) {
            lastFileContentsRef.current.set(file._id, file.content);
          }
        }

        container.on("server-ready", (_port, url) => {
          if (disposed) return;
          setPreviewUrl(url);
          setStatus("running");
        });

        setStatus("installing");

        // Parse install command (default: npm install)
        const installCmd = settings?.installCommand || "npm install";
        const [installBin, ...installArgs] = installCmd.split(" ");
        appendOutput(`$ ${installCmd}\n`)
        const installProcess = await container.spawn(installBin, installArgs);
        installProcess.output.pipeTo(
          new WritableStream({
            write(data) {
              if (!disposed) {
                appendOutput(data);
              }
            },
          })
        ).catch((error) => {
          if (!isExpectedAbort(error)) {
            appendOutput(`\n[install stream error] ${String(error)}\n`);
          }
        });
        const installExitCode = await installProcess.exit;
        if (disposed) return;

        if (installExitCode !== 0) {
          throw new Error(
            `${installCmd} failed with code ${installExitCode}`
          );
        }

        // Parse dev command (default: npm run dev)
        const devCmd = settings?.devCommand || "npm run dev";
        const [devBin, ...devArgs] = devCmd.split(" ");
        appendOutput(`\n$ ${devCmd}\n`);
        const devProcess = await container.spawn(devBin, devArgs);
        devProcess.output.pipeTo(
          new WritableStream({
            write(data) {
              if (!disposed) {
                appendOutput(data);
              }
            },
          })
        ).catch((error) => {
          if (!isExpectedAbort(error)) {
            appendOutput(`\n[dev stream error] ${String(error)}\n`);
          }
        });

        void devProcess.exit
          .then((exitCode) => {
            if (disposed || exitCode === 0) {
              return;
            }
            appendOutput(`\n[dev exited] code ${exitCode}\n`);
          })
          .catch((error) => {
            if (!isExpectedAbort(error)) {
              appendOutput(`\n[dev exit error] ${String(error)}\n`);
            }
          });
      } catch (error) {
        if (disposed && isExpectedAbort(error)) {
          return;
        }
        if (isExpectedAbort(error)) {
          setStatus("idle");
          return;
        }
        if (disposed) return;
        setError(error instanceof Error ? error.message : "Unknown error");
        setStatus("error");
      }
    };

    start();

    return () => {
      disposed = true;
    };
  }, [
    enabled,
    files,
    restartKey,
    settings?.devCommand,
    settings?.installCommand,
    appendOutput,
  ]);

  // Sync file changes (hot-reload) with debounce
  useEffect(() => {
    const container = containerRef.current;
    if (!container || !files || status !== "running") return;

    // Clear previous timeout if exists
    if (syncTimeoutRef.current) {
      clearTimeout(syncTimeoutRef.current);
    }

    syncTimeoutRef.current = setTimeout(() => {
      const filesMap = new Map(files.map((f) => [f._id, f]));
      const changes: { filePath: string; content: string }[] = [];

      for (const file of files) {
        if (file.type !== "file" || file.storageId || !file.content) continue;

        // Only sync if content actually changed
        const previousContent = lastFileContentsRef.current.get(file._id);
        if (previousContent === file.content) continue;

        // Update cache
        lastFileContentsRef.current.set(file._id, file.content);

        const filePath = getFilePath(file, filesMap);
        changes.push({ filePath, content: file.content });
      }

      // Batch write files
      if (changes.length > 0) {
        void Promise.all(
          changes.map(({ filePath, content }) =>
            container.fs.writeFile(filePath, content)
          )
        );
      }
    }, FILE_SYNC_DEBOUNCE_MS);

    return () => {
      if (syncTimeoutRef.current) {
        clearTimeout(syncTimeoutRef.current);
      }
    };
  }, [files, status]);

  // Reset refs/container when disabled; UI state is masked in the return payload.
  useEffect(() => {
    if (!enabled) {
      teardownWebContainer();
      containerRef.current = null;
      hasStartedRef.current = false;
      lastFileContentsRef.current.clear();
      if (syncTimeoutRef.current) {
        clearTimeout(syncTimeoutRef.current);
      }
    }
  }, [enabled]);

  // Restart the entire WebContainer process
  const restart = useCallback(() => {
    teardownWebContainer();
    containerRef.current = null;
    hasStartedRef.current = false;
    lastFileContentsRef.current.clear();
    if (syncTimeoutRef.current) {
      clearTimeout(syncTimeoutRef.current);
    }
    setStatus("idle");
    setPreviewUrl(null);
    setError(null);
    setRestartKey((k) => k + 1);
  }, []);

  return {
    status: enabled ? status : "idle",
    previewUrl: enabled ? previewUrl : null,
    error: enabled ? error : null,
    restart,
    terminalOutput,
  };
};
