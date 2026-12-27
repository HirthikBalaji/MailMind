import { EmailCategory, Prisma } from "@prisma/client";
import { db } from "../db";
import { getAIProvider } from "./nim-provider";
import type { AIProvider } from "./provider";

export interface SearchCitation {
  threadId: string;
  emailId: string;
  gmailThreadId: string;
  subject: string;
  sender: string;
  receivedAt: string;
  priority: string;
}

const STOPWORDS = new Set([
  "what",
  "which",
  "who",
  "where",
  "when",
  "did",
  "does",
  "is",
  "are",
  "was",
  "were",
  "the",
  "this",
  "that",
  "my",
  "me",
  "for",
  "from",
  "with",
  "about",
  "have",
  "has",
  "any",
  "all",
  "find",
  "show",
  "summarize",
  "emails",
  "email",
  "messages",
  "recent",
  "recently",
  "please",
  "tell",
]);

function extractSearchTerms(query: string): string[] {
  return query
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w))
    .slice(0, 8);
}

export async function runHybridEmailSearch(params: {
  userId: string;
  question: string;
  conversationId: string;
  onToken?: (delta: string) => void;
  providerOverride?: AIProvider;
}): Promise<{
  answer: string;
  citations: SearchCitation[];
  matchedCount: number;
  modelId: string;
  latencyMs: number;
}> {
  const { userId, question, conversationId, onToken, providerOverride } = params;
  const qLower = question.toLowerCase();
  const terms = extractSearchTerms(question);

  // Detect structured intent filters so unrelated emails aren't sent to Nemotron
  const whereConditions: Prisma.EmailWhereInput[] = [];

  if (/\bunread\b/.test(qLower)) {
    whereConditions.push({ isUnread: true });
  }
  if (/\bupdates?\b/.test(qLower)) {
    whereConditions.push({ category: EmailCategory.UPDATES });
  } else if (/\bpromotions?\b/.test(qLower)) {
    whereConditions.push({ category: EmailCategory.PROMOTIONS });
  } else if (/\bsocial\b/.test(qLower)) {
    whereConditions.push({ category: EmailCategory.SOCIAL });
  } else if (/\bforums?\b/.test(qLower)) {
    whereConditions.push({ category: EmailCategory.FORUMS });
  }

  if (/\b(waiting|reply|response|respond|follow[- ]?up)\b/.test(qLower)) {
    whereConditions.push({
      OR: [
        { analysis: { requiresReply: true } },
        { thread: { pendingResponseFrom: "user" } },
      ],
    });
  }

  if (/\b(deadline|due|submit|commitments?|pending)\b/.test(qLower)) {
    whereConditions.push({
      OR: [
        { analysis: { deadline: { not: null } } },
        { analysis: { requiresAction: true } },
        ...(terms.length > 0
          ? terms.map((term) => ({
              OR: [
                { subject: { contains: term, mode: "insensitive" as const } },
                { bodyText: { contains: term, mode: "insensitive" as const } },
              ],
            }))
          : []),
      ],
    });
  }

  if (/\bimportant|priority|priorities|top\b/.test(qLower)) {
    whereConditions.push({
      analysis: {
        priority: { in: ["P0", "P1", "P2"] },
      },
    });
  }

  const keywordFilters: Prisma.EmailWhereInput[] = terms.map((term) => ({
    OR: [
      { subject: { contains: term, mode: "insensitive" } },
      { senderName: { contains: term, mode: "insensitive" } },
      { senderEmail: { contains: term, mode: "insensitive" } },
      { bodyText: { contains: term, mode: "insensitive" } },
      { analysis: { summary: { contains: term, mode: "insensitive" } } },
    ],
  }));

  const emails = await db.email.findMany({
    where: {
      userId,
      AND: [
        ...whereConditions,
        ...(keywordFilters.length > 0 && whereConditions.length === 0
          ? [{ OR: keywordFilters }]
          : []),
      ],
    },
    include: {
      analysis: true,
      thread: true,
    },
    orderBy: [
      { analysis: { priorityScore: "desc" } },
      { receivedAt: "desc" },
    ],
    take: 12,
  });

  // Persist user message
  await db.aiChatMessage.create({
    data: {
      userId,
      conversationId,
      role: "user",
      content: question,
      citations: [],
    },
  });

  // If no matching emails exist, explicitly report that instead of hallucinating
  if (emails.length === 0) {
    const emptyAnswer =
      "No matching emails were found in your indexed MailMind mailbox for that query. Try broadening your terms or synchronizing more mail categories in Settings.";
    if (onToken) onToken(emptyAnswer);
    await db.aiChatMessage.create({
      data: {
        userId,
        conversationId,
        role: "assistant",
        content: emptyAnswer,
        citations: [],
        modelId: "retrieval-only",
        latencyMs: 1,
      },
    });
    return {
      answer: emptyAnswer,
      citations: [],
      matchedCount: 0,
      modelId: "retrieval-only",
      latencyMs: 1,
    };
  }

  // Deduplicate by thread for clean citations
  const threadEmailMap = new Map<string, (typeof emails)[number]>();
  for (const email of emails) {
    if (!threadEmailMap.has(email.threadId)) {
      threadEmailMap.set(email.threadId, email);
    }
  }
  const uniqueEmails = Array.from(threadEmailMap.values()).slice(0, 10);

  const history = await db.aiChatMessage.findMany({
    where: { userId, conversationId },
    orderBy: { createdAt: "desc" },
    take: 6,
  });

  const provider = providerOverride ?? getAIProvider();
  const result = await provider.answerEmailQuestion({
    question,
    history: history
      .reverse()
      .slice(0, -1)
      .map((m) => ({
        role: m.role === "assistant" ? "assistant" : "user",
        content: m.content,
      })),
    contextEmails: uniqueEmails.map((e) => ({
      threadId: e.threadId,
      emailId: e.id,
      subject: e.subject,
      sender: e.senderName ? `${e.senderName} <${e.senderEmail}>` : e.senderEmail,
      receivedAt: e.receivedAt.toISOString(),
      category: e.category,
      summary: e.thread.threadSummary || e.analysis?.summary || e.snippet,
      excerpt: e.bodyText || e.snippet,
    })),
    onToken,
  });

  const citations: SearchCitation[] = uniqueEmails
    .filter(
      (e) =>
        result.citedThreadIds.length === 0 ||
        result.citedThreadIds.includes(e.threadId)
    )
    .map((e) => ({
      threadId: e.threadId,
      emailId: e.id,
      gmailThreadId: e.gmailThreadId,
      subject: e.subject,
      sender: e.senderName ? `${e.senderName} <${e.senderEmail}>` : e.senderEmail,
      receivedAt: e.receivedAt.toISOString(),
      priority: e.analysis?.priority ?? e.thread.highestPriority,
    }));

  await db.aiChatMessage.create({
    data: {
      userId,
      conversationId,
      role: "assistant",
      content: result.answer,
      citations: citations as unknown as Prisma.InputJsonValue,
      modelId: result.metrics.modelId,
      latencyMs: result.metrics.latencyMs,
    },
  });

  return {
    answer: result.answer,
    citations,
    matchedCount: uniqueEmails.length,
    modelId: result.metrics.modelId,
    latencyMs: result.metrics.latencyMs,
  };
}
