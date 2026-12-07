import { getInternalRwDb, schema } from "@kopdes/db/internal";
import type { AuditAksi } from "@kopdes/shared/enums";
import { generateUuidV7 } from "@kopdes/shared/format";
import { env } from "../../lib/env.ts";
import { AppError } from "../../lib/errors.ts";
import { logger } from "../../lib/logger.ts";

type InternalDb = ReturnType<typeof getInternalRwDb>;
export type AuditExecutor = Pick<InternalDb, "insert">;

const SENSITIVE_KEYS = new Set([
  "password",
  "password_lama",
  "password_baru",
  "passwordhash",
  "password_hash",
  "temporary_password",
  "token",
  "tokenhash",
  "token_hash",
  "refreshtoken",
  "refresh_token",
  "accesstoken",
  "access_token",
  "secret",
  "authorization",
  "cookie",
]);

/**
 * Menghapus/meredaksi field sensitif secara rekursif sebelum ditulis ke audit_trail (FR-AUD-02).
 */
export function redactSensitive(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map((item) => redactSensitive(item));
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEYS.has(k.toLowerCase())) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = redactSensitive(v);
      }
    }
    return out;
  }
  return value;
}

export interface AuditEntryInput {
  penggunaId?: string | null;
  peran?: string | null;
  kopdesId?: string | null;
  aksi: AuditAksi;
  objekTipe: string;
  objekId?: string | null;
  nilaiSebelum?: unknown;
  nilaiSesudah?: unknown;
  requestId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}

// Hook opsional HANYA untuk verifikasi fail-closed rollback saat automated test.
let testFailureInjector: (() => void) | null = null;

export function __setAuditFailureInjectorForTest(fn: (() => void) | null): void {
  if (!env.isTest && process.env.NODE_ENV === "production") {
    throw new Error("Audit failure injector hanya diizinkan pada lingkungan test");
  }
  testFailureInjector = fn;
}

/**
 * Menulis entri append-only ke `audit_trail` secara FAIL-CLOSED (FR-AUD-03, BR-08).
 * Selalu panggil menggunakan object `tx` di dalam `db.transaction(async (tx) => { ... })`
 * sehingga kegagalan audit otomatis membatalkan (ROLLBACK) seluruh aksi bisnis.
 */
export async function writeAuditTrail(tx: AuditExecutor, entry: AuditEntryInput): Promise<string> {
  const id = generateUuidV7();
  try {
    if (testFailureInjector) {
      testFailureInjector();
    }

    await tx.insert(schema.auditTrail).values({
      id,
      penggunaId: entry.penggunaId ?? null,
      peran: entry.peran ?? null,
      kopdesId: entry.kopdesId ?? null,
      aksi: entry.aksi,
      objekTipe: entry.objekTipe,
      objekId: entry.objekId ?? null,
      nilaiSebelum: entry.nilaiSebelum !== undefined ? redactSensitive(entry.nilaiSebelum) : null,
      nilaiSesudah: entry.nilaiSesudah !== undefined ? redactSensitive(entry.nilaiSesudah) : null,
      requestId: entry.requestId ?? null,
      ipAddress: entry.ipAddress ?? null,
      userAgent: entry.userAgent ?? null,
    });
    return id;
  } catch (err) {
    logger.error(
      {
        err,
        aksi: entry.aksi,
        objekTipe: entry.objekTipe,
        requestId: entry.requestId,
      },
      "Gagal menulis audit_trail — membatalkan transaksi (fail-closed)",
    );
    throw new AppError(
      500,
      "AUDIT_WRITE_FAILED",
      "Gagal mencatat jejak audit. Aksi dibatalkan demi integritas data.",
      { cause: err },
    );
  }
}

/**
 * Helper untuk mencatat event keamanan/penolakan (mis. LOGIN_FAILED, ACCESS_DENIED)
 * di luar transaksi bisnis yang sudah dibatalkan.
 */
export async function writeStandaloneAudit(entry: AuditEntryInput): Promise<void> {
  const db = getInternalRwDb();
  await writeAuditTrail(db, entry);
}
