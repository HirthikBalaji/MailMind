import { NextRequest, NextResponse } from "next/server";
import {
  clearSessionCookies,
  requireAuthenticatedUser,
  revokeCurrentSession,
} from "@/lib/auth/session";
import { verifyCsrfRequest } from "@/lib/auth/csrf";
import { recordAuditLog } from "@/lib/audit";

export async function POST(request: NextRequest) {
  const csrfError = verifyCsrfRequest(request);
  if (csrfError) return csrfError;

  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  await revokeCurrentSession();
  await recordAuditLog({
    userId: auth.session.user.id,
    action: "AUTH_LOGOUT",
    status: "SUCCESS",
  });

  const response = NextResponse.json({ ok: true });
  clearSessionCookies(response);
  return response;
}
