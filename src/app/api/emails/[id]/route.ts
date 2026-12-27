import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAuthenticatedUser } from "@/lib/auth/session";
import { buildGmailThreadUrl } from "@/lib/gmail/parser";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const userId = auth.session.user.id;

  // Support looking up by either emailId or threadId
  const email = await db.email.findFirst({
    where: {
      userId,
      OR: [{ id }, { threadId: id }],
    },
    orderBy: { receivedAt: "desc" },
    include: {
      analysis: {
        include: {
          feedbacks: {
            orderBy: { createdAt: "desc" },
            take: 5,
          },
        },
      },
      thread: {
        include: {
          emails: {
            orderBy: { receivedAt: "asc" },
            include: { analysis: true },
          },
          actionItems: {
            orderBy: [{ priority: "asc" }, { createdAt: "asc" }],
          },
        },
      },
    },
  });

  if (!email) {
    return NextResponse.json({ error: "Email not found" }, { status: 404 });
  }

  const googleAccount = await db.googleAccount.findFirst({
    where: { userId },
    orderBy: { connectedAt: "desc" },
    select: { email: true },
  });

  const accountEmail = googleAccount?.email ?? auth.session.user.email;

  return NextResponse.json({
    email: {
      ...email,
      gmailUrl: buildGmailThreadUrl(email.gmailThreadId, accountEmail),
    },
    thread: {
      ...email.thread,
      gmailUrl: buildGmailThreadUrl(email.thread.gmailThreadId, accountEmail),
    },
  });
}
