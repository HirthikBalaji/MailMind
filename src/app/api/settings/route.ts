import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { getEnv, isNvidiaNimConfigured } from "@/lib/env";
import { requireAuthenticatedUser } from "@/lib/auth/session";
import { verifyCsrfRequest } from "@/lib/auth/csrf";
import { recordAuditLog } from "@/lib/audit";

const settingsSchema = z.object({
  timezone: z.string().min(1).max(80).optional(),
  recentWindowDays: z.number().int().min(1).max(365).optional(),
  includeOlderUnread: z.boolean().optional(),
  includePromotions: z.boolean().optional(),
  includeUpdates: z.boolean().optional(),
  includeSocial: z.boolean().optional(),
  includeForums: z.boolean().optional(),
  includeSpam: z.boolean().optional(),
  excludeTrash: z.boolean().optional(),
  analysisDetailLevel: z.enum(["concise", "standard", "detailed"]).optional(),
  prioritySensitivity: z.enum(["conservative", "balanced", "proactive"]).optional(),
  briefingEnabled: z.boolean().optional(),
  briefingTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  priorityWeights: z
    .object({
      urgency: z.number().min(0).max(100),
      deadline: z.number().min(0).max(100),
      action: z.number().min(0).max(100),
      sender: z.number().min(0).max(100),
      consequences: z.number().min(0).max(100),
      unanswered: z.number().min(0).max(100),
      recency: z.number().min(0).max(100),
    })
    .optional(),
  notifyDailyBriefing: z.boolean().optional(),
  notifyDeadlines: z.boolean().optional(),
  notifyHighPriority: z.boolean().optional(),
  notifyFollowUps: z.boolean().optional(),
  browserNotifications: z.boolean().optional(),
});

export async function GET() {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  const userId = auth.session.user.id;
  const env = getEnv();

  const [user, googleAccount, syncState] = await Promise.all([
    db.user.findUnique({
      where: { id: userId },
      include: { preferences: true },
    }),
    db.googleAccount.findFirst({
      where: { userId },
      orderBy: { connectedAt: "desc" },
      select: {
        email: true,
        status: true,
        grantedScopes: true,
        connectedAt: true,
      },
    }),
    db.syncState.findUnique({ where: { userId } }),
  ]);

  return NextResponse.json({
    user: user
      ? {
          id: user.id,
          email: user.email,
          displayName: user.displayName,
          timezone: user.timezone,
        }
      : null,
    preferences: user?.preferences,
    googleAccount,
    syncState,
    aiConfig: {
      provider: "NVIDIA NIM",
      modelId: env.NVIDIA_NIM_MODEL,
      configured: isNvidiaNimConfigured(),
      analysisVersion: env.AI_ANALYSIS_VERSION,
    },
  });
}

export async function PATCH(request: NextRequest) {
  const csrfError = verifyCsrfRequest(request);
  if (csrfError) return csrfError;

  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  const userId = auth.session.user.id;
  const rawBody = await request.json().catch(() => null);
  const parsed = settingsSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid settings payload", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const { timezone, priorityWeights, ...prefUpdates } = parsed.data;

  if (timezone) {
    await db.user.update({
      where: { id: userId },
      data: { timezone },
    });
  }

  const preferences = await db.userPreference.upsert({
    where: { userId },
    update: {
      ...prefUpdates,
      ...(priorityWeights
        ? { priorityWeights: priorityWeights as unknown as Prisma.InputJsonValue }
        : {}),
    },
    create: {
      userId,
      ...prefUpdates,
      ...(priorityWeights
        ? { priorityWeights: priorityWeights as unknown as Prisma.InputJsonValue }
        : {}),
    },
  });

  await recordAuditLog({
    userId,
    action: "SETTINGS_UPDATED",
    status: "SUCCESS",
    metadata: { updatedKeys: Object.keys(parsed.data) },
  });

  return NextResponse.json({ ok: true, preferences, timezone });
}
