import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import type { User, UserPreference } from "@prisma/client";
import { db } from "../db";
import {
  generateOpaqueToken,
  hashToken,
  signValue,
  verifySignedValue,
} from "../crypto";
import { getEnv } from "../env";

export const SESSION_COOKIE_NAME = "mailmind_session";
export const CSRF_COOKIE_NAME = "mailmind_csrf";
export const OAUTH_STATE_COOKIE_NAME = "mailmind_oauth_state";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 14; // 14 days

export interface AuthenticatedSession {
  sessionId: string;
  user: User & { preferences: UserPreference | null };
  csrfToken: string;
}

export async function createUserSession(userId: string): Promise<{
  cookieValue: string;
  csrfCookieValue: string;
  csrfToken: string;
  expiresAt: Date;
}> {
  const rawToken = generateOpaqueToken(32);
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000);

  await db.userSession.create({
    data: {
      userId,
      tokenHash,
      expiresAt,
    },
  });

  const csrfToken = generateOpaqueToken(24);
  return {
    cookieValue: signValue(rawToken),
    csrfCookieValue: signValue(csrfToken),
    csrfToken,
    expiresAt,
  };
}

export function applySessionCookies(
  response: NextResponse,
  sessionCookieValue: string,
  csrfCookieValue: string,
  expiresAt: Date
): void {
  const isProd = getEnv().NODE_ENV === "production";
  response.cookies.set(SESSION_COOKIE_NAME, sessionCookieValue, {
    httpOnly: true,
    sameSite: "lax",
    secure: isProd,
    path: "/",
    expires: expiresAt,
  });
  response.cookies.set(CSRF_COOKIE_NAME, csrfCookieValue, {
    httpOnly: false,
    sameSite: "lax",
    secure: isProd,
    path: "/",
    expires: expiresAt,
  });
}

export function clearSessionCookies(response: NextResponse): void {
  response.cookies.delete(SESSION_COOKIE_NAME);
  response.cookies.delete(CSRF_COOKIE_NAME);
  response.cookies.delete(OAUTH_STATE_COOKIE_NAME);
}

export async function getCurrentSession(): Promise<AuthenticatedSession | null> {
  const cookieStore = await cookies();
  const rawCookie = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!rawCookie) return null;

  const rawToken = verifySignedValue(rawCookie);
  if (!rawToken) return null;

  const tokenHash = hashToken(rawToken);
  const session = await db.userSession.findUnique({
    where: { tokenHash },
    include: {
      user: {
        include: {
          preferences: true,
        },
      },
    },
  });

  if (!session || session.expiresAt <= new Date()) {
    if (session) {
      await db.userSession.delete({ where: { id: session.id } }).catch(() => {});
    }
    return null;
  }

  const csrfCookie = cookieStore.get(CSRF_COOKIE_NAME)?.value;
  const verifiedCsrf = csrfCookie ? verifySignedValue(csrfCookie) : null;

  return {
    sessionId: session.id,
    user: session.user,
    csrfToken: verifiedCsrf ?? "",
  };
}

export async function revokeCurrentSession(): Promise<void> {
  const cookieStore = await cookies();
  const rawCookie = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!rawCookie) return;
  const rawToken = verifySignedValue(rawCookie);
  if (!rawToken) return;
  const tokenHash = hashToken(rawToken);
  await db.userSession.deleteMany({ where: { tokenHash } });
}

export async function requireAuthenticatedUser(): Promise<
  | { ok: true; session: AuthenticatedSession }
  | { ok: false; response: NextResponse }
> {
  const session = await getCurrentSession();
  if (!session) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Authentication required" },
        { status: 401 }
      ),
    };
  }
  return { ok: true, session };
}
