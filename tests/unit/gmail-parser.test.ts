import { describe, expect, it } from "vitest";
import { EmailCategory } from "@prisma/client";
import {
  buildGmailThreadUrl,
  normalizeGmailMessage,
  resolveCategoryFromLabels,
} from "@/lib/gmail/parser";

function b64(str: string): string {
  return Buffer.from(str, "utf8").toString("base64url");
}

describe("Gmail Parser & Label Resolution", () => {
  it("resolves Gmail categories strictly from labelIds and never misclassifies forwarded inbox mail", () => {
    expect(resolveCategoryFromLabels(["INBOX", "UNREAD"])).toBe(
      EmailCategory.PRIMARY
    );
    expect(
      resolveCategoryFromLabels(["INBOX", "CATEGORY_UPDATES", "UNREAD"])
    ).toBe(EmailCategory.UPDATES);
    expect(resolveCategoryFromLabels(["INBOX", "CATEGORY_PROMOTIONS"])).toBe(
      EmailCategory.PROMOTIONS
    );
    expect(resolveCategoryFromLabels(["INBOX", "CATEGORY_SOCIAL"])).toBe(
      EmailCategory.SOCIAL
    );
    expect(resolveCategoryFromLabels(["INBOX", "CATEGORY_FORUMS"])).toBe(
      EmailCategory.FORUMS
    );
    expect(resolveCategoryFromLabels(["SPAM"])).toBe(EmailCategory.SPAM);
  });

  it("extracts multipart MIME bodies, headers, attachments, and keeps 'Forwarded' primary messages in PRIMARY", () => {
    const normalized = normalizeGmailMessage(
      {
        id: "msg_101",
        threadId: "thr_201",
        labelIds: ["INBOX", "UNREAD", "IMPORTANT"],
        internalDate: String(new Date("2026-12-20T10:00:00Z").getTime()),
        snippet: "Forwarded invoice due next Friday",
        payload: {
          mimeType: "multipart/mixed",
          headers: [
            { name: "From", value: '"Finance Team" <finance@acme.com>' },
            { name: "To", value: "alex@example.com" },
            { name: "Cc", value: '"Ops" <ops@acme.com>, legal@acme.com' },
            { name: "Subject", value: "Fwd: Q4 Invoice Approval Required" },
            { name: "Message-ID", value: "<inv-101@acme.com>" },
          ],
          parts: [
            {
              mimeType: "multipart/alternative",
              parts: [
                {
                  mimeType: "text/plain",
                  body: { data: b64("Please approve the attached invoice.") },
                },
                {
                  mimeType: "text/html",
                  body: {
                    data: b64(
                      '<p>Please approve the attached invoice.</p><script>alert("xss")</script>'
                    ),
                  },
                },
              ],
            },
            {
              filename: "Q4-Invoice.pdf",
              mimeType: "application/pdf",
              body: { size: 42000, attachmentId: "att_1" },
            },
          ],
        },
      },
      "alex@example.com"
    );

    expect(normalized.category).toBe(EmailCategory.PRIMARY);
    expect(normalized.senderName).toBe("Finance Team");
    expect(normalized.senderEmail).toBe("finance@acme.com");
    expect(normalized.cc).toHaveLength(2);
    expect(normalized.isUnread).toBe(true);
    expect(normalized.isGmailImportant).toBe(true);
    expect(normalized.hasAttachments).toBe(true);
    expect(normalized.attachments[0]?.filename).toBe("Q4-Invoice.pdf");
    expect(normalized.bodyText).toContain("Please approve the attached invoice.");
    expect(normalized.sanitizedHtml).not.toContain("<script>");
  });

  it("constructs authenticated Gmail thread deep links", () => {
    expect(buildGmailThreadUrl("18d3a", "alex@example.com")).toBe(
      "https://mail.google.com/mail/?authuser=alex%40example.com#all/18d3a"
    );
  });
});
