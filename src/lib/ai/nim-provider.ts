import OpenAI from "openai";
import { z } from "zod";
import { getEnv, isNvidiaNimConfigured } from "../env";
import { logger } from "../logger";
import {
  AIHealthCheckResult,
  AIProvider,
  AIUsageMetrics,
  AnalyzeEmailInput,
  AnswerEmailQuestionInput,
  AnswerEmailQuestionResult,
  DailyBriefingOutput,
  DailyBriefingOutputSchema,
  EmailAnalysisOutput,
  EmailAnalysisOutputSchema,
  ExtractActionItemsInput,
  ExtractedActionItemSchema,
  GenerateDailyBriefingInput,
  PriorityRankingOutput,
  PriorityRankingOutputSchema,
  RankPrioritiesInput,
  SummarizeThreadInput,
  ThreadSummaryOutput,
  ThreadSummaryOutputSchema,
} from "./provider";
import {
  buildAnalyzeEmailPrompt,
  buildDailyBriefingPrompt,
  buildExtractActionItemsPrompt,
  buildRankPrioritiesPrompt,
  buildSearchAnswerPrompt,
  buildSummarizeThreadPrompt,
} from "./prompts";

export class AINotConfiguredError extends Error {
  constructor(message = "NVIDIA NIM API key is not configured") {
    super(message);
    this.name = "AINotConfiguredError";
  }
}

/**
 * Strips <think>...</think> reasoning blocks and markdown fences so internal
 * reasoning traces are never exposed and JSON can be cleanly extracted.
 */
export function stripReasoningTraces(raw: string): string {
  return raw
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/```json\s*/gi, "")
    .replace(/```\s*/g, "")
    .trim();
}

export function extractJsonObject(raw: string): unknown {
  const cleaned = stripReasoningTraces(raw);
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    if (start === -1) {
      throw new Error("No JSON object found in model output");
    }
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = start; i < cleaned.length; i++) {
      const ch = cleaned[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === "\\" && inString) {
        escaped = true;
        continue;
      }
      if (ch === '"') {
        inString = !inString;
        continue;
      }
      if (!inString) {
        if (ch === "{") depth += 1;
        else if (ch === "}") {
          depth -= 1;
          if (depth === 0) {
            return JSON.parse(cleaned.slice(start, i + 1));
          }
        }
      }
    }
    throw new Error("Unbalanced JSON object in model output");
  }
}

export interface NimProviderConfig {
  apiKey?: string;
  baseURL?: string;
  model?: string;
  timeoutMs?: number;
  maxRetries?: number;
}

export class NvidiaNimProvider implements AIProvider {
  private readonly apiKey: string;
  private readonly baseURL: string;
  private readonly model: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private client: OpenAI | null = null;

  constructor(config?: NimProviderConfig) {
    const env = getEnv();
    this.apiKey = config?.apiKey ?? env.NVIDIA_NIM_API_KEY;
    this.baseURL = config?.baseURL ?? env.NVIDIA_NIM_BASE_URL;
    this.model = config?.model ?? env.NVIDIA_NIM_MODEL;
    this.timeoutMs = config?.timeoutMs ?? env.NVIDIA_NIM_TIMEOUT_MS;
    this.maxRetries = config?.maxRetries ?? env.NVIDIA_NIM_MAX_RETRIES;
  }

  private getClient(): OpenAI {
    if (!this.apiKey.trim()) {
      throw new AINotConfiguredError(
        "NVIDIA_NIM_API_KEY is missing. Set it in your server environment."
      );
    }
    if (!this.client) {
      this.client = new OpenAI({
        apiKey: this.apiKey,
        baseURL: this.baseURL,
        timeout: this.timeoutMs,
        maxRetries: 0, // handled explicitly with exponential backoff
      });
    }
    return this.client;
  }

