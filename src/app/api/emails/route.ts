import { NextRequest, NextResponse } from "next/server";
import { EmailCategory, Prisma, PriorityLevel } from "@prisma/client";
import { db } from "@/lib/db";
import { requireAuthenticatedUser } from "@/lib/auth/session";
import { buildGmailThreadUrl } from "@/lib/gmail/parser";

export async function GET(request: NextRequest) {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  const userId = auth.session.user.id;
  const params = request.nextUrl.searchParams;
  const view = params.get("view") ?? "all";
  const priorityFilter = params.get("priority");
  const query = params.get("q")?.trim() ?? "";
  const page = Math.max(1, Number(params.get("page") ?? 1));
  const limit = Math.min(50, Math.max(1, Number(params.get("limit") ?? 25)));
  const skip = (page - 1) * limit;

  const where: Prisma.EmailWhereInput = { userId };
  const analysisFilter: Prisma.EmailAnalysisWhereInput = {};
  let hasAnalysisFilter = false;

  switch (view) {
    case "priority":
      analysisFilter.priority = { in: ["P0", "P1", "P2"] };
      hasAnalysisFilter = true;
      break;
    case "unread":
      where.isUnread = true;
      break;
    case "updates":
      where.category = EmailCategory.UPDATES;
      break;
    case "promotions":
      where.category = EmailCategory.PROMOTIONS;
      break;
    case "social":
      where.category = EmailCategory.SOCIAL;
      break;
    case "forums":
      where.category = EmailCategory.FORUMS;
      break;
    case "spam":
      where.category = EmailCategory.SPAM;
      break;
    case "followups":
      where.thread = { pendingResponseFrom: "user" };
      break;
    case "attachments":
      where.hasAttachments = true;
      break;
    case "all":
    default:
      break;
  }

  if (
    priorityFilter &&
    ["P0", "P1", "P2", "P3", "P4"].includes(priorityFilter)
  ) {
    analysisFilter.priority = priorityFilter as PriorityLevel;
    hasAnalysisFilter = true;
  }

  if (hasAnalysisFilter) {
    where.analysis = analysisFilter;
  }

  if (query) {
    where.OR = [
      { subject: { contains: query, mode: "insensitive" } },
      { senderName: { contains: query, mode: "insensitive" } },
      { senderEmail: { contains: query, mode: "insensitive" } },
      { snippet: { contains: query, mode: "insensitive" } },
      { analysis: { summary: { contains: query, mode: "insensitive" } } },
    ];
  }

  const [googleAccount, total, emails] = await Promise.all([
    db.googleAccount.findFirst({
      where: { userId },
      orderBy: { connectedAt: "desc" },
      select: { email: true },
    }),
    db.email.count({ where }),
    db.email.findMany({
      where,
      skip,
      take: limit,
      orderBy:
        view === "priority"
          ? [{ analysis: { priorityScore: "desc" } }, { receivedAt: "desc" }]
          : [{ receivedAt: "desc" }],
      include: {
        analysis: true,
        thread: {
          select: {
            id: true,
            gmailThreadId: true,
            threadSummary: true,
            pendingResponseFrom: true,
            messageCount: true,
            highestPriority: true,
            highestPriorityScore: true,
          },
        },
      },
    }),
  ]);

  const accountEmail = googleAccount?.email ?? auth.session.user.email;

  return NextResponse.json({
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit),
    emails: emails.map((e) => ({
      id: e.id,
      threadId: e.threadId,
      gmailMessageId: e.gmailMessageId,
      gmailThreadId: e.gmailThreadId,
      gmailUrl: buildGmailThreadUrl(e.gmailThreadId, accountEmail),
      senderName: e.senderName,
      senderEmail: e.senderEmail,
      subject: e.subject,
      snippet: e.snippet,
      receivedAt: e.receivedAt.toISOString(),
      category: e.category,
      labels: e.labels,
      isUnread: e.isUnread,
      isStarred: e.isStarred,
      isGmailImportant: e.isGmailImportant,
      hasAttachments: e.hasAttachments,
      attachments: e.attachments,
      processingStatus: e.processingStatus,
      analysis: e.analysis,
      thread: e.thread,
    })),
  });
}
