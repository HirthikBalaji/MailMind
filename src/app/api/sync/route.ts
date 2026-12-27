import { NextRequest, NextResponse } from "next/server";
import { GoogleConnectionStatus, SyncJobStatus } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuthenticatedUser } from "@/lib/auth/session";
import { verifyCsrfRequest } from "@/lib/auth/csrf";
import { checkRateLimit } from "@/lib/rate-limit";
import { enqueueSyncJob } from "@/lib/queue/queues";
import { recordAuditLog } from "@/lib/audit";

const triggerSchema = z.object({
  mode: z.enum(["initial", "incremental"]).optional(),
});

export async function GET() {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  const userId = auth.session.user.id;
  const [syncState, googleAccount, totalEmails, completedEmails, pendingEmails, failedEmails] =
    await Promise.all([
      db.syncState.findUnique({ where: { userId } }),
      db.googleAccount.findFirst({
        where: { userId },
        orderBy: { connectedAt: "desc" },
        select: { email: true, status: true, connectedAt: true },
      }),
      db.email.count({ where: { userId } }),
      db.email.count({ where: { userId, processingStatus: "COMPLETED" } }),
      db.email.count({
        where: {
          userId,
          processingStatus: { in: ["PENDING", "FETCHING", "NORMALIZING", "ANALYZING", "RETRY_SCHEDULED"] },
        },
      }),
      db.email.count({ where: { userId, processingStatus: "FAILED" } }),
    ]);

  const staleThresholdMs = 30 * 60 * 1000;
  const isStale =
    !syncState?.lastSuccessfulSync ||
    Date.now() - syncState.lastSuccessfulSync.getTime() > staleThresholdMs;

  return NextResponse.json({
    syncState,
    googleAccount,
    counts: {
      totalEmails,
      completedEmails,
      pendingEmails,
      failedEmails,
    },
    isStale,
  });
}

export async function POST(request: NextRequest) {
  const csrfError = verifyCsrfRequest(request);
  if (csrfError) return csrfError;

  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  const userId = auth.session.user.id;
  const limit = await checkRateLimit(`sync:${userId}`, 10, 60);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded. Please wait before syncing again." },
      { status: 429 }
    );
  }

  const googleAccount = await db.googleAccount.findFirst({
    where: { userId, status: GoogleConnectionStatus.CONNECTED },
  });
  if (!googleAccount) {
    return NextResponse.json(
      { error: "No connected Google account found. Please reconnect Gmail." },
      { status: 400 }
    );
  }

  const body = await request.json().catch(() => ({}));
  const parsed = triggerSchema.safeParse(body);
  const existingState = await db.syncState.findUnique({ where: { userId } });
  const mode =
    parsed.success && parsed.data.mode
      ? parsed.data.mode
      : existingState?.historyId
      ? "incremental"
      : "initial";

  await db.syncState.upsert({
    where: { userId },
    update: {
      syncStatus: SyncJobStatus.DISCOVERING,
      errorMessage: null,
    },
    create: {
      userId,
      syncStatus: SyncJobStatus.DISCOVERING,
    },
  });

  const jobId = await enqueueSyncJob(userId, mode);
  await recordAuditLog({
    userId,
    action: "SYNC_TRIGGERED",
    status: "SUCCESS",
    metadata: { mode, jobId },
  });

  return NextResponse.json({ ok: true, mode, jobId });
}
