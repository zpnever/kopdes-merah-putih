import { getInternalRwDb, schema } from "@kopdes/db/internal";
import { generateUuidV7 } from "@kopdes/shared/format";
import { and, eq, isNull, ne } from "drizzle-orm";
import { env } from "../../lib/env.ts";
import { AppError } from "../../lib/errors.ts";
import type { RequestMeta } from "../../lib/http.ts";
import {
  assertLoginNotLocked,
  clearLoginFailures,
  recordLoginFailure,
} from "../../middleware/rateLimit.ts";
import { writeAuditTrail, writeStandaloneAudit } from "../audit/service.ts";
import {
  generateOpaqueRefreshToken,
  hashPassword,
  hashRefreshToken,
  signAccessToken,
  verifyPassword,
} from "./tokens.ts";

export interface SafeUserDto {
  id: string;
  nama: string;
  username: string;
  peran: typeof schema.pengguna.$inferSelect.peran;
  kopdes_id: string | null;
  kopdes?: {
    id: string;
    kode: string;
    slug: string;
    nama: string;
    provinsi_kode: string;
    provinsi_nama: string;
    kab_kota_kode: string;
    kab_kota_nama: string;
    zona_waktu: string;
  } | null;
  scope_level: typeof schema.pengguna.$inferSelect.scopeLevel;
  scope_region_code: string | null;
  instansi: string | null;
  no_surat_tugas: string | null;
  no_hp: string | null;
  wajib_ganti_sandi: boolean;
  status: typeof schema.pengguna.$inferSelect.status;
  last_login_at: string | null;
  created_at: string;
}

export function toSafeUser(
  row: typeof schema.pengguna.$inferSelect,
  kopdesRow?: typeof schema.kopdes.$inferSelect | null,
): SafeUserDto {
  return {
    id: row.id,
    nama: row.nama,
    username: row.username,
    peran: row.peran,
    kopdes_id: row.kopdesId,
    ...(kopdesRow !== undefined
      ? {
          kopdes: kopdesRow
            ? {
                id: kopdesRow.id,
                kode: kopdesRow.kode,
                slug: kopdesRow.slug,
                nama: kopdesRow.nama,
                provinsi_kode: kopdesRow.provinsiKode,
                provinsi_nama: kopdesRow.provinsiNama,
                kab_kota_kode: kopdesRow.kabKotaKode,
                kab_kota_nama: kopdesRow.kabKotaNama,
                zona_waktu: kopdesRow.zonaWaktu,
              }
            : null,
        }
      : {}),
    scope_level: row.scopeLevel,
    scope_region_code: row.scopeRegionCode,
    instansi: row.instansi,
    no_surat_tugas: row.noSuratTugas,
    no_hp: row.noHp,
    wajib_ganti_sandi: row.wajibGantiSandi,
    status: row.status,
    last_login_at: row.lastLoginAt ? row.lastLoginAt.toISOString() : null,
    created_at: row.createdAt.toISOString(),
  };
}

const GENERIC_INVALID_CREDS = "Username atau kata sandi salah.";

