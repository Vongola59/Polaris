"use client";

import { useEffect } from "react";

import { 
  Authenticated, 
  Unauthenticated,
  ConvexReactClient,
  AuthLoading, 
} from "convex/react";
import { ClerkProvider, useAuth } from "@clerk/nextjs";
import { ConvexProviderWithClerk } from "convex/react-clerk";

import { UnauthenticatedView } from "@/features/auth/components/unauthenticated-view";
import { AuthLoadingView } from "@/features/auth/components/auth-loading-view";

import { ThemeProvider } from "./theme-provider";

const convex = new ConvexReactClient(process.env.NEXT_PUBLIC_CONVEX_URL!);

const isExpectedAbortReason = (reason: unknown): boolean => {
  if (reason instanceof Error) {
    const message = reason.message.toLowerCase();
    return (
      reason.name === "AbortError" ||
      message.includes("process aborted") ||
      message.includes("aborted")
    );
  }

  if (typeof reason === "string") {
    const message = reason.toLowerCase();
    return message.includes("process aborted") || message.includes("aborted");
  }

  if (typeof reason === "object" && reason !== null) {
    const maybeError = reason as { message?: unknown; name?: unknown };
    const message =
      typeof maybeError.message === "string"
        ? maybeError.message.toLowerCase()
        : "";
    const name = typeof maybeError.name === "string" ? maybeError.name : "";

    return (
      name === "AbortError" ||
      message.includes("process aborted") ||
      message.includes("aborted")
    );
  }

  return false;
};

export const Providers = ({ children }: { children: React.ReactNode }) => {
  useEffect(() => {
    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      if (isExpectedAbortReason(event.reason)) {
        event.preventDefault();
      }
    };

    const onWindowError = (event: ErrorEvent) => {
      if (isExpectedAbortReason(event.error ?? event.message)) {
        event.preventDefault();
      }
    };

    window.addEventListener("unhandledrejection", onUnhandledRejection);
    window.addEventListener("error", onWindowError);

    return () => {
      window.removeEventListener("unhandledrejection", onUnhandledRejection);
      window.removeEventListener("error", onWindowError);
    };
  }, []);

  return (
    <ClerkProvider>
      <ConvexProviderWithClerk client={convex} useAuth={useAuth}>
         <ThemeProvider
          attribute="class"
          defaultTheme="dark"
          enableSystem
          disableTransitionOnChange
        >
          <Authenticated>
            {children}
          </Authenticated>
          <Unauthenticated>
            <UnauthenticatedView />
          </Unauthenticated>
          <AuthLoading>
            <AuthLoadingView />
          </AuthLoading>
        </ThemeProvider>
      </ConvexProviderWithClerk>
    </ClerkProvider>
  );
};
