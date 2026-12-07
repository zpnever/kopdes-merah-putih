import { POS_LIGHT_COLORS } from "@kopdes/ui/tokens";

export const POS_APP_VERSION = "0.1.0";

function normalizeBaseUrl(raw: string | undefined | null): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  return trimmed.replace(/\/+$/, "");
}

function readEnvPublicWebBaseUrl(): string | null {
  // Akses dot-notation statis wajib agar `babel-preset-expo` dapat meng-inline `EXPO_PUBLIC_*`
  return normalizeBaseUrl(process.env.EXPO_PUBLIC_PUBLIC_WEB_BASE_URL);
}

function readEnvApiBaseUrl(): string | null {
  return normalizeBaseUrl(process.env.EXPO_PUBLIC_API_BASE_URL);
}

export const POS_CONFIG = {
  appName: "Kopdes Merah Putih POS",
  version: POS_APP_VERSION,
  targetPlatform: "android-tablet-landscape",
  allowedRole: "KASIR" as const,
  brandPrimary: POS_LIGHT_COLORS.brandPrimary,
  inkPrimary: POS_LIGHT_COLORS.inkPrimary,
  offlineGraceHours: 72,
  offlineGraceMs: 72 * 60 * 60 * 1000,
  maxBatchSize: 25,
  syncIntervalMs: 30_000,
  diskWarnBytes: 200 * 1024 * 1024, // 200 MB
  diskBlockBytes: 100 * 1024 * 1024, // 100 MB
  qrisConfirmDebounceMs: 1800,
  photoMaxWidthPx: 1600,
  photoCompressQuality: 0.8,
  defaultApiBaseUrl: readEnvApiBaseUrl() ?? "http://10.0.2.2:3001",
  defaultPublicWebBaseUrl: readEnvPublicWebBaseUrl() ?? "http://localhost:3000",
  sidebarWidthDp: 200,
  railWidthDp: 72,
  minTouchDp: 44,
  minCtaDp: 56,
} as const;

/**
 * Resolusi domain web publik untuk tautan & QR transparansi harga di struk:
 * 1. `EXPO_PUBLIC_PUBLIC_WEB_BASE_URL` dari `.env` (otomatis mewarisi `PUBLIC_WEB_BASE_URL` di `app/.env` saat dev)
 * 2. `public_web_base_url` yang disinkronkan dari server API (`PUBLIC_WEB_BASE_URL` di `.env` server)
 * 3. Fallback `POS_CONFIG.defaultPublicWebBaseUrl`
 */
export function resolvePublicWebBaseUrl(profileBaseUrl?: string | null): string {
  return (
    readEnvPublicWebBaseUrl() ??
    normalizeBaseUrl(profileBaseUrl) ??
    POS_CONFIG.defaultPublicWebBaseUrl
  );
}

export const POS_CATEGORIES = [
  "Semua",
  "Sembako",
  "Beras & Pangan",
  "Minyak & Gula",
  "Telur & Segar",
  "Bumbu Desa",
  "Subsidi",
] as const;

export const QUICK_SHIFT_MODALS = [0, 100_000, 200_000, 300_000, 500_000] as const;
