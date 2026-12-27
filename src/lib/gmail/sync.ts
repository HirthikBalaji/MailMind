import {
  EmailCategory,
  EmailProcessingStatus,
  Prisma,
  SyncJobStatus,
  UserPreference,
} from "@prisma/client";
import { db } from "../db";
import { logger } from "../logger";
import {
  GmailClientAdapter,
  GmailHistoryExpiredError,
  GmailListHistoryResult,
  GoogleGmailClient,
} from "./client";
import { NormalizedEmail, normalizeGmailMessage } from "./parser";

export interface SyncDependencies {
  gmailClient: GmailClientAdapter;
  accountEmail: string;
  enqueueEmailAnalysis: (userId: string, emailId: string) => Promise<unknown>;
  enqueueDailyBriefing: (userId: string) => Promise<unknown>;
}

function isCategoryEnabled(
  category: EmailCategory,
  prefs: UserPreference
): boolean {
  switch (category) {
    case EmailCategory.PROMOTIONS:
      return prefs.includePromotions;
    case EmailCategory.UPDATES:
      return prefs.includeUpdates;
    case EmailCategory.SOCIAL:
      return prefs.includeSocial;
    case EmailCategory.FORUMS:
      return prefs.includeForums;
    case EmailCategory.SPAM:
      return prefs.includeSpam;
    case EmailCategory.PRIMARY:
    case EmailCategory.SENT:
    case EmailCategory.OTHER:
    default:
      return true;
  }
}

async function collectMessageIdsForQuery(
  client: GmailClientAdapter,
  params: {
    q: string;
    includeSpamTrash: boolean;
    maxPages?: number;
  },
  discovered: Map<string, string>,
  onProgress?: (count: number) => Promise<void>
): Promise<void> {
  let pageToken: string | undefined = undefined;
  let pages = 0;
  const maxPages = params.maxPages ?? 25;

  do {
    const res = await client.listMessages({
      q: params.q,
      includeSpamTrash: params.includeSpamTrash,
      pageToken,
      maxResults: 100,
    });

    for (const msg of res.messages) {
      if (!discovered.has(msg.id)) {
        discovered.set(msg.id, msg.threadId);
      }
    }

    if (onProgress) {
      await onProgress(discovered.size);
    }

    pageToken = res.nextPageToken;
    pages += 1;
  } while (pageToken && pages < maxPages);
}

