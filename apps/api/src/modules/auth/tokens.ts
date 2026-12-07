import type { ScopeLevel, UserRole } from "@kopdes/shared/enums";
import { generateUuidV7 } from "@kopdes/shared/format";
import { SignJWT, errors as joseErrors, jwtVerify } from "jose";
import { COOKIE_NAMES, env } from "../../lib/env.ts";
import { AppError } from "../../lib/errors.ts";
import { ensureRedisConnected } from "../../lib/redis.ts";

export interface AuthTokenClaims {
  sub: string;
  role: UserRole;
  kopdes_id: string | null;
  scope_level: ScopeLevel | null;
  scope_region_code: string | null;
  jti: string;
  iat_ms: number;
  iat: number;
  exp: number;
}

export async function signAccessToken(user: {
  id: string;
  peran: UserRole;
  kopdesId: string | null;
  scopeLevel: ScopeLevel | null;
  scopeRegionCode: string | null;
}): Promise<{ token: string; jti: string; expiresIn: number }> {
  const jti = generateUuidV7();
  const nowMs = Date.now();
  const nowSec = Math.floor(nowMs / 1000);
  const expSec = nowSec + env.jwtAccessTtlSeconds;

  const token = await new SignJWT({
    role: user.peran,
    kopdes_id: user.kopdesId,
    scope_level: user.scopeLevel,
    scope_region_code: user.scopeRegionCode,
    iat_ms: nowMs,
  })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(user.id)
    .setJti(jti)
    .setIssuedAt(nowSec)
    .setExpirationTime(expSec)
    .sign(env.jwtAccessSecret);

  return { token, jti, expiresIn: env.jwtAccessTtlSeconds };
}

export async function verifyAccessToken(token: string): Promise<AuthTokenClaims> {
  try {
    const { payload } = await jwtVerify(token, env.jwtAccessSecret, {
      algorithms: ["HS256"],
    });
    if (
      typeof payload.sub !== "string" ||
      typeof payload.role !== "string" ||
      typeof payload.jti !== "string"
    ) {
      throw new AppError(401, "UNAUTHORIZED", "Token sesi tidak valid. Silakan login kembali.");
    }

    return {
      sub: payload.sub,
      role: payload.role as UserRole,
      kopdes_id: (payload.kopdes_id as string | null) ?? null,
      scope_level: (payload.scope_level as ScopeLevel | null) ?? null,
      scope_region_code: (payload.scope_region_code as string | null) ?? null,
      jti: payload.jti,
      iat_ms: typeof payload.iat_ms === "number" ? payload.iat_ms : (payload.iat ?? 0) * 1000,
      iat: payload.iat ?? 0,
      exp: payload.exp ?? 0,
    };
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (err instanceof joseErrors.JWTExpired) {
      throw new AppError(401, "TOKEN_EXPIRED", "Sesi Anda telah kedaluwarsa. Silakan login ulang.");
    }
    throw new AppError(401, "UNAUTHORIZED", "Token sesi tidak valid. Silakan login kembali.");
  }
}

/**
 * Menghasilkan opaque 256-bit random refresh token (base64url).
 */
export function generateOpaqueRefreshToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Buffer.from(bytes).toString("base64url");
}

/**
 * SHA-256 hex digest untuk menyimpan refresh token secara aman di PostgreSQL.
 */
export function hashRefreshToken(rawToken: string): string {
  const hasher = new Bun.CryptoHasher("sha256");
  hasher.update(rawToken);
  return hasher.digest("hex");
}

/**
 * Hash kata sandi dengan Argon2id (NFR-SEC-02).
 */
export async function hashPassword(plain: string): Promise<string> {
  return Bun.password.hash(plain, {
    algorithm: "argon2id",
    memoryCost: 19456,
    timeCost: 2,
  });
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  try {
    return await Bun.password.verify(plain, hash);
  } catch {
    return false;
  }
}

/**
 * Generator kata sandi sementara 12 karakter untuk reset sandi oleh atasan (UC-15, UC-29).
 * Dijamin memiliki huruf besar, huruf kecil, dan angka tanpa karakter ambigu.
 */
export function generateTemporaryPassword(length = 12): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghjkmnpqrstuvwxyz";
  const digits = "23456789";
  const all = upper + lower + digits;

  const pick = (pool: string): string => {
    const buf = new Uint8Array(1);
    crypto.getRandomValues(buf);
    return pool[(buf[0] ?? 0) % pool.length] ?? "A";
  };

  const chars: string[] = [pick(upper), pick(lower), pick(digits), pick(upper), pick(digits)];
  while (chars.length < length) {
    chars.push(pick(all));
  }

  // Fisher-Yates shuffle dengan CSPRNG
  const rand = new Uint8Array(chars.length);
  crypto.getRandomValues(rand);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = (rand[i] ?? 0) % (i + 1);
    const tmp = chars[i] ?? "";
    chars[i] = chars[j] ?? "";
    chars[j] = tmp;
  }
  return chars.join("");
}

/**
 * Tandai semua access token yang diterbitkan sebelum saat ini sebagai dicabut di Redis.
 * Dipakai saat reset sandi, nonaktifkan akun, atau perubahan peran/wilayah.
 */
export async function markUserTokensRevokedNow(userId: string): Promise<void> {
  const redis = await ensureRedisConnected();
  const key = `auth:revoked_before:${userId}`;
  const ttl = env.jwtAccessTtlSeconds + 60;
  await redis.set(key, String(Date.now()), "EX", ttl);
}

export async function isTokenRevokedForUser(userId: string, iatMs: number): Promise<boolean> {
  const redis = await ensureRedisConnected();
  const raw = await redis.get(`auth:revoked_before:${userId}`);
  if (!raw) return false;
  const revokedBeforeMs = Number(raw);
  return Number.isFinite(revokedBeforeMs) && iatMs < revokedBeforeMs;
}

export function serializeCookie(
  name: string,
  value: string,
  options: { maxAgeSeconds: number; path?: string; httpOnly?: boolean },
): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${options.path ?? "/"}`,
    `Max-Age=${options.maxAgeSeconds}`,
    "SameSite=Lax",
  ];
  if (options.httpOnly !== false) parts.push("HttpOnly");
  if (env.isProd) parts.push("Secure");
  return parts.join("; ");
}

export function buildAuthCookies(accessToken: string, refreshToken: string): string[] {
  return [
    serializeCookie(COOKIE_NAMES.access, accessToken, {
      maxAgeSeconds: env.jwtAccessTtlSeconds,
      path: "/",
    }),
    serializeCookie(COOKIE_NAMES.refresh, refreshToken, {
      maxAgeSeconds: env.refreshTokenTtlWebDays * 86400,
      path: "/api/v1/internal/auth",
    }),
  ];
}

export function buildClearAuthCookies(): string[] {
  return [
    serializeCookie(COOKIE_NAMES.access, "", { maxAgeSeconds: 0, path: "/" }),
    serializeCookie(COOKIE_NAMES.refresh, "", {
      maxAgeSeconds: 0,
      path: "/api/v1/internal/auth",
    }),
  ];
}
