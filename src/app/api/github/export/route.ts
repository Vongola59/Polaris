import { z } from "zod";
import { NextResponse } from "next/server";
import { auth, clerkClient } from "@clerk/nextjs/server";
import { Octokit } from "octokit";
import { Agent } from "https";

import { inngest } from "@/inngest/client";

const requestSchema = z.object({
  projectId: z.string(),
  repoName: z.string().min(1).max(100),
  visibility: z.enum(["public", "private"]).default("private"),
  description: z.string().max(350).optional(),
});

export async function POST(request: Request) {
  const { userId } = await auth();

  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json();
  const { projectId, repoName, visibility, description } = requestSchema.parse(body);

  console.log("Export request received:", { projectId, repoName, visibility });

  const client = await clerkClient();
  const tokens = await client.users.getUserOauthAccessToken(userId, "github");
  const requiredScopes =
    visibility === "private" ? ["repo"] : ["public_repo", "repo"];

  const tokenWithScope = tokens.data.find(
    (token) =>
      Boolean(token.token) &&
      requiredScopes.some((scope) => token.scopes?.includes(scope))
  );

  const githubToken =
    tokenWithScope?.token ?? tokens.data.find((token) => token.token)?.token;

  if (!githubToken) {
    return NextResponse.json(
      { error: "GitHub not connected. Please reconnect your GitHub account." },
      { status: 400 }
    );
  }

  const allowInsecureTls =
    process.env.NODE_ENV !== "production" &&
    process.env.ALLOW_INSECURE_GITHUB_TLS === "true";

  const octokit = new Octokit({
    auth: githubToken,
    request: allowInsecureTls
      ? {
          agent: new Agent({
            rejectUnauthorized: false,
          }),
        }
      : undefined,
  });

  let grantedScopes: string[] = [];

  try {
    const { headers } = await octokit.rest.users.getAuthenticated();
    const scopesHeader = headers["x-oauth-scopes"];
    const rawScopes = Array.isArray(scopesHeader)
      ? scopesHeader.join(",")
      : scopesHeader;

    grantedScopes = (rawScopes || "")
      .split(",")
      .map((scope) => scope.trim())
      .filter(Boolean);
  } catch {
    return NextResponse.json(
      {
        error:
          "Unable to validate GitHub token. Please reconnect GitHub and try again.",
      },
      { status: 400 }
    );
  }

  const hasRequiredScope = requiredScopes.some((scope) =>
    grantedScopes.includes(scope)
  );

  if (!hasRequiredScope) {
    console.error("Missing scope. Granted:", grantedScopes, "Required:", requiredScopes);
    return NextResponse.json(
      {
        error:
          visibility === "private"
            ? "GitHub token missing `repo` scope. Reconnect GitHub and grant repository access."
            : "GitHub token missing `public_repo` scope. Reconnect GitHub and grant repository access.",
      },
      { status: 400 }
    );
  }

  const internalKey = process.env.POLARIS_CONVEX_INTERNAL_KEY;

  if (!internalKey) {
    console.error("Missing POLARIS_CONVEX_INTERNAL_KEY");
    return NextResponse.json(
      { error: "Server configuration error" },
      { status: 500 }
    );
  }

  console.log("Sending event to Inngest...");
  const event = await inngest.send({
    name: "github/export.repo",
    data: {
      projectId,
      repoName,
      visibility,
      description,
      githubToken,
      internalKey,
    },
  });

  console.log("Inngest event sent:", event.ids);

  return NextResponse.json({ 
    success: true, 
    projectId, 
    eventId: event.ids[0]
  });
};
