import { z } from "zod";

export const PriorityCodeSchema = z.enum(["P0", "P1", "P2", "P3", "P4"]);
export type PriorityCode = z.infer<typeof PriorityCodeSchema>;

export const ExtractedActionItemSchema = z.object({
  title: z.string().min(1).max(200),
  description: z.string().min(1).max(1000),
  suggested_next_action: z.string().max(300).optional().default(""),
  due_date: z.string().nullable().default(null),
  due_date_text: z.string().nullable().optional().default(null),
  confidence: z.number().min(0).max(1).default(0.8),
});

export const EmailAnalysisOutputSchema = z.object({
  summary: z.string().min(1).max(1000),
  priority: z.enum(["critical", "high", "medium", "low", "informational"]),
  priority_score: z.number().min(0).max(100),
  category: z.enum([
    "action_required",
    "reply_needed",
    "deadline",
    "important_update",
    "informational",
    "promotional",
    "transactional",
  ]),
  requires_action: z.boolean(),
  requires_reply: z.boolean(),
  is_informational: z.boolean().default(false),
  is_promotional: z.boolean().default(false),
  is_transactional: z.boolean().default(false),
  signals: z
    .object({
      explicit_urgency: z.number().min(0).max(10).default(0),
      deadline_proximity: z.number().min(0).max(10).default(0),
      required_user_action: z.number().min(0).max(10).default(0),
      sender_relevance: z.number().min(0).max(10).default(5),
      consequences_of_missing: z.number().min(0).max(10).default(0),
      unanswered_request: z.number().min(0).max(10).default(0),
    })
    .default({
      explicit_urgency: 0,
      deadline_proximity: 0,
      required_user_action: 0,
      sender_relevance: 5,
      consequences_of_missing: 0,
      unanswered_request: 0,
    }),
  action_items: z.array(ExtractedActionItemSchema).max(10).default([]),
  key_points: z.array(z.string().max(300)).max(8).default([]),
  reason_for_priority: z.string().min(1).max(500),
  sentiment: z.enum(["urgent", "positive", "neutral", "negative"]).default("neutral"),
  deadline: z.string().nullable().default(null),
  deadline_text: z.string().nullable().optional().default(null),
  is_deadline_inferred: z.boolean().default(false),
  confidence: z.number().min(0).max(1).default(0.85),
});

export type EmailAnalysisOutput = z.infer<typeof EmailAnalysisOutputSchema>;

export const ThreadSummaryOutputSchema = z.object({
  thread_summary: z.string().min(1).max(1500),
  original_request: z.string().max(500).default(""),
  latest_status: z.enum([
    "awaiting_user_reply",
    "awaiting_other_reply",
    "action_pending",
    "resolved",
    "informational",
  ]),
  pending_response_from: z.enum(["user", "other", "none"]),
  decisions_made: z.array(z.string().max(300)).max(10).default([]),
  unanswered_questions: z.array(z.string().max(300)).max(10).default([]),
  commitments: z.array(z.string().max(300)).max(10).default([]),
});

export type ThreadSummaryOutput = z.infer<typeof ThreadSummaryOutputSchema>;

export const PriorityRankingOutputSchema = z.object({
  ranked_thread_ids: z.array(z.string()).default([]),
  rationale_by_thread: z.record(z.string(), z.string()).default({}),
});

export type PriorityRankingOutput = z.infer<typeof PriorityRankingOutputSchema>;

export const DailyBriefingOutputSchema = z.object({
  greeting: z.string().min(1).max(200),
  summary: z.string().min(1).max(1200),
  top_priorities: z.array(z.string().max(350)).max(8).default([]),
  emails_requiring_response: z.array(z.string().max(350)).max(8).default([]),
  important_updates: z.array(z.string().max(350)).max(8).default([]),
  upcoming_deadlines: z.array(z.string().max(350)).max(8).default([]),
  pending_tasks: z.array(z.string().max(350)).max(8).default([]),
  review_later: z.array(z.string().max(350)).max(8).default([]),
});

export type DailyBriefingOutput = z.infer<typeof DailyBriefingOutputSchema>;

export interface AIUsageMetrics {
  modelId: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  latencyMs: number;
  usedFallback?: boolean;
}

export interface AnalyzeEmailInput {
  senderName: string | null;
  senderEmail: string;
  subject: string;
  bodyText: string;
  receivedAt: string;
  gmailCategory: string;
  labels: string[];
  hasAttachments: boolean;
  attachmentNames: string[];
  isUnread: boolean;
  isSentByUser: boolean;
  userTimezone: string;
  detailLevel: string;
}

export interface SummarizeThreadInput {
  subject: string;
  userEmail: string;
  messages: Array<{
    sender: string;
    receivedAt: string;
    isSentByUser: boolean;
    bodyText: string;
  }>;
}

export interface RankPrioritiesInput {
  threads: Array<{
    threadId: string;
    subject: string;
    summary: string;
    baseScore: number;
    requiresReply: boolean;
    deadline: string | null;
  }>;
}

export interface ExtractActionItemsInput {
  sender: string;
  subject: string;
  bodyText: string;
  receivedAt: string;
  userTimezone: string;
}

export interface GenerateDailyBriefingInput {
  userName: string;
  userTimezone: string;
  briefingDate: string;
  newDevelopments: Array<{
    subject: string;
    sender: string;
    priority: string;
    summary: string;
    requiresReply: boolean;
    deadline: string | null;
  }>;
  outstandingTasks: Array<{
    title: string;
    priority: string;
    dueDate: string | null;
    status: string;
  }>;
  updatesCount: number;
  unreadCount: number;
}

export interface AnswerEmailQuestionInput {
  question: string;
  history: Array<{ role: "user" | "assistant"; content: string }>;
  contextEmails: Array<{
    threadId: string;
    emailId: string;
    subject: string;
    sender: string;
    receivedAt: string;
    category: string;
    summary: string;
    excerpt: string;
  }>;
  onToken?: (delta: string) => void;
}

export interface AnswerEmailQuestionResult {
  answer: string;
  citedThreadIds: string[];
  metrics: AIUsageMetrics;
}

export interface AIHealthCheckResult {
  ok: boolean;
  provider: string;
  modelId: string;
  latencyMs: number;
  configured: boolean;
  error?: string;
}

export interface AIProvider {
  analyzeEmail(input: AnalyzeEmailInput): Promise<{
    data: EmailAnalysisOutput;
    metrics: AIUsageMetrics;
  }>;
  summarizeThread(input: SummarizeThreadInput): Promise<{
    data: ThreadSummaryOutput;
    metrics: AIUsageMetrics;
  }>;
  rankPriorities(input: RankPrioritiesInput): Promise<{
    data: PriorityRankingOutput;
    metrics: AIUsageMetrics;
  }>;
  extractActionItems(input: ExtractActionItemsInput): Promise<{
    data: z.infer<typeof ExtractedActionItemSchema>[];
    metrics: AIUsageMetrics;
  }>;
  generateDailyBriefing(input: GenerateDailyBriefingInput): Promise<{
    data: DailyBriefingOutput;
    metrics: AIUsageMetrics;
  }>;
  answerEmailQuestion(input: AnswerEmailQuestionInput): Promise<AnswerEmailQuestionResult>;
  healthCheck(): Promise<AIHealthCheckResult>;
}
