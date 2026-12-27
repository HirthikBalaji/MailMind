import { describe, expect, it } from "vitest";
import { getEnv, resetEnvCache } from "@/lib/env";

describe("Environment Validation & Safety", () => {
  it("validates required secrets and rejects malformed TOKEN_ENCRYPTION_KEY", () => {
    const env = getEnv(true);
    expect(env.NVIDIA_NIM_MODEL).toBe("nvidia/nemotron-3-ultra-550b-a55b");
    expect(env.SYNC_DEFAULT_WINDOW_DAYS).toBe(30);

    const prevKey = process.env.TOKEN_ENCRYPTION_KEY;
    process.env.TOKEN_ENCRYPTION_KEY = "not-64-hex";
    expect(() => getEnv(true)).toThrow(/TOKEN_ENCRYPTION_KEY/);
    process.env.TOKEN_ENCRYPTION_KEY = prevKey;
    resetEnvCache();
  });
});
