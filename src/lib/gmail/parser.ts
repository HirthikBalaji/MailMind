import { EmailCategory } from "@prisma/client";
import type { gmail_v1 } from "googleapis";
import { contentDigest } from "../crypto";
import { htmlToPlainText, sanitizeEmailHtml } from "../sanitize";

export interface EmailAddressEntry {
  name: string | null;
  email: string;
}

export interface EmailAttachmentMeta {
  filename: string;
  mimeType: string;
  size: number;
  attachmentId: string | null;
}

export interface NormalizedEmail {
  gmailMessageId: string;
  gmailThreadId: string;
  senderName: string | null;
  senderEmail: string;
  recipients: EmailAddressEntry[];
  cc: EmailAddressEntry[];
  subject: string;
  snippet: string;
  bodyText: string;
  sanitizedHtml: string | null;
  receivedAt: Date;
  labels: string[];
  category: EmailCategory;
  isUnread: boolean;
  isStarred: boolean;
  isGmailImportant: boolean;
  isSentByUser: boolean;
  hasAttachments: boolean;
  attachments: EmailAttachmentMeta[];
  messageIdHeader: string | null;
  inReplyToHeader: string | null;
  referencesHeader: string | null;
  contentHash: string;
}

function decodeBase64Url(data?: string | null): string {
  if (!data) return "";
  const normalized = data.replace(/-/g, "+").replace(/_/g, "/");
  return Buffer.from(normalized, "base64").toString("utf8");
}

function getHeaderValue(
  headers: gmail_v1.Schema$MessagePartHeader[] | undefined,
  name: string
): string {
  if (!headers) return "";
  const target = name.toLowerCase();
  return headers.find((h) => h.name?.toLowerCase() === target)?.value ?? "";
}

export function parseSingleAddress(raw: string): EmailAddressEntry {
  const trimmed = raw.trim();
  const angleMatch = trimmed.match(/^(?:"?([^"]*)"?\s)?<([^<>@\s]+@[^<>@\s]+)>$/);
  if (angleMatch) {
    const name = angleMatch[1]?.trim() || null;
    const email = (angleMatch[2] ?? "").trim().toLowerCase();
    return { name, email };
  }
  const emailOnlyMatch = trimmed.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);
  if (emailOnlyMatch && emailOnlyMatch[1]) {
    return { name: null, email: emailOnlyMatch[1].toLowerCase() };
  }
  return { name: null, email: trimmed.toLowerCase() || "unknown@unknown" };
}

export function parseAddressList(raw: string): EmailAddressEntry[] {
  if (!raw.trim()) return [];
  const entries: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
      current += ch;
    } else if (ch === "," && !inQuotes) {
      if (current.trim()) entries.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  if (current.trim()) entries.push(current.trim());

  return entries
    .map(parseSingleAddress)
    .filter((entry) => entry.email && entry.email !== "unknown@unknown");
}

/**
 * Resolves Gmail category strictly from Gmail labelIds rather than heuristics
 * like the word "forwarded" in subject/body.
 */
export function resolveCategoryFromLabels(labels: string[]): EmailCategory {
  const set = new Set(labels);
  if (set.has("SPAM")) return EmailCategory.SPAM;
  if (set.has("CATEGORY_PROMOTIONS")) return EmailCategory.PROMOTIONS;
  if (set.has("CATEGORY_UPDATES")) return EmailCategory.UPDATES;
  if (set.has("CATEGORY_SOCIAL")) return EmailCategory.SOCIAL;
  if (set.has("CATEGORY_FORUMS")) return EmailCategory.FORUMS;
  if (set.has("CATEGORY_PERSONAL") || set.has("INBOX")) return EmailCategory.PRIMARY;
  if (set.has("SENT")) return EmailCategory.SENT;
  return EmailCategory.OTHER;
}

interface ExtractedParts {
  plainParts: string[];
  htmlParts: string[];
  attachments: EmailAttachmentMeta[];
}

