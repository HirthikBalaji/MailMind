import { NextRequest, NextResponse } from "next/server";
import {
  clearSessionCookies,
  requireAuthenticatedUser,
  revokeCurrentSession,
} from "@/lib/auth/session";
import { verifyCsrfRequest } from "@/lib/auth/csrf";
import { revokeAndDisconnectGoogleAccount } from "@/lib/gmail/oauth";
import { recordAuditLog } from "@/lib/audit";

export async function POST(request: NextRequest) {
  const csrfError = verifyCsrfRequest(request);
  if (csrfError) return csrfError;

  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  await revokeAndDisconnectGoogleAccount(auth.session.user.id);
  await revokeCurrentSession();
  await recordAuditLog({
    userId: auth.session.user.id,
    action: "GMAIL_DISCONNECTED",
    status: "SUCCESS",
  });

  const response = NextResponse.json({
    ok: true,
    message: "Google account disconnected and local OAuth tokens cleared.",
  });
  clearSessionCookies(response);
  return response;
}
