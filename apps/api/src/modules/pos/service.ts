import { getInternalRwDb, schema } from "@kopdes/db/internal";
import { DEFAULT_THRESHOLDS } from "@kopdes/shared/constants";
import type { ErrorCode, StatusSinkron, ZonaWaktu } from "@kopdes/shared/enums";
import { formatDateCompactKopdes, formatRupiah, generateUuidV7 } from "@kopdes/shared/format";
import { cekMarginTipis, hitungPpn } from "@kopdes/shared/rules";
import { and, count, eq, gte, inArray, or, sql } from "drizzle-orm";
import { AppError, isPgUniqueViolation } from "../../lib/errors.ts";
import type { RequestMeta } from "../../lib/http.ts";
import { logger } from "../../lib/logger.ts";
import type { AuthUserContext } from "../../middleware/auth.ts";
import { evaluatePengeluaranAnomalies } from "../anomali/detector.ts";
import { writeAuditTrail } from "../audit/service.ts";
import { formatNumeric3, round3 } from "../barang/helpers.ts";
import { performStokOpnameTx } from "../barang/stok.ts";
import {
  type SyncBatchItemInput,
  opnamePayloadSchema,
  pembelianPayloadSchema,
  penjualanPayloadSchema,
  sesiBukaPayloadSchema,
  sesiTutupPayloadSchema,
  voidPayloadSchema,
} from "./schemas.ts";

type InternalDb = ReturnType<typeof getInternalRwDb>;
type InternalTx = Parameters<Parameters<InternalDb["transaction"]>[0]>[0];
export type KopdesRow = typeof schema.kopdes.$inferSelect;
export type PerangkatRow = typeof schema.perangkatPos.$inferSelect;

export type SyncOutcome = "CREATED" | "DUPLICATE_OK" | "REJECTED";

export interface SyncItemResult {
  idempotency_key: string;
  entity_id: string;
  status: Extract<StatusSinkron, "TERSINKRON" | "GAGAL_SINKRON">;
  outcome: SyncOutcome;
  warnings: string[];
  error: {
    code: ErrorCode;
    message: string;
    details?: unknown;
  } | null;
}

class SyncItemRejection extends Error {
  readonly code: ErrorCode;
  readonly details?: unknown;

  constructor(code: ErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = "SyncItemRejection";
    this.code = code;
    this.details = details;
  }
}

export function toIsoDateKopdes(date: Date, zonaWaktu: ZonaWaktu): string {
  const compact = formatDateCompactKopdes(date, zonaWaktu);
  return `${compact.slice(0, 4)}-${compact.slice(4, 6)}-${compact.slice(6, 8)}`;
}

export function formatSesiKasirDto(
  row: typeof schema.sesiKasir.$inferSelect,
  extra?: { kasirNama?: string; kodePerangkat?: string; perangkatNama?: string },
) {
  return {
    id: row.id,
    kopdes_id: row.kopdesId,
    kasir_id: row.kasirId,
    ...(extra?.kasirNama !== undefined ? { kasir_nama: extra.kasirNama } : {}),
    perangkat_id: row.perangkatId,
    ...(extra?.kodePerangkat !== undefined ? { kode_perangkat: extra.kodePerangkat } : {}),
    ...(extra?.perangkatNama !== undefined ? { perangkat_nama: extra.perangkatNama } : {}),
    waktu_buka: row.waktuBuka.toISOString(),
    waktu_tutup: row.waktuTutup ? row.waktuTutup.toISOString() : null,
    modal_awal: row.modalAwal,
    total_tunai_penjualan: row.totalTunaiPenjualan,
    total_qris_penjualan: row.totalQrisPenjualan,
    total_pembelian_laci: row.totalPembelianLaci,
    kas_ekspektasi: row.kasEkspektasi,
    kas_aktual: row.kasAktual,
    selisih_kas: row.selisihKas,
    catatan: row.catatan,
    status: row.status,
    synced_at: row.syncedAt.toISOString(),
  };
}

/**
 * Validasi dan ambil perangkat POS aktif milik Kopdes.
 */
export async function resolveActivePerangkatPos(
  db: InternalDb,
  kopdesId: string,
  params: { perangkatId?: string; kodePerangkat?: string },
): Promise<PerangkatRow> {
  const normalizedCode = params.kodePerangkat?.trim().toUpperCase();

  if (!params.perangkatId && !normalizedCode) {
    throw new AppError(
      422,
      "VALIDATION_ERROR",
      "Identitas perangkat POS (perangkat_id atau kode_perangkat) wajib disertakan.",
      { details: [{ field: "kode_perangkat", issue: "Wajib diisi" }] },
    );
  }

  let row: PerangkatRow | undefined;
  if (params.perangkatId) {
    const [found] = await db
      .select()
      .from(schema.perangkatPos)
      .where(
        and(
          eq(schema.perangkatPos.id, params.perangkatId),
          eq(schema.perangkatPos.kopdesId, kopdesId),
        ),
      )
      .limit(1);
    row = found;
  } else if (normalizedCode) {
    const [found] = await db
      .select()
      .from(schema.perangkatPos)
      .where(
        and(
          eq(schema.perangkatPos.kopdesId, kopdesId),
          eq(schema.perangkatPos.kodePerangkat, normalizedCode),
        ),
      )
      .limit(1);
    row = found;
  }

  if (!row) {
    throw new AppError(
      404,
      "NOT_FOUND",
      "Perangkat POS tidak terdaftar pada Kopdes penugasan Anda.",
    );
  }

  if (normalizedCode && row.kodePerangkat !== normalizedCode) {
    throw new AppError(
      422,
      "VALIDATION_ERROR",
      `kode_perangkat '${normalizedCode}' tidak cocok dengan perangkat_id yang dikirim.`,
    );
  }

  if (row.status !== "AKTIF") {
    throw new AppError(
      403,
      "FORBIDDEN_SCOPE",
      `Perangkat POS '${row.kodePerangkat}' sedang nonaktif. Hubungi Pengurus Koperasi.`,
    );
  }

  return row;
}

/**
 * Kunci baris `stok` secara deterministik (terurut barangId ASC) untuk mencegah deadlock
 * saat 2 tablet melakukan batch sync paralel.
 */
async function ensureAndLockStokRows(
  tx: InternalTx,
  kopdesId: string,
  barangIds: readonly string[],
  now: Date,
): Promise<Map<string, number>> {
  const uniqueSorted = [...new Set(barangIds)].sort();
  if (uniqueSorted.length === 0) return new Map();

  let rows = await tx
    .select()
    .from(schema.stok)
    .where(inArray(schema.stok.barangId, uniqueSorted))
    .orderBy(schema.stok.barangId)
    .for("update");

  const existingIds = new Set(rows.map((r) => r.barangId));
  const missing = uniqueSorted.filter((id) => !existingIds.has(id));
  if (missing.length > 0) {
    await tx
      .insert(schema.stok)
      .values(
        missing.map((barangId) => ({
          barangId,
          kopdesId,
          saldo: "0.000",
          updatedAt: now,
        })),
      )
      .onConflictDoNothing();

    rows = await tx
      .select()
      .from(schema.stok)
      .where(inArray(schema.stok.barangId, uniqueSorted))
      .orderBy(schema.stok.barangId)
      .for("update");
  }

  const map = new Map<string, number>();
  for (const r of rows) {
    map.set(r.barangId, round3(Number(r.saldo)));
  }
  return map;
}

/**
 * Resolusi ambang `margin_tipis` hierarkis: KAB_KOTA -> PROVINSI -> NASIONAL (BR-20, TBD-09).
 */
async function resolveMarginThresholds(
  tx: InternalTx,
  kopdesRow: Pick<KopdesRow, "kabKotaKode" | "provinsiKode">,
  kategoriList: readonly string[],
): Promise<Map<string, { persen: number; nominal: number }>> {
  const regions = [kopdesRow.kabKotaKode, kopdesRow.provinsiKode, "00"];
  const categories = [...new Set(["*", ...kategoriList])];

  const rows = await tx
    .select({
      scopeLevel: schema.konfigurasiAmbang.scopeLevel,
      wilayahKode: schema.konfigurasiAmbang.wilayahKode,
      kategoriKomoditas: schema.konfigurasiAmbang.kategoriKomoditas,
      marginTipisPersen: schema.konfigurasiAmbang.marginTipisPersen,
      marginTipisNominal: schema.konfigurasiAmbang.marginTipisNominal,
    })
    .from(schema.konfigurasiAmbang)
    .where(
      and(
        inArray(schema.konfigurasiAmbang.wilayahKode, regions),
        inArray(schema.konfigurasiAmbang.kategoriKomoditas, categories),
      ),
    );

  const scopePriority = [
    { level: "KAB_KOTA", kode: kopdesRow.kabKotaKode },
    { level: "PROVINSI", kode: kopdesRow.provinsiKode },
    { level: "NASIONAL", kode: "00" },
  ] as const;

  const result = new Map<string, { persen: number; nominal: number }>();
  for (const kat of new Set(kategoriList)) {
    let matched: (typeof rows)[number] | undefined;
    for (const sp of scopePriority) {
      matched =
        rows.find(
          (r) =>
            r.scopeLevel === sp.level && r.wilayahKode === sp.kode && r.kategoriKomoditas === kat,
        ) ??
        rows.find(
          (r) =>
            r.scopeLevel === sp.level && r.wilayahKode === sp.kode && r.kategoriKomoditas === "*",
        );
      if (matched) break;
    }

    result.set(kat, {
      persen: matched ? Number(matched.marginTipisPersen) : DEFAULT_THRESHOLDS.marginTipisPersen,
      nominal: matched ? matched.marginTipisNominal : DEFAULT_THRESHOLDS.marginTipisNominal,
    });
  }

  return result;
}

