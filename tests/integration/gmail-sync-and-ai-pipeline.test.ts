import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import type {
  GmailClientAdapter,
  GmailLabel,
  GmailListHistoryResult,
  GmailListMessagesParams,
  GmailListMessagesResult,
  GmailRawMessage,
} from "@/lib/gmail/client";
import { GmailHistoryExpiredError } from "@/lib/gmail/client";
import { runIncrementalGmailSync, runInitialGmailSync } from "@/lib/gmail/sync";
import {
  analyzeSingleEmailPipeline,
  generateUserDailyBriefing,
} from "@/lib/ai/pipeline";
import { runHybridEmailSearch } from "@/lib/ai/search";
import type { AIProvider } from "@/lib/ai/provider";

function b64(s: string) {
  return Buffer.from(s, "utf8").toString("base64url");
}

class MockGmailAdapter implements GmailClientAdapter {
  public historyExpired = false;
  public messages: Record<string, GmailRawMessage> = {};
  public historyEntries: GmailListHistoryResult = {
    history: [],
    historyId: "200",
  };

  async getProfile() {
    return { emailAddress: "tester@example.com", historyId: "100" };
  }

  async listLabels(): Promise<GmailLabel[]> {
    return [
      { id: "INBOX", name: "INBOX" },
      { id: "CATEGORY_UPDATES", name: "CATEGORY_UPDATES" },
      { id: "CATEGORY_PROMOTIONS", name: "CATEGORY_PROMOTIONS" },
      { id: "SPAM", name: "SPAM" },
    ];
  }

  async listMessages(
    params: GmailListMessagesParams
  ): Promise<GmailListMessagesResult> {
    const q = params.q ?? "";
    const all = Object.values(this.messages);
    const filtered = all.filter((m) => {
      const labels = m.labelIds ?? [];
      if (!params.includeSpamTrash && (labels.includes("SPAM") || labels.includes("TRASH"))) {
        return false;
      }
      if (q.includes("-in:trash") && labels.includes("TRASH")) return false;
      if (q.includes("in:spam")) return labels.includes("SPAM");
      if (q.includes("is:unread")) return labels.includes("UNREAD");
      if (q.includes("category:updates")) return labels.includes("CATEGORY_UPDATES");
      if (q.includes("category:promotions")) return labels.includes("CATEGORY_PROMOTIONS");
      if (q.includes("category:social")) return labels.includes("CATEGORY_SOCIAL");
      if (q.includes("category:forums")) return labels.includes("CATEGORY_FORUMS");
      if (q.includes("newer_than:")) {
        const ageMs = Date.now() - Number(m.internalDate ?? Date.now());
        return ageMs <= 30 * 24 * 60 * 60 * 1000;
      }
      return true;
    });

    return {
      messages: filtered.map((m) => ({
        id: m.id!,
        threadId: m.threadId!,
      })),
    };
  }

  async getMessage(messageId: string): Promise<GmailRawMessage> {
    const msg = this.messages[messageId];
    if (!msg) throw new Error(`Missing mock message ${messageId}`);
    return msg;
  }

  async listHistory(): Promise<GmailListHistoryResult> {
    if (this.historyExpired) {
      throw new GmailHistoryExpiredError();
    }
    return this.historyEntries;
  }

  async watchMailbox() {
    return { historyId: "200", expiration: String(Date.now() + 86400000) };
  }
}

