import { z } from "zod";
import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";

import { activeStreams } from "@/features/conversations/server/active-streams";
import { convex } from "@/lib/convex-client";

import { api } from "../../../../../convex/_generated/api";
import { Id } from "../../../../../convex/_generated/dataModel";

const requestSchema = z.object({
  projectId: z.string(),
  conversationId: z.string().optional(),
});

/**
 * 停止生成。
 *
 * 两条路径都要走：
 * 1. 通知同进程的 streamText 中止（activeStreams）；
 * 2. 把 Convex 里仍处于 processing 的消息标成 cancelled。
 *
 * 即使服务端进程已经死了（比如 dev server 热重载），第 2 步也能把 UI
 * 从永久 Thinking 里救出来。
 */
export async function POST(request: Request) {
  const { userId } = await auth();

  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const internalKey = process.env.POLARIS_CONVEX_INTERNAL_KEY;

  if (!internalKey) {
    return NextResponse.json(
      { error: "Internal key not configured" },
      { status: 500 }
    );
  }

  const parsed = requestSchema.safeParse(await request.json().catch(() => null));

  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0].message },
      { status: 400 }
    );
  }

  const { projectId, conversationId } = parsed.data;

  // 防止用别人的 projectId 停别人的任务
  const project = await convex.query(api.system.getProjectById, {
    internalKey,
    projectId: projectId as Id<"projects">,
  });

  if (!project || project.ownerId !== userId) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }

  const processing = await convex.query(api.system.getProcessingMessages, {
    internalKey,
    projectId: projectId as Id<"projects">,
  });

  const targets = conversationId
    ? processing.filter((message) => message.conversationId === conversationId)
    : processing;

  await Promise.all(
    targets.map(async (message) => {
      activeStreams.get(message._id)?.abort();

      await convex.mutation(api.system.updateMessageStatus, {
        internalKey,
        messageId: message._id,
        status: "cancelled",
      });
    })
  );

  return NextResponse.json({ cancelled: targets.length });
}