/**
 * Helper atomik VOID penjualan (`POST /pos/penjualan/:id/void` & `sync/batch` `VOID`).
 * BR-01 & BR-18: tidak pernah menghapus penjualan; membuat `pemasukan` koreksi negatif,
 * mengembalikan stok (delta +), mengurangi kas shift jika `TUNAI`, dan mencatat `audit_trail`.
 */
export async function performVoidPenjualanTx(
  tx: InternalTx,
  params: {
    transaksiId: string;
    kopdesRow: Pick<KopdesRow, "id" | "zonaWaktu">;
    alasan: string;
    user: { id: string; role: string };
    meta: RequestMeta;
    waktuVoid: Date;
    serverNow?: Date;
    idempotentIfAlreadyVoid: boolean;
    extraAudit?: Record<string, unknown>;
  },
): Promise<{
  alreadyVoid: boolean;
  transaksi: typeof schema.transaksiPenjualan.$inferSelect;
  koreksiPemasukanId: string | null;
  restoredItems: number;
}> {
  const [trx] = await tx
    .select()
    .from(schema.transaksiPenjualan)
    .where(eq(schema.transaksiPenjualan.id, params.transaksiId))
    .for("update");

  if (!trx || trx.kopdesId !== params.kopdesRow.id) {
    throw new AppError(404, "NOT_FOUND", "Transaksi penjualan tidak ditemukan.");
  }

  if (trx.status === "VOID") {
    if (params.idempotentIfAlreadyVoid) {
      return {
        alreadyVoid: true,
        transaksi: trx,
        koreksiPemasukanId: null,
        restoredItems: 0,
      };
    }
    throw new AppError(
      409,
      "INVALID_STATE_TRANSITION",
      `Transaksi ${trx.nomorTransaksi} sudah dibatalkan (VOID) sebelumnya.`,
    );
  }

  const [updatedTrx] = await tx
    .update(schema.transaksiPenjualan)
    .set({
      status: "VOID",
      voidAlasan: params.alasan,
      voidOleh: params.user.id,
      voidWaktu: params.waktuVoid,
    })
    .where(eq(schema.transaksiPenjualan.id, trx.id))
    .returning();

  if (!updatedTrx) {
    throw new AppError(500, "INTERNAL_ERROR", "Gagal memperbarui status void transaksi.");
  }

  // Kembalikan stok secara delta atomik
  const details = await tx
    .select()
    .from(schema.detailPenjualan)
    .where(eq(schema.detailPenjualan.transaksiId, trx.id));

  await ensureAndLockStokRows(
    tx,
    trx.kopdesId,
    details.map((d) => d.barangId),
    params.waktuVoid,
  );

  for (const d of details) {
    const qty = round3(Number(d.jumlah));
    const deltaStr = formatNumeric3(qty);
    const [updatedStok] = await tx
      .update(schema.stok)
      .set({
        saldo: sql`${schema.stok.saldo} + ${deltaStr}::numeric`,
        updatedAt: params.serverNow ?? params.waktuVoid,
      })
      .where(eq(schema.stok.barangId, d.barangId))
      .returning();

    const saldoSesudah = round3(Number(updatedStok?.saldo ?? 0));
    await tx.insert(schema.mutasiStok).values({
      id: generateUuidV7(params.waktuVoid.getTime()),
      kopdesId: trx.kopdesId,
      barangId: d.barangId,
      jenis: "VOID_PENJUALAN",
      jumlahDelta: deltaStr,
      saldoSesudah: formatNumeric3(saldoSesudah),
      referensiTipe: "PENJUALAN",
      referensiId: trx.id,
      alasan: params.alasan,
      dibuatOleh: params.user.id,
      waktu: params.waktuVoid,
    });
  }

  // Buat entri pemasukan koreksi negatif (BR-01, BR-18)
  let koreksiPemasukanId: string | null = null;
  if (trx.total > 0) {
    const [origPemasukan] = await tx
      .select({ id: schema.pemasukan.id })
      .from(schema.pemasukan)
      .where(
        and(
          eq(schema.pemasukan.transaksiPenjualanId, trx.id),
          eq(schema.pemasukan.entriKoreksi, false),
        ),
      )
      .limit(1);

    const tanggalVoid = toIsoDateKopdes(params.waktuVoid, params.kopdesRow.zonaWaktu);
    koreksiPemasukanId = generateUuidV7(params.waktuVoid.getTime());
    await tx.insert(schema.pemasukan).values({
      id: koreksiPemasukanId,
      kopdesId: trx.kopdesId,
      sumber: "PENJUALAN_POS",
      nominal: -trx.total,
      tanggal: tanggalVoid,
      keterangan: `Koreksi VOID penjualan ${trx.nomorTransaksi}: ${params.alasan}`,
      transaksiPenjualanId: trx.id,
      entriKoreksi: true,
      referensiKoreksiId: origPemasukan?.id ?? null,
      alasanKoreksi: params.alasan,
      dibuatOleh: params.user.id,
    });
  }

  // Perbarui agregat sesi_kasir bila terhubung
  if (trx.sesiKasirId && trx.total > 0) {
    if (trx.metodeBayar === "TUNAI") {
      await tx
        .update(schema.sesiKasir)
        .set({
          totalTunaiPenjualan: sql`${schema.sesiKasir.totalTunaiPenjualan} - ${trx.total}`,
          kasEkspektasi: sql`${schema.sesiKasir.kasEkspektasi} - ${trx.total}`,
          selisihKas: sql`CASE WHEN ${schema.sesiKasir.kasAktual} IS NOT NULL THEN ${schema.sesiKasir.kasAktual} - (${schema.sesiKasir.kasEkspektasi} - ${trx.total}) ELSE ${schema.sesiKasir.selisihKas} END`,
        })
        .where(eq(schema.sesiKasir.id, trx.sesiKasirId));
    } else {
      await tx
        .update(schema.sesiKasir)
        .set({
          totalQrisPenjualan: sql`${schema.sesiKasir.totalQrisPenjualan} - ${trx.total}`,
        })
        .where(eq(schema.sesiKasir.id, trx.sesiKasirId));
    }
  }

  await writeAuditTrail(tx, {
    penggunaId: params.user.id,
    peran: params.user.role,
    kopdesId: trx.kopdesId,
    aksi: "VOID",
    objekTipe: "TRANSAKSI_PENJUALAN",
    objekId: trx.id,
    nilaiSebelum: {
      nomor_transaksi: trx.nomorTransaksi,
      status: trx.status,
      total: trx.total,
      metode_bayar: trx.metodeBayar,
    },
    nilaiSesudah: {
      nomor_transaksi: trx.nomorTransaksi,
      status: "VOID",
      void_alasan: params.alasan,
      void_oleh: params.user.id,
      void_waktu: params.waktuVoid.toISOString(),
      koreksi_pemasukan_id: koreksiPemasukanId,
      restored_items: details.length,
      ...(params.extraAudit ?? {}),
    },
    requestId: params.meta.requestId,
    ipAddress: params.meta.ipAddress,
    userAgent: params.meta.userAgent,
  });

  return {
    alreadyVoid: false,
    transaksi: updatedTrx,
    koreksiPemasukanId,
    restoredItems: details.length,
  };
}

function parsePayloadOrReject<T>(
  parsed:
    | { success: true; data: T }
    | { success: false; error: { issues: { path: (string | number)[]; message: string }[] } },
): T {
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => ({
      field: i.path.join(".") || "payload",
      issue: i.message,
    }));
    const firstIssue = parsed.error.issues[0]?.message ?? "Payload item sinkronisasi tidak valid.";
    throw new SyncItemRejection("VALIDATION_ERROR", firstIssue, details);
  }
  return parsed.data;
}

