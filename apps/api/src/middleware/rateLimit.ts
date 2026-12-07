import { env } from "../lib/env.ts";
import { AppError } from "../lib/errors.ts";
import { ensureRedisConnected } from "../lib/redis.ts";

const userFailKey = (username: string) => `auth:fail:user:${username}`;
const userLockKey = (username: string) => `auth:lock:user:${username}`;
const ipFailKey = (ip: string) => `auth:fail:ip:${ip}`;

/**
 * Memeriksa apakah akun atau IP sedang terkunci akibat percobaan login gagal berulang (FR-AUT-07).
 */
export async function assertLoginNotLocked(username: string, ip: string): Promise<void> {
  const redis = await ensureRedisConnected();
  const [lockTtl, ipFailsRaw, ipTtl] = await Promise.all([
    redis.ttl(userLockKey(username)),
    redis.get(ipFailKey(ip)),
    redis.ttl(ipFailKey(ip)),
  ]);

  if (lockTtl > 0) {
    throw new AppError(
      429,
      "ACCOUNT_LOCKED",
      `Terlalu banyak percobaan login gagal. Coba kembali dalam ${Math.ceil(lockTtl / 60)} menit.`,
      {
        details: { retry_after_seconds: lockTtl },
        headers: { "Retry-After": String(lockTtl) },
      },
    );
  }

  const ipFails = Number(ipFailsRaw ?? 0);
  if (ipFails >= env.authIpMaxFailedAttempts && ipTtl > 0) {
    throw new AppError(
      429,
      "RATE_LIMITED",
      "Terlalu banyak percobaan login dari alamat IP ini. Silakan tunggu beberapa menit.",
      {
        details: { retry_after_seconds: ipTtl },
        headers: { "Retry-After": String(ipTtl) },
      },
    );
  }
}

/**
 * Mencatat 1 kegagalan login di Redis. Jika mencapai batas (default 5x / 15 menit),
 * akun dikunci sementara selama 15 menit (FR-AUT-07).
 */
export async function recordLoginFailure(
  username: string,
  ip: string,
): Promise<{ lockedNow: boolean; attempts: number; retryAfterSeconds: number }> {
  const redis = await ensureRedisConnected();
  const windowSec = env.authLockoutSeconds;

  const uKey = userFailKey(username);
  const iKey = ipFailKey(ip);

  const [uCount, iCount] = await Promise.all([redis.incr(uKey), redis.incr(iKey)]);
  if (uCount === 1) await redis.expire(uKey, windowSec);
  if (iCount === 1) await redis.expire(iKey, windowSec);

  if (uCount >= env.authMaxFailedAttempts) {
    await redis.set(userLockKey(username), "1", "EX", windowSec);
    return { lockedNow: true, attempts: uCount, retryAfterSeconds: windowSec };
  }

  return { lockedNow: false, attempts: uCount, retryAfterSeconds: 0 };
}

/**
 * Menghapus counter gagal setelah login sukses.
 */
export async function clearLoginFailures(username: string): Promise<void> {
  const redis = await ensureRedisConnected();
  await redis.del(userFailKey(username), userLockKey(username));
}

/**
 * Helper test untuk membersihkan state lockout Redis secara aman.
 */
export async function clearAllLoginLocksForTest(username: string, ip?: string): Promise<void> {
  const redis = await ensureRedisConnected();
  const keys = [userFailKey(username), userLockKey(username)];
  if (ip) keys.push(ipFailKey(ip));
  await redis.del(...keys);
}
