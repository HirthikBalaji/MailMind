import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { GoogleConnectionStatus } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { enqueueSyncJob } from "@/lib/queue/queues";
import { logger } from "@/lib/logger";

const pubSubSchema = z.object({
  message: z.object({
    data: z.string(),
    messageId: z.string().optional(),
  }),
});

export async function POST(request: NextRequest) {
  const expectedToken = getEnv().GMAIL_WEBHOOK_VERIFICATION_TOKEN;
  if (!expectedToken) {
    return NextResponse.json(
      { error: "Gmail webhook is not configured" },
      { status: 503 }
    );
  }

  const providedToken =
    request.nextUrl.searchParams.get("token") ??
    request.headers.get("x-mailmind-webhook-token") ??
    "";

  const a = Buffer.from(providedToken);
  const b = Buffer.from(expectedToken);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return NextResponse.json({ error: "Unauthorized webhook" }, { status: 401 });
  }

  const rawBody = await request.json().catch(() => null);
  const parsed = pubSubSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid Pub/Sub payload" }, { status: 400 });
  }

  try {
    const decodedJson = Buffer.from(parsed.data.message.data, "base64").toString("utf8");
    const payload = JSON.parse(decodedJson) as {
      emailAddress?: string;
      historyId?: string | number;
    };

    if (!payload.emailAddress) {
      return NextResponse.json({ ok: true, ignored: true });
    }

    const account = await db.googleAccount.findFirst({
      where: {
        email: payload.emailAddress,
        status: GoogleConnectionStatus.CONNECTED,
      },
    });

    if (account) {
      await enqueueSyncJob(account.userId, "incremental");
      logger.info("Triggered incremental sync from Gmail Pub/Sub push", {
        userId: account.userId,
      });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    logger.warn("Failed decoding Gmail Pub/Sub message", {
      error: err instanceof Error ? err.message : "unknown",
    });
    return NextResponse.json({ error: "Malformed Pub/Sub data" }, { status: 400 });
  }
}
