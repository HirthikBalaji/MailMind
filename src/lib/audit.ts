import { Prisma } from "@prisma/client";
import { db } from "./db";
import { logger, redactObject } from "./logger";

export type AuditAction =
  | "AUTH_LOGIN_SUCCESS"
  | "AUTH_LOGIN_FAILED"
  | "AUTH_LOGOUT"
  | "GMAIL_DISCONNECTED"
  | "SYNC_TRIGGERED"
  | "AI_REANALYZE_TRIGGERED"
  | "SETTINGS_UPDATED"
  | "PRIVACY_PURGE_EMAILS"
  | "PRIVACY_PURGE_AI"
  | "ACCOUNT_DELETED";

export async function recordAuditLog(params: {
  userId?: string | null;
  action: AuditAction;
  status: "SUCCESS" | "FAILURE";
  metadata?: Record<string, unknown>;
}): Promise<void> {
  try {
    const cleanMeta = params.metadata ? redactObject(params.metadata) : undefined;
    await db.auditLog.create({
      data: {
        userId: params.userId ?? null,
        action: params.action,
        status: params.status,
        metadata: cleanMeta as Prisma.InputJsonValue | undefined,
      },
    });
  } catch (err) {
    logger.warn("Failed to persist audit log", {
      action: params.action,
      error: err instanceof Error ? err.message : "unknown",
    });
  }
}