async function processSesiBuka(
  tx: InternalTx,
  ctx: {
    user: AuthUserContext;
    kopdesRow: KopdesRow;
    perangkatRow: PerangkatRow;
    item: SyncBatchItemInput;
    meta: RequestMeta;
    now: Date;
  },
): Promise<{ outcome: "CREATED" | "DUPLICATE_OK"; warnings: string[] }> {
  const payload = parsePayloadOrReject(sesiBukaPayloadSchema.safeParse(ctx.item.payload));

  const [existing] = await tx
    .select()
    .from(schema.sesiKasir)
    .where(eq(schema.sesiKasir.id, ctx.item.entity_id))
    .limit(1);

  if (existing) {
    if (existing.kopdesId !== ctx.kopdesRow.id) {
      throw new SyncItemRejection("FORBIDDEN_SCOPE", "ID sesi kasir milik Kopdes lain.");
    }
    return { outcome: "DUPLICATE_OK", warnings: [] };
  }

  const waktuBuka = new Date(payload.waktu_buka ?? ctx.item.client_timestamp);
  await tx.insert(schema.sesiKasir).values({
    id: ctx.item.entity_id,
    kopdesId: ctx.kopdesRow.id,
    kasirId: ctx.user.id,
    perangkatId: ctx.perangkatRow.id,
    waktuBuka,
    modalAwal: payload.modal_awal,
    totalTunaiPenjualan: 0,
    totalQrisPenjualan: 0,
    totalPembelianLaci: 0,
    kasEkspektasi: payload.modal_awal,
    catatan: payload.catatan ?? null,
    status: "TERBUKA",
    syncedAt: ctx.now,
  });

  await writeAuditTrail(tx, {
    penggunaId: ctx.user.id,
    peran: ctx.user.role,
    kopdesId: ctx.kopdesRow.id,
    aksi: "CREATE",
    objekTipe: "SESI_KASIR",
    objekId: ctx.item.entity_id,
    nilaiSesudah: {
      perangkat_id: ctx.perangkatRow.id,
      kode_perangkat: ctx.perangkatRow.kodePerangkat,
      modal_awal: payload.modal_awal,
      waktu_buka: waktuBuka.toISOString(),
      idempotency_key: ctx.item.idempotency_key,
    },
    requestId: ctx.meta.requestId,
    ipAddress: ctx.meta.ipAddress,
    userAgent: ctx.meta.userAgent,
  });

  return { outcome: "CREATED", warnings: [] };
}

async function processSesiTutup(
  tx: InternalTx,
  ctx: {
    user: AuthUserContext;
    kopdesRow: KopdesRow;
    perangkatRow: PerangkatRow;
    item: SyncBatchItemInput;
    meta: RequestMeta;
    now: Date;
  },
): Promise<{ outcome: "CREATED" | "DUPLICATE_OK"; warnings: string[] }> {
  const payload = parsePayloadOrReject(sesiTutupPayloadSchema.safeParse(ctx.item.payload));
  const sesiId = payload.sesi_kasir_id ?? ctx.item.entity_id;

  const [sesi] = await tx
    .select()
    .from(schema.sesiKasir)
    .where(eq(schema.sesiKasir.id, sesiId))
    .for("update");

  if (!sesi || sesi.kopdesId !== ctx.kopdesRow.id) {
    throw new SyncItemRejection("NOT_FOUND", "Sesi kasir yang akan ditutup tidak ditemukan.");
  }

  if (sesi.status === "DITUTUP") {
    return { outcome: "DUPLICATE_OK", warnings: [] };
  }

  const waktuTutup = new Date(payload.waktu_tutup ?? ctx.item.client_timestamp);
  const selisihKas = payload.kas_aktual - sesi.kasEkspektasi;

  await tx
    .update(schema.sesiKasir)
    .set({
      waktuTutup,
      kasAktual: payload.kas_aktual,
      selisihKas,
      catatan: payload.catatan !== undefined ? payload.catatan : sesi.catatan,
      status: "DITUTUP",
      syncedAt: ctx.now,
    })
    .where(eq(schema.sesiKasir.id, sesi.id));

  await writeAuditTrail(tx, {
    penggunaId: ctx.user.id,
    peran: ctx.user.role,
    kopdesId: ctx.kopdesRow.id,
    aksi: "UPDATE",
    objekTipe: "SESI_KASIR",
    objekId: sesi.id,
    nilaiSebelum: {
      status: sesi.status,
      kas_ekspektasi: sesi.kasEkspektasi,
    },
    nilaiSesudah: {
      status: "DITUTUP",
      waktu_tutup: waktuTutup.toISOString(),
      modal_awal: sesi.modalAwal,
      total_tunai_penjualan: sesi.totalTunaiPenjualan,
      total_qris_penjualan: sesi.totalQrisPenjualan,
      total_pembelian_laci: sesi.totalPembelianLaci,
      kas_ekspektasi: sesi.kasEkspektasi,
      kas_aktual: payload.kas_aktual,
      selisih_kas: selisihKas,
      catatan: payload.catatan ?? sesi.catatan,
      idempotency_key: ctx.item.idempotency_key,
    },
    requestId: ctx.meta.requestId,
    ipAddress: ctx.meta.ipAddress,
    userAgent: ctx.meta.userAgent,
  });

  return { outcome: "CREATED", warnings: [] };
}

