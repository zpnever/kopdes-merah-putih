// Konfigurasi environment terpusat & aman untuk @kopdes/api.
import { resolve } from "node:path";
import { MAX_UPLOAD_BYTES } from "@kopdes/shared/constants";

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

const fileSigningSecret =
  process.env.FILE_SIGNING_SECRET ?? "dev_only_replace_with_32_byte_file_signing_secret_02";

if (isProd && (jwtSecret.length < 32 || jwtSecret.startsWith("dev_only"))) {
  throw new Error("JWT_ACCESS_SECRET wajib minimal 32 karakter acak pada NODE_ENV=production");
}

if (isProd && (fileSigningSecret.length < 32 || fileSigningSecret.startsWith("dev_only"))) {
  throw new Error("FILE_SIGNING_SECRET wajib minimal 32 karakter acak pada NODE_ENV=production");
}

const configuredMaxUpload = Number(process.env.MAX_UPLOAD_BYTES ?? MAX_UPLOAD_BYTES);
const maxUploadBytes =
  Number.isFinite(configuredMaxUpload) && configuredMaxUpload > 0
    ? Math.floor(configuredMaxUpload)
    : MAX_UPLOAD_BYTES;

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
  fileSigningSecret,
  fileSignedUrlTtlSeconds: Number(process.env.FILE_SIGNED_URL_TTL_SECONDS ?? 300), // 5 menit
  uploadRoot: resolve(process.env.UPLOAD_ROOT ?? "./uploads"),
  maxUploadBytes,
  corsPublicOrigin: process.env.CORS_PUBLIC_ORIGIN ?? "http://localhost:3000",
  corsAdminOrigin: process.env.CORS_ADMIN_ORIGIN ?? "http://localhost:3002",
  publicWebBaseUrl: (process.env.PUBLIC_WEB_BASE_URL ?? "https://kopdesmerahputih.id").replace(
    /\/+$/,
    "",
  ),
  logLevel: process.env.LOG_LEVEL ?? (isTest ? "silent" : "info"),
  authMaxFailedAttempts: Number(process.env.AUTH_MAX_FAILED_ATTEMPTS ?? 5),
  authLockoutSeconds: Number(process.env.AUTH_LOCKOUT_SECONDS ?? 900), // 15 menit
  authIpMaxFailedAttempts: Number(process.env.AUTH_IP_MAX_FAILED_ATTEMPTS ?? 20),
  analyticsDriver: (process.env.ANALYTICS_DRIVER === "clickhouse" ? "clickhouse" : "postgres") as
    | "postgres"
    | "clickhouse",
  clickhouseUrl: (process.env.CLICKHOUSE_URL ?? "http://127.0.0.1:8123").replace(/\/+$/, ""),
  clickhouseUser: process.env.CLICKHOUSE_USER ?? "kopdes_ch_app_rw",
  clickhousePassword: process.env.CLICKHOUSE_PASSWORD ?? "kopdes_ch_app_rw_dev_only",
  clickhousePublicUser: process.env.CLICKHOUSE_PUBLIC_USER ?? "kopdes_ch_public_ro",
  clickhousePublicPassword:
    process.env.CLICKHOUSE_PUBLIC_PASSWORD ?? "kopdes_ch_public_ro_dev_only",
  clickhouseTimeoutMs: Math.max(
    1_000,
    Number(process.env.CLICKHOUSE_TIMEOUT_MS ?? 10_000) || 10_000,
  ),
  olapSyncCron: process.env.OLAP_SYNC_CRON ?? "*/5 * * * *",
  olapSyncEnabled:
    process.env.OLAP_SYNC_ENABLED === "true" || process.env.ANALYTICS_DRIVER === "clickhouse",
  // Simulator data demo WAJIB nonaktif di NODE_ENV=production
  enableDemoSimulator: !isProd && process.env.ENABLE_DEMO_SIMULATOR === "true",
  enableBullmqEnqueue:
    process.env.ENABLE_BULLMQ_ENQUEUE === "true" ||
    (!isTest && process.env.ENABLE_BULLMQ_ENQUEUE !== "false"),
  priceEngineUrl: (process.env.PRICE_ENGINE_URL ?? "http://127.0.0.1:8000").replace(/\/+$/, ""),
  serviceAuthToken: process.env.SERVICE_AUTH_TOKEN ?? "dev_only_service_auth_token_replace_in_prod",
  priceAdapter: (process.env.PRICE_ADAPTER === "mock" || process.env.PRICE_ADAPTER === "pihps"
    ? process.env.PRICE_ADAPTER
    : isTest
      ? "mock"
      : "pihps") as "mock" | "pihps",
  priceFetchCron: process.env.PRICE_FETCH_CRON ?? "0 0,8 * * *", // 07:00 & 15:00 WIB
  pihpsLookbackDays: Math.max(0, Math.min(90, Number(process.env.PIHPS_LOOKBACK_DAYS ?? 7) || 7)),
  pihpsOilDensity: Number(process.env.PIHPS_OIL_DENSITY_KG_PER_L ?? 0.9) || 0.9,
  priceFetchChunkSize: Math.max(
    1,
    Math.min(50, Number(process.env.PRICE_FETCH_CHUNK_SIZE ?? 20) || 20),
  ),
  priceFetchBatchTimeoutMs: Math.max(
    5_000,
    Number(process.env.PRICE_FETCH_BATCH_TIMEOUT_MS ?? 120_000) || 120_000,
  ),
  ipHashSalt: process.env.IP_HASH_SALT ?? "dev_only_replace_with_random_ip_hash_salt_03",
  turnstileSecretKey: (process.env.TURNSTILE_SECRET_KEY ?? "").trim(),
  // Opsional: Email notifikasi anomali TINGGI (Phase 6 — TBD-08)
  smtpHost: (process.env.SMTP_HOST ?? "").trim(),
  smtpPort: Number(process.env.SMTP_PORT ?? 587) || 587,
  smtpSecure: process.env.SMTP_SECURE === "true",
  smtpUser: (process.env.SMTP_USER ?? "").trim(),
  smtpPass: process.env.SMTP_PASS ?? "",
  smtpFrom: (process.env.SMTP_FROM ?? "no-reply@kopdesmerahputih.id").trim(),
  resendApiKey: (process.env.RESEND_API_KEY ?? "").trim(),
  emailProvider: (process.env.EMAIL_PROVIDER === "smtp" ||
  process.env.EMAIL_PROVIDER === "resend" ||
  process.env.EMAIL_PROVIDER === "noop"
    ? process.env.EMAIL_PROVIDER
    : "auto") as "auto" | "smtp" | "resend" | "noop",
  alertEmailTo: (process.env.ALERT_EMAIL_TO ?? "").trim(),
  alertEmailRegionMapRaw: (process.env.ALERT_EMAIL_REGION_MAP ?? "").trim(),
} as const;

export const COOKIE_NAMES = {
  access: "kopdes_access",
  refresh: "kopdes_refresh",
} as const;