  private async runChatWithRetry(params: {
    system: string;
    user: string;
    temperature?: number;
    maxTokens?: number;
    preferJson?: boolean;
  }): Promise<{
    content: string;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    latencyMs: number;
  }> {
    const client = this.getClient();
    const start = Date.now();
    let lastError: unknown;
    let stripOptionalParams = false;

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        const useOptional = !stripOptionalParams;
        const payload = {
          model: this.model,
          messages: [
            { role: "system" as const, content: params.system },
            { role: "user" as const, content: params.user },
          ],
          temperature: params.temperature ?? 0.15,
          max_tokens: params.maxTokens ?? 4096,
          ...(useOptional && params.preferJson
            ? { response_format: { type: "json_object" as const } }
            : {}),
          ...(useOptional
            ? { chat_template_kwargs: { enable_thinking: false } }
            : {}),
        };

        const response = await client.chat.completions.create(
          payload as Parameters<typeof client.chat.completions.create>[0] & {
            stream?: false;
          }
        );

        const content = response.choices[0]?.message?.content ?? "";
        const usage = response.usage;
        return {
          content,
          promptTokens: usage?.prompt_tokens ?? 0,
          completionTokens: usage?.completion_tokens ?? 0,
          totalTokens: usage?.total_tokens ?? 0,
          latencyMs: Date.now() - start,
        };
      } catch (err: unknown) {
        lastError = err;
        const status =
          typeof err === "object" && err !== null && "status" in err
            ? Number((err as { status?: unknown }).status)
            : undefined;
        // If response_format or chat_template_kwargs isn't supported (400/422), strip them on retry
        const unsupportedOptional = status === 400 || status === 422;
        if (unsupportedOptional) {
          stripOptionalParams = true;
        }
        const retryable =
          unsupportedOptional ||
          status === 429 ||
          (status !== undefined && status >= 500) ||
          status === undefined;

        if (!retryable || attempt === this.maxRetries) {
          throw err;
        }

        const backoff = Math.min(800 * Math.pow(2, attempt), 8000);
        logger.warn("Retrying NVIDIA NIM request", {
          model: this.model,
          attempt: attempt + 1,
          status,
          backoffMs: backoff,
        });
        await new Promise((r) => setTimeout(r, backoff));
      }
    }

    throw lastError;
  }

  private async runStructured<T>(params: {
    system: string;
    user: string;
    schema: z.ZodType<T, z.ZodTypeDef, unknown>;
    fallback: () => T;
    operationName: string;
  }): Promise<{ data: T; metrics: AIUsageMetrics }> {
    const first = await this.runChatWithRetry({
      system: params.system,
      user: params.user,
      preferJson: true,
    });

    try {
      const parsedJson = extractJsonObject(first.content);
      const validated = params.schema.parse(parsedJson);
      return {
        data: validated,
        metrics: {
          modelId: this.model,
          promptTokens: first.promptTokens,
          completionTokens: first.completionTokens,
          totalTokens: first.totalTokens,
          latencyMs: first.latencyMs,
          usedFallback: false,
        },
      };
    } catch (parseErr) {
      logger.warn("AI output failed schema validation; attempting controlled JSON repair", {
        operationName: params.operationName,
        error: parseErr instanceof Error ? parseErr.message : "unknown",
      });
    }

    // Controlled 1-shot repair attempt
    try {
      const repair = await this.runChatWithRetry({
        system:
          "You are a JSON repair assistant. Convert the malformed output into valid JSON matching the exact schema requested. Output ONLY JSON.",
        user: `Original prompt context:\n${params.user.slice(0, 1500)}\n\nMalformed response:\n${stripReasoningTraces(first.content).slice(0, 2500)}`,
        temperature: 0,
        preferJson: false,
      });

      const repairedJson = extractJsonObject(repair.content);
      const validated = params.schema.parse(repairedJson);
      return {
        data: validated,
        metrics: {
          modelId: this.model,
          promptTokens: first.promptTokens + repair.promptTokens,
          completionTokens: first.completionTokens + repair.completionTokens,
          totalTokens: first.totalTokens + repair.totalTokens,
          latencyMs: first.latencyMs + repair.latencyMs,
          usedFallback: false,
        },
      };
    } catch (repairErr) {
      logger.error("AI output repair failed; using safe structured fallback", {
        operationName: params.operationName,
        error: repairErr instanceof Error ? repairErr.message : "unknown",
      });
      return {
        data: params.fallback(),
        metrics: {
          modelId: this.model,
          promptTokens: first.promptTokens,
          completionTokens: first.completionTokens,
          totalTokens: first.totalTokens,
          latencyMs: first.latencyMs,
          usedFallback: true,
        },
      };
    }
  }

  async analyzeEmail(input: AnalyzeEmailInput): Promise<{
    data: EmailAnalysisOutput;
    metrics: AIUsageMetrics;
  }> {
    const { system, user } = buildAnalyzeEmailPrompt(input);
    return this.runStructured({
      system,
      user,
      schema: EmailAnalysisOutputSchema,
      operationName: "analyzeEmail",
      fallback: () => ({
        summary: `Email from ${input.senderName ?? input.senderEmail} regarding "${input.subject}".`,
        priority: input.gmailCategory === "PROMOTIONS" ? "low" : "medium",
        priority_score: input.gmailCategory === "PROMOTIONS" ? 15 : 40,
        category:
          input.gmailCategory === "PROMOTIONS" ? "promotional" : "informational",
        requires_action: false,
        requires_reply: false,
        is_informational: true,
        is_promotional: input.gmailCategory === "PROMOTIONS",
        is_transactional: false,
        signals: {
          explicit_urgency: 2,
          deadline_proximity: 0,
          required_user_action: 0,
          sender_relevance: 5,
          consequences_of_missing: 2,
          unanswered_request: input.isUnread ? 4 : 0,
        },
        action_items: [],
        key_points: [input.subject],
        reason_for_priority:
          "Structured fallback applied after malformed model response.",
        sentiment: "neutral",
        deadline: null,
        deadline_text: null,
        is_deadline_inferred: false,
        confidence: 0.4,
      }),
    });
  }

  async summarizeThread(input: SummarizeThreadInput): Promise<{
    data: ThreadSummaryOutput;
    metrics: AIUsageMetrics;
  }> {
    const { system, user } = buildSummarizeThreadPrompt(input);
    return this.runStructured({
      system,
      user,
      schema: ThreadSummaryOutputSchema,
      operationName: "summarizeThread",
      fallback: () => {
        const lastMsg = input.messages[input.messages.length - 1];
        const pending = lastMsg && !lastMsg.isSentByUser ? "user" : "none";
        return {
          thread_summary: `Conversation about "${input.subject}" with ${input.messages.length} message(s).`,
          original_request: input.subject,
          latest_status: pending === "user" ? "awaiting_user_reply" : "informational",
          pending_response_from: pending,
          decisions_made: [],
          unanswered_questions: [],
          commitments: [],
        };
      },
    });
  }

  async rankPriorities(input: RankPrioritiesInput): Promise<{
    data: PriorityRankingOutput;
    metrics: AIUsageMetrics;
  }> {
    const { system, user } = buildRankPrioritiesPrompt(input);
    return this.runStructured({
      system,
      user,
      schema: PriorityRankingOutputSchema,
      operationName: "rankPriorities",
      fallback: () => ({
        ranked_thread_ids: [...input.threads]
          .sort((a, b) => b.baseScore - a.baseScore)
          .map((t) => t.threadId),
        rationale_by_thread: {},
      }),
    });
  }

  async extractActionItems(input: ExtractActionItemsInput): Promise<{
    data: z.infer<typeof ExtractedActionItemSchema>[];
    metrics: AIUsageMetrics;
  }> {
    const { system, user } = buildExtractActionItemsPrompt(input);
    const wrapperSchema = z.object({
      action_items: z.array(ExtractedActionItemSchema).default([]),
    });
    const res = await this.runStructured({
      system,
      user,
      schema: wrapperSchema,
      operationName: "extractActionItems",
      fallback: () => ({ action_items: [] }),
    });
    return {
      data: res.data.action_items,
      metrics: res.metrics,
    };
  }

  async generateDailyBriefing(input: GenerateDailyBriefingInput): Promise<{
    data: DailyBriefingOutput;
    metrics: AIUsageMetrics;
  }> {
    const { system, user } = buildDailyBriefingPrompt(input);
    return this.runStructured({
      system,
      user,
      schema: DailyBriefingOutputSchema,
      operationName: "generateDailyBriefing",
      fallback: () => ({
        greeting: `Good day, ${input.userName}. Here is your inbox briefing.`,
        summary: `You have ${input.unreadCount} unread emails, ${input.newDevelopments.length} analyzed priority updates, and ${input.outstandingTasks.length} pending tasks.`,
        top_priorities: input.newDevelopments
          .slice(0, 5)
          .map((d) => `${d.subject} (${d.sender}) — ${d.summary}`),
        emails_requiring_response: input.newDevelopments
          .filter((d) => d.requiresReply)
          .slice(0, 5)
          .map((d) => `${d.subject} — awaiting reply to ${d.sender}`),
        important_updates: [],
        upcoming_deadlines: input.newDevelopments
          .filter((d) => d.deadline)
          .slice(0, 5)
          .map((d) => `${d.subject} (Due ${d.deadline})`),
        pending_tasks: input.outstandingTasks
          .slice(0, 5)
          .map((t) => `${t.title} [${t.priority}]`),
        review_later: [],
      }),
    });
  }

  async answerEmailQuestion(
    input: AnswerEmailQuestionInput
  ): Promise<AnswerEmailQuestionResult> {
    const client = this.getClient();
    const { system, user } = buildSearchAnswerPrompt(input);
    const messages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
      { role: "system", content: system },
      ...input.history.slice(-6).map((h) => ({ role: h.role, content: h.content })),
      { role: "user", content: user },
    ];

    const start = Date.now();
    if (input.onToken) {
      const streamPayload = {
        model: this.model,
        messages,
        temperature: 0.2,
        max_tokens: 2048,
        stream: true as const,
        chat_template_kwargs: { enable_thinking: false },
      };
      const stream = await client.chat.completions.create(
        streamPayload as Parameters<typeof client.chat.completions.create>[0] & {
          stream: true;
        }
      );

      let full = "";
      let insideThink = false;
      let buffer = "";
      for await (const chunk of stream) {
        const delta = chunk.choices[0]?.delta?.content ?? "";
        if (!delta) continue;
        buffer += delta;
        // Filter out <think> blocks even during streaming
        if (buffer.includes("<think>")) insideThink = true;
        if (insideThink) {
          if (buffer.includes("</think>")) {
            const after = buffer.split("</think>").pop() ?? "";
            insideThink = false;
            buffer = "";
            if (after) {
              full += after;
              input.onToken(after);
            }
          }
          continue;
        }
        full += buffer;
        input.onToken(buffer);
        buffer = "";
      }

      const cleaned = stripReasoningTraces(full);
      const citedThreadIds = input.contextEmails
        .map((e) => e.threadId)
        .filter((id) => cleaned.includes(id));

      return {
        answer: cleaned,
        citedThreadIds,
        metrics: {
          modelId: this.model,
          promptTokens: 0,
          completionTokens: 0,
          totalTokens: 0,
          latencyMs: Date.now() - start,
        },
      };
    }

    const nonStreamPayload = {
      model: this.model,
      messages,
      temperature: 0.2,
      max_tokens: 2048,
      chat_template_kwargs: { enable_thinking: false },
    };
    const res = await client.chat.completions.create(
      nonStreamPayload as Parameters<typeof client.chat.completions.create>[0] & {
        stream?: false;
      }
    );
    const rawContent = res.choices[0]?.message?.content ?? "";
    const answer = stripReasoningTraces(rawContent);
    const citedThreadIds = input.contextEmails
      .map((e) => e.threadId)
      .filter((id) => answer.includes(id));

    return {
      answer,
      citedThreadIds,
      metrics: {
        modelId: this.model,
        promptTokens: res.usage?.prompt_tokens ?? 0,
        completionTokens: res.usage?.completion_tokens ?? 0,
        totalTokens: res.usage?.total_tokens ?? 0,
        latencyMs: Date.now() - start,
      },
    };
  }

  async healthCheck(): Promise<AIHealthCheckResult> {
    const start = Date.now();
    if (!this.apiKey.trim()) {
      return {
        ok: false,
        provider: "nvidia-nim",
        modelId: this.model,
        latencyMs: 0,
        configured: false,
        error: "NVIDIA_NIM_API_KEY is not configured.",
      };
    }

    try {
      const client = this.getClient();
      await client.chat.completions.create({
        model: this.model,
        messages: [{ role: "user", content: 'Reply with {"status":"ok"}' }],
        max_tokens: 24,
        temperature: 0,
      });
      return {
        ok: true,
        provider: "nvidia-nim",
        modelId: this.model,
        latencyMs: Date.now() - start,
        configured: true,
      };
    } catch (err) {
      return {
        ok: false,
        provider: "nvidia-nim",
        modelId: this.model,
        latencyMs: Date.now() - start,
        configured: isNvidiaNimConfigured(),
        error: err instanceof Error ? err.message : "Health check failed",
      };
    }
  }
}

let customProviderOverride: AIProvider | null = null;

export function setAIProviderOverride(provider: AIProvider | null): void {
  customProviderOverride = provider;
}

export function getAIProvider(): AIProvider {
  if (customProviderOverride) {
    return customProviderOverride;
  }
  return new NvidiaNimProvider();
}