async function processPenjualan(
  tx: InternalTx,
  ctx: {
    user: AuthUserContext;
    kopdesRow: KopdesRow;
    perangkatRow: PerangkatRow;
    item: SyncBatchItemInput;
    meta: RequestMeta;
    now: Date;
  },
): Promise<{ outcome: "CREATED" | "DUPLICATE_OK"; warnings: string[] }> {
  const payload = parsePayloadOrReject(penjualanPayloadSchema.safeParse(ctx.item.payload));
  const trxId = ctx.item.entity_id;

  // Cek idempotensi berdasarkan UUIDv7 ATAU nomor_transaksi (BR-16)
  const [existing] = await tx
    .select({ id: schema.transaksiPenjualan.id, kopdesId: schema.transaksiPenjualan.kopdesId })
    .from(schema.transaksiPenjualan)
    .where(
      or(
        eq(schema.transaksiPenjualan.id, trxId),
        eq(schema.transaksiPenjualan.nomorTransaksi, payload.nomor_transaksi),
      ),
    )
    .limit(1);

  if (existing) {
    if (existing.kopdesId !== ctx.kopdesRow.id) {
      throw new SyncItemRejection(
        "DUPLICATE_RESOURCE",
        "Nomor transaksi atau ID sudah digunakan oleh Kopdes lain.",
      );
    }
    return { outcome: "DUPLICATE_OK", warnings: [] };
  }

  // Validasi sesi_kasir jika dikirim
  const sesiKasirId = payload.sesi_kasir_id ?? null;
  if (sesiKasirId) {
    const [sesi] = await tx
      .select({ id: schema.sesiKasir.id, kopdesId: schema.sesiKasir.kopdesId })
      .from(schema.sesiKasir)
      .where(eq(schema.sesiKasir.id, sesiKasirId))
      .limit(1);
    if (!sesi || sesi.kopdesId !== ctx.kopdesRow.id) {
      throw new SyncItemRejection(
        "VALIDATION_ERROR",
        "Sesi kasir tidak ditemukan pada Kopdes ini. Pastikan SESI_BUKA disinkronkan lebih dahulu.",
      );
    }
  }

  // Ambil master barang terkait milik Kopdes ini
  const uniqueBarangIds = [...new Set(payload.items.map((i) => i.barang_id))];
  const barangRows = await tx
    .select()
    .from(schema.barang)
    .where(
      and(eq(schema.barang.kopdesId, ctx.kopdesRow.id), inArray(schema.barang.id, uniqueBarangIds)),
    );

  const barangMap = new Map(barangRows.map((b) => [b.id, b]));
  for (let idx = 0; idx < payload.items.length; idx++) {
    const line = payload.items[idx];
    if (!line) continue;
    if (!barangMap.has(line.barang_id)) {
      throw new SyncItemRejection(
        "NOT_FOUND",
        `Barang pada baris ke-${idx + 1} tidak ditemukan di master Kopdes.`,
        [{ field: `items[${idx}].barang_id`, issue: "Barang tidak ditemukan" }],
      );
    }
  }

  // Validasi promo_id jika dikirim
  const promoIds = [
    ...new Set(payload.items.map((i) => i.promo_id).filter((id): id is string => Boolean(id))),
  ];
  const validPromoMap = new Map<string, typeof schema.promoBarang.$inferSelect>();
  if (promoIds.length > 0) {
    const promoRows = await tx
      .select()
      .from(schema.promoBarang)
      .where(
        and(
          eq(schema.promoBarang.kopdesId, ctx.kopdesRow.id),
          inArray(schema.promoBarang.id, promoIds),
        ),
      );
    for (const p of promoRows) {
      validPromoMap.set(p.id, p);
    }
  }

  // Validasi aturan HET (BR-03, BR-05, BR-17) & hitung ulang nominal di server
  const computedLines: Array<{
    id: string;
    barang: typeof schema.barang.$inferSelect;
    jumlah: number;
    hargaStandar: number;
    promoId: string | null;
    promoLabelSnapshot: string | null;
    diskonSatuan: number;
    hargaJualSnapshot: number;
    tarifPpnPersen: number;
    nominalPpn: number;
    subtotal: number;
    lineNormal: number;
    lineDiskon: number;
    isOverride: boolean;
    alasanOverride: string | null;
    kodeSkuSnapshot: string;
    namaBarangSnapshot: string;
    satuanSnapshot: string;
  }> = [];

  let subtotalNormal = 0;
  let totalDiskon = 0;
  let totalPpn = 0;
  let totalAfterDiscount = 0;
  let hasOverride = false;

  for (let idx = 0; idx < payload.items.length; idx++) {
    const line = payload.items[idx];
    if (!line) continue;
    const barang = barangMap.get(line.barang_id);
    if (!barang) continue;

    // BR-03 & BR-05: Barang teregulasi (HET) TERKUNCI dari override maupun promo!
    if (barang.teregulasi) {
      if (line.is_override) {
        throw new SyncItemRejection(
          "HET_OVERRIDE_FORBIDDEN",
          `Harga barang teregulasi (HET) ${barang.kodeSku} terkunci dan tidak dapat diubah oleh kasir.`,
          [
            {
              field: `items[${idx}].is_override`,
              issue: `Barang ${barang.kodeSku} berstatus teregulasi`,
            },
          ],
        );
      }
      if (line.promo_id || line.diskon_satuan > 0) {
        throw new SyncItemRejection(
          "HET_PROMO_FORBIDDEN",
          `Barang teregulasi (HET) ${barang.kodeSku} tidak boleh diberikan promo atau diskon.`,
          [
            {
              field: `items[${idx}].promo_id`,
              issue: `Barang ${barang.kodeSku} berstatus teregulasi`,
            },
          ],
        );
      }
      if (line.harga_jual_snapshot !== line.harga_standar) {
        throw new SyncItemRejection(
          "HET_OVERRIDE_FORBIDDEN",
          `Harga jual barang teregulasi (HET) ${barang.kodeSku} tidak boleh berbeda dari harga standar.`,
          [
            {
              field: `items[${idx}].harga_jual_snapshot`,
              issue: `Harus sama dengan harga_standar (${line.harga_standar})`,
            },
          ],
        );
      }
    }

    const trimmedOverrideReason = line.alasan_override?.trim() ?? null;
    if (line.is_override) {
      if (!trimmedOverrideReason || trimmedOverrideReason.length < 5) {
        throw new SyncItemRejection(
          "VALIDATION_ERROR",
          `Alasan override harga untuk ${barang.kodeSku} wajib diisi minimal 5 karakter.`,
          [{ field: `items[${idx}].alasan_override`, issue: "Minimal 5 karakter" }],
        );
      }
      hasOverride = true;
    }

    let resolvedPromoId: string | null = null;
    let resolvedPromoLabel: string | null = line.promo_label_snapshot?.trim() || null;
    if (line.promo_id && !line.is_override) {
      const promo = validPromoMap.get(line.promo_id);
      if (!promo || promo.barangId !== barang.id) {
        throw new SyncItemRejection(
          "VALIDATION_ERROR",
          `Referensi promo pada barang ${barang.kodeSku} tidak valid.`,
          [{ field: `items[${idx}].promo_id`, issue: "Promo tidak ditemukan untuk barang ini" }],
        );
      }
      resolvedPromoId = promo.id;
      resolvedPromoLabel = resolvedPromoLabel ?? promo.namaLabel;
    }

    const qty = round3(line.jumlah);
    const hargaStandar = line.harga_standar;
    const hargaFinal = line.is_override
      ? line.harga_jual_snapshot
      : Math.max(0, hargaStandar - line.diskon_satuan);
    const diskonSatuan = line.is_override
      ? Math.max(0, hargaStandar - hargaFinal)
      : Math.min(hargaStandar, line.diskon_satuan);

    const lineNormal = Math.round(hargaStandar * qty);
    const lineAfterDisc = Math.round(hargaFinal * qty);
    const lineDiskon = Math.max(0, lineNormal - lineAfterDisc);
    const tarifPpn = line.tarif_ppn_persen;
    const nominalPpn = hitungPpn(lineAfterDisc, tarifPpn);

    subtotalNormal += lineNormal;
    totalDiskon += lineDiskon;
    totalAfterDiscount += lineAfterDisc;
    totalPpn += nominalPpn;

    computedLines.push({
      id: line.id ?? generateUuidV7(ctx.now.getTime()),
      barang,
      jumlah: qty,
      hargaStandar,
      promoId: resolvedPromoId,
      promoLabelSnapshot: line.is_override ? null : resolvedPromoLabel,
      diskonSatuan,
      hargaJualSnapshot: hargaFinal,
      tarifPpnPersen: tarifPpn,
      nominalPpn,
      subtotal: lineAfterDisc,
      lineNormal,
      lineDiskon,
      isOverride: line.is_override,
      alasanOverride: line.is_override ? trimmedOverrideReason : null,
      kodeSkuSnapshot: line.kode_sku_snapshot?.trim() || barang.kodeSku,
      namaBarangSnapshot: line.nama_barang_snapshot?.trim() || barang.nama,
      satuanSnapshot: line.satuan_snapshot?.trim() || barang.satuan,
    });
  }

  const total = totalAfterDiscount + totalPpn;
  const uangDiterima = payload.metode_bayar === "QRIS_STATIS" ? total : payload.uang_diterima;
  if (uangDiterima < total) {
    throw new SyncItemRejection(
      "VALIDATION_ERROR",
      `Uang diterima (${formatRupiah(uangDiterima)}) kurang dari total belanja (${formatRupiah(total)}).`,
      [{ field: "uang_diterima", issue: `Minimal ${total}` }],
    );
  }
  const kembalian = payload.metode_bayar === "QRIS_STATIS" ? 0 : uangDiterima - total;
  const waktuTransaksi = new Date(payload.waktu_transaksi ?? ctx.item.client_timestamp);
  const tanggalBuku = toIsoDateKopdes(waktuTransaksi, ctx.kopdesRow.zonaWaktu);

  await tx.insert(schema.transaksiPenjualan).values({
    id: trxId,
    nomorTransaksi: payload.nomor_transaksi,
    kopdesId: ctx.kopdesRow.id,
    kasirId: ctx.user.id,
    perangkatId: ctx.perangkatRow.id,
    sesiKasirId,
    waktuTransaksi,
    subtotalNormal,
    totalDiskon,
    totalPpn,
    total,
    metodeBayar: payload.metode_bayar,
    uangDiterima,
    kembalian,
    referensiPembayaran: payload.referensi_pembayaran?.trim() || null,
    hasOverride,
    status: "NORMAL",
    createdOffline: payload.created_offline,
    syncedAt: ctx.now,
  });

  await tx.insert(schema.detailPenjualan).values(
    computedLines.map((l) => ({
      id: l.id,
      transaksiId: trxId,
      barangId: l.barang.id,
      kodeSkuSnapshot: l.kodeSkuSnapshot,
      namaBarangSnapshot: l.namaBarangSnapshot,
      satuanSnapshot: l.satuanSnapshot,
      teregulasiSnapshot: l.barang.teregulasi,
      jumlah: formatNumeric3(l.jumlah),
      hargaStandar: l.hargaStandar,
      promoId: l.promoId,
      promoLabelSnapshot: l.promoLabelSnapshot,
      diskonSatuan: l.diskonSatuan,
      hargaJualSnapshot: l.hargaJualSnapshot,
      tarifPpnPersen: l.tarifPpnPersen.toFixed(2),
      nominalPpn: l.nominalPpn,
      subtotal: l.subtotal,
      isOverride: l.isOverride,
      alasanOverride: l.alasanOverride,
    })),
  );

  // Kunci & kurangi stok secara DELTA ATOMIK (saldo = saldo - jumlah)
  await ensureAndLockStokRows(tx, ctx.kopdesRow.id, uniqueBarangIds, ctx.now);

  const warnings: string[] = [];
  const negativeAnomaliBarangIds = new Set<string>();

  for (const l of computedLines) {
    const deltaStr = formatNumeric3(-l.jumlah);
    const [updatedStok] = await tx
      .update(schema.stok)
      .set({
        saldo: sql`${schema.stok.saldo} + ${deltaStr}::numeric`,
        updatedAt: ctx.now,
      })
      .where(eq(schema.stok.barangId, l.barang.id))
      .returning();

    const saldoSesudah = round3(Number(updatedStok?.saldo ?? 0));
    await tx.insert(schema.mutasiStok).values({
      id: generateUuidV7(ctx.now.getTime()),
      kopdesId: ctx.kopdesRow.id,
      barangId: l.barang.id,
      jenis: "PENJUALAN",
      jumlahDelta: deltaStr,
      saldoSesudah: formatNumeric3(saldoSesudah),
      referensiTipe: "PENJUALAN",
      referensiId: trxId,
      alasan:
        saldoSesudah < 0 && payload.negative_stock_reason
          ? payload.negative_stock_reason
          : `Penjualan ${payload.nomor_transaksi}`,
      dibuatOleh: ctx.user.id,
      waktu: waktuTransaksi,
    });

    // BR-07 & ARCHITECTURE §6: tetap terima transaksi agar fakta penjualan tidak hilang,
    // namun catat anomali STOK_NEGATIF (SEDANG) secara idempoten.
    if (saldoSesudah < 0 && !negativeAnomaliBarangIds.has(l.barang.id)) {
      negativeAnomaliBarangIds.add(l.barang.id);
      warnings.push(
        `Stok ${l.barang.kodeSku} (${l.barang.nama}) menjadi negatif (${saldoSesudah} ${l.barang.satuan}). Anomali STOK_NEGATIF dicatat.`,
      );
      await tx
        .insert(schema.anomali)
        .values({
          id: generateUuidV7(ctx.now.getTime()),
          dedupKey: `STOK_NEGATIF:${trxId}:${l.barang.id}`,
          kopdesId: ctx.kopdesRow.id,
          jenis: "STOK_NEGATIF",
          keparahan: "SEDANG",
          referensiTipe: "PENJUALAN",
          referensiId: trxId,
          judul: `Stok negatif ${l.barang.kodeSku} (${saldoSesudah} ${l.barang.satuan}) pada ${payload.nomor_transaksi}`,
          nilaiTerukur: saldoSesudah.toFixed(2),
          nilaiPembanding: "0.00",
          keandalanRendah: false,
          metadata: {
            barang_id: l.barang.id,
            kode_sku: l.barang.kodeSku,
            nama_barang: l.barang.nama,
            nomor_transaksi: payload.nomor_transaksi,
            saldo_sesudah: saldoSesudah,
            jumlah_terjual: l.jumlah,
            allow_negative_stock: payload.allow_negative_stock,
            negative_stock_reason: payload.negative_stock_reason ?? null,
            created_offline: payload.created_offline,
            kode_perangkat: ctx.perangkatRow.kodePerangkat,
          },
          status: "BARU",
          waktuDeteksi: ctx.now,
          updatedAt: ctx.now,
        })
        .onConflictDoNothing();
    }
  }

  // Auto-buat pemasukan PENJUALAN_POS (idempoten via partial unique index)
  let pemasukanId: string | null = null;
  if (total > 0) {
    pemasukanId = generateUuidV7(ctx.now.getTime());
    await tx
      .insert(schema.pemasukan)
      .values({
        id: pemasukanId,
        kopdesId: ctx.kopdesRow.id,
        sumber: "PENJUALAN_POS",
        nominal: total,
        tanggal: tanggalBuku,
        keterangan: `Penjualan POS ${payload.nomor_transaksi} (${payload.metode_bayar === "TUNAI" ? "Tunai" : "QRIS Statis"})`,
        transaksiPenjualanId: trxId,
        entriKoreksi: false,
        dibuatOleh: ctx.user.id,
      })
      .onConflictDoNothing();
  }

  // Perbarui agregat sesi kasir aktif bila terhubung
  if (sesiKasirId && total > 0) {
    if (payload.metode_bayar === "TUNAI") {
      await tx
        .update(schema.sesiKasir)
        .set({
          totalTunaiPenjualan: sql`${schema.sesiKasir.totalTunaiPenjualan} + ${total}`,
          kasEkspektasi: sql`${schema.sesiKasir.kasEkspektasi} + ${total}`,
          selisihKas: sql`CASE WHEN ${schema.sesiKasir.kasAktual} IS NOT NULL THEN ${schema.sesiKasir.kasAktual} - (${schema.sesiKasir.kasEkspektasi} + ${total}) ELSE ${schema.sesiKasir.selisihKas} END`,
        })
        .where(eq(schema.sesiKasir.id, sesiKasirId));
    } else {
      await tx
        .update(schema.sesiKasir)
        .set({
          totalQrisPenjualan: sql`${schema.sesiKasir.totalQrisPenjualan} + ${total}`,
        })
        .where(eq(schema.sesiKasir.id, sesiKasirId));
    }
  }

  // BR-20: Deteksi OVERRIDE_HARGA_BERULANG (>=3x/hari atau >=5x/7 hari per kasir)
  if (hasOverride) {
    const sevenDaysAgo = new Date(waktuTransaksi.getTime() - 7 * 24 * 60 * 60 * 1000);
    const [dailyRow] = await tx
      .select({ total: count() })
      .from(schema.transaksiPenjualan)
      .where(
        and(
          eq(schema.transaksiPenjualan.kopdesId, ctx.kopdesRow.id),
          eq(schema.transaksiPenjualan.kasirId, ctx.user.id),
          eq(schema.transaksiPenjualan.hasOverride, true),
          eq(schema.transaksiPenjualan.status, "NORMAL"),
          sql`to_char(${schema.transaksiPenjualan.waktuTransaksi} AT TIME ZONE ${ctx.kopdesRow.zonaWaktu}, 'YYYY-MM-DD') = ${tanggalBuku}`,
        ),
      );
    const [weeklyRow] = await tx
      .select({ total: count() })
      .from(schema.transaksiPenjualan)
      .where(
        and(
          eq(schema.transaksiPenjualan.kopdesId, ctx.kopdesRow.id),
          eq(schema.transaksiPenjualan.kasirId, ctx.user.id),
          eq(schema.transaksiPenjualan.hasOverride, true),
          eq(schema.transaksiPenjualan.status, "NORMAL"),
          gte(schema.transaksiPenjualan.waktuTransaksi, sevenDaysAgo),
        ),
      );

    const dailyCount = Number(dailyRow?.total ?? 0);
    const weeklyCount = Number(weeklyRow?.total ?? 0);

    if (dailyCount >= DEFAULT_THRESHOLDS.overrideHarianMinCount) {
      await tx
        .insert(schema.anomali)
        .values({
          id: generateUuidV7(ctx.now.getTime()),
          dedupKey: `OVERRIDE_HARGA_HARIAN:${ctx.user.id}:${tanggalBuku}`,
          kopdesId: ctx.kopdesRow.id,
          jenis: "OVERRIDE_HARGA_BERULANG",
          keparahan: "SEDANG",
          referensiTipe: "PENJUALAN",
          referensiId: trxId,
          judul: `Override harga berulang (${dailyCount}× pada ${tanggalBuku})`,
          nilaiTerukur: dailyCount.toFixed(2),
          nilaiPembanding: DEFAULT_THRESHOLDS.overrideHarianMinCount.toFixed(2),
          metadata: {
            window: "1_HARI",
            tanggal: tanggalBuku,
            kasir_id: ctx.user.id,
            jumlah_transaksi_override: dailyCount,
            nomor_transaksi_terbaru: payload.nomor_transaksi,
          },
          status: "BARU",
          waktuDeteksi: ctx.now,
          updatedAt: ctx.now,
        })
        .onConflictDoNothing();
    } else if (weeklyCount >= DEFAULT_THRESHOLDS.overrideMingguanMinCount) {
      await tx
        .insert(schema.anomali)
        .values({
          id: generateUuidV7(ctx.now.getTime()),
          dedupKey: `OVERRIDE_HARGA_7H:${ctx.user.id}:${tanggalBuku}`,
          kopdesId: ctx.kopdesRow.id,
          jenis: "OVERRIDE_HARGA_BERULANG",
          keparahan: "SEDANG",
          referensiTipe: "PENJUALAN",
          referensiId: trxId,
          judul: `Override harga berulang (${weeklyCount}× dalam 7 hari terakhir)`,
          nilaiTerukur: weeklyCount.toFixed(2),
          nilaiPembanding: DEFAULT_THRESHOLDS.overrideMingguanMinCount.toFixed(2),
          metadata: {
            window: "7_HARI",
            tanggal: tanggalBuku,
            kasir_id: ctx.user.id,
            jumlah_transaksi_override: weeklyCount,
            nomor_transaksi_terbaru: payload.nomor_transaksi,
          },
          status: "BARU",
          waktuDeteksi: ctx.now,
          updatedAt: ctx.now,
        })
        .onConflictDoNothing();
    }
  }

  await writeAuditTrail(tx, {
    penggunaId: ctx.user.id,
    peran: ctx.user.role,
    kopdesId: ctx.kopdesRow.id,
    aksi: "CREATE",
    objekTipe: "TRANSAKSI_PENJUALAN",
    objekId: trxId,
    nilaiSesudah: {
      nomor_transaksi: payload.nomor_transaksi,
      kode_perangkat: ctx.perangkatRow.kodePerangkat,
      sesi_kasir_id: sesiKasirId,
      metode_bayar: payload.metode_bayar,
      subtotal_normal: subtotalNormal,
      total_diskon: totalDiskon,
      total_ppn: totalPpn,
      total,
      has_override: hasOverride,
      override_items: computedLines
        .filter((l) => l.isOverride)
        .map((l) => ({
          barang_id: l.barang.id,
          kode_sku: l.barang.kodeSku,
          harga_standar: l.hargaStandar,
          harga_baru: l.hargaJualSnapshot,
          alasan: l.alasanOverride,
        })),
      pemasukan_id: pemasukanId,
      item_count: computedLines.length,
      created_offline: payload.created_offline,
      idempotency_key: ctx.item.idempotency_key,
    },
    requestId: ctx.meta.requestId,
    ipAddress: ctx.meta.ipAddress,
    userAgent: ctx.meta.userAgent,
  });

  return { outcome: "CREATED", warnings };
}

