import { getInternalRwDb, schema } from "@kopdes/db/internal";
import { type SQL, eq } from "drizzle-orm";
import { z } from "zod";
import { AppError } from "../../lib/errors.ts";
import type { RequestMeta } from "../../lib/http.ts";
import {
  type AuthUserContext,
  assertKopdesScope,
  buildKopdesScopeCondition,
} from "../../middleware/auth.ts";
import { writeStandaloneAudit } from "../audit/service.ts";

export type StokStatus = "AMAN" | "RENDAH" | "HABIS";

export const booleanQuerySchema = z
  .enum(["true", "false"])
  .transform((v) => v === "true")
  .optional();

export function round3(value: number): number {
  return Math.round((value + Number.EPSILON) * 1000) / 1000;
}

export function formatNumeric3(value: number): string {
  return round3(value).toFixed(3);
}

export function formatNumeric4(value: number): string {
  return (Math.round((value + Number.EPSILON) * 10000) / 10000).toFixed(4);
}

export function computeStokStatus(saldo: number, stokMinimum: number): StokStatus {
  if (saldo <= 0) return "HABIS";
  if (saldo <= stokMinimum) return "RENDAH";
  return "AMAN";
}

/**
 * Validasi `kopdes_id` query filter untuk operasi READ lintas peran (`KASIR`, `PENGURUS`, `PEMERINTAH`).
 * - `KASIR`/`PENGURUS`: wajib Kopdes sendiri; jika kirim `kopdes_id` lain -> `403 FORBIDDEN_SCOPE` + audit.
 * - `PEMERINTAH`: jika kirim `kopdes_id`, verifikasi masuk wilayahnya (`403` + audit bila di luar);
 *   jika kosong, kembalikan `buildKopdesScopeCondition(user)` (query wajib join `schema.kopdes`).
 */
export async function resolveScopedKopdesReadCondition(
  user: AuthUserContext,
  requestedKopdesId: string | undefined,
  meta: RequestMeta,
  objekTipe: string,
): Promise<SQL> {
  if (user.role === "KASIR" || user.role === "PENGURUS") {
    if (!user.kopdesId) {
      throw new AppError(403, "FORBIDDEN_SCOPE", "Akun tidak terikat pada Kopdes mana pun.");
    }
    if (requestedKopdesId && requestedKopdesId !== user.kopdesId) {
      await writeStandaloneAudit({
        penggunaId: user.id,
        peran: user.role,
        kopdesId: requestedKopdesId,
        aksi: "ACCESS_DENIED",
        objekTipe,
        objekId: requestedKopdesId,
        nilaiSesudah: {
          reason: "FORBIDDEN_SCOPE",
          user_kopdes_id: user.kopdesId,
          requested_kopdes_id: requestedKopdesId,
        },
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      throw new AppError(
        403,
        "FORBIDDEN_SCOPE",
        "Akses ditolak: Anda hanya dapat mengakses data Kopdes penugasan Anda sendiri.",
      );
    }
    return eq(schema.kopdes.id, user.kopdesId);
  }

  if (requestedKopdesId) {
    const db = getInternalRwDb();
    const [target] = await db
      .select({
        id: schema.kopdes.id,
        provinsiKode: schema.kopdes.provinsiKode,
        kabKotaKode: schema.kopdes.kabKotaKode,
      })
      .from(schema.kopdes)
      .where(eq(schema.kopdes.id, requestedKopdesId))
      .limit(1);

    if (!target) {
      throw new AppError(404, "NOT_FOUND", "Kopdes tidak ditemukan.");
    }

    await assertKopdesScope(user, target, meta, objekTipe, target.id);
    return eq(schema.kopdes.id, target.id);
  }

  return buildKopdesScopeCondition(user);
}

/**
 * Mengambil entitas Kopdes aktif milik `PENGURUS` / `KASIR` untuk operasi tulis.
 */
export async function getOwnKopdesOrThrow(user: AuthUserContext) {
  if (!user.kopdesId) {
    throw new AppError(403, "FORBIDDEN_SCOPE", "Akun tidak terikat pada Kopdes.");
  }
  const db = getInternalRwDb();
  const [kopdesRow] = await db
    .select()
    .from(schema.kopdes)
    .where(eq(schema.kopdes.id, user.kopdesId))
    .limit(1);
  if (!kopdesRow) {
    throw new AppError(404, "NOT_FOUND", "Data Kopdes penugasan tidak ditemukan.");
  }
  return kopdesRow;
}

/**
 * Memastikan body request `PENGURUS` tidak mencoba menyusupkan `kopdes_id` milik Kopdes lain.
 */
export async function assertNoForeignKopdesIdInBody(
  user: AuthUserContext,
  body: unknown,
  meta: RequestMeta,
  objekTipe: string,
): Promise<void> {
  if (!body || typeof body !== "object") return;
  const rawKopdesId = (body as Record<string, unknown>).kopdes_id;
  if (typeof rawKopdesId === "string" && rawKopdesId.length > 0 && rawKopdesId !== user.kopdesId) {
    await writeStandaloneAudit({
      penggunaId: user.id,
      peran: user.role,
      kopdesId: rawKopdesId,
      aksi: "ACCESS_DENIED",
      objekTipe,
      objekId: rawKopdesId,
      nilaiSesudah: {
        reason: "FORBIDDEN_CROSS_KOPDES_WRITE",
        user_kopdes_id: user.kopdesId,
        requested_kopdes_id: rawKopdesId,
      },
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    throw new AppError(
      403,
      "FORBIDDEN_SCOPE",
      "Akses ditolak: Anda tidak dapat membuat atau mengubah data untuk Kopdes lain.",
    );
  }
}
