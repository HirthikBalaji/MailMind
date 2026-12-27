import { Worker, UnrecoverableError } from "bullmq";
import { EmailProcessingStatus, GoogleConnectionStatus, SyncJobStatus } from "@prisma/client";
import { db } from "../lib/db";
import { getEnv } from "../lib/env";
import { logger } from "../lib/logger";
import { createRedisConnection } from "../lib/redis";
import { GmailAuthRevokedError } from "../lib/gmail/oauth";
import { runIncrementalGmailSync, runInitialGmailSync } from "../lib/gmail/sync";
import { AINotConfiguredError } from "../lib/ai/nim-provider";
import {
  analyzeSingleEmailPipeline,
  generateUserDailyBriefing,
} from "../lib/ai/pipeline";
import {
  ANALYSIS_QUEUE_NAME,
  BRIEFING_QUEUE_NAME,
  BriefingJobData,
  EmailAnalysisJobData,
  ReanalyzeUserJobData,
  SYNC_QUEUE_NAME,
  SyncJobData,
  enqueueEmailAnalysisJob,
  enqueueSyncJob,
} from "../lib/queue/queues";

async function startWorkers() {
  const env = getEnv();
  logger.info("Starting MailMind background workers", {
    concurrency: env.WORKER_CONCURRENCY,
    model: env.NVIDIA_NIM_MODEL,
  });

  const syncWorker = new Worker<SyncJobData>(
    SYNC_QUEUE_NAME,
    async (job) => {
      const { userId, mode } = job.data;
      logger.info("Processing Gmail sync job", { jobId: job.id, userId, mode });

      try {
        if (mode === "initial") {
          return await runInitialGmailSync(userId);
        }
        return await runIncrementalGmailSync(userId);
      } catch (err) {
        const message = err instanceof Error ? err.message : "Sync failed";
        await db.syncState.updateMany({
          where: { userId },
          data: {
            syncStatus: SyncJobStatus.FAILED,
            errorMessage: message.slice(0, 500),
          },
        });
        if (err instanceof GmailAuthRevokedError) {
          throw new UnrecoverableError(message);
        }
        throw err;
      }
    },
    {
      connection: createRedisConnection("sync-worker"),
      concurrency: 2,
    }
  );

  const analysisWorker = new Worker<EmailAnalysisJobData | ReanalyzeUserJobData>(
    ANALYSIS_QUEUE_NAME,
    async (job) => {
      if (job.name === "reanalyze-user") {
        const { userId } = job.data as ReanalyzeUserJobData;
        const emails = await db.email.findMany({
          where: { userId },
          select: { id: true },
          orderBy: { receivedAt: "desc" },
          take: 500,
        });

        await db.email.updateMany({
          where: { id: { in: emails.map((e) => e.id) } },
          data: { processingStatus: EmailProcessingStatus.PENDING },
        });
        await db.emailAnalysis.deleteMany({
          where: { emailId: { in: emails.map((e) => e.id) } },
        });
        await db.syncState.updateMany({
          where: { userId },
          data: {
            syncStatus: SyncJobStatus.ANALYZING,
            analyzedCount: 0,
            failedCount: 0,
          },
        });

        for (const e of emails) {
          await enqueueEmailAnalysisJob(userId, e.id);
        }
        return { requeued: emails.length };
      }

      const { userId, emailId } = job.data as EmailAnalysisJobData;
      try {
        return await analyzeSingleEmailPipeline(userId, emailId);
      } catch (err) {
        if (err instanceof AINotConfiguredError) {
          throw new UnrecoverableError(err.message);
        }
        if (job.attemptsMade + 1 < (job.opts.attempts ?? 4)) {
          await db.email.updateMany({
            where: { id: emailId, userId },
            data: { processingStatus: EmailProcessingStatus.RETRY_SCHEDULED },
          });
        }
        throw err;
      }
    },
    {
      connection: createRedisConnection("analysis-worker"),
      concurrency: env.WORKER_CONCURRENCY,
    }
  );

  const briefingWorker = new Worker<BriefingJobData>(
    BRIEFING_QUEUE_NAME,
    async (job) => {
      const { userId } = job.data;
      logger.info("Generating daily briefing", { userId });
      await generateUserDailyBriefing(userId);
      return { ok: true };
    },
    {
      connection: createRedisConnection("briefing-worker"),
      concurrency: 2,
    }
  );

  // Periodic incremental polling fallback for accounts without active Pub/Sub push
  const pollIntervalMs = env.SYNC_POLL_INTERVAL_MINUTES * 60 * 1000;
  const pollTimer = setInterval(async () => {
    try {
      const staleThreshold = new Date(Date.now() - pollIntervalMs);
      const connectedAccounts = await db.googleAccount.findMany({
        where: { status: GoogleConnectionStatus.CONNECTED },
        select: { userId: true },
        distinct: ["userId"],
      });

      for (const acc of connectedAccounts) {
        const state = await db.syncState.findUnique({
          where: { userId: acc.userId },
        });
        if (
          !state ||
          state.syncStatus === SyncJobStatus.DISCOVERING ||
          state.syncStatus === SyncJobStatus.FETCHING
        ) {
          continue;
        }
        if (!state.lastSuccessfulSync || state.lastSuccessfulSync < staleThreshold) {
          await enqueueSyncJob(acc.userId, state.historyId ? "incremental" : "initial");
        }
      }
    } catch (err) {
      logger.warn("Periodic sync poll sweep encountered an error", {
        error: err instanceof Error ? err.message : "unknown",
      });
    }
  }, Math.min(pollIntervalMs, 60_000));

  for (const w of [syncWorker, analysisWorker, briefingWorker]) {
    w.on("failed", (job, err) => {
      logger.error("Worker job failed", {
        queue: w.name,
        jobId: job?.id,
        attemptsMade: job?.attemptsMade,
        error: err.message,
      });
    });
  }

  const shutdown = async () => {
    logger.info("Shutting down MailMind workers gracefully");
    clearInterval(pollTimer);
    await Promise.all([
      syncWorker.close(),
      analysisWorker.close(),
      briefingWorker.close(),
    ]);
    await db.$disconnect();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

startWorkers().catch((err) => {
  logger.error("Fatal error starting MailMind workers", {
    error: err instanceof Error ? err.message : "unknown",
  });
  process.exit(1);
});