async function processPembelian(
  tx: InternalTx,
  ctx: {
    user: AuthUserContext;
    kopdesRow: KopdesRow;
    perangkatRow: PerangkatRow;
    item: SyncBatchItemInput;
    meta: RequestMeta;
    now: Date;
  },
): Promise<{ outcome: "CREATED" | "DUPLICATE_OK"; warnings: string[] }> {
  const payload = parsePayloadOrReject(pembelianPayloadSchema.safeParse(ctx.item.payload));
  const pembelianId = ctx.item.entity_id;

  // Idempotensi berdasarkan UUIDv7 ATAU nomor_pembelian (BR-16, BR-18)
  const [existing] = await tx
    .select({ id: schema.pembelian.id, kopdesId: schema.pembelian.kopdesId })
    .from(schema.pembelian)
    .where(
      or(
        eq(schema.pembelian.id, pembelianId),
        eq(schema.pembelian.nomorPembelian, payload.nomor_pembelian),
      ),
    )
    .limit(1);

  if (existing) {
    if (existing.kopdesId !== ctx.kopdesRow.id) {
      throw new SyncItemRejection(
        "DUPLICATE_RESOURCE",
        "Nomor pembelian atau ID sudah digunakan oleh Kopdes lain.",
      );
    }
    return { outcome: "DUPLICATE_OK", warnings: [] };
  }

  // Validasi pemasok milik Kopdes ini (FR-BRG-05)
  const [pemasokRow] = await tx
    .select()
    .from(schema.pemasok)
    .where(
      and(eq(schema.pemasok.id, payload.pemasok_id), eq(schema.pemasok.kopdesId, ctx.kopdesRow.id)),
    )
    .limit(1);

  if (!pemasokRow) {
    throw new SyncItemRejection("NOT_FOUND", "Pemasok tidak ditemukan pada daftar mitra Kopdes.", [
      { field: "pemasok_id", issue: "Pemasok tidak valid" },
    ]);
  }

  const sesiKasirId = payload.sesi_kasir_id ?? null;
  if (sesiKasirId) {
    const [sesi] = await tx
      .select({ id: schema.sesiKasir.id, kopdesId: schema.sesiKasir.kopdesId })
      .from(schema.sesiKasir)
      .where(eq(schema.sesiKasir.id, sesiKasirId))
      .limit(1);
    if (!sesi || sesi.kopdesId !== ctx.kopdesRow.id) {
      throw new SyncItemRejection(
        "VALIDATION_ERROR",
        "Sesi kasir tidak ditemukan pada Kopdes ini.",
      );
    }
  }

  const uniqueBarangIds = [...new Set(payload.items.map((i) => i.barang_id))];
  const barangRows = await tx
    .select()
    .from(schema.barang)
    .where(
      and(eq(schema.barang.kopdesId, ctx.kopdesRow.id), inArray(schema.barang.id, uniqueBarangIds)),
    );

  const barangMap = new Map(barangRows.map((b) => [b.id, b]));
  for (let idx = 0; idx < payload.items.length; idx++) {
    const line = payload.items[idx];
    if (!line) continue;
    if (!barangMap.has(line.barang_id)) {
      throw new SyncItemRejection(
        "NOT_FOUND",
        `Barang pada baris ke-${idx + 1} tidak ditemukan di master Kopdes.`,
        [{ field: `items[${idx}].barang_id`, issue: "Barang tidak ditemukan" }],
      );
    }
  }

  const thresholdMap = await resolveMarginThresholds(
    tx,
    ctx.kopdesRow,
    barangRows.map((b) => b.kategori),
  );

  let total = 0;
  const computedLines: Array<{
    id: string;
    barang: typeof schema.barang.$inferSelect;
    jumlah: number;
    hargaBeliSatuan: number;
    hargaBeliSebelumnya: number;
    hargaJualSaatItu: number;
    isMarginTipis: boolean;
    sisaMargin: number;
    batasMinimalMargin: number;
    subtotal: number;
  }> = [];

  for (const line of payload.items) {
    const barang = barangMap.get(line.barang_id);
    if (!barang) continue;
    const qty = round3(line.jumlah);
    const subtotal = Math.round(qty * line.harga_beli_satuan);
    total += subtotal;

    const th = thresholdMap.get(barang.kategori);
    const marginEval = cekMarginTipis({
      hargaBeliBaru: line.harga_beli_satuan,
      hargaJualSaatIni: barang.hargaJual,
      marginTipisPersen: th?.persen,
      marginTipisNominal: th?.nominal,
    });

    computedLines.push({
      id: line.id ?? generateUuidV7(ctx.now.getTime()),
      barang,
      jumlah: qty,
      hargaBeliSatuan: line.harga_beli_satuan,
      hargaBeliSebelumnya: barang.hargaBeli,
      hargaJualSaatItu: barang.hargaJual,
      isMarginTipis: marginEval.isMarginTipis,
      sisaMargin: marginEval.sisaMargin,
      batasMinimalMargin: marginEval.batasMinimalMargin,
      subtotal,
    });
  }

  if (total <= 0) {
    throw new SyncItemRejection(
      "VALIDATION_ERROR",
      "Total nilai pembelian barang masuk harus lebih dari Rp0.",
      [{ field: "items", issue: "Total pembelian harus > 0" }],
    );
  }

  const waktuPembelian = new Date(payload.waktu_pembelian ?? ctx.item.client_timestamp);
  const tanggalBuku = toIsoDateKopdes(waktuPembelian, ctx.kopdesRow.zonaWaktu);
  const statusBukti = payload.has_photo ? "MENUNGGU_UNGGAH" : "TANPA_BUKTI";

  await tx.insert(schema.pembelian).values({
    id: pembelianId,
    nomorPembelian: payload.nomor_pembelian,
    kopdesId: ctx.kopdesRow.id,
    pemasokId: pemasokRow.id,
    kasirId: ctx.user.id,
    perangkatId: ctx.perangkatRow.id,
    sesiKasirId,
    nomorNotaPemasok: payload.nomor_nota_pemasok?.trim() || null,
    waktuPembelian,
    total,
    sumberBayar: payload.sumber_bayar,
    statusBukti,
    catatan: payload.catatan?.trim() || null,
    createdOffline: payload.created_offline,
    syncedAt: ctx.now,
  });

  await tx.insert(schema.detailPembelian).values(
    computedLines.map((l) => ({
      id: l.id,
      pembelianId,
      barangId: l.barang.id,
      jumlah: formatNumeric3(l.jumlah),
      hargaBeliSatuan: l.hargaBeliSatuan,
      hargaBeliSebelumnya: l.hargaBeliSebelumnya,
      hargaJualSaatItu: l.hargaJualSaatItu,
      isMarginTipis: l.isMarginTipis,
      subtotal: l.subtotal,
    })),
  );

  // Kunci & tambah stok via DELTA ATOMIK (saldo = saldo + jumlah)
  await ensureAndLockStokRows(tx, ctx.kopdesRow.id, uniqueBarangIds, ctx.now);

  const marginAlerts: typeof computedLines = [];
  const warnings: string[] = [];

  for (const l of computedLines) {
    const deltaStr = formatNumeric3(l.jumlah);
    const [updatedStok] = await tx
      .update(schema.stok)
      .set({
        saldo: sql`${schema.stok.saldo} + ${deltaStr}::numeric`,
        updatedAt: ctx.now,
      })
      .where(eq(schema.stok.barangId, l.barang.id))
      .returning();

    const saldoSesudah = round3(Number(updatedStok?.saldo ?? 0));
    await tx.insert(schema.mutasiStok).values({
      id: generateUuidV7(ctx.now.getTime()),
      kopdesId: ctx.kopdesRow.id,
      barangId: l.barang.id,
      jenis: "PEMBELIAN",
      jumlahDelta: deltaStr,
      saldoSesudah: formatNumeric3(saldoSesudah),
      referensiTipe: "PEMBELIAN",
      referensiId: pembelianId,
      alasan: payload.nomor_nota_pemasok
        ? `Barang masuk ${payload.nomor_pembelian} (Nota ${payload.nomor_nota_pemasok})`
        : `Barang masuk ${payload.nomor_pembelian}`,
      dibuatOleh: ctx.user.id,
      waktu: waktuPembelian,
    });

    // Perbarui harga_beli terakhir (JANGAN pernah ubah harga_jual secara otomatis — BR-20!)
    if (l.hargaBeliSatuan !== l.barang.hargaBeli) {
      await tx
        .update(schema.barang)
        .set({ hargaBeli: l.hargaBeliSatuan, updatedAt: ctx.now })
        .where(eq(schema.barang.id, l.barang.id));
    }

    if (l.isMarginTipis) {
      marginAlerts.push(l);
      warnings.push(
        `Margin tipis pada ${l.barang.kodeSku} (${l.barang.nama}): beli ${formatRupiah(l.hargaBeliSatuan)} vs jual ${formatRupiah(l.hargaJualSaatItu)} (sisa ${formatRupiah(l.sisaMargin)}). Harga jual tetap wewenang Pengurus.`,
      );
    }
  }

  // BR-18: Auto-buat 1 entri pengeluaran PEMBELIAN_BARANG (idempoten via pembelian_id unik)
  const pengeluaranId = generateUuidV7(ctx.now.getTime());
  const notaLabel = payload.nomor_nota_pemasok?.trim()
    ? ` (Nota ${payload.nomor_nota_pemasok.trim()})`
    : "";
  const [insertedPengeluaran] = await tx
    .insert(schema.pengeluaran)
    .values({
      id: pengeluaranId,
      kopdesId: ctx.kopdesRow.id,
      kategori: "PEMBELIAN_BARANG",
      nominal: total,
      tanggal: tanggalBuku,
      penerima: pemasokRow.nama,
      keterangan: `Pembelian barang masuk ${payload.nomor_pembelian}${notaLabel} — ${pemasokRow.nama}`,
      sumberBayar: payload.sumber_bayar,
      statusBukti,
      pembelianId,
      entriKoreksi: false,
      dibuatOleh: ctx.user.id,
    })
    .onConflictDoNothing()
    .returning();

  if (insertedPengeluaran) {
    await evaluatePengeluaranAnomalies(tx, {
      kopdes: ctx.kopdesRow,
      pengeluaranRow: insertedPengeluaran,
      now: ctx.now,
    });
  }

  // BR-18 & FR-POS-17: Jika sumber_bayar = LACI_KASIR, kurangi kas_ekspektasi shift aktif!
  if (payload.sumber_bayar === "LACI_KASIR" && sesiKasirId) {
    await tx
      .update(schema.sesiKasir)
      .set({
        totalPembelianLaci: sql`${schema.sesiKasir.totalPembelianLaci} + ${total}`,
        kasEkspektasi: sql`${schema.sesiKasir.kasEkspektasi} - ${total}`,
        selisihKas: sql`CASE WHEN ${schema.sesiKasir.kasAktual} IS NOT NULL THEN ${schema.sesiKasir.kasAktual} - (${schema.sesiKasir.kasEkspektasi} - ${total}) ELSE ${schema.sesiKasir.selisihKas} END`,
      })
      .where(eq(schema.sesiKasir.id, sesiKasirId));
  }

  // BR-20 & FR-POS-18: Catat anomali MARGIN_TIPIS (RENDAH) & kirim notifikasi ke PENGURUS
  if (marginAlerts.length > 0) {
    const pengurusUsers = await tx
      .select({ id: schema.pengguna.id })
      .from(schema.pengguna)
      .where(
        and(
          eq(schema.pengguna.kopdesId, ctx.kopdesRow.id),
          eq(schema.pengguna.peran, "PENGURUS"),
          eq(schema.pengguna.status, "AKTIF"),
        ),
      );

    const processedBarang = new Set<string>();
    for (const alert of marginAlerts) {
      if (processedBarang.has(alert.barang.id)) continue;
      processedBarang.add(alert.barang.id);

      const candidateAnomaliId = generateUuidV7(ctx.now.getTime());
      const [insertedAnomali] = await tx
        .insert(schema.anomali)
        .values({
          id: candidateAnomaliId,
          dedupKey: `MARGIN_TIPIS:${pembelianId}:${alert.barang.id}`,
          kopdesId: ctx.kopdesRow.id,
          jenis: "MARGIN_TIPIS",
          keparahan: "RENDAH",
          referensiTipe: "PEMBELIAN",
          referensiId: pembelianId,
          judul: `Margin tipis ${alert.barang.kodeSku} (${alert.barang.nama}): sisa ${formatRupiah(alert.sisaMargin)}/${alert.barang.satuan}`,
          nilaiTerukur: alert.sisaMargin.toFixed(2),
          nilaiPembanding: alert.batasMinimalMargin.toFixed(2),
          keandalanRendah: false,
          metadata: {
            barang_id: alert.barang.id,
            kode_sku: alert.barang.kodeSku,
            nama_barang: alert.barang.nama,
            satuan: alert.barang.satuan,
            nomor_pembelian: payload.nomor_pembelian,
            harga_beli_baru: alert.hargaBeliSatuan,
            harga_beli_sebelumnya: alert.hargaBeliSebelumnya,
            harga_jual_saat_itu: alert.hargaJualSaatItu,
            sisa_margin: alert.sisaMargin,
            batas_minimal_margin: alert.batasMinimalMargin,
            teregulasi: alert.barang.teregulasi,
          },
          status: "BARU",
          waktuDeteksi: ctx.now,
          updatedAt: ctx.now,
        })
        .onConflictDoNothing()
        .returning({ id: schema.anomali.id });

      if (insertedAnomali && pengurusUsers.length > 0) {
        await tx.insert(schema.notifikasi).values(
          pengurusUsers.map((p) => ({
            id: generateUuidV7(ctx.now.getTime()),
            penggunaId: p.id,
            kopdesId: ctx.kopdesRow.id,
            anomaliId: insertedAnomali.id,
            tipe: "MARGIN_TIPIS",
            judul: `Tinjau margin: ${alert.barang.nama}`,
            pesan: `Harga beli baru ${formatRupiah(alert.hargaBeliSatuan)}/${alert.barang.satuan} vs harga jual ${formatRupiah(alert.hargaJualSaatItu)} (sisa margin ${formatRupiah(alert.sisaMargin)}) pada ${payload.nomor_pembelian}. Harga jual tidak diubah otomatis.`,
            dibaca: false,
            waktu: ctx.now,
          })),
        );
      }
    }
  }

  await writeAuditTrail(tx, {
    penggunaId: ctx.user.id,
    peran: ctx.user.role,
    kopdesId: ctx.kopdesRow.id,
    aksi: "CREATE",
    objekTipe: "PEMBELIAN",
    objekId: pembelianId,
    nilaiSesudah: {
      nomor_pembelian: payload.nomor_pembelian,
      nomor_nota_pemasok: payload.nomor_nota_pemasok ?? null,
      pemasok_id: pemasokRow.id,
      pemasok_nama: pemasokRow.nama,
      kode_perangkat: ctx.perangkatRow.kodePerangkat,
      sesi_kasir_id: sesiKasirId,
      sumber_bayar: payload.sumber_bayar,
      status_bukti: statusBukti,
      total,
      pengeluaran_id: pengeluaranId,
      item_count: computedLines.length,
      margin_tipis_count: marginAlerts.length,
      created_offline: payload.created_offline,
      idempotency_key: ctx.item.idempotency_key,
    },
    requestId: ctx.meta.requestId,
    ipAddress: ctx.meta.ipAddress,
    userAgent: ctx.meta.userAgent,
  });

  return { outcome: "CREATED", warnings };
}

