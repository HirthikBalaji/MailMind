import {
  EmailProcessingStatus,
  Prisma,
  PriorityLevel,
  SyncJobStatus,
  TaskStatus,
} from "@prisma/client";
import { db } from "../db";
import { getEnv } from "../env";
import { logger } from "../logger";
import { getRedis } from "../redis";
import { contentDigest } from "../crypto";
import { getAIProvider } from "./nim-provider";
import {
  AIProvider,
  EmailAnalysisOutput,
  PriorityCode,
} from "./provider";
import { formatLocalDateKey, resolveDeadlineDate } from "./dates";
import {
  DEFAULT_PRIORITY_WEIGHTS,
  PriorityWeights,
  calculatePriorityScore,
  scoreToPriorityLevel,
} from "./scoring";

function makeTaskDedupeKey(threadId: string, title: string): string {
  const normalized = title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return contentDigest(`${threadId}:${normalized}`).slice(0, 32);
}

function mapActionPriority(
  emailPriority: PriorityLevel,
  dueDate: Date | null
): PriorityLevel {
  if (dueDate) {
    const hours = (dueDate.getTime() - Date.now()) / (1000 * 60 * 60);
    if (hours <= 24 && emailPriority !== "P0") return "P1";
  }
  return emailPriority;
}

export async function analyzeSingleEmailPipeline(
  userId: string,
  emailId: string,
  providerOverride?: AIProvider
): Promise<{ skipped: boolean; priorityScore?: number }> {
  const env = getEnv();
  const provider = providerOverride ?? getAIProvider();

  const email = await db.email.findFirst({
    where: { id: emailId, userId },
    include: {
      user: { include: { preferences: true } },
      analysis: true,
      thread: true,
    },
  });

  if (!email) {
    return { skipped: true };
  }

  // Idempotent skip if unchanged contentHash + analysisVersion already completed
  if (
    email.analysis &&
    email.analysis.analysisVersion === env.AI_ANALYSIS_VERSION &&
    email.processingStatus === EmailProcessingStatus.COMPLETED
  ) {
    return { skipped: true, priorityScore: email.analysis.priorityScore };
  }

  await db.email.update({
    where: { id: email.id },
    data: {
      processingStatus: EmailProcessingStatus.ANALYZING,
      processingError: null,
    },
  });

  try {
    const prefs = email.user.preferences;
    const attachments = Array.isArray(email.attachments)
      ? (email.attachments as Array<{ filename: string }>)
      : [];

    const cacheKey = `ai:email:${email.contentHash}:${env.AI_ANALYSIS_VERSION}:${prefs?.analysisDetailLevel ?? "standard"}`;
    let aiOutput: EmailAnalysisOutput | null = null;
    let metrics = {
      modelId: env.NVIDIA_NIM_MODEL,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      latencyMs: 0,
    };

    try {
      const cached = await getRedis().get(cacheKey);
      if (cached) {
        aiOutput = JSON.parse(cached) as EmailAnalysisOutput;
      }
    } catch {
      // ignore cache errors
    }

    if (!aiOutput) {
      const result = await provider.analyzeEmail({
        senderName: email.senderName,
        senderEmail: email.senderEmail,
        subject: email.subject,
        bodyText: email.bodyText || email.snippet,
        receivedAt: email.receivedAt.toISOString(),
        gmailCategory: email.category,
        labels: email.labels,
        hasAttachments: email.hasAttachments,
        attachmentNames: attachments.map((a) => a.filename),
        isUnread: email.isUnread,
        isSentByUser: email.isSentByUser,
        userTimezone: email.user.timezone,
        detailLevel: prefs?.analysisDetailLevel ?? "standard",
      });
      aiOutput = result.data;
      metrics = result.metrics;

      try {
        await getRedis().set(cacheKey, JSON.stringify(aiOutput), "EX", 60 * 60 * 24 * 7);
      } catch {
        // ignore cache write failure
      }
    }

    const resolvedDeadline = resolveDeadlineDate({
      explicitIso: aiOutput.deadline,
      relativeText: aiOutput.deadline_text,
      isModelInferred: aiOutput.is_deadline_inferred,
      referenceTimestamp: email.receivedAt,
      timezone: email.user.timezone,
    });

    // Factor in previous user feedback on this thread/sender
    const priorFeedbacks = await db.userFeedback.findMany({
      where: {
        userId,
        emailAnalysis: {
          email: { senderEmail: email.senderEmail },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 5,
    });

    let feedbackAdjustment = 0;
    for (const fb of priorFeedbacks) {
      if (fb.feedbackType === "MARK_IMPORTANT") feedbackAdjustment += 8;
      else if (fb.feedbackType === "DISMISS_SUGGESTION") feedbackAdjustment -= 10;
      else if (fb.feedbackType === "PRIORITY_INCORRECT" && fb.correctedPriority) {
        if (fb.correctedPriority === "P0" || fb.correctedPriority === "P1") {
          feedbackAdjustment += 6;
        } else if (fb.correctedPriority === "P3" || fb.correctedPriority === "P4") {
          feedbackAdjustment -= 6;
        }
      }
    }
    feedbackAdjustment = Math.max(-20, Math.min(20, feedbackAdjustment));

    const weights =
      (prefs?.priorityWeights as Partial<PriorityWeights> | null) ??
      DEFAULT_PRIORITY_WEIGHTS;

    const scored = calculatePriorityScore({
      aiOutput,
      resolvedDeadline: resolvedDeadline.date,
      receivedAt: email.receivedAt,
      isSentByUser: email.isSentByUser,
      isUnread: email.isUnread,
      gmailCategory: email.category,
      weights,
      sensitivity: prefs?.prioritySensitivity ?? "balanced",
      feedbackAdjustment,
    });

    await db.emailAnalysis.upsert({
      where: { emailId: email.id },
      update: {
        summary: aiOutput.summary,
        priority: scored.priority,
        priorityScore: scored.priorityScore,
        scoreBreakdown: scored.breakdown as unknown as Prisma.InputJsonValue,
        classification: aiOutput.category,
        requiresAction: aiOutput.requires_action,
        requiresReply: aiOutput.requires_reply,
        isInformational: aiOutput.is_informational,
        isPromotional: aiOutput.is_promotional,
        isTransactional: aiOutput.is_transactional,
        keyPoints: aiOutput.key_points as unknown as Prisma.InputJsonValue,
        reasonForPriority: aiOutput.reason_for_priority,
        sentiment: aiOutput.sentiment,
        deadline: resolvedDeadline.date,
        deadlineLabel: resolvedDeadline.label,
        isDeadlineInferred: resolvedDeadline.isInferred,
        confidence: aiOutput.confidence,
        modelId: metrics.modelId,
        analysisVersion: env.AI_ANALYSIS_VERSION,
        promptTokens: metrics.promptTokens,
        completionTokens: metrics.completionTokens,
        latencyMs: metrics.latencyMs,
        analyzedAt: new Date(),
      },
      create: {
        userId,
        emailId: email.id,
        threadId: email.threadId,
        summary: aiOutput.summary,
        priority: scored.priority,
        priorityScore: scored.priorityScore,
        scoreBreakdown: scored.breakdown as unknown as Prisma.InputJsonValue,
        classification: aiOutput.category,
        requiresAction: aiOutput.requires_action,
        requiresReply: aiOutput.requires_reply,
        isInformational: aiOutput.is_informational,
        isPromotional: aiOutput.is_promotional,
        isTransactional: aiOutput.is_transactional,
        keyPoints: aiOutput.key_points as unknown as Prisma.InputJsonValue,
        reasonForPriority: aiOutput.reason_for_priority,
        sentiment: aiOutput.sentiment,
        deadline: resolvedDeadline.date,
        deadlineLabel: resolvedDeadline.label,
        isDeadlineInferred: resolvedDeadline.isInferred,
        confidence: aiOutput.confidence,
        modelId: metrics.modelId,
        analysisVersion: env.AI_ANALYSIS_VERSION,
        promptTokens: metrics.promptTokens,
        completionTokens: metrics.completionTokens,
        latencyMs: metrics.latencyMs,
      },
    });

    // Stage D: Persist extracted action items with deduplication per thread
    let newTasksCount = 0;
    for (const item of aiOutput.action_items) {
      const taskDeadline = resolveDeadlineDate({
        explicitIso: item.due_date,
        relativeText: item.due_date_text,
        isModelInferred: Boolean(item.due_date_text && !item.due_date),
        referenceTimestamp: email.receivedAt,
        timezone: email.user.timezone,
      });
      const dedupeKey = makeTaskDedupeKey(email.threadId, item.title);
      const existingTask = await db.actionItem.findUnique({
        where: { userId_dedupeKey: { userId, dedupeKey } },
      });
      if (!existingTask) {
        await db.actionItem.create({
          data: {
            userId,
            sourceEmailId: email.id,
            sourceThreadId: email.threadId,
            title: item.title,
            description: item.description,
            suggestedNextAction: item.suggested_next_action || null,
            priority: mapActionPriority(scored.priority, taskDeadline.date),
            dueDate: taskDeadline.date,
            isDueDateInferred: taskDeadline.isInferred,
            status: TaskStatus.TODO,
            confidence: item.confidence,
            dedupeKey,
          },
        });
        newTasksCount += 1;
      } else if (!existingTask.isUserEdited) {
        await db.actionItem.update({
          where: { id: existingTask.id },
          data: {
            sourceEmailId: email.id,
            dueDate: taskDeadline.date ?? existingTask.dueDate,
            priority: mapActionPriority(scored.priority, taskDeadline.date ?? existingTask.dueDate),
          },
        });
      }
    }

    await db.email.update({
      where: { id: email.id },
      data: {
        processingStatus: EmailProcessingStatus.COMPLETED,
        processingError: null,
      },
    });

    // Stage B: Re-summarize the parent thread holistically
    await summarizeThreadPipeline(userId, email.threadId, provider);

    // Update truthful sync progress counters
    const completedCount = await db.email.count({
      where: { userId, processingStatus: EmailProcessingStatus.COMPLETED },
    });
    const pendingCount = await db.email.count({
      where: {
        userId,
        processingStatus: {
          in: [
            EmailProcessingStatus.PENDING,
            EmailProcessingStatus.ANALYZING,
            EmailProcessingStatus.RETRY_SCHEDULED,
          ],
        },
      },
    });
    const totalTasks = await db.actionItem.count({ where: { userId } });

    await db.syncState.updateMany({
      where: { userId },
      data: {
        analyzedCount: completedCount,
        tasksIdentifiedCount: totalTasks,
        ...(pendingCount === 0
          ? {
              syncStatus: SyncJobStatus.COMPLETED,
              lastSuccessfulSync: new Date(),
            }
          : {}),
      },
    });

    if (pendingCount === 0) {
      await generateUserDailyBriefing(userId, provider);
    }

    logger.info("Email analysis completed", {
      userId,
      emailId: email.id,
      priority: scored.priority,
      score: scored.priorityScore,
      newTasksCount,
    });

    return { skipped: false, priorityScore: scored.priorityScore };
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : "AI analysis failed";
    await db.email.update({
      where: { id: email.id },
      data: {
        processingStatus: EmailProcessingStatus.FAILED,
        processingError: errorMsg.slice(0, 500),
      },
    });
    await db.syncState.updateMany({
      where: { userId },
      data: {
        failedCount: { increment: 1 },
      },
    });
    throw err;
  }
}

export async function summarizeThreadPipeline(
  userId: string,
  threadId: string,
  providerOverride?: AIProvider
): Promise<void> {
  const env = getEnv();
  const provider = providerOverride ?? getAIProvider();

  const thread = await db.emailThread.findFirst({
    where: { id: threadId, userId },
    include: {
      user: true,
      emails: {
        orderBy: { receivedAt: "asc" },
        include: { analysis: true },
      },
    },
  });

  if (!thread || thread.emails.length === 0) return;

  const scores = thread.emails
    .map((e) => e.analysis?.priorityScore ?? 0)
    .filter((s) => s > 0);
  const highestScore = scores.length > 0 ? Math.max(...scores) : 0;
  const highestPriority: PriorityCode = scoreToPriorityLevel(highestScore);

  const lastMessage = thread.emails[thread.emails.length - 1];
  const anyNeedsReply = thread.emails.some((e) => e.analysis?.requiresReply);

  if (thread.emails.length === 1 && lastMessage?.analysis) {
    const pendingFrom = lastMessage.isSentByUser
      ? "other"
      : lastMessage.analysis.requiresReply
      ? "user"
      : "none";

    await db.emailThread.update({
      where: { id: thread.id },
      data: {
        threadSummary: lastMessage.analysis.summary,
        latestStatus:
          pendingFrom === "user"
            ? "awaiting_user_reply"
            : lastMessage.analysis.requiresAction
            ? "action_pending"
            : "informational",
        pendingResponseFrom: pendingFrom,
        highestPriority,
        highestPriorityScore: highestScore,
        threadAnalyzedAt: new Date(),
        analysisVersion: env.AI_ANALYSIS_VERSION,
      },
    });
    return;
  }

  const res = await provider.summarizeThread({
    subject: thread.subject,
    userEmail: thread.user.email,
    messages: thread.emails.map((e) => ({
      sender: e.senderName ? `${e.senderName} <${e.senderEmail}>` : e.senderEmail,
      receivedAt: e.receivedAt.toISOString(),
      isSentByUser: e.isSentByUser,
      bodyText: e.bodyText || e.snippet,
    })),
  });

  // If the user already sent the latest message in the thread, do not mark awaiting user reply unless unresolved questions target user
  const resolvedPending =
    lastMessage?.isSentByUser && res.data.pending_response_from === "user"
      ? "other"
      : res.data.pending_response_from === "none" && anyNeedsReply && !lastMessage?.isSentByUser
      ? "user"
      : res.data.pending_response_from;

  await db.emailThread.update({
    where: { id: thread.id },
    data: {
      threadSummary: res.data.thread_summary,
      latestStatus: res.data.latest_status,
      decisionsMade: res.data.decisions_made as unknown as Prisma.InputJsonValue,
      unansweredQuestions: res.data.unanswered_questions as unknown as Prisma.InputJsonValue,
      pendingResponseFrom: resolvedPending,
      highestPriority,
      highestPriorityScore: highestScore,
      threadAnalyzedAt: new Date(),
      analysisVersion: env.AI_ANALYSIS_VERSION,
    },
  });
}

export async function generateUserDailyBriefing(
  userId: string,
  providerOverride?: AIProvider
) {
  const provider = providerOverride ?? getAIProvider();
  const user = await db.user.findUnique({
    where: { id: userId },
    include: { preferences: true },
  });
  if (!user) return null;

  const briefingDate = formatLocalDateKey(new Date(), user.timezone);
  const sinceYesterday = new Date(Date.now() - 36 * 60 * 60 * 1000);

  const [recentThreads, outstandingTasks, unreadCount, updatesCount] = await Promise.all([
    db.emailThread.findMany({
      where: {
        userId,
        isDismissed: false,
      },
      orderBy: [{ highestPriorityScore: "desc" }, { latestMessageAt: "desc" }],
      take: 15,
      include: {
        emails: {
          orderBy: { receivedAt: "desc" },
          take: 1,
          include: { analysis: true },
        },
      },
    }),
    db.actionItem.findMany({
      where: {
        userId,
        status: { in: [TaskStatus.TODO, TaskStatus.IN_PROGRESS, TaskStatus.WAITING] },
      },
      orderBy: [{ priority: "asc" }, { dueDate: "asc" }],
      take: 12,
    }),
    db.email.count({ where: { userId, isUnread: true } }),
    db.email.count({
      where: {
        userId,
        category: "UPDATES",
        receivedAt: { gte: sinceYesterday },
      },
    }),
  ]);

  const newDevelopments = recentThreads.map((t) => {
    const latest = t.emails[0];
    return {
      subject: t.subject,
      sender: latest?.senderName || latest?.senderEmail || "Unknown sender",
      priority: t.highestPriority,
      summary: t.threadSummary || latest?.analysis?.summary || latest?.snippet || "",
      requiresReply: t.pendingResponseFrom === "user",
      deadline: latest?.analysis?.deadline
        ? latest.analysis.deadline.toISOString().slice(0, 10)
        : null,
    };
  });

  const { data, metrics } = await provider.generateDailyBriefing({
    userName: user.displayName ?? user.email.split("@")[0] ?? "there",
    userTimezone: user.timezone,
    briefingDate,
    newDevelopments,
    outstandingTasks: outstandingTasks.map((task) => ({
      title: task.title,
      priority: task.priority,
      dueDate: task.dueDate ? task.dueDate.toISOString().slice(0, 10) : null,
      status: task.status,
    })),
    updatesCount,
    unreadCount,
  });

  const stats = {
    newDevelopmentsCount: recentThreads.filter((t) => t.latestMessageAt >= sinceYesterday)
      .length,
    outstandingTasksCount: outstandingTasks.length,
    unreadCount,
    urgentCount: recentThreads.filter(
      (t) => t.highestPriority === "P0" || t.highestPriority === "P1"
    ).length,
    updatesCount,
  };

  return db.dailyBriefing.upsert({
    where: {
      userId_briefingDate: { userId, briefingDate },
    },
    update: {
      greeting: data.greeting,
      summary: data.summary,
      topPriorities: data.top_priorities as unknown as Prisma.InputJsonValue,
      emailsRequiringResponse: data.emails_requiring_response as unknown as Prisma.InputJsonValue,
      keyUpdates: data.important_updates as unknown as Prisma.InputJsonValue,
      upcomingDeadlines: data.upcoming_deadlines as unknown as Prisma.InputJsonValue,
      pendingTasks: data.pending_tasks as unknown as Prisma.InputJsonValue,
      reviewLater: data.review_later as unknown as Prisma.InputJsonValue,
      stats: stats as unknown as Prisma.InputJsonValue,
      modelId: metrics.modelId,
      generatedAt: new Date(),
    },
    create: {
      userId,
      briefingDate,
      greeting: data.greeting,
      summary: data.summary,
      topPriorities: data.top_priorities as unknown as Prisma.InputJsonValue,
      emailsRequiringResponse: data.emails_requiring_response as unknown as Prisma.InputJsonValue,
      keyUpdates: data.important_updates as unknown as Prisma.InputJsonValue,
      upcomingDeadlines: data.upcoming_deadlines as unknown as Prisma.InputJsonValue,
      pendingTasks: data.pending_tasks as unknown as Prisma.InputJsonValue,
      reviewLater: data.review_later as unknown as Prisma.InputJsonValue,
      stats: stats as unknown as Prisma.InputJsonValue,
      modelId: metrics.modelId,
    },
  });
}