async function upsertNormalizedEmail(
  userId: string,
  normalized: NormalizedEmail
): Promise<{ emailId: string; needsAnalysis: boolean }> {
  // Compute unique participant list across thread
  const existingThread = await db.emailThread.findUnique({
    where: {
      userId_gmailThreadId: {
        userId,
        gmailThreadId: normalized.gmailThreadId,
      },
    },
  });

  const existingParticipants = Array.isArray(existingThread?.participants)
    ? (existingThread.participants as Array<{ name: string | null; email: string }>)
    : [];
  const participantMap = new Map<string, { name: string | null; email: string }>();
  for (const p of existingParticipants) {
    participantMap.set(p.email, p);
  }
  participantMap.set(normalized.senderEmail, {
    name: normalized.senderName,
    email: normalized.senderEmail,
  });

  const latestMessageAt =
    existingThread && existingThread.latestMessageAt > normalized.receivedAt
      ? existingThread.latestMessageAt
      : normalized.receivedAt;

  const thread = await db.emailThread.upsert({
    where: {
      userId_gmailThreadId: {
        userId,
        gmailThreadId: normalized.gmailThreadId,
      },
    },
    update: {
      subject: existingThread?.subject || normalized.subject,
      participants: Array.from(participantMap.values()) as unknown as Prisma.InputJsonValue,
      latestMessageAt,
      hasUnread: existingThread ? existingThread.hasUnread || normalized.isUnread : normalized.isUnread,
    },
    create: {
      userId,
      gmailThreadId: normalized.gmailThreadId,
      subject: normalized.subject,
      participants: Array.from(participantMap.values()) as unknown as Prisma.InputJsonValue,
      latestMessageAt: normalized.receivedAt,
      messageCount: 1,
      hasUnread: normalized.isUnread,
    },
  });

  const existingEmail = await db.email.findUnique({
    where: {
      userId_gmailMessageId: {
        userId,
        gmailMessageId: normalized.gmailMessageId,
      },
    },
    include: { analysis: true },
  });

  const contentChanged =
    !existingEmail ||
    existingEmail.contentHash !== normalized.contentHash ||
    !existingEmail.analysis;

  const email = await db.email.upsert({
    where: {
      userId_gmailMessageId: {
        userId,
        gmailMessageId: normalized.gmailMessageId,
      },
    },
    update: {
      threadId: thread.id,
      senderName: normalized.senderName,
      senderEmail: normalized.senderEmail,
      recipients: normalized.recipients as unknown as Prisma.InputJsonValue,
      cc: normalized.cc as unknown as Prisma.InputJsonValue,
      subject: normalized.subject,
      snippet: normalized.snippet,
      bodyText: normalized.bodyText,
      sanitizedHtml: normalized.sanitizedHtml,
      receivedAt: normalized.receivedAt,
      labels: normalized.labels,
      category: normalized.category,
      isUnread: normalized.isUnread,
      isStarred: normalized.isStarred,
      isGmailImportant: normalized.isGmailImportant,
      isSentByUser: normalized.isSentByUser,
      hasAttachments: normalized.hasAttachments,
      attachments: normalized.attachments as unknown as Prisma.InputJsonValue,
      messageIdHeader: normalized.messageIdHeader,
      inReplyToHeader: normalized.inReplyToHeader,
      referencesHeader: normalized.referencesHeader,
      contentHash: normalized.contentHash,
      processingStatus: contentChanged
        ? EmailProcessingStatus.PENDING
        : existingEmail.processingStatus,
    },
    create: {
      userId,
      threadId: thread.id,
      gmailMessageId: normalized.gmailMessageId,
      gmailThreadId: normalized.gmailThreadId,
      senderName: normalized.senderName,
      senderEmail: normalized.senderEmail,
      recipients: normalized.recipients as unknown as Prisma.InputJsonValue,
      cc: normalized.cc as unknown as Prisma.InputJsonValue,
      subject: normalized.subject,
      snippet: normalized.snippet,
      bodyText: normalized.bodyText,
      sanitizedHtml: normalized.sanitizedHtml,
      receivedAt: normalized.receivedAt,
      labels: normalized.labels,
      category: normalized.category,
      isUnread: normalized.isUnread,
      isStarred: normalized.isStarred,
      isGmailImportant: normalized.isGmailImportant,
      isSentByUser: normalized.isSentByUser,
      hasAttachments: normalized.hasAttachments,
      attachments: normalized.attachments as unknown as Prisma.InputJsonValue,
      messageIdHeader: normalized.messageIdHeader,
      inReplyToHeader: normalized.inReplyToHeader,
      referencesHeader: normalized.referencesHeader,
      contentHash: normalized.contentHash,
      processingStatus: EmailProcessingStatus.PENDING,
    },
  });

  // Keep accurate thread message count & unread flag
  const threadStats = await db.email.aggregate({
    where: { threadId: thread.id },
    _count: { id: true },
  });
  const unreadCount = await db.email.count({
    where: { threadId: thread.id, isUnread: true },
  });
  await db.emailThread.update({
    where: { id: thread.id },
    data: {
      messageCount: threadStats._count.id,
      hasUnread: unreadCount > 0,
    },
  });

  return {
    emailId: email.id,
    needsAnalysis: contentChanged,
  };
}