async function processOpname(
  tx: InternalTx,
  ctx: {
    user: AuthUserContext;
    kopdesRow: KopdesRow;
    perangkatRow: PerangkatRow;
    item: SyncBatchItemInput;
    meta: RequestMeta;
    now: Date;
  },
): Promise<{ outcome: "CREATED" | "DUPLICATE_OK"; warnings: string[] }> {
  const payload = parsePayloadOrReject(opnamePayloadSchema.safeParse(ctx.item.payload));

  const [existing] = await tx
    .select({ id: schema.stokOpname.id, kopdesId: schema.stokOpname.kopdesId })
    .from(schema.stokOpname)
    .where(eq(schema.stokOpname.id, ctx.item.entity_id))
    .limit(1);

  if (existing) {
    if (existing.kopdesId !== ctx.kopdesRow.id) {
      throw new SyncItemRejection("FORBIDDEN_SCOPE", "ID stok opname milik Kopdes lain.");
    }
    return { outcome: "DUPLICATE_OK", warnings: [] };
  }

  const [barang] = await tx
    .select()
    .from(schema.barang)
    .where(
      and(eq(schema.barang.id, payload.barang_id), eq(schema.barang.kopdesId, ctx.kopdesRow.id)),
    )
    .limit(1);

  if (!barang) {
    throw new SyncItemRejection("NOT_FOUND", "Barang untuk stok opname tidak ditemukan.");
  }

  const waktu = new Date(payload.waktu ?? ctx.item.client_timestamp);
  const res = await performStokOpnameTx(tx, {
    opnameId: ctx.item.entity_id,
    kopdesId: ctx.kopdesRow.id,
    barang,
    stokFisik: payload.stok_fisik,
    alasan: payload.alasan,
    user: { id: ctx.user.id, role: ctx.user.role },
    meta: ctx.meta,
    waktu,
    serverNow: ctx.now,
    extraAudit: {
      kode_perangkat: ctx.perangkatRow.kodePerangkat,
      idempotency_key: ctx.item.idempotency_key,
      synced_via_batch: true,
    },
  });

  const warnings: string[] = [];
  if (res.opname.selisih !== 0) {
    const sign = res.opname.selisih > 0 ? "+" : "";
    warnings.push(
      `Selisih opname ${barang.kodeSku}: ${sign}${res.opname.selisih} ${barang.satuan} tercatat pada audit trail & evaluasi anomali.`,
    );
  }
  return { outcome: "CREATED", warnings };
}

