import { schema } from "@kopdes/db/internal";
import type { ScopeLevel, UserRole } from "@kopdes/shared/enums";
import { type SQL, eq, sql } from "drizzle-orm";
import { COOKIE_NAMES, env } from "../lib/env.ts";
import { AppError } from "../lib/errors.ts";
import { type RequestMeta, parseCookies } from "../lib/http.ts";
import { writeStandaloneAudit } from "../modules/audit/service.ts";
import { isTokenRevokedForUser, verifyAccessToken } from "../modules/auth/tokens.ts";

export interface AuthUserContext {
  id: string;
  role: UserRole;
  kopdesId: string | null;
  scopeLevel: ScopeLevel | null;
  scopeRegionCode: string | null;
  jti: string;
  authSource: "bearer" | "cookie";
}

function getAllowedAdminOrigins(): Set<string> {
  const origins = new Set<string>([env.corsAdminOrigin]);
  if (!env.isProd) {
    origins.add("http://localhost:3002");
    origins.add("http://127.0.0.1:3002");
    origins.add("http://localhost:3001");
    origins.add("http://127.0.0.1:3001");
  }
  return origins;
}

/**
 * Verifikasi Origin dasar untuk proteksi CSRF pada mutasi berbasis cookie.
 */
export function assertCsrfOriginIfCookie(request: Request, isCookieAuth: boolean): void {
  if (!isCookieAuth) return;
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return;

  const origin = request.headers.get("origin");
  if (!origin) return; // Non-browser / same-origin CLI request
  if (!getAllowedAdminOrigins().has(origin)) {
    throw new AppError(403, "FORBIDDEN_SCOPE", "Origin permintaan tidak diizinkan.");
  }
}

/**
 * Memverifikasi JWT dari header `Authorization: Bearer` atau cookie `kopdes_access`.
 */
export async function requireAuth(request: Request): Promise<AuthUserContext> {
  const authHeader = request.headers.get("authorization");
  let token: string | null = null;
  let authSource: "bearer" | "cookie" = "bearer";

  if (authHeader?.toLowerCase().startsWith("bearer ")) {
    token = authHeader.slice(7).trim();
    authSource = "bearer";
  } else {
    const cookies = parseCookies(request.headers.get("cookie"));
    const cookieAccess = cookies[COOKIE_NAMES.access];
    if (cookieAccess) {
      token = cookieAccess;
      authSource = "cookie";
    }
  }

  if (!token) {
    throw new AppError(
      401,
      "UNAUTHORIZED",
      "Autentikasi diperlukan. Silakan login terlebih dahulu.",
    );
  }

  assertCsrfOriginIfCookie(request, authSource === "cookie");

  const claims = await verifyAccessToken(token);
  const revoked = await isTokenRevokedForUser(claims.sub, claims.iat_ms);
  if (revoked) {
    throw new AppError(
      401,
      "TOKEN_EXPIRED",
      "Sesi Anda telah dicabut atau kedaluwarsa. Silakan login ulang.",
    );
  }

  return {
    id: claims.sub,
    role: claims.role,
    kopdesId: claims.kopdes_id,
    scopeLevel: claims.scope_level,
    scopeRegionCode: claims.scope_region_code,
    jti: claims.jti,
    authSource,
  };
}

/**
 * Memeriksa peran RBAC di sisi server (FR-AUT-04). Setiap penolakan `403` wajib
 * mencatat `ACCESS_DENIED` ke `audit_trail` (BR-14).
 */
export async function assertRole(
  user: AuthUserContext,
  allowedRoles: readonly UserRole[],
  meta: RequestMeta,
  objekTipe: string,
  objekId?: string | null,
): Promise<void> {
  if (allowedRoles.includes(user.role)) return;

  await writeStandaloneAudit({
    penggunaId: user.id,
    peran: user.role,
    kopdesId: user.kopdesId,
    aksi: "ACCESS_DENIED",
    objekTipe,
    objekId: objekId ?? null,
    nilaiSesudah: {
      reason: "FORBIDDEN_ROLE",
      required_roles: allowedRoles,
      actual_role: user.role,
    },
    requestId: meta.requestId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  throw new AppError(
    403,
    "FORBIDDEN_ROLE",
    "Anda tidak memiliki hak akses peran untuk melakukan tindakan ini.",
  );
}

export interface TargetKopdesScope {
  id: string;
  provinsiKode: string;
  kabKotaKode: string;
}

/**
 * Mengecek apakah pengguna berwenang mengakses Kopdes tertentu (FR-AUT-05, BR-14).
 */
export function isKopdesInScope(user: AuthUserContext, target: TargetKopdesScope): boolean {
  switch (user.role) {
    case "ADMINISTRATOR":
      return true;
    case "KASIR":
    case "PENGURUS":
      return user.kopdesId !== null && user.kopdesId === target.id;
    case "PEMERINTAH":
      if (user.scopeLevel === "NASIONAL") return true;
      if (user.scopeLevel === "PROVINSI") return user.scopeRegionCode === target.provinsiKode;
      if (user.scopeLevel === "KAB_KOTA") return user.scopeRegionCode === target.kabKotaKode;
      return false;
  }
}

/**
 * Menolak akses lintas Kopdes/wilayah dengan HTTP 403 + audit `ACCESS_DENIED` (BR-14).
 */
export async function assertKopdesScope(
  user: AuthUserContext,
  target: TargetKopdesScope,
  meta: RequestMeta,
  objekTipe: string,
  objekId?: string | null,
): Promise<void> {
  if (isKopdesInScope(user, target)) return;

  await writeStandaloneAudit({
    penggunaId: user.id,
    peran: user.role,
    kopdesId: target.id,
    aksi: "ACCESS_DENIED",
    objekTipe,
    objekId: objekId ?? target.id,
    nilaiSesudah: {
      reason: "FORBIDDEN_SCOPE",
      user_kopdes_id: user.kopdesId,
      user_scope_level: user.scopeLevel,
      user_scope_region_code: user.scopeRegionCode,
      target_kopdes_id: target.id,
      target_provinsi_kode: target.provinsiKode,
      target_kab_kota_kode: target.kabKotaKode,
    },
    requestId: meta.requestId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  throw new AppError(
    403,
    "FORBIDDEN_SCOPE",
    "Akses ditolak: data berada di luar Kopdes atau wilayah kewenangan Anda.",
  );
}

/**
 * Menghasilkan filter SQL Drizzle untuk membatasi list query `kopdes` sesuai scope pengguna.
 */
export function buildKopdesScopeCondition(user: AuthUserContext): SQL {
  switch (user.role) {
    case "ADMINISTRATOR":
      return sql`true`;
    case "KASIR":
    case "PENGURUS":
      return user.kopdesId ? eq(schema.kopdes.id, user.kopdesId) : sql`false`;
    case "PEMERINTAH":
      if (user.scopeLevel === "NASIONAL") return sql`true`;
      if (user.scopeLevel === "PROVINSI" && user.scopeRegionCode) {
        return eq(schema.kopdes.provinsiKode, user.scopeRegionCode);
      }
      if (user.scopeLevel === "KAB_KOTA" && user.scopeRegionCode) {
        return eq(schema.kopdes.kabKotaKode, user.scopeRegionCode);
      }
      return sql`false`;
  }
}
