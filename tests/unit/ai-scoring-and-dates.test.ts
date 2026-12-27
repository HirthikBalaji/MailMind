import { describe, expect, it } from "vitest";
import { resolveDeadlineDate } from "@/lib/ai/dates";
import { calculatePriorityScore } from "@/lib/ai/scoring";
import {
  extractJsonObject,
  NvidiaNimProvider,
  stripReasoningTraces,
} from "@/lib/ai/nim-provider";
import type { EmailAnalysisOutput } from "@/lib/ai/provider";

const baseAiOutput: EmailAnalysisOutput = {
  summary: "Please review and sign the contract.",
  priority: "high",
  priority_score: 82,
  category: "action_required",
  requires_action: true,
  requires_reply: true,
  is_informational: false,
  is_promotional: false,
  is_transactional: false,
  signals: {
    explicit_urgency: 8,
    deadline_proximity: 7,
    required_user_action: 9,
    sender_relevance: 8,
    consequences_of_missing: 8,
    unanswered_request: 9,
  },
  action_items: [],
  key_points: ["Contract review"],
  reason_for_priority: "Signature needed",
  sentiment: "neutral",
  deadline: null,
  deadline_text: null,
  is_deadline_inferred: false,
  confidence: 0.92,
};

describe("Timezone-aware Deadline Resolution", () => {
  const ref = new Date("2026-12-21T14:00:00Z"); // Monday

  it("resolves explicit ISO dates accurately", () => {
    const res = resolveDeadlineDate({
      explicitIso: "2026-12-30T17:00:00Z",
      referenceTimestamp: ref,
      timezone: "America/New_York",
    });
    expect(res.date?.toISOString()).toBe("2026-12-30T17:00:00.000Z");
    expect(res.isInferred).toBe(false);
  });

  it("resolves relative phrases like 'next Friday' and marks them inferred", () => {
    const res = resolveDeadlineDate({
      explicitIso: null,
      relativeText: "next Friday",
      referenceTimestamp: ref,
      timezone: "America/New_York",
    });
    expect(res.date).not.toBeNull();
    expect(res.isInferred).toBe(true);
    expect(res.date!.getUTCDay()).toBe(5);
  });

  it("returns null without fabricating dates when no deadline text exists", () => {
    const res = resolveDeadlineDate({
      explicitIso: null,
      relativeText: null,
      referenceTimestamp: ref,
      timezone: "UTC",
    });
    expect(res.date).toBeNull();
  });
});

describe("Deterministic 7-Factor Priority Scoring", () => {
  const now = new Date("2026-12-28T10:00:00Z");

  it("ranks genuine urgent action items high and caps promotional hype", () => {
    const urgent = calculatePriorityScore({
      aiOutput: baseAiOutput,
      resolvedDeadline: new Date("2026-12-29T10:00:00Z"),
      receivedAt: new Date("2026-12-28T08:00:00Z"),
      isSentByUser: false,
      isUnread: true,
      gmailCategory: "PRIMARY",
      now,
    });

    const promo = calculatePriorityScore({
      aiOutput: {
        ...baseAiOutput,
        category: "promotional",
        is_promotional: true,
        requires_action: false,
        requires_reply: false,
        signals: {
          explicit_urgency: 9,
          deadline_proximity: 8,
          required_user_action: 1,
          sender_relevance: 2,
          consequences_of_missing: 1,
          unanswered_request: 0,
        },
      },
      resolvedDeadline: null,
      receivedAt: new Date("2026-12-28T09:00:00Z"),
      isSentByUser: false,
      isUnread: true,
      gmailCategory: "PROMOTIONS",
      now,
    });

    expect(urgent.priorityScore).toBeGreaterThanOrEqual(80);
    expect(["P0", "P1"]).toContain(urgent.priority);
    expect(promo.priorityScore).toBeLessThan(25);
    expect(["P3", "P4"]).toContain(promo.priority);
  });
});

describe("NVIDIA NIM Parsing & Resilience", () => {
  it("strips <think> reasoning blocks and parses embedded JSON", () => {
    const raw = `<think>Internal chain of thought must be stripped.</think>
    \`\`\`json
    {"status": "ok", "count": 2}
    \`\`\``;
    expect(stripReasoningTraces(raw)).not.toContain("Internal chain");
    expect(extractJsonObject(raw)).toEqual({ status: "ok", count: 2 });
  });

  it("reports unconfigured healthCheck cleanly when NVIDIA_NIM_API_KEY is empty", async () => {
    const provider = new NvidiaNimProvider({ apiKey: "" });
    const health = await provider.healthCheck();
    expect(health.ok).toBe(false);
    expect(health.configured).toBe(false);
  });
});
