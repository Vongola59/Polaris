import { withSentryConfig } from "@sentry/nextjs";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { 
            key: "Cross-Origin-Embedder-Policy", value: "credentialless"
          },
          { 
            key: "Cross-Origin-Opener-Policy", value: "same-origin"
          },
        ],
      }
    ];
  }
};

export default withSentryConfig(nextConfig, {
  org: "john-doe-fb",

  project: "polaris",

  silent: !process.env.CI,

  widenClientFileUpload: true,

  tunnelRoute: process.env.NODE_ENV === "production" ? "/monitoring" : undefined,

  webpack: {
    automaticVercelMonitors: true,

    treeshake: {
      removeDebugLogging: true,
    },
  }
});
