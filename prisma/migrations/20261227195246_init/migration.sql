-- CreateEnum
CREATE TYPE "GoogleConnectionStatus" AS ENUM ('CONNECTED', 'EXPIRED', 'REVOKED', 'DISCONNECTED');

-- CreateEnum
CREATE TYPE "EmailCategory" AS ENUM ('PRIMARY', 'UPDATES', 'PROMOTIONS', 'SOCIAL', 'FORUMS', 'SPAM', 'SENT', 'OTHER');

-- CreateEnum
CREATE TYPE "EmailProcessingStatus" AS ENUM ('PENDING', 'FETCHING', 'NORMALIZING', 'ANALYZING', 'COMPLETED', 'FAILED', 'RETRY_SCHEDULED');

-- CreateEnum
CREATE TYPE "PriorityLevel" AS ENUM ('P0', 'P1', 'P2', 'P3', 'P4');

-- CreateEnum
CREATE TYPE "TaskStatus" AS ENUM ('TODO', 'IN_PROGRESS', 'WAITING', 'COMPLETED', 'SNOOZED');

-- CreateEnum
CREATE TYPE "SyncJobStatus" AS ENUM ('IDLE', 'DISCOVERING', 'FETCHING', 'ANALYZING', 'GENERATING_BRIEFING', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "FeedbackType" AS ENUM ('MARK_IMPORTANT', 'PRIORITY_INCORRECT', 'DISMISS_SUGGESTION', 'CONFIRM_DEADLINE', 'REJECT_DEADLINE');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "displayName" TEXT,
    "avatarUrl" TEXT,
    "timezone" TEXT NOT NULL DEFAULT 'UTC',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserSession" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserPreference" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "recentWindowDays" INTEGER NOT NULL DEFAULT 30,
    "includeOlderUnread" BOOLEAN NOT NULL DEFAULT true,
    "includePromotions" BOOLEAN NOT NULL DEFAULT true,
    "includeUpdates" BOOLEAN NOT NULL DEFAULT true,
    "includeSocial" BOOLEAN NOT NULL DEFAULT true,
    "includeForums" BOOLEAN NOT NULL DEFAULT true,
    "includeSpam" BOOLEAN NOT NULL DEFAULT false,
    "excludeTrash" BOOLEAN NOT NULL DEFAULT true,
    "analysisDetailLevel" TEXT NOT NULL DEFAULT 'standard',
    "prioritySensitivity" TEXT NOT NULL DEFAULT 'balanced',
    "briefingEnabled" BOOLEAN NOT NULL DEFAULT true,
    "briefingTime" TEXT NOT NULL DEFAULT '08:00',
    "priorityWeights" JSONB NOT NULL DEFAULT '{"urgency":20,"deadline":20,"action":20,"sender":10,"consequences":15,"unanswered":10,"recency":5}',
    "notifyDailyBriefing" BOOLEAN NOT NULL DEFAULT true,
    "notifyDeadlines" BOOLEAN NOT NULL DEFAULT true,
    "notifyHighPriority" BOOLEAN NOT NULL DEFAULT true,
    "notifyFollowUps" BOOLEAN NOT NULL DEFAULT true,
    "browserNotifications" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserPreference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GoogleAccount" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "googleAccountId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "encryptedAccessToken" TEXT NOT NULL,
    "encryptedRefreshToken" TEXT,
    "tokenExpiresAt" TIMESTAMP(3),
    "grantedScopes" TEXT[],
    "status" "GoogleConnectionStatus" NOT NULL DEFAULT 'CONNECTED',
    "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GoogleAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmailThread" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "gmailThreadId" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "participants" JSONB NOT NULL DEFAULT '[]',
    "latestMessageAt" TIMESTAMP(3) NOT NULL,
    "messageCount" INTEGER NOT NULL DEFAULT 1,
    "threadSummary" TEXT,
    "latestStatus" TEXT,
    "decisionsMade" JSONB NOT NULL DEFAULT '[]',
    "unansweredQuestions" JSONB NOT NULL DEFAULT '[]',
    "pendingResponseFrom" TEXT NOT NULL DEFAULT 'none',
    "highestPriority" "PriorityLevel" NOT NULL DEFAULT 'P4',
    "highestPriorityScore" INTEGER NOT NULL DEFAULT 0,
    "hasUnread" BOOLEAN NOT NULL DEFAULT false,
    "isDismissed" BOOLEAN NOT NULL DEFAULT false,
    "threadAnalyzedAt" TIMESTAMP(3),
    "analysisVersion" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmailThread_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Email" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "gmailMessageId" TEXT NOT NULL,
    "gmailThreadId" TEXT NOT NULL,
    "senderName" TEXT,
    "senderEmail" TEXT NOT NULL,
    "recipients" JSONB NOT NULL DEFAULT '[]',
    "cc" JSONB NOT NULL DEFAULT '[]',
    "subject" TEXT NOT NULL,
    "snippet" TEXT NOT NULL,
    "bodyText" TEXT NOT NULL,
    "sanitizedHtml" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "labels" TEXT[],
    "category" "EmailCategory" NOT NULL DEFAULT 'PRIMARY',
    "isUnread" BOOLEAN NOT NULL DEFAULT false,
    "isStarred" BOOLEAN NOT NULL DEFAULT false,
    "isGmailImportant" BOOLEAN NOT NULL DEFAULT false,
    "isSentByUser" BOOLEAN NOT NULL DEFAULT false,
    "hasAttachments" BOOLEAN NOT NULL DEFAULT false,
    "attachments" JSONB NOT NULL DEFAULT '[]',
    "messageIdHeader" TEXT,
    "inReplyToHeader" TEXT,
    "referencesHeader" TEXT,
    "contentHash" TEXT NOT NULL,
    "processingStatus" "EmailProcessingStatus" NOT NULL DEFAULT 'PENDING',
    "processingError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Email_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmailAnalysis" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "emailId" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "priority" "PriorityLevel" NOT NULL,
    "priorityScore" INTEGER NOT NULL,
    "scoreBreakdown" JSONB NOT NULL,
    "classification" TEXT NOT NULL,
    "requiresAction" BOOLEAN NOT NULL DEFAULT false,
    "requiresReply" BOOLEAN NOT NULL DEFAULT false,
    "isInformational" BOOLEAN NOT NULL DEFAULT false,
    "isPromotional" BOOLEAN NOT NULL DEFAULT false,
    "isTransactional" BOOLEAN NOT NULL DEFAULT false,
    "keyPoints" JSONB NOT NULL DEFAULT '[]',
    "reasonForPriority" TEXT NOT NULL,
    "sentiment" TEXT NOT NULL DEFAULT 'neutral',
    "deadline" TIMESTAMP(3),
    "deadlineLabel" TEXT,
    "isDeadlineInferred" BOOLEAN NOT NULL DEFAULT false,
    "confidence" DOUBLE PRECISION NOT NULL,
    "modelId" TEXT NOT NULL,
    "analysisVersion" TEXT NOT NULL,
    "promptTokens" INTEGER NOT NULL DEFAULT 0,
    "completionTokens" INTEGER NOT NULL DEFAULT 0,
    "latencyMs" INTEGER NOT NULL DEFAULT 0,
    "analyzedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmailAnalysis_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ActionItem" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sourceEmailId" TEXT,
    "sourceThreadId" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "suggestedNextAction" TEXT,
    "priority" "PriorityLevel" NOT NULL DEFAULT 'P2',
    "dueDate" TIMESTAMP(3),
    "isDueDateInferred" BOOLEAN NOT NULL DEFAULT false,
    "deadlineConfirmed" BOOLEAN,
    "reminderAt" TIMESTAMP(3),
    "reminderNotifiedAt" TIMESTAMP(3),
    "snoozedUntil" TIMESTAMP(3),
    "status" "TaskStatus" NOT NULL DEFAULT 'TODO',
    "confidence" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    "notes" TEXT,
    "isUserEdited" BOOLEAN NOT NULL DEFAULT false,
    "isManual" BOOLEAN NOT NULL DEFAULT false,
    "dedupeKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ActionItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DailyBriefing" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "briefingDate" TEXT NOT NULL,
    "greeting" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "topPriorities" JSONB NOT NULL DEFAULT '[]',
    "emailsRequiringResponse" JSONB NOT NULL DEFAULT '[]',
    "keyUpdates" JSONB NOT NULL DEFAULT '[]',
    "upcomingDeadlines" JSONB NOT NULL DEFAULT '[]',
    "pendingTasks" JSONB NOT NULL DEFAULT '[]',
    "reviewLater" JSONB NOT NULL DEFAULT '[]',
    "stats" JSONB NOT NULL DEFAULT '{}',
    "modelId" TEXT NOT NULL,
    "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DailyBriefing_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SyncState" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "historyId" TEXT,
    "watchExpiration" TIMESTAMP(3),
    "lastSuccessfulSync" TIMESTAMP(3),
    "lastSyncStartedAt" TIMESTAMP(3),
    "syncStatus" "SyncJobStatus" NOT NULL DEFAULT 'IDLE',
    "discoveredCount" INTEGER NOT NULL DEFAULT 0,
    "fetchedCount" INTEGER NOT NULL DEFAULT 0,
    "analyzedCount" INTEGER NOT NULL DEFAULT 0,
    "failedCount" INTEGER NOT NULL DEFAULT 0,
    "tasksIdentifiedCount" INTEGER NOT NULL DEFAULT 0,
    "errorMessage" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SyncState_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserFeedback" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "emailAnalysisId" TEXT NOT NULL,
    "feedbackType" "FeedbackType" NOT NULL,
    "correctedPriority" "PriorityLevel",
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserFeedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiChatMessage" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "citations" JSONB NOT NULL DEFAULT '[]',
    "modelId" TEXT,
    "latencyMs" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiChatMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "action" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "UserSession_tokenHash_key" ON "UserSession"("tokenHash");

-- CreateIndex
CREATE INDEX "UserSession_userId_expiresAt_idx" ON "UserSession"("userId", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "UserPreference_userId_key" ON "UserPreference"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "GoogleAccount_googleAccountId_key" ON "GoogleAccount"("googleAccountId");

-- CreateIndex
CREATE INDEX "GoogleAccount_userId_status_idx" ON "GoogleAccount"("userId", "status");

-- CreateIndex
CREATE INDEX "EmailThread_userId_highestPriorityScore_latestMessageAt_idx" ON "EmailThread"("userId", "highestPriorityScore" DESC, "latestMessageAt" DESC);

-- CreateIndex
CREATE INDEX "EmailThread_userId_pendingResponseFrom_latestMessageAt_idx" ON "EmailThread"("userId", "pendingResponseFrom", "latestMessageAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "EmailThread_userId_gmailThreadId_key" ON "EmailThread"("userId", "gmailThreadId");

-- CreateIndex
CREATE INDEX "Email_userId_receivedAt_idx" ON "Email"("userId", "receivedAt" DESC);

-- CreateIndex
CREATE INDEX "Email_userId_category_receivedAt_idx" ON "Email"("userId", "category", "receivedAt" DESC);

-- CreateIndex
CREATE INDEX "Email_userId_isUnread_receivedAt_idx" ON "Email"("userId", "isUnread", "receivedAt" DESC);

-- CreateIndex
CREATE INDEX "Email_userId_processingStatus_idx" ON "Email"("userId", "processingStatus");

-- CreateIndex
CREATE INDEX "Email_threadId_receivedAt_idx" ON "Email"("threadId", "receivedAt" ASC);

-- CreateIndex
CREATE UNIQUE INDEX "Email_userId_gmailMessageId_key" ON "Email"("userId", "gmailMessageId");

-- CreateIndex
CREATE UNIQUE INDEX "EmailAnalysis_emailId_key" ON "EmailAnalysis"("emailId");

-- CreateIndex
CREATE INDEX "EmailAnalysis_userId_priorityScore_idx" ON "EmailAnalysis"("userId", "priorityScore" DESC);

-- CreateIndex
CREATE INDEX "EmailAnalysis_userId_deadline_idx" ON "EmailAnalysis"("userId", "deadline");

-- CreateIndex
CREATE INDEX "EmailAnalysis_userId_requiresReply_analyzedAt_idx" ON "EmailAnalysis"("userId", "requiresReply", "analyzedAt" DESC);

-- CreateIndex
CREATE INDEX "ActionItem_userId_status_dueDate_idx" ON "ActionItem"("userId", "status", "dueDate");

-- CreateIndex
CREATE INDEX "ActionItem_userId_reminderAt_idx" ON "ActionItem"("userId", "reminderAt");

-- CreateIndex
CREATE UNIQUE INDEX "ActionItem_userId_dedupeKey_key" ON "ActionItem"("userId", "dedupeKey");

-- CreateIndex
CREATE UNIQUE INDEX "DailyBriefing_userId_briefingDate_key" ON "DailyBriefing"("userId", "briefingDate");

-- CreateIndex
CREATE UNIQUE INDEX "SyncState_userId_key" ON "SyncState"("userId");

-- CreateIndex
CREATE INDEX "UserFeedback_userId_createdAt_idx" ON "UserFeedback"("userId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "AiChatMessage_userId_conversationId_createdAt_idx" ON "AiChatMessage"("userId", "conversationId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_userId_createdAt_idx" ON "AuditLog"("userId", "createdAt" DESC);

-- AddForeignKey
ALTER TABLE "UserSession" ADD CONSTRAINT "UserSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserPreference" ADD CONSTRAINT "UserPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GoogleAccount" ADD CONSTRAINT "GoogleAccount_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmailThread" ADD CONSTRAINT "EmailThread_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Email" ADD CONSTRAINT "Email_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Email" ADD CONSTRAINT "Email_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "EmailThread"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmailAnalysis" ADD CONSTRAINT "EmailAnalysis_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmailAnalysis" ADD CONSTRAINT "EmailAnalysis_emailId_fkey" FOREIGN KEY ("emailId") REFERENCES "Email"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmailAnalysis" ADD CONSTRAINT "EmailAnalysis_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "EmailThread"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActionItem" ADD CONSTRAINT "ActionItem_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActionItem" ADD CONSTRAINT "ActionItem_sourceEmailId_fkey" FOREIGN KEY ("sourceEmailId") REFERENCES "Email"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActionItem" ADD CONSTRAINT "ActionItem_sourceThreadId_fkey" FOREIGN KEY ("sourceThreadId") REFERENCES "EmailThread"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyBriefing" ADD CONSTRAINT "DailyBriefing_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SyncState" ADD CONSTRAINT "SyncState_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserFeedback" ADD CONSTRAINT "UserFeedback_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserFeedback" ADD CONSTRAINT "UserFeedback_emailAnalysisId_fkey" FOREIGN KEY ("emailAnalysisId") REFERENCES "EmailAnalysis"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiChatMessage" ADD CONSTRAINT "AiChatMessage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
