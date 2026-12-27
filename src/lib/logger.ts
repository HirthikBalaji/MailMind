const SENSITIVE_KEYS = new Set([
  "access_token",
  "refresh_token",
  "accesstoken",
  "refreshtoken",
  "encryptedaccesstoken",
  "encryptedrefreshtoken",
  "apikey",
  "api_key",
  "nvidia_nim_api_key",
  "session_secret",
  "token_encryption_key",
  "authorization",
  "cookie",
  "bodytext",
  "sanitizedhtml",
  "password",
  "secret",
  "client_secret",
]);

function redactValue(key: string, value: unknown): unknown {
  const normalized = key.toLowerCase();
  if (SENSITIVE_KEYS.has(normalized)) {
    return "[REDACTED]";
  }
  if (typeof value === "string") {
    if (value.startsWith("Bearer ") || value.startsWith("nvapi-") || value.startsWith("ya29.")) {
      return "[REDACTED_SECRET]";
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) =>
      item && typeof item === "object" ? redactObject(item as Record<string, unknown>) : item
    );
  }
  if (value && typeof value === "object") {
    return redactObject(value as Record<string, unknown>);
  }
  return value;
}

export function redactObject(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    out[k] = redactValue(k, v);
  }
  return out;
}

type LogLevel = "debug" | "info" | "warn" | "error";

function writeLog(level: LogLevel, message: string, context?: Record<string, unknown>) {
  if (process.env.NODE_ENV === "test" && level === "debug") return;
  const payload = {
    ts: new Date().toISOString(),
    level,
    msg: message,
    ...(context ? { ctx: redactObject(context) } : {}),
  };
  const line = JSON.stringify(payload);
  if (level === "error") {
    console.error(line);
  } else if (level === "warn") {
    console.warn(line);
  } else {
    console.info(line);
  }
}

export const logger = {
  debug: (msg: string, ctx?: Record<string, unknown>) => writeLog("debug", msg, ctx),
  info: (msg: string, ctx?: Record<string, unknown>) => writeLog("info", msg, ctx),
  warn: (msg: string, ctx?: Record<string, unknown>) => writeLog("warn", msg, ctx),
  error: (msg: string, ctx?: Record<string, unknown>) => writeLog("error", msg, ctx),
};
