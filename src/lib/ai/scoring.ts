import type { PriorityLevel } from "@prisma/client";
import type { EmailAnalysisOutput } from "./provider";

export interface PriorityWeights {
  urgency: number;
  deadline: number;
  action: number;
  sender: number;
  consequences: number;
  unanswered: number;
  recency: number;
}

export const DEFAULT_PRIORITY_WEIGHTS: PriorityWeights = {
  urgency: 20,
  deadline: 20,
  action: 20,
  sender: 10,
  consequences: 15,
  unanswered: 10,
  recency: 5,
};

export interface ScoreBreakdown {
  explicitUrgency: number;
  deadlineProximity: number;
  requiredAction: number;
  senderRelevance: number;
  consequences: number;
  unansweredRequest: number;
  recency: number;
  feedbackAdjustment: number;
  promotionalPenalty: number;
}

export function normalizeWeights(raw?: Partial<PriorityWeights> | null): PriorityWeights {
  const merged = {
    urgency: raw?.urgency ?? DEFAULT_PRIORITY_WEIGHTS.urgency,
    deadline: raw?.deadline ?? DEFAULT_PRIORITY_WEIGHTS.deadline,
    action: raw?.action ?? DEFAULT_PRIORITY_WEIGHTS.action,
    sender: raw?.sender ?? DEFAULT_PRIORITY_WEIGHTS.sender,
    consequences: raw?.consequences ?? DEFAULT_PRIORITY_WEIGHTS.consequences,
    unanswered: raw?.unanswered ?? DEFAULT_PRIORITY_WEIGHTS.unanswered,
    recency: raw?.recency ?? DEFAULT_PRIORITY_WEIGHTS.recency,
  };
  const sum =
    merged.urgency +
    merged.deadline +
    merged.action +
    merged.sender +
    merged.consequences +
    merged.unanswered +
    merged.recency;
  if (sum <= 0) return DEFAULT_PRIORITY_WEIGHTS;
  const scale = 100 / sum;
  return {
    urgency: merged.urgency * scale,
    deadline: merged.deadline * scale,
    action: merged.action * scale,
    sender: merged.sender * scale,
    consequences: merged.consequences * scale,
    unanswered: merged.unanswered * scale,
    recency: merged.recency * scale,
  };
}

function computeDeadlineProximitySignal(deadline: Date | null, now: Date): number {
  if (!deadline) return 0;
  const hoursRemaining = (deadline.getTime() - now.getTime()) / (1000 * 60 * 60);
  if (hoursRemaining <= 0) return 10; // overdue or immediate
  if (hoursRemaining <= 24) return 9.5;
  if (hoursRemaining <= 48) return 8.5;
  if (hoursRemaining <= 24 * 5) return 7;
  if (hoursRemaining <= 24 * 14) return 4.5;
  return 2;
}

function computeRecencySignal(receivedAt: Date, now: Date): number {
  const ageHours = Math.max(0, (now.getTime() - receivedAt.getTime()) / (1000 * 60 * 60));
  if (ageHours <= 6) return 10;
  if (ageHours <= 24) return 8;
  if (ageHours <= 72) return 6;
  if (ageHours <= 24 * 7) return 4;
  if (ageHours <= 24 * 30) return 2;
  return 1;
}

export function scoreToPriorityLevel(score: number): PriorityLevel {
  if (score >= 88) return "P0";
  if (score >= 70) return "P1";
  if (score >= 46) return "P2";
  if (score >= 22) return "P3";
  return "P4";
}

/**
 * Transparent deterministic 7-factor priority calculation.
 * Never lets promotional hype alone achieve high priority and preserves
 * clear separation from Gmail's native IMPORTANT marker.
 */
export function calculatePriorityScore(params: {
  aiOutput: EmailAnalysisOutput;
  resolvedDeadline: Date | null;
  receivedAt: Date;
  isSentByUser: boolean;
  isUnread: boolean;
  gmailCategory: string;
  weights?: Partial<PriorityWeights> | null;
  sensitivity?: "conservative" | "balanced" | "proactive" | string;
  feedbackAdjustment?: number;
  now?: Date;
}): {
  priorityScore: number;
  priority: PriorityLevel;
  breakdown: ScoreBreakdown;
} {
  const now = params.now ?? new Date();
  const w = normalizeWeights(params.weights);
  const sig = params.aiOutput.signals;

  const explicitUrgency = Math.min(10, Math.max(0, sig.explicit_urgency));
  const deadlineProximity = Math.max(
    Math.min(10, Math.max(0, sig.deadline_proximity)),
    computeDeadlineProximitySignal(params.resolvedDeadline, now)
  );
  const requiredAction = params.isSentByUser
    ? 0
    : Math.max(
        sig.required_user_action,
        params.aiOutput.requires_action ? 7 : 0
      );
  const senderRelevance = Math.min(10, Math.max(0, sig.sender_relevance));
  const consequences = Math.min(10, Math.max(0, sig.consequences_of_missing));
  const unansweredRequest = params.isSentByUser
    ? 0
    : Math.max(
        sig.unanswered_request,
        params.aiOutput.requires_reply && params.isUnread ? 7.5 : 0
      );
  const recency = computeRecencySignal(params.receivedAt, now);

  let rawWeighted =
    (explicitUrgency / 10) * w.urgency +
    (deadlineProximity / 10) * w.deadline +
    (requiredAction / 10) * w.action +
    (senderRelevance / 10) * w.sender +
    (consequences / 10) * w.consequences +
    (unansweredRequest / 10) * w.unanswered +
    (recency / 10) * w.recency;

  // Sensitivity calibration
  if (params.sensitivity === "proactive") {
    rawWeighted *= 1.08;
  } else if (params.sensitivity === "conservative") {
    rawWeighted *= 0.92;
  }

  // Prevent promotional/marketing hype or spam from inflating priority
  let promotionalPenalty = 0;
  if (
    params.aiOutput.is_promotional ||
    params.aiOutput.category === "promotional" ||
    params.gmailCategory === "PROMOTIONS" ||
    params.gmailCategory === "SPAM"
  ) {
    if (!params.aiOutput.requires_action && !params.resolvedDeadline) {
      promotionalPenalty = 35;
      rawWeighted = Math.min(rawWeighted, 35);
    } else {
      promotionalPenalty = 15;
    }
  }

  // Sent messages by user themselves shouldn't rank as top inbox actions
  if (params.isSentByUser) {
    rawWeighted = Math.min(rawWeighted, 25);
  }

  const feedbackAdjustment = params.feedbackAdjustment ?? 0;
  const finalScore = Math.round(
    Math.min(100, Math.max(0, rawWeighted - promotionalPenalty + feedbackAdjustment))
  );

  return {
    priorityScore: finalScore,
    priority: scoreToPriorityLevel(finalScore),
    breakdown: {
      explicitUrgency: Number(((explicitUrgency / 10) * w.urgency).toFixed(1)),
      deadlineProximity: Number(((deadlineProximity / 10) * w.deadline).toFixed(1)),
      requiredAction: Number(((requiredAction / 10) * w.action).toFixed(1)),
      senderRelevance: Number(((senderRelevance / 10) * w.sender).toFixed(1)),
      consequences: Number(((consequences / 10) * w.consequences).toFixed(1)),
      unansweredRequest: Number(((unansweredRequest / 10) * w.unanswered).toFixed(1)),
      recency: Number(((recency / 10) * w.recency).toFixed(1)),
      feedbackAdjustment,
      promotionalPenalty,
    },
  };
}
