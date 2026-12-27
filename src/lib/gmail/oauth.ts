import crypto from "crypto";
import { google } from "googleapis";
import { OAuth2Client } from "google-auth-library";
import { GoogleConnectionStatus } from "@prisma/client";
import { db } from "../db";
import { decryptSecret, encryptSecret } from "../crypto";
import { getEnv, isGoogleOAuthConfigured } from "../env";
import { logger } from "../logger";

export const GMAIL_READONLY_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";

export const GOOGLE_OAUTH_SCOPES = [
  "openid",
  "https://www.googleapis.com/auth/userinfo.email",
  "https://www.googleapis.com/auth/userinfo.profile",
  GMAIL_READONLY_SCOPE,
];

export function createOAuth2Client(): OAuth2Client {
  const env = getEnv();
  if (!isGoogleOAuthConfigured()) {
    throw new Error(
      "Google OAuth is not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET."
    );
  }
  return new google.auth.OAuth2(
    env.GOOGLE_CLIENT_ID,
    env.GOOGLE_CLIENT_SECRET,
    env.GOOGLE_REDIRECT_URI
  );
}

export function generatePkcePair(): {
  codeVerifier: string;
  codeChallenge: string;
} {
  const codeVerifier = crypto.randomBytes(32).toString("base64url");
  const codeChallenge = crypto
    .createHash("sha256")
    .update(codeVerifier)
    .digest("base64url");
  return { codeVerifier, codeChallenge };
}

export function buildGoogleAuthUrl(params: {
  state: string;
  codeChallenge: string;
}): string {
  const client = createOAuth2Client();
  return client.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: GOOGLE_OAUTH_SCOPES,
    include_granted_scopes: true,
    state: params.state,
    code_challenge: params.codeChallenge,
    // @ts-expect-error google-auth-library supports code_challenge_method string literal 'S256'
    code_challenge_method: "S256",
  });
}

export async function exchangeCodeForTokens(params: {
  code: string;
  codeVerifier: string;
}) {
  const client = createOAuth2Client();
  const { tokens } = await client.getToken({
    code: params.code,
    codeVerifier: params.codeVerifier,
  });
  client.setCredentials(tokens);

  const oauth2 = google.oauth2({ version: "v2", auth: client });
  const userInfo = await oauth2.userinfo.get();
  const profile = userInfo.data;

  if (!profile.id || !profile.email) {
    throw new Error("Google profile did not include required account ID and email");
  }

  const grantedScopes = (tokens.scope ?? "").split(/\s+/).filter(Boolean);

  return {
    tokens,
    grantedScopes,
    profile: {
      googleAccountId: profile.id,
      email: profile.email,
      displayName: profile.name ?? profile.email.split("@")[0] ?? "MailMind User",
      avatarUrl: profile.picture ?? null,
    },
  };
}

export class GmailAuthRevokedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GmailAuthRevokedError";
  }
}

export async function getAuthorizedOAuthClient(userId: string): Promise<{
  oauthClient: OAuth2Client;
  accountEmail: string;
}> {
  const account = await db.googleAccount.findFirst({
    where: {
      userId,
      status: GoogleConnectionStatus.CONNECTED,
    },
    orderBy: { connectedAt: "desc" },
  });

  if (!account) {
    throw new GmailAuthRevokedError(
      "No active Google account connection found. Please reconnect Gmail."
    );
  }

  const oauthClient = createOAuth2Client();
  const accessToken = decryptSecret(account.encryptedAccessToken);
  const refreshToken = account.encryptedRefreshToken
    ? decryptSecret(account.encryptedRefreshToken)
    : undefined;

  oauthClient.setCredentials({
    access_token: accessToken,
    refresh_token: refreshToken,
    expiry_date: account.tokenExpiresAt ? account.tokenExpiresAt.getTime() : undefined,
  });

  // Proactively refresh if expired or within 5 minutes of expiry
  const expiresAtMs = account.tokenExpiresAt?.getTime() ?? 0;
  if (refreshToken && (!expiresAtMs || expiresAtMs - Date.now() < 5 * 60 * 1000)) {
    try {
      const { credentials } = await oauthClient.refreshAccessToken();
      oauthClient.setCredentials(credentials);
      await db.googleAccount.update({
        where: { id: account.id },
        data: {
          encryptedAccessToken: credentials.access_token
            ? encryptSecret(credentials.access_token)
            : account.encryptedAccessToken,
          encryptedRefreshToken: credentials.refresh_token
            ? encryptSecret(credentials.refresh_token)
            : account.encryptedRefreshToken,
          tokenExpiresAt: credentials.expiry_date
            ? new Date(credentials.expiry_date)
            : account.tokenExpiresAt,
          status: GoogleConnectionStatus.CONNECTED,
        },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Token refresh failed";
      const isRevoked =
        message.includes("invalid_grant") || message.includes("Token has been expired or revoked");
      await db.googleAccount.update({
        where: { id: account.id },
        data: {
          status: isRevoked
            ? GoogleConnectionStatus.REVOKED
            : GoogleConnectionStatus.EXPIRED,
        },
      });
      logger.warn("Google OAuth token refresh failed", {
        userId,
        isRevoked,
        error: message,
      });
      throw new GmailAuthRevokedError(
        "Gmail access expired or was revoked. Please sign in again with Google."
      );
    }
  }

  return { oauthClient, accountEmail: account.email };
}

export async function revokeAndDisconnectGoogleAccount(userId: string): Promise<void> {
  const accounts = await db.googleAccount.findMany({ where: { userId } });

  for (const account of accounts) {
    if (isGoogleOAuthConfigured() && account.encryptedAccessToken) {
      try {
        const client = createOAuth2Client();
        const token = account.encryptedRefreshToken
          ? decryptSecret(account.encryptedRefreshToken)
          : decryptSecret(account.encryptedAccessToken);
        await client.revokeToken(token);
      } catch (err) {
        logger.warn("Best-effort Google token revocation failed", {
          userId,
          error: err instanceof Error ? err.message : "unknown",
        });
      }
    }
  }

  await db.googleAccount.updateMany({
    where: { userId },
    data: {
      status: GoogleConnectionStatus.DISCONNECTED,
      encryptedAccessToken: "",
      encryptedRefreshToken: null,
      tokenExpiresAt: null,
    },
  });
}