export async function loginUser(
  input: {
    username: string;
    password: string;
    client_type: "WEB" | "POS_MOBILE";
    kode_perangkat?: string;
  },
  meta: RequestMeta,
) {
  const normalizedUsername = input.username.trim().toLowerCase();
  await assertLoginNotLocked(normalizedUsername, meta.ipAddress);

  const db = getInternalRwDb();
  const [user] = await db
    .select()
    .from(schema.pengguna)
    .where(eq(schema.pengguna.username, normalizedUsername))
    .limit(1);

  const valid =
    user !== undefined &&
    user.status === "AKTIF" &&
    (await verifyPassword(input.password, user.passwordHash));

  if (!valid || !user) {
    const failState = await recordLoginFailure(normalizedUsername, meta.ipAddress);
    await writeStandaloneAudit({
      penggunaId: user?.id ?? null,
      peran: user?.peran ?? null,
      kopdesId: user?.kopdesId ?? null,
      aksi: "LOGIN_FAILED",
      objekTipe: "AUTH",
      objekId: normalizedUsername,
      nilaiSesudah: {
        client_type: input.client_type,
        attempts: failState.attempts,
        locked: failState.lockedNow,
        reason: user && user.status !== "AKTIF" ? "INACTIVE_ACCOUNT" : "INVALID_CREDENTIALS",
      },
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    if (failState.lockedNow) {
      throw new AppError(
        429,
        "ACCOUNT_LOCKED",
        `Terlalu banyak percobaan login gagal. Akun dikunci selama ${Math.ceil(failState.retryAfterSeconds / 60)} menit.`,
        {
          details: { retry_after_seconds: failState.retryAfterSeconds },
          headers: { "Retry-After": String(failState.retryAfterSeconds) },
        },
      );
    }

    throw new AppError(401, "UNAUTHORIZED", GENERIC_INVALID_CREDS);
  }

  // Ambil metadata Kopdes jika KASIR / PENGURUS
  let kopdesRow: typeof schema.kopdes.$inferSelect | null = null;
  if (user.kopdesId) {
    const [k] = await db
      .select()
      .from(schema.kopdes)
      .where(eq(schema.kopdes.id, user.kopdesId))
      .limit(1);
    kopdesRow = k ?? null;
    if (!kopdesRow || kopdesRow.status !== "AKTIF") {
      throw new AppError(
        403,
        "FORBIDDEN_SCOPE",
        "Kopdes penugasan Anda sedang tidak aktif. Hubungi Administrator.",
      );
    }
  }

  // Validasi kode_perangkat jika dikirim pada client POS_MOBILE
  let perangkatDto: {
    id: string;
    kode_perangkat: string;
    nama: string;
    last_sync_at: string | null;
  } | null = null;

  if (input.client_type === "POS_MOBILE" && input.kode_perangkat && user.kopdesId) {
    const kode = input.kode_perangkat.trim().toUpperCase();
    const [device] = await db
      .select()
      .from(schema.perangkatPos)
      .where(
        and(
          eq(schema.perangkatPos.kopdesId, user.kopdesId),
          eq(schema.perangkatPos.kodePerangkat, kode),
          eq(schema.perangkatPos.status, "AKTIF"),
        ),
      )
      .limit(1);

    if (!device) {
      throw new AppError(
        422,
        "VALIDATION_ERROR",
        `Perangkat POS '${kode}' tidak terdaftar atau nonaktif pada Kopdes ini.`,
        { details: [{ field: "kode_perangkat", issue: "Perangkat tidak ditemukan" }] },
      );
    }
    perangkatDto = {
      id: device.id,
      kode_perangkat: device.kodePerangkat,
      nama: device.nama,
      last_sync_at: device.lastSyncAt ? device.lastSyncAt.toISOString() : null,
    };
  }

  const refreshRaw = generateOpaqueRefreshToken();
  const refreshHash = hashRefreshToken(refreshRaw);
  const refreshId = generateUuidV7();
  const familyId = generateUuidV7();
  const ttlDays =
    input.client_type === "POS_MOBILE" ? env.refreshTokenTtlPosDays : env.refreshTokenTtlWebDays;
  const expiresAt = new Date(Date.now() + ttlDays * 86400 * 1000);
  const now = new Date();

  await db.transaction(async (tx) => {
    await tx.insert(schema.refreshTokens).values({
      id: refreshId,
      penggunaId: user.id,
      familyId,
      tokenHash: refreshHash,
      clientType: input.client_type,
      expiresAt,
    });

    await tx
      .update(schema.pengguna)
      .set({ lastLoginAt: now, updatedAt: now })
      .where(eq(schema.pengguna.id, user.id));

    await writeAuditTrail(tx, {
      penggunaId: user.id,
      peran: user.peran,
      kopdesId: user.kopdesId,
      aksi: "LOGIN",
      objekTipe: "AUTH",
      objekId: user.id,
      nilaiSesudah: {
        client_type: input.client_type,
        kode_perangkat: perangkatDto?.kode_perangkat ?? null,
      },
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
  });

  await clearLoginFailures(normalizedUsername);

  const { token: accessToken, expiresIn } = await signAccessToken(user);

  return {
    accessToken,
    refreshToken: refreshRaw,
    expiresIn,
    clientType: input.client_type,
    user: toSafeUser({ ...user, lastLoginAt: now }, kopdesRow),
    perangkat: perangkatDto,
  };
}

/**
 * Rotasi refresh token dengan reuse detection (ARCHITECTURE.md §5).
 * Jika token lama yang sudah dicabut dipakai kembali, seluruh family sesi dicabut!
 */
export async function rotateRefreshToken(rawToken: string, meta: RequestMeta) {
  const tokenHash = hashRefreshToken(rawToken);
  const db = getInternalRwDb();

  const [existing] = await db
    .select()
    .from(schema.refreshTokens)
    .where(eq(schema.refreshTokens.tokenHash, tokenHash))
    .limit(1);

  if (!existing) {
    throw new AppError(401, "UNAUTHORIZED", "Refresh token tidak valid. Silakan login ulang.");
  }

  // Reuse detection!
  if (existing.revokedAt !== null) {
    await db.transaction(async (tx) => {
      await tx
        .update(schema.refreshTokens)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(schema.refreshTokens.familyId, existing.familyId),
            isNull(schema.refreshTokens.revokedAt),
          ),
        );

      await writeAuditTrail(tx, {
        penggunaId: existing.penggunaId,
        aksi: "ACCESS_DENIED",
        objekTipe: "REFRESH_TOKEN",
        objekId: existing.familyId,
        nilaiSesudah: {
          reason: "REFRESH_TOKEN_REUSE_DETECTED",
          reused_token_id: existing.id,
          family_revoked: true,
        },
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
    });

    throw new AppError(
      401,
      "UNAUTHORIZED",
      "Terdeteksi penggunaan ulang token lama. Seluruh sesi dicabut demi keamanan, silakan login ulang.",
    );
  }

  if (existing.expiresAt.getTime() <= Date.now()) {
    await db
      .update(schema.refreshTokens)
      .set({ revokedAt: new Date() })
      .where(eq(schema.refreshTokens.id, existing.id));
    throw new AppError(
      401,
      "TOKEN_EXPIRED",
      "Refresh token telah kedaluwarsa. Silakan login ulang.",
    );
  }

  const [user] = await db
    .select()
    .from(schema.pengguna)
    .where(eq(schema.pengguna.id, existing.penggunaId))
    .limit(1);

  if (!user || user.status !== "AKTIF") {
    await db
      .update(schema.refreshTokens)
      .set({ revokedAt: new Date() })
      .where(eq(schema.refreshTokens.familyId, existing.familyId));
    throw new AppError(401, "UNAUTHORIZED", "Akun tidak aktif. Silakan hubungi Administrator.");
  }

  const newRaw = generateOpaqueRefreshToken();
  const newHash = hashRefreshToken(newRaw);
  const newId = generateUuidV7();
  const clientType = existing.clientType === "POS_MOBILE" ? "POS_MOBILE" : "WEB";
  const ttlDays =
    clientType === "POS_MOBILE" ? env.refreshTokenTtlPosDays : env.refreshTokenTtlWebDays;
  const newExpiresAt = new Date(Date.now() + ttlDays * 86400 * 1000);
  const now = new Date();

  await db.transaction(async (tx) => {
    await tx.insert(schema.refreshTokens).values({
      id: newId,
      penggunaId: user.id,
      familyId: existing.familyId,
      tokenHash: newHash,
      clientType,
      expiresAt: newExpiresAt,
    });

    const updated = await tx
      .update(schema.refreshTokens)
      .set({ revokedAt: now, replacedById: newId })
      .where(and(eq(schema.refreshTokens.id, existing.id), isNull(schema.refreshTokens.revokedAt)))
      .returning({ id: schema.refreshTokens.id });

    // Lindungi terhadap race condition 2 refresh paralel dengan token sama
    if (updated.length === 0) {
      throw new AppError(401, "UNAUTHORIZED", "Token sudah digunakan. Silakan login ulang.");
    }
  });

  const { token: accessToken, expiresIn } = await signAccessToken(user);
  return {
    accessToken,
    refreshToken: newRaw,
    expiresIn,
    clientType,
  };
}

export async function logoutUser(
  user: { id: string; role: string; kopdesId: string | null },
  rawRefreshToken: string | null,
  meta: RequestMeta,
): Promise<void> {
  const db = getInternalRwDb();
  await db.transaction(async (tx) => {
    if (rawRefreshToken) {
      const tokenHash = hashRefreshToken(rawRefreshToken);
      await tx
        .update(schema.refreshTokens)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(schema.refreshTokens.tokenHash, tokenHash),
            eq(schema.refreshTokens.penggunaId, user.id),
            isNull(schema.refreshTokens.revokedAt),
          ),
        );
    }

    await writeAuditTrail(tx, {
      penggunaId: user.id,
      peran: user.role,
      kopdesId: user.kopdesId,
      aksi: "LOGOUT",
      objekTipe: "AUTH",
      objekId: user.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
  });
}

export async function getCurrentUserProfile(userId: string): Promise<SafeUserDto> {
  const db = getInternalRwDb();
  const [user] = await db
    .select()
    .from(schema.pengguna)
    .where(eq(schema.pengguna.id, userId))
    .limit(1);

  if (!user || user.status !== "AKTIF") {
    throw new AppError(401, "UNAUTHORIZED", "Sesi tidak valid atau akun nonaktif.");
  }

  let kopdesRow: typeof schema.kopdes.$inferSelect | null = null;
  if (user.kopdesId) {
    const [k] = await db
      .select()
      .from(schema.kopdes)
      .where(eq(schema.kopdes.id, user.kopdesId))
      .limit(1);
    kopdesRow = k ?? null;
  }

  return toSafeUser(user, kopdesRow);
}

/**
 * Perbarui profil pribadi pengguna yang sedang login (`nama` & `no_hp`).
 * Hanya mengubah kolom personal — `username`, `peran`, `kopdes_id`, dan `status` tetap terkunci.
 */
export async function updateOwnProfile(
  userId: string,
  input: { nama?: string; no_hp?: string | null },
  meta: RequestMeta,
): Promise<SafeUserDto> {
  const db = getInternalRwDb();
  const [user] = await db
    .select()
    .from(schema.pengguna)
    .where(eq(schema.pengguna.id, userId))
    .limit(1);

  if (!user || user.status !== "AKTIF") {
    throw new AppError(401, "UNAUTHORIZED", "Akun tidak ditemukan atau tidak aktif.");
  }

  const nextNama = input.nama !== undefined ? input.nama.trim() : user.nama;
  const nextNoHp =
    input.no_hp !== undefined
      ? input.no_hp === null || input.no_hp.trim() === ""
        ? null
        : input.no_hp.trim()
      : user.noHp;

  const changed = nextNama !== user.nama || nextNoHp !== user.noHp;
  const now = new Date();
  let updatedRow = user;

  if (changed) {
    updatedRow = await db.transaction(async (tx) => {
      const [saved] = await tx
        .update(schema.pengguna)
        .set({
          nama: nextNama,
          noHp: nextNoHp,
          updatedAt: now,
        })
        .where(eq(schema.pengguna.id, user.id))
        .returning();

      if (!saved) {
        throw new AppError(404, "NOT_FOUND", "Akun tidak ditemukan.");
      }

      await writeAuditTrail(tx, {
        penggunaId: user.id,
        peran: user.peran,
        kopdesId: user.kopdesId,
        aksi: "UPDATE",
        objekTipe: "PENGGUNA_PROFIL",
        objekId: user.id,
        nilaiSebelum: { nama: user.nama, no_hp: user.noHp },
        nilaiSesudah: { nama: saved.nama, no_hp: saved.noHp },
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      return saved;
    });
  }

  let kopdesRow: typeof schema.kopdes.$inferSelect | null = null;
  if (updatedRow.kopdesId) {
    const [k] = await db
      .select()
      .from(schema.kopdes)
      .where(eq(schema.kopdes.id, updatedRow.kopdesId))
      .limit(1);
    kopdesRow = k ?? null;
  }

  return toSafeUser(updatedRow, kopdesRow);
}

/**
 * Ganti kata sandi sendiri (FR-AUT-08).
 * Verifikasi sandi lama, simpan hash baru, set wajib_ganti_sandi = false,
 * dan cabut semua refresh token sesi LAIN.
 */
export async function changeOwnPassword(
  userId: string,
  input: { password_lama: string; password_baru: string },
  currentRefreshToken: string | null,
  meta: RequestMeta,
): Promise<{ revokedOtherSessions: number }> {
  const db = getInternalRwDb();
  const [user] = await db
    .select()
    .from(schema.pengguna)
    .where(eq(schema.pengguna.id, userId))
    .limit(1);

  if (!user || user.status !== "AKTIF") {
    throw new AppError(401, "UNAUTHORIZED", "Akun tidak ditemukan atau tidak aktif.");
  }

  const matches = await verifyPassword(input.password_lama, user.passwordHash);
  if (!matches) {
    throw new AppError(422, "VALIDATION_ERROR", "Kata sandi lama tidak sesuai.", {
      details: [{ field: "password_lama", issue: "Kata sandi lama salah" }],
    });
  }

  if (input.password_lama === input.password_baru) {
    throw new AppError(
      422,
      "VALIDATION_ERROR",
      "Kata sandi baru tidak boleh sama dengan kata sandi lama.",
      { details: [{ field: "password_baru", issue: "Gunakan kata sandi yang berbeda" }] },
    );
  }

  const newHash = await hashPassword(input.password_baru);
  const currentHash = currentRefreshToken ? hashRefreshToken(currentRefreshToken) : null;
  const now = new Date();

  let revokedOtherSessions = 0;

  await db.transaction(async (tx) => {
    await tx
      .update(schema.pengguna)
      .set({
        passwordHash: newHash,
        wajibGantiSandi: false,
        updatedAt: now,
      })
      .where(eq(schema.pengguna.id, user.id));

    const revoked = await tx
      .update(schema.refreshTokens)
      .set({ revokedAt: now })
      .where(
        currentHash
          ? and(
              eq(schema.refreshTokens.penggunaId, user.id),
              isNull(schema.refreshTokens.revokedAt),
              ne(schema.refreshTokens.tokenHash, currentHash),
            )
          : and(
              eq(schema.refreshTokens.penggunaId, user.id),
              isNull(schema.refreshTokens.revokedAt),
            ),
      )
      .returning({ id: schema.refreshTokens.id });

    revokedOtherSessions = revoked.length;

    await writeAuditTrail(tx, {
      penggunaId: user.id,
      peran: user.peran,
      kopdesId: user.kopdesId,
      aksi: "UPDATE",
      objekTipe: "PENGGUNA_PASSWORD",
      objekId: user.id,
      nilaiSebelum: { wajib_ganti_sandi: user.wajibGantiSandi },
      nilaiSesudah: {
        wajib_ganti_sandi: false,
        revoked_other_sessions: revokedOtherSessions,
      },
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
  });

  return { revokedOtherSessions };
}