/**
 * Mengeksekusi 1 item batch sync di dalam transaksi PostgreSQL INDEPENDEN
 * sehingga 1 item yang gagal (mis. `HET_OVERRIDE_FORBIDDEN`) tidak memblokir item valid lain.
 */
async function processSingleSyncItem(
  db: InternalDb,
  ctx: {
    user: AuthUserContext;
    kopdesRow: KopdesRow;
    perangkatRow: PerangkatRow;
    item: SyncBatchItemInput;
    meta: RequestMeta;
    now: Date;
  },
): Promise<SyncItemResult> {
  const { item } = ctx;
  try {
    const res = await db.transaction(async (tx) => {
      switch (item.entity_type) {
        case "SESI_BUKA":
          return processSesiBuka(tx, ctx);
        case "SESI_TUTUP":
          return processSesiTutup(tx, ctx);
        case "PENJUALAN":
          return processPenjualan(tx, ctx);
        case "VOID": {
          const payload = parsePayloadOrReject(voidPayloadSchema.safeParse(item.payload));
          const targetId = payload.transaksi_id ?? item.entity_id;
          const voidRes = await performVoidPenjualanTx(tx, {
            transaksiId: targetId,
            kopdesRow: ctx.kopdesRow,
            alasan: payload.alasan,
            user: { id: ctx.user.id, role: ctx.user.role },
            meta: ctx.meta,
            waktuVoid: new Date(payload.waktu_void ?? item.client_timestamp),
            serverNow: ctx.now,
            idempotentIfAlreadyVoid: true,
            extraAudit: {
              kode_perangkat: ctx.perangkatRow.kodePerangkat,
              idempotency_key: item.idempotency_key,
              synced_via_batch: true,
            },
          });
          return {
            outcome: voidRes.alreadyVoid ? ("DUPLICATE_OK" as const) : ("CREATED" as const),
            warnings: [] as string[],
          };
        }
        case "PEMBELIAN":
          return processPembelian(tx, ctx);
        case "OPNAME":
          return processOpname(tx, ctx);
      }
    });

    return {
      idempotency_key: item.idempotency_key,
      entity_id: item.entity_id,
      status: "TERSINKRON",
      outcome: res.outcome,
      warnings: res.warnings,
      error: null,
    };
  } catch (err) {
    if (err instanceof SyncItemRejection) {
      return {
        idempotency_key: item.idempotency_key,
        entity_id: item.entity_id,
        status: "GAGAL_SINKRON",
        outcome: "REJECTED",
        warnings: [],
        error: {
          code: err.code,
          message: err.message,
          ...(err.details !== undefined ? { details: err.details } : {}),
        },
      };
    }

    if (err instanceof AppError) {
      return {
        idempotency_key: item.idempotency_key,
        entity_id: item.entity_id,
        status: "GAGAL_SINKRON",
        outcome: "REJECTED",
        warnings: [],
        error: {
          code: err.code,
          message: err.message,
          ...(err.details !== undefined ? { details: err.details } : {}),
        },
      };
    }

    // Race condition: 2 request batch identik paralel -> cek ulang apakah sudah ada di Kopdes ini
    if (isPgUniqueViolation(err).isDuplicate) {
      const duplicateOwned = await checkConcurrentDuplicateOwned(db, ctx.kopdesRow.id, item);
      if (duplicateOwned) {
        return {
          idempotency_key: item.idempotency_key,
          entity_id: item.entity_id,
          status: "TERSINKRON",
          outcome: "DUPLICATE_OK",
          warnings: [],
          error: null,
        };
      }
      return {
        idempotency_key: item.idempotency_key,
        entity_id: item.entity_id,
        status: "GAGAL_SINKRON",
        outcome: "REJECTED",
        warnings: [],
        error: {
          code: "DUPLICATE_RESOURCE",
          message: "Data dengan identitas atau nomor yang sama sudah terdaftar.",
        },
      };
    }

    logger.error(
      {
        err,
        request_id: ctx.meta.requestId,
        entity_type: item.entity_type,
        entity_id: item.entity_id,
        idempotency_key: item.idempotency_key,
      },
      "Unexpected error during POS sync batch item",
    );

    return {
      idempotency_key: item.idempotency_key,
      entity_id: item.entity_id,
      status: "GAGAL_SINKRON",
      outcome: "REJECTED",
      warnings: [],
      error: {
        code: "INTERNAL_ERROR",
        message: "Terjadi kesalahan saat memproses item sinkronisasi. Silakan kirim ulang.",
      },
    };
  }
}

