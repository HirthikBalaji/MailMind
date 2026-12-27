import { NextResponse } from "next/server";
import { TaskStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { requireAuthenticatedUser } from "@/lib/auth/session";
import { formatLocalDateKey } from "@/lib/ai/dates";
import { buildGmailThreadUrl } from "@/lib/gmail/parser";

export async function GET() {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  const user = auth.session.user;
  const userId = user.id;
  const todayKey = formatLocalDateKey(new Date(), user.timezone);

  const [
    googleAccount,
    syncState,
    emailsAnalyzed,
    unreadEmails,
    pendingActions,
    upcomingDeadlinesCount,
    topThreads,
    latestBriefing,
    tasks,
    deadlineAnalyses,
    followUpThreadsCount,
    categoryCountsRaw,
  ] = await Promise.all([
    db.googleAccount.findFirst({
      where: { userId },
      orderBy: { connectedAt: "desc" },
      select: { email: true, status: true, connectedAt: true },
    }),
    db.syncState.findUnique({ where: { userId } }),
    db.email.count({ where: { userId, processingStatus: "COMPLETED" } }),
    db.email.count({ where: { userId, isUnread: true } }),
    db.actionItem.count({
      where: {
        userId,
        status: { in: [TaskStatus.TODO, TaskStatus.IN_PROGRESS, TaskStatus.WAITING] },
      },
    }),
    db.emailAnalysis.count({
      where: {
        userId,
        deadline: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
      },
    }),
    db.emailThread.findMany({
      where: {
        userId,
        isDismissed: false,
        emails: { some: { analysis: { isNot: null } } },
      },
      orderBy: [{ highestPriorityScore: "desc" }, { latestMessageAt: "desc" }],
      take: 10,
      include: {
        emails: {
          orderBy: { receivedAt: "desc" },
          take: 1,
          include: { analysis: true },
        },
        actionItems: {
          where: { status: { not: TaskStatus.COMPLETED } },
          take: 2,
          orderBy: { priority: "asc" },
        },
      },
    }),
    db.dailyBriefing.findFirst({
      where: { userId },
      orderBy: [{ briefingDate: "desc" }, { generatedAt: "desc" }],
    }),
    db.actionItem.findMany({
      where: {
        userId,
        status: {
          in: [
            TaskStatus.TODO,
            TaskStatus.IN_PROGRESS,
            TaskStatus.WAITING,
            TaskStatus.SNOOZED,
          ],
        },
      },
      orderBy: [{ priority: "asc" }, { dueDate: "asc" }, { createdAt: "desc" }],
      take: 30,
      include: {
        sourceThread: {
          select: { id: true, gmailThreadId: true, subject: true },
        },
      },
    }),
    db.emailAnalysis.findMany({
      where: {
        userId,
        deadline: { not: null },
      },
      orderBy: { deadline: "asc" },
      take: 20,
      include: {
        email: {
          select: {
            id: true,
            threadId: true,
            gmailThreadId: true,
            subject: true,
            senderName: true,
            senderEmail: true,
          },
        },
      },
    }),
    db.emailThread.count({
      where: { userId, pendingResponseFrom: "user", isDismissed: false },
    }),
    db.email.groupBy({
      by: ["category"],
      where: { userId },
      _count: { id: true },
    }),
  ]);

  const accountEmail = googleAccount?.email ?? user.email;

  const topPriorities = topThreads
    .map((thread) => {
      const latest = thread.emails[0];
      const analysis = latest?.analysis;
      if (!latest) return null;
      return {
        threadId: thread.id,
        emailId: latest.id,
        gmailThreadId: thread.gmailThreadId,
        gmailUrl: buildGmailThreadUrl(thread.gmailThreadId, accountEmail),
        priority: thread.highestPriority,
        priorityScore: thread.highestPriorityScore,
        senderName: latest.senderName,
        senderEmail: latest.senderEmail,
        subject: thread.subject,
        summary: thread.threadSummary || analysis?.summary || latest.snippet,
        whyItMatters:
          analysis?.reasonForPriority ||
          (thread.pendingResponseFrom === "user"
            ? "Awaiting your response."
            : "Identified during mailbox prioritization."),
        dueDate: analysis?.deadline?.toISOString() ?? null,
        deadlineLabel: analysis?.deadlineLabel ?? null,
        isDeadlineInferred: analysis?.isDeadlineInferred ?? false,
        isUnread: thread.hasUnread,
        isGmailImportant: latest.isGmailImportant,
        hasAttachments: latest.hasAttachments,
        category: latest.category,
        suggestedAction:
          thread.actionItems[0]?.suggestedNextAction ||
          thread.actionItems[0]?.title ||
          (thread.pendingResponseFrom === "user" ? "Reply to sender" : "Review message"),
        pendingResponseFrom: thread.pendingResponseFrom,
        receivedAt: thread.latestMessageAt.toISOString(),
        messageCount: thread.messageCount,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  // Merge AI-detected deadlines and manual task deadlines chronologically
  const deadlines = [
    ...deadlineAnalyses.map((a) => ({
      id: `email-${a.id}`,
      title: a.email.subject,
      source: a.isDeadlineInferred ? ("ai_inferred" as const) : ("explicit" as const),
      dueDate: a.deadline!.toISOString(),
      label: a.deadlineLabel,
      sender: a.email.senderName || a.email.senderEmail,
      threadId: a.email.threadId,
      emailId: a.email.id,
      gmailUrl: buildGmailThreadUrl(a.email.gmailThreadId, accountEmail),
      priority: a.priority,
    })),
    ...tasks
      .filter((t) => t.dueDate && (t.isManual || !t.sourceEmailId))
      .map((t) => ({
        id: `task-${t.id}`,
        title: t.title,
        source: "user_created" as const,
        dueDate: t.dueDate!.toISOString(),
        label: null,
        sender: "Personal reminder",
        threadId: t.sourceThreadId,
        emailId: t.sourceEmailId,
        gmailUrl: t.sourceThread?.gmailThreadId
          ? buildGmailThreadUrl(t.sourceThread.gmailThreadId, accountEmail)
          : null,
        priority: t.priority,
      })),
  ].sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime());

  const categoryBreakdown: Record<string, number> = {};
  for (const row of categoryCountsRaw) {
    categoryBreakdown[row.category] = row._count.id;
  }

  const staleThresholdMs = 30 * 60 * 1000;
  const isStale =
    !syncState?.lastSuccessfulSync ||
    Date.now() - syncState.lastSuccessfulSync.getTime() > staleThresholdMs;

  return NextResponse.json({
    todayKey,
    user: {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
      timezone: user.timezone,
    },
    googleAccount,
    syncState,
    isStale,
    metrics: {
      emailsAnalyzed,
      unreadEmails,
      pendingActions,
      upcomingDeadlines: upcomingDeadlinesCount,
      followUpsCount: followUpThreadsCount,
    },
    categoryBreakdown,
    briefing: latestBriefing,
    topPriorities,
    tasks: tasks.map((t) => ({
      ...t,
      gmailUrl: t.sourceThread?.gmailThreadId
        ? buildGmailThreadUrl(t.sourceThread.gmailThreadId, accountEmail)
        : null,
    })),
    deadlines: deadlines.slice(0, 20),
  });
}