export async function runInitialGmailSync(
  userId: string,
  deps?: SyncDependencies
): Promise<{ discovered: number; fetched: number; queuedForAnalysis: number }> {
  const resolvedDeps: SyncDependencies =
    deps ??
    (await (async () => {
      const { client, accountEmail } = await GoogleGmailClient.forUser(userId);
      const { enqueueEmailAnalysisJob, enqueueBriefingJob } = await import(
        "../queue/queues"
      );
      return {
        gmailClient: client,
        accountEmail,
        enqueueEmailAnalysis: enqueueEmailAnalysisJob,
        enqueueDailyBriefing: enqueueBriefingJob,
      };
    })());

  const prefs =
    (await db.userPreference.findUnique({ where: { userId } })) ??
    (await db.userPreference.create({ data: { userId } }));

  await db.syncState.upsert({
    where: { userId },
    update: {
      syncStatus: SyncJobStatus.DISCOVERING,
      lastSyncStartedAt: new Date(),
      discoveredCount: 0,
      fetchedCount: 0,
      analyzedCount: 0,
      failedCount: 0,
      errorMessage: null,
    },
    create: {
      userId,
      syncStatus: SyncJobStatus.DISCOVERING,
      lastSyncStartedAt: new Date(),
    },
  });

  const profile = await resolvedDeps.gmailClient.getProfile();
  await resolvedDeps.gmailClient.listLabels();

  const discovered = new Map<string, string>();
  const trashFilter = prefs.excludeTrash ? " -in:trash" : "";

  const updateDiscovered = async (count: number) => {
    await db.syncState.update({
      where: { userId },
      data: { discoveredCount: count },
    });
  };

  // 1. Recent messages across primary & enabled categories
  await collectMessageIdsForQuery(
    resolvedDeps.gmailClient,
    {
      q: `newer_than:${prefs.recentWindowDays}d${trashFilter}`,
      includeSpamTrash: prefs.includeSpam,
    },
    discovered,
    updateDiscovered
  );

  // 2. Older unread messages (never skipped just because they exceed window)
  if (prefs.includeOlderUnread) {
    await collectMessageIdsForQuery(
      resolvedDeps.gmailClient,
      {
        q: `is:unread${trashFilter}`,
        includeSpamTrash: prefs.includeSpam,
      },
      discovered,
      updateDiscovered
    );
  }

  // 3. Explicit non-primary categories to ensure complete coverage
  const categoryQueries: Array<{ enabled: boolean; query: string }> = [
    { enabled: prefs.includeUpdates, query: `category:updates newer_than:${prefs.recentWindowDays}d${trashFilter}` },
    { enabled: prefs.includePromotions, query: `category:promotions newer_than:${prefs.recentWindowDays}d${trashFilter}` },
    { enabled: prefs.includeSocial, query: `category:social newer_than:${prefs.recentWindowDays}d${trashFilter}` },
    { enabled: prefs.includeForums, query: `category:forums newer_than:${prefs.recentWindowDays}d${trashFilter}` },
    { enabled: prefs.includeSpam, query: `in:spam newer_than:${prefs.recentWindowDays}d` },
  ];

  for (const cq of categoryQueries) {
    if (!cq.enabled) continue;
    await collectMessageIdsForQuery(
      resolvedDeps.gmailClient,
      {
        q: cq.query,
        includeSpamTrash: prefs.includeSpam,
        maxPages: 10,
      },
      discovered,
      updateDiscovered
    );
  }

  await db.syncState.update({
    where: { userId },
    data: {
      syncStatus: SyncJobStatus.FETCHING,
      discoveredCount: discovered.size,
    },
  });

  const messageIds = Array.from(discovered.keys());
  let fetched = 0;
  let queuedForAnalysis = 0;
  const BATCH_SIZE = 10;

  for (let i = 0; i < messageIds.length; i += BATCH_SIZE) {
    const batch = messageIds.slice(i, i + BATCH_SIZE);
    const results = await Promise.allSettled(
      batch.map(async (msgId) => {
        const raw = await resolvedDeps.gmailClient.getMessage(msgId);
        const labels = raw.labelIds ?? [];
        if (prefs.excludeTrash && labels.includes("TRASH")) {
          return null;
        }
        const normalized = normalizeGmailMessage(raw, resolvedDeps.accountEmail);
        if (!isCategoryEnabled(normalized.category, prefs)) {
          return null;
        }
        return upsertNormalizedEmail(userId, normalized);
      })
    );

    for (const r of results) {
      if (r.status === "fulfilled" && r.value) {
        fetched += 1;
        if (r.value.needsAnalysis) {
          queuedForAnalysis += 1;
          await resolvedDeps.enqueueEmailAnalysis(userId, r.value.emailId);
        }
      } else if (r.status === "rejected") {
        logger.warn("Failed fetching or normalizing message during sync", {
          userId,
          error: r.reason instanceof Error ? r.reason.message : "unknown",
        });
      }
    }

    await db.syncState.update({
      where: { userId },
      data: { fetchedCount: fetched },
    });
  }

  await db.syncState.update({
    where: { userId },
    data: {
      historyId: profile.historyId || undefined,
      syncStatus:
        queuedForAnalysis > 0 ? SyncJobStatus.ANALYZING : SyncJobStatus.COMPLETED,
      lastSuccessfulSync: queuedForAnalysis === 0 ? new Date() : undefined,
      fetchedCount: fetched,
    },
  });

  if (queuedForAnalysis === 0) {
    await resolvedDeps.enqueueDailyBriefing(userId);
  }

  // Register Gmail Pub/Sub watch when configured
  const pubsubTopic = process.env.GOOGLE_PUBSUB_TOPIC;
  if (pubsubTopic) {
    try {
      const watchRes = await resolvedDeps.gmailClient.watchMailbox(pubsubTopic);
      if (watchRes.expiration) {
        await db.syncState.update({
          where: { userId },
          data: {
            watchExpiration: new Date(Number(watchRes.expiration)),
          },
        });
      }
    } catch (err) {
      logger.warn("Gmail watch setup failed (falling back to periodic polling)", {
        userId,
        error: err instanceof Error ? err.message : "unknown",
      });
    }
  }

  return {
    discovered: discovered.size,
    fetched,
    queuedForAnalysis,
  };
}