const mockAiProvider: AIProvider = {
  async analyzeEmail(input) {
    const isPromo = input.gmailCategory === "PROMOTIONS";
    return {
      data: {
        summary: `Summary for ${input.subject}`,
        priority: isPromo ? "low" : "high",
        priority_score: isPromo ? 20 : 85,
        category: isPromo ? "promotional" : "action_required",
        requires_action: !isPromo,
        requires_reply: !isPromo,
        is_informational: isPromo,
        is_promotional: isPromo,
        is_transactional: false,
        signals: {
          explicit_urgency: isPromo ? 2 : 8,
          deadline_proximity: isPromo ? 0 : 7,
          required_user_action: isPromo ? 0 : 9,
          sender_relevance: isPromo ? 2 : 8,
          consequences_of_missing: isPromo ? 1 : 8,
          unanswered_request: isPromo ? 0 : 8,
        },
        action_items: isPromo
          ? []
          : [
              {
                title: `Respond to ${input.subject}`,
                description: "Send confirmation details.",
                suggested_next_action: "Reply to sender",
                due_date: null,
                due_date_text: "tomorrow",
                confidence: 0.94,
              },
            ],
        key_points: [`Key point from ${input.senderEmail}`],
        reason_for_priority: isPromo
          ? "Marketing promotion."
          : "Requires explicit action and reply.",
        sentiment: "neutral",
        deadline: null,
        deadline_text: isPromo ? null : "tomorrow",
        is_deadline_inferred: !isPromo,
        confidence: 0.93,
      },
      metrics: {
        modelId: "nvidia/nemotron-3-ultra-550b-a55b",
        promptTokens: 120,
        completionTokens: 80,
        totalTokens: 200,
        latencyMs: 42,
      },
    };
  },
  async summarizeThread(input) {
    return {
      data: {
        thread_summary: `Thread summary: ${input.subject}`,
        original_request: input.subject,
        latest_status: "awaiting_user_reply",
        pending_response_from: "user",
        decisions_made: [],
        unanswered_questions: ["Can you confirm by tomorrow?"],
        commitments: [],
      },
      metrics: {
        modelId: "nvidia/nemotron-3-ultra-550b-a55b",
        promptTokens: 100,
        completionTokens: 60,
        totalTokens: 160,
        latencyMs: 35,
      },
    };
  },
  async rankPriorities(input) {
    return {
      data: {
        ranked_thread_ids: input.threads.map((t) => t.threadId),
        rationale_by_thread: {},
      },
      metrics: {
        modelId: "nvidia/nemotron-3-ultra-550b-a55b",
        promptTokens: 50,
        completionTokens: 30,
        totalTokens: 80,
        latencyMs: 20,
      },
    };
  },
  async extractActionItems() {
    return {
      data: [],
      metrics: {
        modelId: "nvidia/nemotron-3-ultra-550b-a55b",
        promptTokens: 40,
        completionTokens: 20,
        totalTokens: 60,
        latencyMs: 15,
      },
    };
  },
  async generateDailyBriefing(input) {
    return {
      data: {
        greeting: `Good morning, ${input.userName}.`,
        summary: `You have ${input.newDevelopments.length} updates and ${input.outstandingTasks.length} pending tasks.`,
        top_priorities: input.newDevelopments.map((d) => d.subject),
        emails_requiring_response: input.newDevelopments
          .filter((d) => d.requiresReply)
          .map((d) => d.subject),
        important_updates: [],
        upcoming_deadlines: [],
        pending_tasks: input.outstandingTasks.map((t) => t.title),
        review_later: [],
      },
      metrics: {
        modelId: "nvidia/nemotron-3-ultra-550b-a55b",
        promptTokens: 90,
        completionTokens: 70,
        totalTokens: 160,
        latencyMs: 30,
      },
    };
  },
  async answerEmailQuestion(input) {
    const first = input.contextEmails[0];
    return {
      answer: first
        ? `Based on [ThreadID: ${first.threadId}] (${first.subject}), action is pending.`
        : "No matching emails found.",
      citedThreadIds: first ? [first.threadId] : [],
      metrics: {
        modelId: "nvidia/nemotron-3-ultra-550b-a55b",
        promptTokens: 110,
        completionTokens: 50,
        totalTokens: 160,
        latencyMs: 38,
      },
    };
  },
  async healthCheck() {
    return {
      ok: true,
      provider: "nvidia-nim",
      modelId: "nvidia/nemotron-3-ultra-550b-a55b",
      latencyMs: 10,
      configured: true,
    };
  },
};

