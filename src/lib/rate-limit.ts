import { getRedis } from "./redis";
import { logger } from "./logger";

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAfterSeconds: number;
}

/**
 * Per-user sliding/fixed-window Redis rate limiter.
 * Fails open only if Redis is momentarily unreachable so core auth doesn't lock out,
 * while logging a warning.
 */
export async function checkRateLimit(
  key: string,
  maxRequests: number,
  windowSeconds: number
): Promise<RateLimitResult> {
  try {
    const redis = getRedis();
    const fullKey = `ratelimit:${key}`;
    const current = await redis.incr(fullKey);
    if (current === 1) {
      await redis.expire(fullKey, windowSeconds);
    }
    const ttl = await redis.ttl(fullKey);
    const remaining = Math.max(0, maxRequests - current);
    return {
      allowed: current <= maxRequests,
      remaining,
      resetAfterSeconds: ttl > 0 ? ttl : windowSeconds,
    };
  } catch (err) {
    logger.warn("Rate limiter fallback due to Redis error", {
      key,
      error: err instanceof Error ? err.message : "unknown",
    });
    return { allowed: true, remaining: maxRequests, resetAfterSeconds: windowSeconds };
  }
}
