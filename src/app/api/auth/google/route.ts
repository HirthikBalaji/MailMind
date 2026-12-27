import { NextResponse } from "next/server";
import { getEnv, isGoogleOAuthConfigured } from "@/lib/env";
import { generateOpaqueToken, signValue } from "@/lib/crypto";
import { OAUTH_STATE_COOKIE_NAME } from "@/lib/auth/session";
import { buildGoogleAuthUrl, generatePkcePair } from "@/lib/gmail/oauth";

export async function GET() {
  const env = getEnv();
  if (!isGoogleOAuthConfigured()) {
    const errorUrl = new URL("/auth/error", env.APP_URL);
    errorUrl.searchParams.set("reason", "oauth_not_configured");
    return NextResponse.redirect(errorUrl);
  }

  const state = generateOpaqueToken(24);
  const { codeVerifier, codeChallenge } = generatePkcePair();
  const payload = JSON.stringify({
    state,
    codeVerifier,
    issuedAt: Date.now(),
  });

  const authUrl = buildGoogleAuthUrl({ state, codeChallenge });
  const response = NextResponse.redirect(authUrl);

  response.cookies.set(OAUTH_STATE_COOKIE_NAME, signValue(payload), {
    httpOnly: true,
    sameSite: "lax",
    secure: env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 10,
  });

  return response;
}
