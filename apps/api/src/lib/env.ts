// Konfigurasi environment terpusat & aman untuk @kopdes/api.

function parseDurationSeconds(raw: string, fallbackSeconds: number): number {
  const trimmed = raw.trim();
  const m = /^(\d+)([smhd])$/i.exec(trimmed);
  if (!m) {
    const num = Number(trimmed);
    return Number.isFinite(num) && num > 0 ? Math.floor(num) : fallbackSeconds;
  }
  const value = Number(m[1]);
  const unit = (m[2] ?? "s").toLowerCase();
  const multipliers: Record<string, number> = {
    s: 1,
    m: 60,
    h: 3600,
    d: 86400,
  };
  return value * (multipliers[unit] ?? 1);
}

const isProd = process.env.NODE_ENV === "production";
const isTest = process.env.NODE_ENV === "test" || process.env.BUN_ENV === "test";

const jwtSecret =
  process.env.JWT_ACCESS_SECRET ?? "dev_only_replace_with_32_byte_random_secret_value_01";

if (isProd && (jwtSecret.length < 32 || jwtSecret.startsWith("dev_only"))) {
  throw new Error("JWT_ACCESS_SECRET wajib minimal 32 karakter acak pada NODE_ENV=production");
}

export const env = {
  nodeEnv: process.env.NODE_ENV ?? "development",
  isProd,
  isTest,
  apiHost: process.env.API_HOST ?? "0.0.0.0",
  apiPort: Number(process.env.API_PORT ?? 3001),
  redisUrl: process.env.REDIS_URL ?? "redis://127.0.0.1:6379",
  jwtAccessSecret: new TextEncoder().encode(jwtSecret),
  jwtAccessTtlSeconds: parseDurationSeconds(process.env.JWT_ACCESS_TTL ?? "15m", 900),
  refreshTokenTtlWebDays: Number(process.env.REFRESH_TOKEN_TTL_WEB_DAYS ?? 7),
  refreshTokenTtlPosDays: Number(process.env.REFRESH_TOKEN_TTL_POS_DAYS ?? 14),
  corsPublicOrigin: process.env.CORS_PUBLIC_ORIGIN ?? "http://localhost:3000",
  corsAdminOrigin: process.env.CORS_ADMIN_ORIGIN ?? "http://localhost:3002",
  logLevel: process.env.LOG_LEVEL ?? (isTest ? "silent" : "info"),
  authMaxFailedAttempts: Number(process.env.AUTH_MAX_FAILED_ATTEMPTS ?? 5),
  authLockoutSeconds: Number(process.env.AUTH_LOCKOUT_SECONDS ?? 900), // 15 menit
  authIpMaxFailedAttempts: Number(process.env.AUTH_IP_MAX_FAILED_ATTEMPTS ?? 20),
} as const;

export const COOKIE_NAMES = {
  access: "kopdes_access",
  refresh: "kopdes_refresh",
} as const;