describe("Gmail Sync & Multi-Stage AI Pipeline (Postgres Integration)", () => {
  let userId = "";

  beforeAll(async () => {
    const user = await db.user.create({
      data: {
        email: `sync-test-${Date.now()}@example.com`,
        displayName: "Sync Tester",
        timezone: "UTC",
        preferences: { create: {} },
        syncState: { create: {} },
      },
    });
    userId = user.id;
  });

  afterAll(async () => {
    if (userId) {
      await db.user.delete({ where: { id: userId } }).catch(() => {});
    }
    await db.$disconnect();
  });

  it("ingests recent categories + older unread, excludes Trash/Spam by default, runs AI pipeline, and supports incremental sync", async () => {
    const gmail = new MockGmailAdapter();
    const now = Date.now();
    const olderThan30d = now - 45 * 24 * 60 * 60 * 1000;

    gmail.messages = {
      m_recent: {
        id: "m_recent",
        threadId: "t_recent",
        labelIds: ["INBOX", "UNREAD"],
        internalDate: String(now - 3600_000),
        payload: {
          headers: [
            { name: "From", value: "Director <director@corp.com>" },
            { name: "Subject", value: "University Fellowship Submission" },
          ],
          mimeType: "text/plain",
          body: { data: b64("Please submit your fellowship dossier by tomorrow.") },
        },
      },
      m_old_unread: {
        id: "m_old_unread",
        threadId: "t_old",
        labelIds: ["INBOX", "UNREAD"],
        internalDate: String(olderThan30d),
        payload: {
          headers: [
            { name: "From", value: "Registrar <reg@uni.edu>" },
            { name: "Subject", value: "Older Unread Registration Notice" },
          ],
          mimeType: "text/plain",
          body: { data: b64("Older unread registration confirmation.") },
        },
      },
      m_updates: {
        id: "m_updates",
        threadId: "t_updates",
        labelIds: ["INBOX", "CATEGORY_UPDATES"],
        internalDate: String(now - 7200_000),
        payload: {
          headers: [
            { name: "From", value: "Bank <alerts@bank.com>" },
            { name: "Subject", value: "Statement Ready" },
          ],
          mimeType: "text/plain",
          body: { data: b64("Your monthly statement is ready.") },
        },
      },
      m_promo: {
        id: "m_promo",
        threadId: "t_promo",
        labelIds: ["INBOX", "CATEGORY_PROMOTIONS"],
        internalDate: String(now - 7200_000),
        payload: {
          headers: [
            { name: "From", value: "Store <deals@store.com>" },
            { name: "Subject", value: "Flash 50% OFF" },
          ],
          mimeType: "text/plain",
          body: { data: b64("Buy now!") },
        },
      },
      m_spam: {
        id: "m_spam",
        threadId: "t_spam",
        labelIds: ["SPAM"],
        internalDate: String(now - 1000_000),
        payload: {
          headers: [
            { name: "From", value: "spam@bad.com" },
            { name: "Subject", value: "Win prize" },
          ],
          mimeType: "text/plain",
          body: { data: b64("Click link") },
        },
      },
      m_trash: {
        id: "m_trash",
        threadId: "t_trash",
        labelIds: ["TRASH", "UNREAD"],
        internalDate: String(now - 1000_000),
        payload: {
          headers: [
            { name: "From", value: "old@trash.com" },
            { name: "Subject", value: "Deleted note" },
          ],
          mimeType: "text/plain",
          body: { data: b64("Ignore me") },
        },
      },
    };

    const queuedIds: string[] = [];
    const syncRes = await runInitialGmailSync(userId, {
      gmailClient: gmail,
      accountEmail: "tester@example.com",
      enqueueEmailAnalysis: async (_uid, eid) => {
        queuedIds.push(eid);
      },
      enqueueDailyBriefing: async () => {},
    });

    expect(syncRes.fetched).toBe(4); // m_recent, m_old_unread, m_updates, m_promo
    expect(queuedIds).toHaveLength(4);

    // Run AI analysis pipeline across queued emails
    for (const eid of queuedIds) {
      await analyzeSingleEmailPipeline(userId, eid, mockAiProvider);
    }

    const storedEmails = await db.email.findMany({
      where: { userId },
      include: { analysis: true },
    });
    expect(storedEmails.map((e) => e.gmailMessageId).sort()).toEqual([
      "m_old_unread",
      "m_promo",
      "m_recent",
      "m_updates",
    ]);

    const promoEmail = storedEmails.find((e) => e.gmailMessageId === "m_promo");
    const recentEmail = storedEmails.find((e) => e.gmailMessageId === "m_recent");
    expect(recentEmail?.analysis?.priorityScore).toBeGreaterThan(
      promoEmail?.analysis?.priorityScore ?? 100
    );

    const briefing = await generateUserDailyBriefing(userId, mockAiProvider);
    expect(briefing).not.toBeNull();
    expect(briefing?.summary).toContain("pending tasks");

    // Search grounded citations when matching vs empty when missing
    const found = await runHybridEmailSearch({
      userId,
      question: "Summarize my university fellowship emails",
      conversationId: "test-conv",
      providerOverride: mockAiProvider,
    });
    expect(found.matchedCount).toBeGreaterThan(0);
    expect(found.citations.length).toBeGreaterThan(0);

    const notFound = await runHybridEmailSearch({
      userId,
      question: "Did anyone mention unicorn rocket launches?",
      conversationId: "test-conv",
      providerOverride: mockAiProvider,
    });
    expect(notFound.matchedCount).toBe(0);
    expect(notFound.answer).toContain("No matching emails were found");

    // Incremental History API sync (1 added, 1 deleted)
    gmail.messages.m_new = {
      id: "m_new",
      threadId: "t_new",
      labelIds: ["INBOX", "UNREAD"],
      internalDate: String(Date.now()),
      payload: {
        headers: [
          { name: "From", value: "CEO <ceo@corp.com>" },
          { name: "Subject", value: "Board Follow-up" },
        ],
        mimeType: "text/plain",
        body: { data: b64("Quick sync tomorrow?") },
      },
    };
    gmail.historyEntries = {
      historyId: "250",
      history: [
        {
          messagesAdded: [{ message: { id: "m_new", threadId: "t_new" } }],
          messagesDeleted: [{ message: { id: "m_promo", threadId: "t_promo" } }],
        },
      ],
    };

    const incRes = await runIncrementalGmailSync(userId, {
      gmailClient: gmail,
      accountEmail: "tester@example.com",
      enqueueEmailAnalysis: async () => {},
      enqueueDailyBriefing: async () => {},
    });
    expect(incRes.mode).toBe("incremental");
    expect(incRes.addedOrUpdated).toBe(1);
    expect(incRes.deleted).toBe(1);
  });
});
