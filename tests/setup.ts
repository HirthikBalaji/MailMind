Object.assign(process.env, { NODE_ENV: process.env.NODE_ENV ?? "test" });
process.env.APP_URL ??= "http://localhost:3000";
process.env.DATABASE_URL ??= "postgresql://sushmita@localhost:5432/mailmind?schema=public";
process.env.REDIS_URL ??= "redis://localhost:6379";
process.env.SESSION_SECRET ??=
  "test-session-secret-0123456789abcdef0123456789abcdef";
process.env.TOKEN_ENCRYPTION_KEY ??=
  "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
process.env.NVIDIA_NIM_MODEL ??= "nvidia/nemotron-3-ultra-550b-a55b";
