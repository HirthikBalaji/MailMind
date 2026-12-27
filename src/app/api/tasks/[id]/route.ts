import { NextRequest, NextResponse } from "next/server";
import { PriorityLevel, TaskStatus } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuthenticatedUser } from "@/lib/auth/session";
import { verifyCsrfRequest } from "@/lib/auth/csrf";

const updateTaskSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().max(1500).optional(),
  priority: z.nativeEnum(PriorityLevel).optional(),
  status: z.nativeEnum(TaskStatus).optional(),
  dueDate: z.string().datetime().nullable().optional(),
  reminderAt: z.string().datetime().nullable().optional(),
  snoozedUntil: z.string().datetime().nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
  deadlineConfirmed: z.boolean().nullable().optional(),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const csrfError = verifyCsrfRequest(request);
  if (csrfError) return csrfError;

  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const userId = auth.session.user.id;
  const existing = await db.actionItem.findFirst({ where: { id, userId } });
  if (!existing) {
    return NextResponse.json({ error: "Task not found" }, { status: 404 });
  }

  const rawBody = await request.json().catch(() => null);
  const parsed = updateTaskSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid task update payload", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const task = await db.actionItem.update({
    where: { id: existing.id },
    data: {
      ...(data.title !== undefined ? { title: data.title } : {}),
      ...(data.description !== undefined ? { description: data.description } : {}),
      ...(data.priority !== undefined ? { priority: data.priority } : {}),
      ...(data.status !== undefined ? { status: data.status } : {}),
      ...(data.dueDate !== undefined
        ? { dueDate: data.dueDate ? new Date(data.dueDate) : null, isDueDateInferred: false }
        : {}),
      ...(data.reminderAt !== undefined
        ? {
            reminderAt: data.reminderAt ? new Date(data.reminderAt) : null,
            reminderNotifiedAt: null,
          }
        : {}),
      ...(data.snoozedUntil !== undefined
        ? {
            snoozedUntil: data.snoozedUntil ? new Date(data.snoozedUntil) : null,
            status: data.snoozedUntil ? TaskStatus.SNOOZED : data.status ?? existing.status,
          }
        : {}),
      ...(data.notes !== undefined ? { notes: data.notes } : {}),
      ...(data.deadlineConfirmed !== undefined
        ? { deadlineConfirmed: data.deadlineConfirmed }
        : {}),
      isUserEdited: true,
    },
  });

  return NextResponse.json({ task });
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const csrfError = verifyCsrfRequest(request);
  if (csrfError) return csrfError;

  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const deleted = await db.actionItem.deleteMany({
    where: { id, userId: auth.session.user.id },
  });

  if (deleted.count === 0) {
    return NextResponse.json({ error: "Task not found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
