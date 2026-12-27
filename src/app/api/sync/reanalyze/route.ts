import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/auth/session";
import { verifyCsrfRequest } from "@/lib/auth/csrf";
import { checkRateLimit } from "@/lib/rate-limit";
import { enqueueReanalyzeUserJob } from "@/lib/queue/queues";
import { recordAuditLog } from "@/lib/audit";

export async function POST(request: NextRequest) {
  const csrfError = verifyCsrfRequest(request);
  if (csrfError) return csrfError;

  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  const userId = auth.session.user.id;
  const limit = await checkRateLimit(`reanalyze:${userId}`, 3, 300);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Reanalysis rate limit exceeded. Please try again in a few minutes." },
      { status: 429 }
    );
  }

  const jobId = await enqueueReanalyzeUserJob(userId);
  await recordAuditLog({
    userId,
    action: "AI_REANALYZE_TRIGGERED",
    status: "SUCCESS",
    metadata: { jobId },
  });

  return NextResponse.json({ ok: true, jobId });
}
