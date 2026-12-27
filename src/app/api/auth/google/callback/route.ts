import { NextRequest, NextResponse } from "next/server";
import { GoogleConnectionStatus } from "@prisma/client";
import { getEnv, isGoogleOAuthConfigured } from "@/lib/env";
import { db } from "@/lib/db";
import { encryptSecret, verifySignedValue } from "@/lib/crypto";
import {
  OAUTH_STATE_COOKIE_NAME,
  applySessionCookies,
  createUserSession,
} from "@/lib/auth/session";
import {
  GMAIL_READONLY_SCOPE,
  exchangeCodeForTokens,
} from "@/lib/gmail/oauth";
import { recordAuditLog } from "@/lib/audit";
import { logger } from "@/lib/logger";
import { enqueueSyncJob } from "@/lib/queue/queues";
import crypto from "crypto";

function redirectError(appUrl: string, reason: string) {
  const url = new URL("/auth/error", appUrl);
  url.searchParams.set("reason", reason);
  const response = NextResponse.redirect(url);
  response.cookies.delete(OAUTH_STATE_COOKIE_NAME);
  return response;
}

export async function GET(request: NextRequest) {
  const env = getEnv();
  if (!isGoogleOAuthConfigured()) {
    return redirectError(env.APP_URL, "oauth_not_configured");
  }

  const searchParams = request.nextUrl.searchParams;
  const oauthError = searchParams.get("error");
  if (oauthError) {
    await recordAuditLog({
      action: "AUTH_LOGIN_FAILED",
      status: "FAILURE",
      metadata: { reason: oauthError },
    });
    return redirectError(env.APP_URL, oauthError);
  }

  const code = searchParams.get("code");
  const state = searchParams.get("state");
  const stateCookie = request.cookies.get(OAUTH_STATE_COOKIE_NAME)?.value;

  if (!code || !state || !stateCookie) {
    return redirectError(env.APP_URL, "invalid_oauth_state");
  }

  const verifiedStateJson = verifySignedValue(stateCookie);
  if (!verifiedStateJson) {
    return redirectError(env.APP_URL, "invalid_oauth_state");
  }

  let parsedState: { state: string; codeVerifier: string; issuedAt: number };
  try {
    parsedState = JSON.parse(verifiedStateJson);
  } catch {
    return redirectError(env.APP_URL, "invalid_oauth_state");
  }

  const stateBuf = Buffer.from(state);
  const expectedBuf = Buffer.from(parsedState.state);
  const isExpired = Date.now() - parsedState.issuedAt > 10 * 60 * 1000;
  if (
    isExpired ||
    stateBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(stateBuf, expectedBuf)
  ) {
    return redirectError(env.APP_URL, "expired_oauth_state");
  }

  try {
    const { tokens, grantedScopes, profile } = await exchangeCodeForTokens({
      code,
      codeVerifier: parsedState.codeVerifier,
    });

    if (!grantedScopes.includes(GMAIL_READONLY_SCOPE)) {
      await recordAuditLog({
        action: "AUTH_LOGIN_FAILED",
        status: "FAILURE",
        metadata: { reason: "missing_gmail_readonly_scope" },
      });
      return redirectError(env.APP_URL, "missing_gmail_scope");
    }

    if (!tokens.access_token) {
      return redirectError(env.APP_URL, "missing_access_token");
    }

    const user = await db.user.upsert({
      where: { email: profile.email },
      update: {
        displayName: profile.displayName,
        avatarUrl: profile.avatarUrl,
      },
      create: {
        email: profile.email,
        displayName: profile.displayName,
        avatarUrl: profile.avatarUrl,
        preferences: {
          create: {
            recentWindowDays: env.SYNC_DEFAULT_WINDOW_DAYS,
          },
        },
        syncState: {
          create: {
            syncStatus: "IDLE",
          },
        },
      },
    });

    // Ensure preferences and syncState exist for pre-existing users too
    await db.userPreference.upsert({
      where: { userId: user.id },
      update: {},
      create: {
        userId: user.id,
        recentWindowDays: env.SYNC_DEFAULT_WINDOW_DAYS,
      },
    });

    await db.syncState.upsert({
      where: { userId: user.id },
      update: {},
      create: {
        userId: user.id,
        syncStatus: "IDLE",
      },
    });

    const existingAccount = await db.googleAccount.findUnique({
      where: { googleAccountId: profile.googleAccountId },
    });

    await db.googleAccount.upsert({
      where: { googleAccountId: profile.googleAccountId },
      update: {
        userId: user.id,
        email: profile.email,
        encryptedAccessToken: encryptSecret(tokens.access_token),
        encryptedRefreshToken: tokens.refresh_token
          ? encryptSecret(tokens.refresh_token)
          : existingAccount?.encryptedRefreshToken ?? null,
        tokenExpiresAt: tokens.expiry_date ? new Date(tokens.expiry_date) : null,
        grantedScopes,
        status: GoogleConnectionStatus.CONNECTED,
      },
      create: {
        userId: user.id,
        googleAccountId: profile.googleAccountId,
        email: profile.email,
        encryptedAccessToken: encryptSecret(tokens.access_token),
        encryptedRefreshToken: tokens.refresh_token
          ? encryptSecret(tokens.refresh_token)
          : null,
        tokenExpiresAt: tokens.expiry_date ? new Date(tokens.expiry_date) : null,
        grantedScopes,
        status: GoogleConnectionStatus.CONNECTED,
      },
    });

    const session = await createUserSession(user.id);
    await recordAuditLog({
      userId: user.id,
      action: "AUTH_LOGIN_SUCCESS",
      status: "SUCCESS",
      metadata: { scopeCount: grantedScopes.length },
    });

    // Kick off initial or incremental sync in background worker
    await enqueueSyncJob(user.id, "initial").catch((err) => {
      logger.warn("Could not enqueue initial sync after login", {
        userId: user.id,
        error: err instanceof Error ? err.message : "unknown",
      });
    });

    const response = NextResponse.redirect(new URL("/dashboard", env.APP_URL));
    response.cookies.delete(OAUTH_STATE_COOKIE_NAME);
    applySessionCookies(
      response,
      session.cookieValue,
      session.csrfCookieValue,
      session.expiresAt
    );
    return response;
  } catch (err) {
    logger.error("Google OAuth callback failed", {
      error: err instanceof Error ? err.message : "unknown",
    });
    await recordAuditLog({
      action: "AUTH_LOGIN_FAILED",
      status: "FAILURE",
      metadata: { reason: "callback_exchange_error" },
    });
    return redirectError(env.APP_URL, "callback_failed");
  }
}
