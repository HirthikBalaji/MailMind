import { Queue } from "bullmq";
import { createRedisConnection } from "../redis";
import { logger } from "../logger";

export const SYNC_QUEUE_NAME = "mailmind-sync";
export const ANALYSIS_QUEUE_NAME = "mailmind-analysis";
export const BRIEFING_QUEUE_NAME = "mailmind-briefing";

export interface SyncJobData {
  userId: string;
  mode: "initial" | "incremental";
}

export interface EmailAnalysisJobData {
  userId: string;
  emailId: string;
}

export interface ReanalyzeUserJobData {
  userId: string;
}

export interface BriefingJobData {
  userId: string;
}

const globalForQueues = globalThis as unknown as {
  syncQueue?: Queue<SyncJobData>;
  analysisQueue?: Queue<EmailAnalysisJobData | ReanalyzeUserJobData>;
  briefingQueue?: Queue<BriefingJobData>;
};

const defaultJobOpts = {
  attempts: 4,
  backoff: {
    type: "exponential" as const,
    delay: 2000,
  },
  removeOnComplete: { count: 200 },
  removeOnFail: { count: 100 },
};

export function getSyncQueue(): Queue<SyncJobData> {
  if (!globalForQueues.syncQueue) {
    globalForQueues.syncQueue = new Queue<SyncJobData>(SYNC_QUEUE_NAME, {
      connection: createRedisConnection("sync-queue"),
      defaultJobOptions: defaultJobOpts,
    });
  }
  return globalForQueues.syncQueue;
}

export function getAnalysisQueue(): Queue<EmailAnalysisJobData | ReanalyzeUserJobData> {
  if (!globalForQueues.analysisQueue) {
    globalForQueues.analysisQueue = new Queue<
      EmailAnalysisJobData | ReanalyzeUserJobData
    >(ANALYSIS_QUEUE_NAME, {
      connection: createRedisConnection("analysis-queue"),
      defaultJobOptions: defaultJobOpts,
    });
  }
  return globalForQueues.analysisQueue;
}

export function getBriefingQueue(): Queue<BriefingJobData> {
  if (!globalForQueues.briefingQueue) {
    globalForQueues.briefingQueue = new Queue<BriefingJobData>(BRIEFING_QUEUE_NAME, {
      connection: createRedisConnection("briefing-queue"),
      defaultJobOptions: defaultJobOpts,
    });
  }
  return globalForQueues.briefingQueue;
}

export async function enqueueSyncJob(
  userId: string,
  mode: "initial" | "incremental"
): Promise<string> {
  const queue = getSyncQueue();
  const jobId = `sync-${userId}-${mode}-${Math.floor(Date.now() / 15000)}`;
  const job = await queue.add(`sync-${mode}`, { userId, mode }, { jobId });
  logger.info("Enqueued Gmail sync job", { userId, mode, jobId: job.id });
  return job.id ?? jobId;
}

export async function enqueueEmailAnalysisJob(
  userId: string,
  emailId: string
): Promise<string> {
  const queue = getAnalysisQueue();
  const jobId = `analyze-${emailId}`;
  const existing = await queue.getJob(jobId);
  if (existing) {
    const state = await existing.getState();
    if (state === "completed" || state === "failed") {
      await existing.remove();
    }
  }
  const job = await queue.add(
    "analyze-email",
    { userId, emailId },
    { jobId }
  );
  return job.id ?? jobId;
}

export async function enqueueReanalyzeUserJob(userId: string): Promise<string> {
  const queue = getAnalysisQueue();
  const jobId = `reanalyze-${userId}-${Math.floor(Date.now() / 10000)}`;
  const job = await queue.add("reanalyze-user", { userId }, { jobId });
  return job.id ?? jobId;
}

export async function enqueueBriefingJob(userId: string): Promise<string> {
  const queue = getBriefingQueue();
  const jobId = `briefing-${userId}-${Math.floor(Date.now() / 15000)}`;
  const job = await queue.add("generate-briefing", { userId }, { jobId });
  return job.id ?? jobId;
}
