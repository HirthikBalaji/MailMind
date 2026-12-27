import { NextRequest, NextResponse } from "next/server";
import { PriorityLevel, TaskStatus } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuthenticatedUser } from "@/lib/auth/session";
import { verifyCsrfRequest } from "@/lib/auth/csrf";
import { buildGmailThreadUrl } from "@/lib/gmail/parser";

const createTaskSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(1500).optional().default(""),
  priority: z.nativeEnum(PriorityLevel).optional().default(PriorityLevel.P2),
  dueDate: z.string().datetime().nullable().optional(),
  reminderAt: z.string().datetime().nullable().optional(),
  sourceEmailId: z.string().optional(),
  sourceThreadId: z.string().optional(),
  notes: z.string().max(2000).optional(),
});

export async function GET(request: NextRequest) {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  const userId = auth.session.user.id;
  const statusFilter = request.nextUrl.searchParams.get("status");

  const where = {
    userId,
    ...(statusFilter &&
    ["TODO", "IN_PROGRESS", "WAITING", "COMPLETED", "SNOOZED"].includes(
      statusFilter
    )
      ? { status: statusFilter as TaskStatus }
      : {}),
  };

  const [googleAccount, tasks] = await Promise.all([
    db.googleAccount.findFirst({
      where: { userId },
      orderBy: { connectedAt: "desc" },
      select: { email: true },
    }),
    db.actionItem.findMany({
      where,
      orderBy: [{ status: "asc" }, { priority: "asc" }, { dueDate: "asc" }, { createdAt: "desc" }],
      include: {
        sourceEmail: {
          select: { id: true, subject: true, senderName: true, senderEmail: true },
        },
        sourceThread: {
          select: { id: true, gmailThreadId: true, subject: true },
        },
      },
    }),
  ]);

  const accountEmail = googleAccount?.email ?? auth.session.user.email;

  return NextResponse.json({
    tasks: tasks.map((t) => ({
      ...t,
      gmailUrl: t.sourceThread?.gmailThreadId
        ? buildGmailThreadUrl(t.sourceThread.gmailThreadId, accountEmail)
        : null,
    })),
  });
}

export async function POST(request: NextRequest) {
  const csrfError = verifyCsrfRequest(request);
  if (csrfError) return csrfError;

  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  const userId = auth.session.user.id;
  const rawBody = await request.json().catch(() => null);
  const parsed = createTaskSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid task payload", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  // Verify ownership if linking to sourceEmailId / sourceThreadId
  if (parsed.data.sourceEmailId) {
    const owns = await db.email.findFirst({
      where: { id: parsed.data.sourceEmailId, userId },
      select: { id: true },
    });
    if (!owns) {
      return NextResponse.json({ error: "Source email not found" }, { status: 404 });
    }
  }
  if (parsed.data.sourceThreadId) {
    const owns = await db.emailThread.findFirst({
      where: { id: parsed.data.sourceThreadId, userId },
      select: { id: true },
    });
    if (!owns) {
      return NextResponse.json({ error: "Source thread not found" }, { status: 404 });
    }
  }

  const task = await db.actionItem.create({
    data: {
      userId,
      title: parsed.data.title,
      description: parsed.data.description,
      priority: parsed.data.priority,
      dueDate: parsed.data.dueDate ? new Date(parsed.data.dueDate) : null,
      reminderAt: parsed.data.reminderAt ? new Date(parsed.data.reminderAt) : null,
      sourceEmailId: parsed.data.sourceEmailId ?? null,
      sourceThreadId: parsed.data.sourceThreadId ?? null,
      notes: parsed.data.notes ?? null,
      status: TaskStatus.TODO,
      isManual: true,
      isUserEdited: true,
      confidence: 1.0,
    },
  });

  return NextResponse.json({ task }, { status: 201 });
}
