import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAuthenticatedUser } from "@/lib/auth/session";
import { verifyCsrfRequest } from "@/lib/auth/csrf";
import { recordAuditLog } from "@/lib/audit";

export async function POST(request: NextRequest) {
  const csrfError = verifyCsrfRequest(request);
  if (csrfError) return csrfError;

  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  const userId = auth.session.user.id;
  await db.$transaction([
    db.emailAnalysis.deleteMany({ where: { userId } }),
    db.email.deleteMany({ where: { userId } }),
    db.emailThread.deleteMany({ where: { userId } }),
    db.dailyBriefing.deleteMany({ where: { userId } }),
    db.aiChatMessage.deleteMany({ where: { userId } }),
    db.syncState.updateMany({
      where: { userId },
      data: {
        historyId: null,
        discoveredCount: 0,
        fetchedCount: 0,
        analyzedCount: 0,
        failedCount: 0,
        syncStatus: "IDLE",
      },
    }),
  ]);

  await recordAuditLog({
    userId,
    action: "PRIVACY_PURGE_EMAILS",
    status: "SUCCESS",
  });

  return NextResponse.json({
    ok: true,
    message:
      "Indexed emails, threads, and AI summaries have been removed from MailMind. Your original Gmail mailbox is untouched.",
  });
}
