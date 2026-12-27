import { NextRequest, NextResponse } from "next/server";
import { EmailProcessingStatus } from "@prisma/client";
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
    db.userFeedback.deleteMany({ where: { userId } }),
    db.emailAnalysis.deleteMany({ where: { userId } }),
    db.dailyBriefing.deleteMany({ where: { userId } }),
    db.aiChatMessage.deleteMany({ where: { userId } }),
    db.emailThread.updateMany({
      where: { userId },
      data: {
        threadSummary: null,
        latestStatus: null,
        decisionsMade: [],
        unansweredQuestions: [],
        highestPriority: "P4",
        highestPriorityScore: 0,
      },
    }),
    db.email.updateMany({
      where: { userId },
      data: { processingStatus: EmailProcessingStatus.PENDING },
    }),
    db.syncState.updateMany({
      where: { userId },
      data: { analyzedCount: 0 },
    }),
  ]);

  await recordAuditLog({
    userId,
    action: "PRIVACY_PURGE_AI",
    status: "SUCCESS",
  });

  return NextResponse.json({
    ok: true,
    message:
      "All AI-generated summaries, priority scores, briefings, and AI chat logs have been deleted from MailMind.",
  });
}
