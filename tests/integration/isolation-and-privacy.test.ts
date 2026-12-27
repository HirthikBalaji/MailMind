import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";

describe("Per-User Data Isolation & Account Deletion", () => {
  let userAId = "";
  let userBId = "";
  let taskAId = "";

  beforeAll(async () => {
    const suffix = Date.now();
    const userA = await db.user.create({
      data: {
        email: `alice-${suffix}@example.com`,
        displayName: "Alice",
        preferences: { create: {} },
        syncState: { create: {} },
      },
    });
    const userB = await db.user.create({
      data: {
        email: `bob-${suffix}@example.com`,
        displayName: "Bob",
        preferences: { create: {} },
        syncState: { create: {} },
      },
    });
    userAId = userA.id;
    userBId = userB.id;

    const thread = await db.emailThread.create({
      data: {
        userId: userAId,
        gmailThreadId: "thr_alice_1",
        subject: "Alice Private Payroll",
        latestMessageAt: new Date(),
      },
    });
    const email = await db.email.create({
      data: {
        userId: userAId,
        threadId: thread.id,
        gmailMessageId: "msg_alice_1",
        gmailThreadId: "thr_alice_1",
        senderEmail: "hr@company.com",
        subject: "Alice Private Payroll",
        snippet: "Confidential salary info",
        bodyText: "Confidential salary info",
        receivedAt: new Date(),
        labels: ["INBOX"],
        contentHash: "hash1",
      },
    });
    const task = await db.actionItem.create({
      data: {
        userId: userAId,
        sourceEmailId: email.id,
        sourceThreadId: thread.id,
        title: "Verify tax form",
        description: "Check W2",
        priority: "P1",
      },
    });
    taskAId = task.id;
  });

  afterAll(async () => {
    if (userAId) await db.user.delete({ where: { id: userAId } }).catch(() => {});
    if (userBId) await db.user.delete({ where: { id: userBId } }).catch(() => {});
    await db.$disconnect();
  });

  it("prevents User B from reading or mutating User A emails and tasks", async () => {
    const bobEmails = await db.email.findMany({ where: { userId: userBId } });
    expect(bobEmails).toHaveLength(0);

    const bobTaskUpdate = await db.actionItem.updateMany({
      where: { id: taskAId, userId: userBId },
      data: { status: "COMPLETED" },
    });
    expect(bobTaskUpdate.count).toBe(0);

    const aliceTask = await db.actionItem.findUnique({ where: { id: taskAId } });
    expect(aliceTask?.status).toBe("TODO");
  });

  it("cascades full user deletion leaving zero retained records", async () => {
    await db.user.delete({ where: { id: userAId } });
    const [emails, threads, tasks] = await Promise.all([
      db.email.count({ where: { userId: userAId } }),
      db.emailThread.count({ where: { userId: userAId } }),
      db.actionItem.count({ where: { userId: userAId } }),
    ]);
    expect(emails).toBe(0);
    expect(threads).toBe(0);
    expect(tasks).toBe(0);
    userAId = "";
  });
});
