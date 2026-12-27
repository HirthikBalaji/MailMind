import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentSession } from "@/lib/auth/session";
import { isGoogleOAuthConfigured, isNvidiaNimConfigured } from "@/lib/env";

export async function GET() {
  const session = await getCurrentSession();
  if (!session) {
    return NextResponse.json({
      authenticated: false,
      googleOAuthConfigured: isGoogleOAuthConfigured(),
      nvidiaNimConfigured: isNvidiaNimConfigured(),
    });
  }

  const googleAccount = await db.googleAccount.findFirst({
    where: { userId: session.user.id },
    orderBy: { connectedAt: "desc" },
    select: {
      id: true,
      email: true,
      status: true,
      grantedScopes: true,
      connectedAt: true,
      updatedAt: true,
    },
  });

  return NextResponse.json({
    authenticated: true,
    csrfToken: session.csrfToken,
    user: {
      id: session.user.id,
      email: session.user.email,
      displayName: session.user.displayName,
      avatarUrl: session.user.avatarUrl,
      timezone: session.user.timezone,
    },
    googleAccount,
    preferences: session.user.preferences,
    googleOAuthConfigured: isGoogleOAuthConfigured(),
    nvidiaNimConfigured: isNvidiaNimConfigured(),
  });
}
