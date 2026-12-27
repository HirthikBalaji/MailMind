import { NextRequest, NextResponse } from "next/server";
import { FeedbackType, PriorityLevel } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuthenticatedUser } from "@/lib/auth/session";
import { verifyCsrfRequest } from "@/lib/auth/csrf";

const feedbackSchema = z.object({
  feedbackType: z.nativeEnum(FeedbackType),
  correctedPriority: z.nativeEnum(PriorityLevel).optional(),
  note: z.string().max(500).optional(),
});

const PRIORITY_TO_SCORE: Record<PriorityLevel, number> = {
  P0: 94,
  P1: 80,
  P2: 58,
  P3: 34,
  P4: 15,
};

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const csrfError = verifyCsrfRequest(request);
  if (csrfError) return csrfError;

  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const userId = auth.session.user.id;
  const rawBody = await request.json().catch(() => null);
  const parsed = feedbackSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid feedback payload", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const email = await db.email.findFirst({
    where: { userId, OR: [{ id }, { threadId: id }] },
    orderBy: { receivedAt: "desc" },
    include: { analysis: true },
  });

  if (!email || !email.analysis) {
    return NextResponse.json(
      { error: "Analyzed email not found" },
      { status: 404 }
    );
  }

  const feedback = await db.userFeedback.create({
    data: {
      userId,
      emailAnalysisId: email.analysis.id,
      feedbackType: parsed.data.feedbackType,
      correctedPriority: parsed.data.correctedPriority ?? null,
      note: parsed.data.note ?? null,
    },
  });

  if (parsed.data.feedbackType === FeedbackType.MARK_IMPORTANT) {
    const newScore = Math.max(email.analysis.priorityScore, 85);
    await db.emailAnalysis.update({
      where: { id: email.analysis.id },
      data: { priority: "P1", priorityScore: newScore },
    });
    await db.emailThread.update({
      where: { id: email.threadId },
      data: { highestPriority: "P1", highestPriorityScore: newScore, isDismissed: false },
    });
  } else if (parsed.data.feedbackType === FeedbackType.DISMISS_SUGGESTION) {
    await db.emailThread.update({
      where: { id: email.threadId },
      data: { isDismissed: true },
    });
  } else if (
    parsed.data.feedbackType === FeedbackType.PRIORITY_INCORRECT &&
    parsed.data.correctedPriority
  ) {
    const newScore = PRIORITY_TO_SCORE[parsed.data.correctedPriority];
    await db.emailAnalysis.update({
      where: { id: email.analysis.id },
      data: {
        priority: parsed.data.correctedPriority,
        priorityScore: newScore,
      },
    });
    await db.emailThread.update({
      where: { id: email.threadId },
      data: {
        highestPriority: parsed.data.correctedPriority,
        highestPriorityScore: newScore,
      },
    });
  } else if (parsed.data.feedbackType === FeedbackType.REJECT_DEADLINE) {
    await db.emailAnalysis.update({
      where: { id: email.analysis.id },
      data: { deadline: null, deadlineLabel: null, isDeadlineInferred: false },
    });
    await db.actionItem.updateMany({
      where: { userId, sourceEmailId: email.id },
      data: { dueDate: null, deadlineConfirmed: false },
    });
  } else if (parsed.data.feedbackType === FeedbackType.CONFIRM_DEADLINE) {
    await db.emailAnalysis.update({
      where: { id: email.analysis.id },
      data: { isDeadlineInferred: false },
    });
    await db.actionItem.updateMany({
      where: { userId, sourceEmailId: email.id },
      data: { deadlineConfirmed: true, isDueDateInferred: false },
    });
  }

  return NextResponse.json({ ok: true, feedback });
}
