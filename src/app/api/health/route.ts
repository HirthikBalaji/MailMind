import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getRedis } from "@/lib/redis";
import { isGoogleOAuthConfigured, isNvidiaNimConfigured } from "@/lib/env";

export async function GET() {
  let dbOk = false;
  let redisOk = false;

  try {
    await db.$queryRaw`SELECT 1`;
    dbOk = true;
  } catch {
    dbOk = false;
  }

  try {
    const pong = await getRedis().ping();
    redisOk = pong === "PONG";
  } catch {
    redisOk = false;
  }

  const healthy = dbOk && redisOk;
  return NextResponse.json(
    {
      status: healthy ? "ok" : "degraded",
      timestamp: new Date().toISOString(),
      services: {
        database: dbOk ? "up" : "down",
        redis: redisOk ? "up" : "down",
        googleOAuth: isGoogleOAuthConfigured() ? "configured" : "unconfigured",
        nvidiaNim: isNvidiaNimConfigured() ? "configured" : "unconfigured",
      },
    },
    { status: healthy ? 200 : 503 }
  );
}
