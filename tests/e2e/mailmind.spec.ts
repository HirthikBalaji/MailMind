import { test, expect } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import crypto from "crypto";

const prisma = new PrismaClient();

function signTestCookie(payload: string): string {
  const secret = process.env.SESSION_SECRET ?? "";
  if (!secret) throw new Error("SESSION_SECRET env is required for E2E test setup");
  const sig = crypto.createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

test.describe("MailMind End-to-End Verification", () => {
  let testUserId = "";
  let sessionCookieVal = "";
  let csrfCookieVal = "";

  test.beforeAll(async () => {
    // Ensure .env is loaded if running standalone
    const fs = await import("fs");
    if (!process.env.SESSION_SECRET && fs.existsSync(".env")) {
      const lines = fs.readFileSync(".env", "utf8").split("\n");
      for (const line of lines) {
        const match = line.match(/^([A-Z0-9_]+)="?([^"]*)"?$/);
        if (match && match[1] && !process.env[match[1]]) {
          process.env[match[1]] = match[2] ?? "";
        }
      }
    }

    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const user = await prisma.user.create({
      data: {
        email: `e2e-${suffix}@example.com`,
        displayName: "E2E Reviewer",
        timezone: "UTC",
        preferences: { create: {} },
        syncState: {
          create: {
            syncStatus: "COMPLETED",
            lastSuccessfulSync: new Date(),
            discoveredCount: 2,
            fetchedCount: 2,
            analyzedCount: 2,
            tasksIdentifiedCount: 1,
          },
        },
        googleAccounts: {
          create: {
            googleAccountId: `g-${suffix}`,
            email: `e2e-${suffix}@example.com`,
            encryptedAccessToken: "enc-placeholder",
            grantedScopes: ["https://www.googleapis.com/auth/gmail.readonly"],
            status: "CONNECTED",
          },
        },
      },
    });
    testUserId = user.id;

    const rawSession = crypto.randomBytes(32).toString("base64url");
    const tokenHash = crypto.createHash("sha256").update(rawSession).digest("hex");
    await prisma.userSession.create({
      data: {
        userId: testUserId,
        tokenHash,
        expiresAt: new Date(Date.now() + 3600_000),
      },
    });

    const csrfRaw = crypto.randomBytes(24).toString("base64url");
    sessionCookieVal = signTestCookie(rawSession);
    csrfCookieVal = signTestCookie(csrfRaw);

    const thread = await prisma.emailThread.create({
      data: {
        userId: testUserId,
        gmailThreadId: "18e2eThread01",
        subject: "Q4 Architecture Review Sign-off",
        latestMessageAt: new Date(),
        messageCount: 1,
        threadSummary: "Engineering lead requests architecture sign-off by tomorrow.",
        latestStatus: "awaiting_user_reply",
        pendingResponseFrom: "user",
        highestPriority: "P0",
        highestPriorityScore: 92,
        hasUnread: true,
      },
    });

    const email = await prisma.email.create({
      data: {
        userId: testUserId,
        threadId: thread.id,
        gmailMessageId: "18e2eMsg01",
        gmailThreadId: "18e2eThread01",
        senderName: "Maya Lin",
        senderEmail: "maya@acme.dev",
        subject: "Q4 Architecture Review Sign-off",
        snippet: "Please confirm the architecture checklist by tomorrow.",
        bodyText: "Hi, please confirm the architecture checklist by tomorrow.",
        sanitizedHtml: "<p>Hi, please confirm the architecture checklist by tomorrow.</p>",
        receivedAt: new Date(),
        labels: ["INBOX", "UNREAD"],
        category: "PRIMARY",
        isUnread: true,
        hasAttachments: true,
        attachments: [{ filename: "Arch-Spec.pdf", mimeType: "application/pdf", size: 24500 }],
        contentHash: "e2ehash1",
        processingStatus: "COMPLETED",
      },
    });

    await prisma.emailAnalysis.create({
      data: {
        userId: testUserId,
        emailId: email.id,
        threadId: thread.id,
        summary: "Maya requests confirmation on the Q4 architecture review.",
        priority: "P0",
        priorityScore: 92,
        scoreBreakdown: {
          explicitUrgency: 18,
          deadlineProximity: 18,
          requiredAction: 18,
          senderRelevance: 9,
          consequences: 14,
          unansweredRequest: 10,
          recency: 5,
        },
        classification: "action_required",
        requiresAction: true,
        requiresReply: true,
        keyPoints: ["Architecture spec attached", "Response expected tomorrow"],
        reasonForPriority: "Explicit sign-off requested with imminent deadline.",
        deadline: new Date(Date.now() + 24 * 3600_000),
        deadlineLabel: "tomorrow",
        isDeadlineInferred: true,
        confidence: 0.95,
        modelId: "nvidia/nemotron-3-ultra-550b-a55b",
        analysisVersion: "1.0.0",
      },
    });

    await prisma.actionItem.create({
      data: {
        userId: testUserId,
        sourceEmailId: email.id,
        sourceThreadId: thread.id,
        title: "Confirm Q4 architecture checklist",
        description: "Review Arch-Spec.pdf and reply to Maya.",
        priority: "P0",
        dueDate: new Date(Date.now() + 24 * 3600_000),
        isDueDateInferred: true,
        status: "TODO",
        confidence: 0.94,
      },
    });

    await prisma.dailyBriefing.create({
      data: {
        userId: testUserId,
        briefingDate: new Date().toISOString().slice(0, 10),
        greeting: "Good day, E2E Reviewer.",
        summary: "One critical architecture sign-off requires your response today.",
        topPriorities: ["Q4 Architecture Review Sign-off (Maya Lin)"],
        emailsRequiringResponse: ["Reply to Maya Lin regarding Arch-Spec.pdf"],
        keyUpdates: [],
        upcomingDeadlines: ["Confirm Q4 architecture checklist (tomorrow)"],
        pendingTasks: ["Confirm Q4 architecture checklist [P0]"],
        reviewLater: [],
        stats: { urgentCount: 1, unreadCount: 1, updatesCount: 0 },
        modelId: "nvidia/nemotron-3-ultra-550b-a55b",
      },
    });
  });

  test.afterAll(async () => {
    if (testUserId) {
      await prisma.user.delete({ where: { id: testUserId } }).catch(() => {});
    }
    await prisma.$disconnect();
  });

  test("Landing page, health check, and auth error recovery render cleanly", async ({
    page,
  }) => {
    const health = await page.request.get("/api/health");
    expect(health.status()).toBe(200);
    const healthJson = await health.json();
    expect(healthJson.services.database).toBe("up");
    expect(healthJson.services.redis).toBe("up");

    await page.goto("/");
    await expect(page.getByText("Your inbox, understood.")).toBeVisible();
    await expect(page.getByRole("link", { name: /Sign in with Google/i })).toBeVisible();

    // Check zero horizontal overflow
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(overflow).toBe(false);

    // Check auth error page
    await page.goto("/auth/error?reason=missing_gmail_scope");
    await expect(
      page.getByText("Gmail read-only permission is required")
    ).toBeVisible();
  });

  test("Authenticated dashboard, email detail, Gmail link, tasks, search, and settings work end-to-end", async ({
    context,
    page,
  }) => {
    await context.addCookies([
      {
        name: "mailmind_session",
        value: sessionCookieVal,
        domain: "localhost",
        path: "/",
        httpOnly: true,
        sameSite: "Lax",
      },
      {
        name: "mailmind_csrf",
        value: csrfCookieVal,
        domain: "localhost",
        path: "/",
        httpOnly: false,
        sameSite: "Lax",
      },
    ]);

    await page.goto("/dashboard");
    await expect(page.getByText("Top 10 Priorities")).toBeVisible();
    await expect(page.getByText("Q4 Architecture Review Sign-off").first()).toBeVisible();

    // Open Daily Briefing modal
    await page.getByRole("button", { name: "View full briefing" }).click();
    await expect(page.getByText("Your Top Priorities")).toBeVisible();
    await page.keyboard.press("Escape");

    // Open Email Detail Panel
    await page.getByText("Q4 Architecture Review Sign-off").first().click();
    await expect(page.getByText("MailMind Intelligence")).toBeVisible();
    const gmailLink = page.getByRole("link", { name: /Open original in Gmail/i });
    await expect(gmailLink).toHaveAttribute("href", /mail\.google\.com.*18e2eThread01/);

    // Check responsive overflow
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(overflow).toBe(false);

    // Navigate to Priority Inbox
    await page.goto("/dashboard/inbox?view=priority");
    await expect(
      page.getByRole("heading", { name: "Priority Inbox" })
    ).toBeVisible();

    // Navigate to Tasks Manager & create a manual task
    await page.goto("/dashboard/tasks");
    await expect(page.getByText("Action Items & Reminders")).toBeVisible();
    await page.getByRole("button", { name: "New task" }).click();
    await page.getByPlaceholder("e.g. Reply to vendor quote").fill("Follow up on E2E");
    await page.getByRole("button", { name: "Create task" }).click();
    await expect(page.getByText("Follow up on E2E")).toBeVisible();

    // Navigate to AI Search and test grounded non-existent query response
    await page.goto("/dashboard/search");
    await expect(page.getByText("AI Inbox Assistant")).toBeVisible();
    await page
      .getByPlaceholder(/Ask a question about your emails/i)
      .fill("Did anyone send unicorn spacecraft invoices?");
    await page.getByRole("button", { name: "Ask", exact: true }).click();
    await expect(page.getByText(/No matching emails were found/i)).toBeVisible();

    // Navigate to Settings and verify privacy disclaimer
    await page.goto("/dashboard/settings");
    await expect(page.getByText("Privacy & Data Controls")).toBeVisible();
    await expect(
      page.getByText(/never deletes or alters messages in your Gmail account/i)
    ).toBeVisible();
  });
});
