import { google, gmail_v1 } from "googleapis";
import { getAuthorizedOAuthClient, GmailAuthRevokedError } from "./oauth";
import { logger } from "../logger";

export type GmailRawMessage = gmail_v1.Schema$Message;
export type GmailLabel = gmail_v1.Schema$Label;
export type GmailHistoryRecord = gmail_v1.Schema$History;

export interface GmailListMessagesParams {
  q?: string;
  labelIds?: string[];
  includeSpamTrash?: boolean;
  pageToken?: string;
  maxResults?: number;
}

export interface GmailListMessagesResult {
  messages: Array<{ id: string; threadId: string }>;
  nextPageToken?: string;
}

export interface GmailListHistoryResult {
  history: GmailHistoryRecord[];
  historyId?: string;
  nextPageToken?: string;
}

export interface GmailClientAdapter {
  getProfile(): Promise<{ emailAddress: string; historyId: string }>;
  listLabels(): Promise<GmailLabel[]>;
  listMessages(params: GmailListMessagesParams): Promise<GmailListMessagesResult>;
  getMessage(messageId: string): Promise<GmailRawMessage>;
  listHistory(params: {
    startHistoryId: string;
    pageToken?: string;
  }): Promise<GmailListHistoryResult>;
  watchMailbox(topicName: string): Promise<{ historyId: string; expiration: string }>;
}

export class GmailHistoryExpiredError extends Error {
  constructor(message = "Gmail historyId expired or invalid") {
    super(message);
    this.name = "GmailHistoryExpiredError";
  }
}

async function withRetry<T>(
  operationName: string,
  fn: () => Promise<T>,
  maxRetries = 3
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err: unknown) {
      lastError = err;
      const status =
        typeof err === "object" && err !== null && "code" in err
          ? Number((err as { code?: unknown }).code)
          : typeof err === "object" && err !== null && "status" in err
          ? Number((err as { status?: unknown }).status)
          : undefined;

      if (status === 401) {
        throw new GmailAuthRevokedError("Gmail API rejected credentials (401)");
      }
      if (status === 404 && operationName === "listHistory") {
        throw new GmailHistoryExpiredError();
      }

      const retryable = status === 429 || (status !== undefined && status >= 500);
      if (!retryable || attempt === maxRetries) {
        throw err;
      }

      const delayMs = Math.min(1000 * Math.pow(2, attempt) + Math.random() * 250, 12000);
      logger.warn("Retrying Gmail API request after transient error", {
        operationName,
        attempt: attempt + 1,
        status,
        delayMs: Math.round(delayMs),
      });
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

export class GoogleGmailClient implements GmailClientAdapter {
  private readonly gmail: gmail_v1.Gmail;

  constructor(gmailInstance: gmail_v1.Gmail) {
    this.gmail = gmailInstance;
  }

  static async forUser(userId: string): Promise<{
    client: GoogleGmailClient;
    accountEmail: string;
  }> {
    const { oauthClient, accountEmail } = await getAuthorizedOAuthClient(userId);
    const gmail = google.gmail({ version: "v1", auth: oauthClient });
    return { client: new GoogleGmailClient(gmail), accountEmail };
  }

  async getProfile(): Promise<{ emailAddress: string; historyId: string }> {
    return withRetry("getProfile", async () => {
      const res = await this.gmail.users.getProfile({ userId: "me" });
      return {
        emailAddress: res.data.emailAddress ?? "",
        historyId: res.data.historyId ?? "",
      };
    });
  }

  async listLabels(): Promise<GmailLabel[]> {
    return withRetry("listLabels", async () => {
      const res = await this.gmail.users.labels.list({ userId: "me" });
      return res.data.labels ?? [];
    });
  }

  async listMessages(
    params: GmailListMessagesParams
  ): Promise<GmailListMessagesResult> {
    return withRetry("listMessages", async () => {
      const res = await this.gmail.users.messages.list({
        userId: "me",
        q: params.q,
        labelIds: params.labelIds,
        includeSpamTrash: params.includeSpamTrash ?? false,
        pageToken: params.pageToken,
        maxResults: params.maxResults ?? 100,
      });

      const messages = (res.data.messages ?? [])
        .filter((m): m is { id: string; threadId: string } => Boolean(m.id && m.threadId))
        .map((m) => ({ id: m.id, threadId: m.threadId }));

      return {
        messages,
        nextPageToken: res.data.nextPageToken ?? undefined,
      };
    });
  }

  async getMessage(messageId: string): Promise<GmailRawMessage> {
    return withRetry("getMessage", async () => {
      const res = await this.gmail.users.messages.get({
        userId: "me",
        id: messageId,
        format: "full",
      });
      return res.data;
    });
  }

  async listHistory(params: {
    startHistoryId: string;
    pageToken?: string;
  }): Promise<GmailListHistoryResult> {
    return withRetry("listHistory", async () => {
      const res = await this.gmail.users.history.list({
        userId: "me",
        startHistoryId: params.startHistoryId,
        pageToken: params.pageToken,
        historyTypes: [
          "messageAdded",
          "messageDeleted",
          "labelAdded",
          "labelRemoved",
        ],
      });
      return {
        history: res.data.history ?? [],
        historyId: res.data.historyId ?? undefined,
        nextPageToken: res.data.nextPageToken ?? undefined,
      };
    });
  }

  async watchMailbox(topicName: string): Promise<{ historyId: string; expiration: string }> {
    return withRetry("watchMailbox", async () => {
      const res = await this.gmail.users.watch({
        userId: "me",
        requestBody: {
          topicName,
          labelFilterBehavior: "INCLUDE",
          labelIds: ["INBOX", "UNREAD"],
        },
      });
      return {
        historyId: res.data.historyId ?? "",
        expiration: res.data.expiration ?? "",
      };
    });
  }
}