export async function runIncrementalGmailSync(
  userId: string,
  deps?: SyncDependencies
): Promise<{
  mode: "incremental" | "fallback_initial";
  addedOrUpdated: number;
  deleted: number;
}> {
  const syncState = await db.syncState.findUnique({ where: { userId } });
  if (!syncState?.historyId) {
    const res = await runInitialGmailSync(userId, deps);
    return {
      mode: "fallback_initial",
      addedOrUpdated: res.fetched,
      deleted: 0,
    };
  }

  const resolvedDeps: SyncDependencies =
    deps ??
    (await (async () => {
      const { client, accountEmail } = await GoogleGmailClient.forUser(userId);
      const { enqueueEmailAnalysisJob, enqueueBriefingJob } = await import(
        "../queue/queues"
      );
      return {
        gmailClient: client,
        accountEmail,
        enqueueEmailAnalysis: enqueueEmailAnalysisJob,
        enqueueDailyBriefing: enqueueBriefingJob,
      };
    })());

  const prefs =
    (await db.userPreference.findUnique({ where: { userId } })) ??
    (await db.userPreference.create({ data: { userId } }));

  const changedIds = new Set<string>();
  const deletedIds = new Set<string>();
  let latestHistoryId = syncState.historyId;
  let pageToken: string | undefined = undefined;

  try {
    do {
      const res: GmailListHistoryResult =
        await resolvedDeps.gmailClient.listHistory({
          startHistoryId: syncState.historyId,
          pageToken,
        });

      for (const h of res.history) {
        for (const added of h.messagesAdded ?? []) {
          if (added.message?.id) changedIds.add(added.message.id);
        }
        for (const labelAdded of h.labelsAdded ?? []) {
          if (labelAdded.message?.id) changedIds.add(labelAdded.message.id);
        }
        for (const labelRemoved of h.labelsRemoved ?? []) {
          if (labelRemoved.message?.id) changedIds.add(labelRemoved.message.id);
        }
        for (const deleted of h.messagesDeleted ?? []) {
          if (deleted.message?.id) {
            deletedIds.add(deleted.message.id);
            changedIds.delete(deleted.message.id);
          }
        }
      }

      if (res.historyId) latestHistoryId = res.historyId;
      pageToken = res.nextPageToken;
    } while (pageToken);
  } catch (err) {
    if (err instanceof GmailHistoryExpiredError) {
      logger.info("Gmail historyId expired; running full window reconciliation", {
        userId,
      });
      const res = await runInitialGmailSync(userId, resolvedDeps);
      return {
        mode: "fallback_initial",
        addedOrUpdated: res.fetched,
        deleted: 0,
      };
    }
    throw err;
  }

  let addedOrUpdated = 0;
  let queuedForAnalysis = 0;

  for (const msgId of changedIds) {
    try {
      const raw = await resolvedDeps.gmailClient.getMessage(msgId);
      const labels = raw.labelIds ?? [];
      if (prefs.excludeTrash && labels.includes("TRASH")) {
        deletedIds.add(msgId);
        continue;
      }
      const normalized = normalizeGmailMessage(raw, resolvedDeps.accountEmail);
      if (!isCategoryEnabled(normalized.category, prefs)) {
        continue;
      }
      const result = await upsertNormalizedEmail(userId, normalized);
      addedOrUpdated += 1;
      if (result.needsAnalysis) {
        queuedForAnalysis += 1;
        await resolvedDeps.enqueueEmailAnalysis(userId, result.emailId);
      }
    } catch (err) {
      logger.warn("Incremental fetch failed for message", {
        userId,
        msgId,
        error: err instanceof Error ? err.message : "unknown",
      });
    }
  }

  let deleted = 0;
  if (deletedIds.size > 0) {
    const res = await db.email.deleteMany({
      where: {
        userId,
        gmailMessageId: { in: Array.from(deletedIds) },
      },
    });
    deleted = res.count;
    // Remove orphaned empty threads
    await db.emailThread.deleteMany({
      where: {
        userId,
        emails: { none: {} },
      },
    });
  }

  await db.syncState.update({
    where: { userId },
    data: {
      historyId: latestHistoryId,
      lastSuccessfulSync: new Date(),
      syncStatus:
        queuedForAnalysis > 0 ? SyncJobStatus.ANALYZING : SyncJobStatus.COMPLETED,
      errorMessage: null,
    },
  });

  if (addedOrUpdated > 0 || deleted > 0) {
    await resolvedDeps.enqueueDailyBriefing(userId);
  }

  return {
    mode: "incremental",
    addedOrUpdated,
    deleted,
  };
}
