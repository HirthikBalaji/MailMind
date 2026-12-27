import Redis from "ioredis";
import { getEnv } from "./env";
import { logger } from "./logger";

const globalForRedis = globalThis as unknown as {
  redis: Redis | undefined;
};

export function createRedisConnection(purpose = "app"): Redis {
  const env = getEnv();
  const client = new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
    lazyConnect: false,
    retryStrategy(times) {
      return Math.min(times * 250, 5000);
    },
  });

  client.on("error", (err) => {
    logger.warn("Redis connection warning", { purpose, error: err.message });
  });

  return client;
}

export function getRedis(): Redis {
  if (!globalForRedis.redis) {
    globalForRedis.redis = createRedisConnection("shared");
  }
  return globalForRedis.redis;
}
