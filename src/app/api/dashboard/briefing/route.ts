import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAuthenticatedUser } from "@/lib/auth/session";
import { verifyCsrfRequest } from "@/lib/auth/csrf";
import { generateUserDailyBriefing } from "@/lib/ai/pipeline";
import { checkRateLimit } from "@/lib/rate-limit";

export async function GET() {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  const briefing = await db.dailyBriefing.findFirst({
    where: { userId: auth.session.user.id },
    orderBy: [{ briefingDate: "desc" }, { generatedAt: "desc" }],
  });

  return NextResponse.json({ briefing });
}

export async function POST(request: NextRequest) {
  const csrfError = verifyCsrfRequest(request);
  if (csrfError) return csrfError;

  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  const userId = auth.session.user.id;
  const limit = await checkRateLimit(`briefing:${userId}`, 5, 120);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Please wait before regenerating your briefing." },
      { status: 429 }
    );
  }

  const briefing = await generateUserDailyBriefing(userId);
  return NextResponse.json({ briefing });
}
