import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { clearSessionCookies, requireAuthenticatedUser } from "@/lib/auth/session";
import { verifyCsrfRequest } from "@/lib/auth/csrf";
import { revokeAndDisconnectGoogleAccount } from "@/lib/gmail/oauth";
import { recordAuditLog } from "@/lib/audit";

export async function POST(request: NextRequest) {
  const csrfError = verifyCsrfRequest(request);
  if (csrfError) return csrfError;

  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  const userId = auth.session.user.id;
  await revokeAndDisconnectGoogleAccount(userId);
  await db.user.delete({ where: { id: userId } });

  await recordAuditLog({
    userId: null,
    action: "ACCOUNT_DELETED",
    status: "SUCCESS",
  });

  const response = NextResponse.json({
    ok: true,
    message:
      "Your MailMind account and all associated data have been permanently deleted. Your Gmail messages remain intact in Google.",
  });
  clearSessionCookies(response);
  return response;
}