async function checkConcurrentDuplicateOwned(
  db: InternalDb,
  kopdesId: string,
  item: SyncBatchItemInput,
): Promise<boolean> {
  if (item.entity_type === "PENJUALAN") {
    const nomor =
      typeof item.payload.nomor_transaksi === "string" ? item.payload.nomor_transaksi.trim() : "";
    const [row] = await db
      .select({ id: schema.transaksiPenjualan.id })
      .from(schema.transaksiPenjualan)
      .where(
        and(
          eq(schema.transaksiPenjualan.kopdesId, kopdesId),
          nomor
            ? or(
                eq(schema.transaksiPenjualan.id, item.entity_id),
                eq(schema.transaksiPenjualan.nomorTransaksi, nomor),
              )
            : eq(schema.transaksiPenjualan.id, item.entity_id),
        ),
      )
      .limit(1);
    return Boolean(row);
  }
  if (item.entity_type === "PEMBELIAN") {
    const nomor =
      typeof item.payload.nomor_pembelian === "string" ? item.payload.nomor_pembelian.trim() : "";
    const [row] = await db
      .select({ id: schema.pembelian.id })
      .from(schema.pembelian)
      .where(
        and(
          eq(schema.pembelian.kopdesId, kopdesId),
          nomor
            ? or(
                eq(schema.pembelian.id, item.entity_id),
                eq(schema.pembelian.nomorPembelian, nomor),
              )
            : eq(schema.pembelian.id, item.entity_id),
        ),
      )
      .limit(1);
    return Boolean(row);
  }
  if (item.entity_type === "SESI_BUKA") {
    const [row] = await db
      .select({ id: schema.sesiKasir.id })
      .from(schema.sesiKasir)
      .where(and(eq(schema.sesiKasir.id, item.entity_id), eq(schema.sesiKasir.kopdesId, kopdesId)))
      .limit(1);
    return Boolean(row);
  }
  if (item.entity_type === "OPNAME") {
    const [row] = await db
      .select({ id: schema.stokOpname.id })
      .from(schema.stokOpname)
      .where(
        and(eq(schema.stokOpname.id, item.entity_id), eq(schema.stokOpname.kopdesId, kopdesId)),
      )
      .limit(1);
    return Boolean(row);
  }
  return false;
}

/**
 * Memproses batch sinkronisasi POS secara FIFO (berurutan 1-per-1) dengan transaksi independen.
 */
export async function executePosSyncBatch(params: {
  user: AuthUserContext;
  kopdesRow: KopdesRow;
  perangkatRow: PerangkatRow;
  items: readonly SyncBatchItemInput[];
  meta: RequestMeta;
}): Promise<{ server_time: string; results: SyncItemResult[] }> {
  const db = getInternalRwDb();
  const now = new Date();
  const results: SyncItemResult[] = [];

  for (const item of params.items) {
    const result = await processSingleSyncItem(db, {
      user: params.user,
      kopdesRow: params.kopdesRow,
      perangkatRow: params.perangkatRow,
      item,
      meta: params.meta,
      now,
    });
    results.push(result);
  }

  // Update perangkat_pos.last_sync_at + catat ringkasan SYNC_BATCH ke audit_trail
  const createdCount = results.filter((r) => r.outcome === "CREATED").length;
  const duplicateCount = results.filter((r) => r.outcome === "DUPLICATE_OK").length;
  const rejectedCount = results.filter((r) => r.outcome === "REJECTED").length;

  await db.transaction(async (tx) => {
    await tx
      .update(schema.perangkatPos)
      .set({ lastSyncAt: now })
      .where(eq(schema.perangkatPos.id, params.perangkatRow.id));

    await writeAuditTrail(tx, {
      penggunaId: params.user.id,
      peran: params.user.role,
      kopdesId: params.kopdesRow.id,
      aksi: "SYNC_BATCH",
      objekTipe: "PERANGKAT_POS",
      objekId: params.perangkatRow.id,
      nilaiSesudah: {
        kode_perangkat: params.perangkatRow.kodePerangkat,
        total_items: results.length,
        created: createdCount,
        duplicate_ok: duplicateCount,
        rejected: rejectedCount,
      },
      requestId: params.meta.requestId,
      ipAddress: params.meta.ipAddress,
      userAgent: params.meta.userAgent,
    });
  });

  return {
    server_time: now.toISOString(),
    results,
  };
}
