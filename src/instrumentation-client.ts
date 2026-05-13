// This file configures the initialization of Sentry on the client.
// The added config here will be used whenever a users loads a page in their browser.
// https://docs.sentry.io/platforms/javascript/guides/nextjs/

import * as Sentry from "@sentry/nextjs";

const isExpectedAbortReason = (reason: unknown): boolean => {
  if (reason instanceof Error) {
    const message = reason.message.toLowerCase();
    return reason.name === "AbortError" || message.includes("process aborted") || message.includes("aborted");
  }

  if (typeof reason === "string") {
    const message = reason.toLowerCase();
    return message.includes("process aborted") || message.includes("aborted");
  }

  if (typeof reason === "object" && reason !== null) {
    const maybeError = reason as { message?: unknown; name?: unknown };
    const message = typeof maybeError.message === "string"
      ? maybeError.message.toLowerCase()
      : "";
    const name = typeof maybeError.name === "string"
      ? maybeError.name
      : "";

    return name === "AbortError" || message.includes("process aborted") || message.includes("aborted");
  }

  return false;
};

Sentry.init({
  enabled: process.env.NODE_ENV === "production",
  dsn: "https://5a5ad5d9846faece0a4727540f810281@o4510149980258304.ingest.de.sentry.io/4510621155983440",

  // Add optional integrations for additional features
  integrations: [Sentry.replayIntegration()],

  // Define how likely traces are sampled. Adjust this value in production, or use tracesSampler for greater control.
  tracesSampleRate: 1,
  // Enable logs to be sent to Sentry
  enableLogs: true,

  // Define how likely Replay events are sampled.
  // This sets the sample rate to be 10%. You may want this to be 100% while
  // in development and sample at a lower rate in production
  replaysSessionSampleRate: 0.1,

  // Define how likely Replay events are sampled when an error occurs.
  replaysOnErrorSampleRate: 1.0,

  // Enable sending user PII (Personally Identifiable Information)
  // https://docs.sentry.io/platforms/javascript/guides/nextjs/configuration/options/#sendDefaultPii
  sendDefaultPii: true,
});

if (typeof window !== "undefined") {
  const scopedWindow = window as Window & {
    __POLARIS_ABORT_FILTER_ATTACHED__?: boolean;
  };

  if (!scopedWindow.__POLARIS_ABORT_FILTER_ATTACHED__) {
    scopedWindow.__POLARIS_ABORT_FILTER_ATTACHED__ = true;

    window.addEventListener("unhandledrejection", (event) => {
      if (isExpectedAbortReason(event.reason)) {
        event.preventDefault();
      }
    });
  }
}

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