function walkMessageParts(
  part: gmail_v1.Schema$MessagePart | undefined,
  acc: ExtractedParts
): void {
  if (!part) return;
  const mimeType = (part.mimeType ?? "").toLowerCase();
  const filename = part.filename?.trim() ?? "";

  if (filename) {
    acc.attachments.push({
      filename,
      mimeType: mimeType || "application/octet-stream",
      size: part.body?.size ?? 0,
      attachmentId: part.body?.attachmentId ?? null,
    });
  } else if (part.body?.data) {
    const decoded = decodeBase64Url(part.body.data);
    if (mimeType === "text/plain") {
      acc.plainParts.push(decoded);
    } else if (mimeType === "text/html") {
      acc.htmlParts.push(decoded);
    }
  }

  if (part.parts && part.parts.length > 0) {
    for (const child of part.parts) {
      walkMessageParts(child, acc);
    }
  }
}

export function normalizeGmailMessage(
  raw: gmail_v1.Schema$Message,
  accountEmail: string
): NormalizedEmail {
  if (!raw.id || !raw.threadId) {
    throw new Error("Gmail message missing required id or threadId");
  }

  const headers = raw.payload?.headers;
  const fromRaw = getHeaderValue(headers, "From");
  const toRaw = getHeaderValue(headers, "To");
  const ccRaw = getHeaderValue(headers, "Cc");
  const subject = getHeaderValue(headers, "Subject").trim() || "(No subject)";
  const dateRaw = getHeaderValue(headers, "Date");
  const messageIdHeader = getHeaderValue(headers, "Message-ID") || null;
  const inReplyToHeader = getHeaderValue(headers, "In-Reply-To") || null;
  const referencesHeader = getHeaderValue(headers, "References") || null;

  const sender = parseSingleAddress(fromRaw);
  const recipients = parseAddressList(toRaw);
  const cc = parseAddressList(ccRaw);

  const labels = raw.labelIds ?? [];
  const labelSet = new Set(labels);

  const parts: ExtractedParts = {
    plainParts: [],
    htmlParts: [],
    attachments: [],
  };
  walkMessageParts(raw.payload, parts);

  const rawHtml = parts.htmlParts.join("\n").trim();
  const sanitizedHtml = rawHtml ? sanitizeEmailHtml(rawHtml) : null;
  const rawPlain = parts.plainParts.join("\n\n").trim();
  const bodyText =
    rawPlain || (rawHtml ? htmlToPlainText(rawHtml) : raw.snippet ?? "");

  let receivedAt: Date;
  if (raw.internalDate && /^\d+$/.test(raw.internalDate)) {
    receivedAt = new Date(Number(raw.internalDate));
  } else if (dateRaw) {
    const parsedDate = new Date(dateRaw);
    receivedAt = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;
  } else {
    receivedAt = new Date();
  }

  const isUnread = labelSet.has("UNREAD");
  const isStarred = labelSet.has("STARRED");
  const isGmailImportant = labelSet.has("IMPORTANT");
  const isSentByUser =
    labelSet.has("SENT") ||
    sender.email.toLowerCase() === accountEmail.toLowerCase();

  const category = resolveCategoryFromLabels(labels);
  const snippet = (raw.snippet ?? bodyText.slice(0, 220)).trim();

  const contentHash = contentDigest(
    JSON.stringify({
      subject,
      bodyText: bodyText.slice(0, 20000),
      attachments: parts.attachments.map((a) => `${a.filename}:${a.size}`),
      senderEmail: sender.email,
      isSentByUser,
    })
  );

  return {
    gmailMessageId: raw.id,
    gmailThreadId: raw.threadId,
    senderName: sender.name,
    senderEmail: sender.email,
    recipients,
    cc,
    subject,
    snippet,
    bodyText,
    sanitizedHtml,
    receivedAt,
    labels,
    category,
    isUnread,
    isStarred,
    isGmailImportant,
    isSentByUser,
    hasAttachments: parts.attachments.length > 0,
    attachments: parts.attachments,
    messageIdHeader,
    inReplyToHeader,
    referencesHeader,
    contentHash,
  };
}

export function buildGmailThreadUrl(gmailThreadId: string, accountEmail?: string): string {
  const encodedThread = encodeURIComponent(gmailThreadId);
  if (accountEmail) {
    return `https://mail.google.com/mail/?authuser=${encodeURIComponent(accountEmail)}#all/${encodedThread}`;
  }
  return `https://mail.google.com/mail/u/0/#all/${encodedThread}`;
}
