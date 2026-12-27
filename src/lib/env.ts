import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_URL: z.string().url().default("http://localhost:3000"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  REDIS_URL: z.string().min(1).default("redis://localhost:6379"),
  SESSION_SECRET: z
    .string()
    .min(32, "SESSION_SECRET must be at least 32 characters"),
  TOKEN_ENCRYPTION_KEY: z
    .string()
    .regex(
      /^[0-9a-fA-F]{64}$/,
      "TOKEN_ENCRYPTION_KEY must be a 64-character hex string (32 bytes for AES-256-GCM)"
    ),
  GOOGLE_CLIENT_ID: z.string().optional().default(""),
  GOOGLE_CLIENT_SECRET: z.string().optional().default(""),
  GOOGLE_REDIRECT_URI: z
    .string()
    .url()
    .default("http://localhost:3000/api/auth/google/callback"),
  GOOGLE_PUBSUB_TOPIC: z.string().optional().default(""),
  GMAIL_WEBHOOK_VERIFICATION_TOKEN: z.string().optional().default(""),
  NVIDIA_NIM_API_KEY: z.string().optional().default(""),
  NVIDIA_NIM_BASE_URL: z
    .string()
    .url()
    .default("https://integrate.api.nvidia.com/v1"),
  NVIDIA_NIM_MODEL: z
    .string()
    .min(1)
    .default("nvidia/nemotron-3-ultra-550b-a55b"),
  NVIDIA_NIM_TIMEOUT_MS: z.coerce.number().int().positive().default(45000),
  NVIDIA_NIM_MAX_RETRIES: z.coerce.number().int().min(0).max(5).default(2),
  SYNC_DEFAULT_WINDOW_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  SYNC_POLL_INTERVAL_MINUTES: z.coerce.number().int().min(1).max(1440).default(10),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(20).default(4),
  AI_ANALYSIS_VERSION: z.string().min(1).default("1.0.0"),
});

export type AppEnv = z.infer<typeof envSchema>;

let cachedEnv: AppEnv | null = null;

export function getEnv(forceReload = false): AppEnv {
  if (cachedEnv && !forceReload) {
    return cachedEnv;
  }

  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const formatted = parsed.error.issues
      .map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
      .join("\n");
    throw new Error(`Invalid MailMind environment configuration:\n${formatted}`);
  }

  cachedEnv = parsed.data;
  return cachedEnv;
}

export function isGoogleOAuthConfigured(): boolean {
  const env = getEnv();
  return Boolean(env.GOOGLE_CLIENT_ID.trim() && env.GOOGLE_CLIENT_SECRET.trim());
}

export function isNvidiaNimConfigured(): boolean {
  const env = getEnv();
  return Boolean(env.NVIDIA_NIM_API_KEY.trim());
}

export function resetEnvCache(): void {
  cachedEnv = null;
}
