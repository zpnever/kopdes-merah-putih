import { PIHPS_DEFAULT_TARGET_CODES, type getInternalRwDb, schema } from "@kopdes/db/internal";
import type { JenisHargaRef, JobStatus } from "@kopdes/shared/enums";
import { formatDateCompactKopdes, generateUuidV7 } from "@kopdes/shared/format";
import { and, eq, inArray, sql } from "drizzle-orm";
import { env } from "../../lib/env.ts";
import { AppError } from "../../lib/errors.ts";
import { logger } from "../../lib/logger.ts";
import { ensureRedisConnected } from "../../lib/redis.ts";
import { notifyAdmins } from "../notifikasi/service.ts";
import { recomputeBarangPriceComparison } from "./comparison.ts";

export type PriceAdapterName = "pihps" | "mock";

export interface NormalizedPriceRecord {
  external_commodity_code: string;
  commodity_kode: string;
  external_commodity_name: string;
  unit_raw: string;
  unit_baku: string;
  conversion_factor: number;
  region_code: string;
  region_name: string;
  price_raw_idr: number;
  price_idr: number;
  price_date: string; // YYYY-MM-DD
  jenis: JenisHargaRef;
  source_name: string;
  source_url: string | null;
  no_regulasi?: string | null;
  berlaku_selesai?: string | null;
  fetched_at: string; // ISO UTC
}

export interface FailedRegionEntry {
  region_code: string;
  province_id?: number | null;
  regency_id?: number | null;
  status_code?: number | null;
  reason: string;
}

export interface RecordErrorEntry {
  raw: string;
  reason: string;
}

export interface PriceEngineFetchBatchResponse {
  adapter: PriceAdapterName;
  start_date: string;
  end_date: string;
  fetched_count: number;
  normalized_count: number;
  skipped_count: number;
  failed_count: number;
  records: NormalizedPriceRecord[];
  failed_regions: FailedRegionEntry[];
  errors: RecordErrorEntry[];
}

export interface CsvIngestPayload {
  normalized_count: number;
  failed_count: number;
  records: NormalizedPriceRecord[];
  errors: RecordErrorEntry[];
  parser: "price-engine" | "local-fallback";
}

export interface PriceEngineHealthResult {
  status: "ok" | "error";
  active_adapter?: string;
  oil_density_kg_per_l?: number;
  target_regions_count?: number;
  commodities_count?: number;
  error?: string;
}

export type FetchBatchFn = (params: {
  adapter: PriceAdapterName;
  start_date: string;
  end_date: string;
  region_codes: string[];
  commodity_codes?: string[];
}) => Promise<PriceEngineFetchBatchResponse>;

export const PRICE_FETCH_LOCK_KEY = "lock:price:fetch-pihps";
export const PRICE_FETCH_LOCK_TTL_SECONDS = 900; // 15 menit (API_PIHIPS_CONTRACT.md §6)
const UPSERT_BATCH_SIZE = 500;
const MAX_STORED_ERRORS = 100;

export function todayIsoWib(now: Date = new Date()): string {
  const compact = formatDateCompactKopdes(now, "Asia/Jakarta");
  return `${compact.slice(0, 4)}-${compact.slice(4, 6)}-${compact.slice(6, 8)}`;
}

export function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y ?? 2026, (m ?? 1) - 1, (d ?? 1) + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export function diffIsoDays(startIso: string, endIso: string): number {
  const [sy, sm, sd] = startIso.split("-").map(Number);
  const [ey, em, ed] = endIso.split("-").map(Number);
  const sMs = Date.UTC(sy ?? 2026, (sm ?? 1) - 1, sd ?? 1);
  const eMs = Date.UTC(ey ?? 2026, (em ?? 1) - 1, ed ?? 1);
  return Math.floor((eMs - sMs) / (24 * 60 * 60 * 1000));
}

export function resolveRollingDateWindow(
  input: { start_date?: string; end_date?: string },
  now: Date = new Date(),
): { startDate: string; endDate: string } {
  const endDate = input.end_date ?? todayIsoWib(now);
  const startDate = input.start_date ?? shiftIsoDate(endDate, -env.pihpsLookbackDays);

  if (endDate < startDate) {
    throw new AppError(
      422,
      "VALIDATION_ERROR",
      "Tanggal akhir (end_date) harus sama atau setelah tanggal mulai (start_date).",
      { details: [{ field: "end_date", issue: "Sebelum start_date" }] },
    );
  }
  const span = diffIsoDays(startDate, endDate);
  if (span > 90) {
    throw new AppError(
      422,
      "VALIDATION_ERROR",
      "Rentang tanggal pengambilan harga maksimal 90 hari per permintaan.",
      { details: [{ field: "end_date", issue: `Rentang ${span} hari melebihi batas 90 hari` }] },
    );
  }
  return { startDate, endDate };
}

export function chunkArray<T>(items: readonly T[], size: number): T[][] {
  const safeSize = Math.max(1, Math.floor(size));
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += safeSize) {
    out.push(items.slice(i, i + safeSize));
  }
  return out;
}

/**
 * Health check ringan ke layanan FastAPI Price Engine (`GET /health`).
 */
export async function checkPriceEngineHealth(timeoutMs = 2500): Promise<PriceEngineHealthResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${env.priceEngineUrl}/health`, {
      method: "GET",
      signal: controller.signal,
    });
    if (!res.ok) {
      return { status: "error", error: `HTTP_${res.status}` };
    }
    const json = (await res.json()) as {
      status?: string;
      active_adapter?: string;
      oil_density_kg_per_l?: number;
      target_regions_count?: number;
      commodities_count?: number;
    };
    return {
      status: json.status === "ok" ? "ok" : "error",
      active_adapter: json.active_adapter,
      oil_density_kg_per_l: json.oil_density_kg_per_l,
      target_regions_count: json.target_regions_count,
      commodities_count: json.commodities_count,
    };
  } catch (err) {
    return {
      status: "error",
      error: err instanceof Error ? err.name : "UNREACHABLE",
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Memanggil `POST /internal/v1/fetch` pada FastAPI Price Engine untuk 1 batch wilayah.
 */
export const callPriceEngineFetchBatch: FetchBatchFn = async (params) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), env.priceFetchBatchTimeoutMs);
  try {
    const res = await fetch(`${env.priceEngineUrl}/internal/v1/fetch`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Service-Token": env.serviceAuthToken,
      },
      body: JSON.stringify(params),
      signal: controller.signal,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`Price Engine HTTP ${res.status}: ${text.slice(0, 200)}`);
    }
    return (await res.json()) as PriceEngineFetchBatchResponse;
  } finally {
    clearTimeout(timer);
  }
};

// =============================================================================
// Parser CSV lokal (fallback identik bila container FastAPI belum menyala)
// =============================================================================

const OIL_KODES = new Set([
  "MINYAK_CURAH",
  "MINYAK_KEMASAN_1",
  "MINYAK_KEMASAN_2",
  "PIHPS_MG_CURAH",
  "PIHPS_MG_KEMASAN_1",
  "PIHPS_MG_KEMASAN_2",
]);

function splitCsvLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i] ?? "";
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  result.push(cur.trim());
  return result;
}

function parseFlexibleDateStr(raw: string): string | null {
  const s = raw.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (iso) {
    const y = Number(iso[1]);
    const m = Number(iso[2]);
    const d = Number(iso[3]);
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d) {
      return s;
    }
    return null;
  }
  const bi = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s);
  if (bi) {
    const d = Number(bi[1]);
    const m = Number(bi[2]);
    const y = Number(bi[3]);
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d) {
      return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
  }
  return null;
}

function parseCsvHargaInt(raw: string): number | null {
  let s = raw.trim().replace(/^rp\.?\s*/i, "");
  if (!s) return null;
  if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, "");
  } else if (/^\d{1,3}(,\d{3})+$/.test(s)) {
    s = s.replace(/,/g, "");
  } else if (/^\d{1,3}(\.\d{3})+,\d{1,2}$/.test(s)) {
    s = s.replace(/\./g, "").replace(",", ".");
  }
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  const val = Math.round(Number(s));
  if (!Number.isFinite(val) || val <= 0 || val > 1_000_000_000) return null;
  return val;
}

export function parseCsvPricesLocally(
  buffer: Uint8Array,
  jenis: JenisHargaRef,
  sumber: string,
  oilDensity: number = env.pihpsOilDensity,
): CsvIngestPayload {
  const rawText = new TextDecoder("utf-8").decode(buffer).replace(/^\uFEFF/, "");
  const lines = rawText.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) {
    return {
      normalized_count: 0,
      failed_count: 1,
      records: [],
      errors: [{ raw: "", reason: "Header CSV tidak ditemukan." }],
      parser: "local-fallback",
    };
  }

  const headerLine = lines[0] ?? "";
  const delimiter =
    (headerLine.match(/;/g)?.length ?? 0) > (headerLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const headers = splitCsvLine(headerLine, delimiter).map((h) =>
    h.toLowerCase().replace(/\s+/g, "_"),
  );

  const pick = (row: Record<string, string>, keys: string[]) => {
    for (const k of keys) {
      const v = row[k];
      if (v && v.trim().length > 0) return v.trim();
    }
    return "";
  };

  const nowIso = new Date().toISOString();
  const records: NormalizedPriceRecord[] = [];
  const errors: RecordErrorEntry[] = [];
  const maxRows = 5000;

  for (let idx = 1; idx < lines.length; idx++) {
    const lineNum = idx + 1;
    if (idx > maxRows) {
      errors.push({ raw: `baris ${lineNum}`, reason: `Melebihi batas maksimal ${maxRows} baris.` });
      break;
    }
    const cols = splitCsvLine(lines[idx] ?? "", delimiter);
    const map: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      const key = headers[c];
      if (key) map[key] = cols[c] ?? "";
    }

    const code = pick(map, [
      "komoditas_kode",
      "kode_komoditas",
      "kode",
      "kode_pihps",
      "external_commodity_code",
    ]);
    const wilayahKode = pick(map, ["wilayah_kode", "kode_wilayah", "region_code"]).replace(
      /\./g,
      "",
    );
    const tanggalRaw = pick(map, ["tanggal", "date", "berlaku_mulai"]);
    const hargaRaw = pick(map, ["harga", "price", "price_idr"]);
    const satuanRaw = pick(map, ["satuan", "unit", "unit_raw"]).toLowerCase();
    const noRegulasi = pick(map, ["no_regulasi", "regulasi"]) || null;
    const selesaiRaw = pick(map, ["berlaku_selesai", "end_date"]);
    const sumberUrl = pick(map, ["sumber_url", "url"]) || null;
    let rowSumber = pick(map, ["sumber"]) || sumber.trim();

    if (!code || !wilayahKode || !tanggalRaw || !hargaRaw) {
      errors.push({
        raw: `baris ${lineNum}`,
        reason: "Kolom wajib tidak lengkap (komoditas_kode, wilayah_kode, tanggal, harga).",
      });
      continue;
    }

    const tanggal = parseFlexibleDateStr(tanggalRaw);
    if (!tanggal) {
      errors.push({
        raw: `baris ${lineNum}: tanggal=${tanggalRaw}`,
        reason: "Format tanggal tidak valid (gunakan YYYY-MM-DD atau DD/MM/YYYY).",
      });
      continue;
    }

    let berlakuSelesai: string | null = null;
    if (selesaiRaw) {
      berlakuSelesai = parseFlexibleDateStr(selesaiRaw);
      if (!berlakuSelesai || berlakuSelesai < tanggal) {
        errors.push({
          raw: `baris ${lineNum}: berlaku_selesai=${selesaiRaw}`,
          reason: "Tanggal berlaku_selesai tidak valid atau sebelum tanggal mulai.",
        });
        continue;
      }
    }

    const hargaInt = parseCsvHargaInt(hargaRaw);
    if (hargaInt === null) {
      errors.push({
        raw: `baris ${lineNum}: harga=${hargaRaw}`,
        reason: "Harga harus bilangan bulat positif Rupiah (≤ 1.000.000.000).",
      });
      continue;
    }

    const upperCode = code.toUpperCase();
    const isOilKg = jenis === "PASAR_PIHPS" && OIL_KODES.has(upperCode) && satuanRaw === "kg";
    const priceNorm = isOilKg ? Math.round(hargaInt * oilDensity) : hargaInt;
    if (isOilKg && !rowSumber.includes("konv.")) {
      const densityLabel = oilDensity.toFixed(2).replace(".", ",");
      rowSumber = `${rowSumber} (konv. ${densityLabel} kg/L)`;
    }

    records.push({
      external_commodity_code: upperCode,
      commodity_kode: upperCode,
      external_commodity_name: code,
      unit_raw: satuanRaw || (OIL_KODES.has(upperCode) ? "liter" : "kg"),
      unit_baku: OIL_KODES.has(upperCode) ? "liter" : satuanRaw || "kg",
      conversion_factor: isOilKg ? oilDensity : 1,
      region_code: wilayahKode,
      region_name: wilayahKode,
      price_raw_idr: hargaInt,
      price_idr: priceNorm,
      price_date: tanggal,
      jenis,
      source_name: rowSumber.slice(0, 120),
      source_url: sumberUrl,
      no_regulasi: noRegulasi ? noRegulasi.slice(0, 100) : null,
      berlaku_selesai: berlakuSelesai,
      fetched_at: nowIso,
    });
  }

  return {
    normalized_count: records.length,
    failed_count: errors.length,
    records,
    errors,
    parser: "local-fallback",
  };
}

/**
 * Mengirim berkas CSV ke FastAPI `/internal/v1/ingest/csv`, dengan fallback parser lokal
 * bila layanan FastAPI tidak aktif di lingkungan lokal/test.
 */
export async function ingestCsvHargaReferensi(params: {
  fileBytes: Uint8Array;
  fileName: string;
  jenis: JenisHargaRef;
  sumber: string;
}): Promise<CsvIngestPayload> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const fd = new FormData();
    const copy = new Uint8Array(params.fileBytes.byteLength);
    copy.set(params.fileBytes);
    fd.append(
      "file",
      new Blob([copy.buffer], { type: "text/csv" }),
      params.fileName || "harga.csv",
    );
    fd.append("jenis", params.jenis);
    fd.append("sumber", params.sumber);

    const res = await fetch(`${env.priceEngineUrl}/internal/v1/ingest/csv`, {
      method: "POST",
      headers: { "X-Service-Token": env.serviceAuthToken },
      body: fd,
      signal: controller.signal,
    });
    if (res.ok) {
      const json = (await res.json()) as Omit<CsvIngestPayload, "parser">;
      return { ...json, parser: "price-engine" };
    }
    if (res.status === 413) {
      throw new AppError(413, "FILE_TOO_LARGE", "Ukuran berkas CSV melebihi batas 5 MB.");
    }
    if (res.status === 422) {
      throw new AppError(422, "VALIDATION_ERROR", "Format berkas CSV tidak valid atau kosong.");
    }
    logger.warn({ status: res.status }, "FastAPI ingest/csv gagal; memakai parser lokal fallback");
  } catch (err) {
    if (err instanceof AppError) throw err;
    logger.info(
      { err: err instanceof Error ? err.message : String(err) },
      "FastAPI tidak terjangkau untuk ingest/csv; memakai parser lokal fallback",
    );
  } finally {
    clearTimeout(timer);
  }

  return parseCsvPricesLocally(params.fileBytes, params.jenis, params.sumber);
}

// =============================================================================
// Batch UPSERT Drizzle (500 baris/query, many-to-one kode_pihps!)
// =============================================================================

type InternalDb = ReturnType<typeof getInternalRwDb>;

export interface UpsertSummary {
  savedCount: number;
  unmappedCount: number;
  touchedKomoditasIds: string[];
  errors: RecordErrorEntry[];
}

export async function upsertNormalizedPriceRecords(
  db: InternalDb,
  records: readonly NormalizedPriceRecord[],
  options?: {
    diverifikasiOleh?: string | null;
    matchMode?: "pihps_many_to_one" | "csv_exact_or_pihps";
    now?: Date;
  },
): Promise<UpsertSummary> {
  if (records.length === 0) {
    return { savedCount: 0, unmappedCount: 0, touchedKomoditasIds: [], errors: [] };
  }

  const matchMode = options?.matchMode ?? "pihps_many_to_one";
  const fallbackNow = options?.now ?? new Date();

  const [komRows, wilRows] = await Promise.all([
    db
      .select({
        id: schema.komoditasReferensi.id,
        kode: schema.komoditasReferensi.kode,
        kodePihps: schema.komoditasReferensi.kodePihps,
      })
      .from(schema.komoditasReferensi)
      .where(eq(schema.komoditasReferensi.aktif, true)),
    db.select({ kode: schema.wilayah.kode }).from(schema.wilayah),
  ]);

  const byKodePihps = new Map<string, string[]>();
  const byKode = new Map<string, string>();
  for (const k of komRows) {
    byKode.set(k.kode.toUpperCase(), k.id);
    if (k.kodePihps) {
      const key = k.kodePihps.toUpperCase();
      const list = byKodePihps.get(key) ?? [];
      list.push(k.id);
      byKodePihps.set(key, list);
    }
  }
  const validWilayah = new Set(wilRows.map((w) => w.kode));

  // Deduplikasi conflict key (komoditas_id, jenis, wilayah_kode, tanggal, sumber)
  // agar PostgreSQL ON CONFLICT DO UPDATE tidak melempar 21000 dalam 1 statement batch.
  const dedupMap = new Map<string, typeof schema.hargaReferensi.$inferInsert>();
  const touchedKomoditas = new Set<string>();
  const errors: RecordErrorEntry[] = [];
  let unmappedCount = 0;

  for (const rec of records) {
    if (!Number.isInteger(rec.price_idr) || rec.price_idr <= 0) {
      unmappedCount++;
      if (errors.length < MAX_STORED_ERRORS) {
        errors.push({ raw: `${rec.commodity_kode}@${rec.region_code}`, reason: "INVALID_PRICE" });
      }
      continue;
    }

    if (!validWilayah.has(rec.region_code)) {
      unmappedCount++;
      if (errors.length < MAX_STORED_ERRORS) {
        errors.push({
          raw: `wilayah=${rec.region_code}`,
          reason: "WILAYAH_NOT_FOUND",
        });
      }
      continue;
    }

    const extKey = rec.external_commodity_code.trim().toUpperCase();
    const kodeKey = rec.commodity_kode.trim().toUpperCase();
    let targetKomIds: string[] = [];

    if (matchMode === "csv_exact_or_pihps") {
      const exact = byKode.get(kodeKey);
      if (exact) {
        targetKomIds = [exact];
      } else {
        targetKomIds = byKodePihps.get(extKey) ?? byKodePihps.get(kodeKey) ?? [];
      }
    } else {
      // Many-to-one: mis. PIHPS_BERAS_MED_2 -> BERAS_MEDIUM_2 + BERAS_SPHP
      targetKomIds = byKodePihps.get(extKey) ?? [];
      if (targetKomIds.length === 0) {
        const exact = byKode.get(kodeKey);
        if (exact) targetKomIds = [exact];
      }
    }

    if (targetKomIds.length === 0) {
      unmappedCount++;
      if (errors.length < MAX_STORED_ERRORS) {
        errors.push({
          raw: `${rec.external_commodity_code}/${rec.commodity_kode}`,
          reason: "KOMODITAS_NOT_FOUND",
        });
      }
      continue;
    }

    const sumber = rec.source_name.trim().slice(0, 120);
    const parsedTime = new Date(rec.fetched_at);
    const waktuAmbil = Number.isNaN(parsedTime.getTime()) ? fallbackNow : parsedTime;

    for (const komoditasId of targetKomIds) {
      touchedKomoditas.add(komoditasId);
      const conflictKey = `${komoditasId}|${rec.jenis}|${rec.region_code}|${rec.price_date}|${sumber}`;
      dedupMap.set(conflictKey, {
        id: generateUuidV7(waktuAmbil.getTime()),
        komoditasId,
        jenis: rec.jenis,
        wilayahKode: rec.region_code,
        tanggal: rec.price_date,
        berlakuSelesai: rec.berlaku_selesai ?? null,
        harga: rec.price_idr,
        sumber,
        noRegulasi: rec.no_regulasi ?? null,
        sumberUrl: rec.source_url ?? null,
        diverifikasiOleh: options?.diverifikasiOleh ?? null,
        waktuAmbil,
      });
    }
  }

  const allValues = [...dedupMap.values()];
  for (const batch of chunkArray(allValues, UPSERT_BATCH_SIZE)) {
    await db
      .insert(schema.hargaReferensi)
      .values(batch)
      .onConflictDoUpdate({
        target: [
          schema.hargaReferensi.komoditasId,
          schema.hargaReferensi.jenis,
          schema.hargaReferensi.wilayahKode,
          schema.hargaReferensi.tanggal,
          schema.hargaReferensi.sumber,
        ],
        set: {
          harga: sql`excluded.harga`,
          sumberUrl: sql`excluded.sumber_url`,
          noRegulasi: sql`COALESCE(excluded.no_regulasi, ${schema.hargaReferensi.noRegulasi})`,
          berlakuSelesai: sql`COALESCE(excluded.berlaku_selesai, ${schema.hargaReferensi.berlakuSelesai})`,
          diverifikasiOleh: sql`COALESCE(excluded.diverifikasi_oleh, ${schema.hargaReferensi.diverifikasiOleh})`,
          waktuAmbil: sql`excluded.waktu_ambil`,
        },
      });
  }

  return {
    savedCount: allValues.length,
    unmappedCount,
    touchedKomoditasIds: [...touchedKomoditas],
    errors,
  };
}

/**
 * Menghitung ulang `perbandingan_harga` (+ evaluasi anomali HARGA_PASAR / HARGA_HET)
 * untuk seluruh barang aktif (opsional difilter per `kopdesId` atau `komoditasIds`).
 */
export async function recomputeAllActiveComparisons(
  db: InternalDb,
  opts?: {
    kopdesId?: string;
    komoditasIds?: readonly string[];
    now?: Date;
  },
): Promise<{ recomputedCount: number }> {
  const now = opts?.now ?? new Date();
  const conditions = [eq(schema.barang.aktif, true), eq(schema.kopdes.status, "AKTIF")];
  if (opts?.kopdesId) {
    conditions.push(eq(schema.barang.kopdesId, opts.kopdesId));
  }
  if (opts?.komoditasIds && opts.komoditasIds.length > 0) {
    conditions.push(inArray(schema.barang.komoditasReferensiId, [...opts.komoditasIds]));
  }

  const rows = await db
    .select({
      barang: schema.barang,
      kopdes: {
        id: schema.kopdes.id,
        provinsiKode: schema.kopdes.provinsiKode,
        kabKotaKode: schema.kopdes.kabKotaKode,
        zonaWaktu: schema.kopdes.zonaWaktu,
      },
    })
    .from(schema.barang)
    .innerJoin(schema.kopdes, eq(schema.barang.kopdesId, schema.kopdes.id))
    .where(and(...conditions));

  for (const row of rows) {
    await recomputeBarangPriceComparison(db, row.barang, row.kopdes, now);
  }

  return { recomputedCount: rows.length };
}

// =============================================================================
// Orkestrator Job `price:fetch-pihps` (Chunked + Redis Lock 15m + Log + Notif)
// =============================================================================

export interface RunPriceFetchParams {
  adapter?: PriceAdapterName;
  start_date?: string;
  end_date?: string;
  region_codes?: string[];
  commodity_codes?: string[];
  triggeredBy: "SCHEDULE" | "MANUAL";
  triggeredByUserId?: string | null;
  chunkSize?: number;
  now?: Date;
  /** Injeksi untuk automated test (simulasi partial/total failure tanpa jaringan). */
  fetchBatchFn?: FetchBatchFn;
  /** Jika true, lempar AppError 409 JOB_ALREADY_RUNNING saat Redis lock aktif. */
  throwIfLocked?: boolean;
  /** Jika false, lewati recompute otomatis (default true). */
  recomputeAfter?: boolean;
  /** Override lock key untuk isolasi test paralel. */
  lockKey?: string;
}

export interface RunPriceFetchResult {
  skipped: boolean;
  log?: typeof schema.jobExecutionLog.$inferSelect;
  recomputedCount: number;
}

export async function runPriceFetchJob(
  db: InternalDb,
  params: RunPriceFetchParams,
): Promise<RunPriceFetchResult> {
  const now = params.now ?? new Date();
  const adapter: PriceAdapterName = params.adapter ?? env.priceAdapter;
  const { startDate, endDate } = resolveRollingDateWindow(
    { start_date: params.start_date, end_date: params.end_date },
    now,
  );

  const lockKey = params.lockKey ?? PRICE_FETCH_LOCK_KEY;
  const redis = await ensureRedisConnected();
  const lockToken = generateUuidV7(now.getTime());
  const acquired = await redis.set(lockKey, lockToken, "EX", PRICE_FETCH_LOCK_TTL_SECONDS, "NX");

  if (!acquired) {
    if (params.throwIfLocked) {
      throw new AppError(
        409,
        "JOB_ALREADY_RUNNING",
        "Job pengambilan harga PIHPS sedang berjalan. Tunggu hingga selesai sebelum memicu ulang.",
      );
    }
    logger.warn({ lockKey }, "Job price:fetch-pihps dilewati karena Redis lock masih aktif");
    return { skipped: true, recomputedCount: 0 };
  }

  const logId = generateUuidV7(now.getTime());
  const startedAt = now;
  const targetCodes =
    params.region_codes && params.region_codes.length > 0
      ? [...new Set(params.region_codes.map((c) => c.trim().replace(/\./g, "")).filter(Boolean))]
      : [...PIHPS_DEFAULT_TARGET_CODES];

  const chunkSize = Math.max(1, Math.min(50, params.chunkSize ?? env.priceFetchChunkSize));
  const chunks = chunkArray(targetCodes, chunkSize);
  const fetchBatch = params.fetchBatchFn ?? callPriceEngineFetchBatch;

  await db.insert(schema.jobExecutionLog).values({
    id: logId,
    jobName: "price:fetch-pihps",
    adapterName: adapter,
    triggeredBy: params.triggeredBy,
    triggeredByUserId: params.triggeredByUserId ?? null,
    status: "RUNNING",
    recordsFetched: 0,
    recordsSaved: 0,
    recordsFailed: 0,
    metadata: {
      start_date: startDate,
      end_date: endDate,
      target_count: targetCodes.length,
      chunk_count: chunks.length,
      chunk_size: chunkSize,
    },
    startedAt,
  });

  let totalFetched = 0;
  let totalNormalized = 0;
  let totalSaved = 0;
  let totalSkipped = 0;
  let totalUnmapped = 0;
  let succeededRegionTargets = 0;
  const failedRegions: FailedRegionEntry[] = [];
  const allErrors: RecordErrorEntry[] = [];

  try {
    for (const [chunkIdx, regionChunk] of chunks.entries()) {
      try {
        const res = await fetchBatch({
          adapter,
          start_date: startDate,
          end_date: endDate,
          region_codes: regionChunk,
          commodity_codes: params.commodity_codes,
        });

        totalFetched += res.fetched_count ?? res.records.length;
        totalNormalized += res.normalized_count ?? res.records.length;
        totalSkipped += res.skipped_count ?? 0;

        const chunkFailed = res.failed_regions ?? [];
        failedRegions.push(...chunkFailed);
        const failedSet = new Set(chunkFailed.map((f) => f.region_code));
        succeededRegionTargets += Math.max(
          0,
          regionChunk.filter((code) => !failedSet.has(code)).length,
        );

        for (const err of res.errors ?? []) {
          if (allErrors.length < MAX_STORED_ERRORS) allErrors.push(err);
        }

        if (res.records.length > 0) {
          const upserted = await upsertNormalizedPriceRecords(db, res.records, {
            matchMode: "pihps_many_to_one",
            now,
          });
          totalSaved += upserted.savedCount;
          totalUnmapped += upserted.unmappedCount;
          for (const err of upserted.errors) {
            if (allErrors.length < MAX_STORED_ERRORS) allErrors.push(err);
          }
        }
      } catch (chunkErr) {
        const reason = chunkErr instanceof Error ? chunkErr.message : String(chunkErr);
        logger.error(
          { chunkIdx, regionCount: regionChunk.length, reason },
          "Chunk fetch Price Engine gagal",
        );
        for (const code of regionChunk) {
          failedRegions.push({
            region_code: code,
            province_id: null,
            regency_id: null,
            status_code: null,
            reason: `BATCH_ERROR: ${reason.slice(0, 160)}`,
          });
        }
      }
    }

    let finalStatus: JobStatus = "SUCCESS";
    if (failedRegions.length > 0) {
      finalStatus = succeededRegionTargets === 0 && totalSaved === 0 ? "FAILED" : "PARTIAL";
    }

    const finishedAt = new Date();
    const errorMessage =
      finalStatus === "SUCCESS"
        ? null
        : finalStatus === "PARTIAL"
          ? `${failedRegions.length} dari ${targetCodes.length} target wilayah gagal diambil.`
          : `Seluruh ${failedRegions.length} target wilayah gagal diambil: ${failedRegions[0]?.reason ?? "Kesalahan tidak diketahui"}`;

    let recomputedCount = 0;
    if (params.recomputeAfter !== false) {
      // Tetap recompute agar flag `is_stale` (BR-06) jujur terbarui walau fetch gagal/parsial
      const rec = await recomputeAllActiveComparisons(db, { now });
      recomputedCount = rec.recomputedCount;
    }

    const [updatedLog] = await db
      .update(schema.jobExecutionLog)
      .set({
        status: finalStatus,
        recordsFetched: totalFetched,
        recordsSaved: totalSaved,
        recordsFailed: failedRegions.length + totalUnmapped,
        errorMessage,
        metadata: {
          start_date: startDate,
          end_date: endDate,
          target_count: targetCodes.length,
          succeeded_regions_count: succeededRegionTargets,
          failed_regions_count: failedRegions.length,
          chunk_count: chunks.length,
          chunk_size: chunkSize,
          normalized_count: totalNormalized,
          skipped_count: totalSkipped,
          unmapped_count: totalUnmapped,
          recomputed_comparisons: recomputedCount,
          failed_regions: failedRegions,
          errors: allErrors,
        },
        finishedAt,
      })
      .where(eq(schema.jobExecutionLog.id, logId))
      .returning();

    if (finalStatus === "PARTIAL" || finalStatus === "FAILED") {
      await notifyAdmins(db, {
        tipe: "JOB_GAGAL",
        judul:
          finalStatus === "FAILED"
            ? `Pengambilan Harga PIHPS Gagal (${adapter})`
            : `Pengambilan Harga PIHPS Parsial (${failedRegions.length} wilayah gagal)`,
        pesan:
          finalStatus === "FAILED"
            ? `Job price:fetch-pihps (${startDate} s.d. ${endDate}) gagal total: ${errorMessage}. Data harga lama tetap ditampilkan dengan penanda usang bila > 3 hari.`
            : `Job price:fetch-pihps (${startDate} s.d. ${endDate}) selesai parsial: ${totalSaved} baris tersimpan, ${failedRegions.length} wilayah gagal (${failedRegions
                .slice(0, 5)
                .map((f) => f.region_code)
                .join(", ")}${failedRegions.length > 5 ? ", ..." : ""}).`,
        now: finishedAt,
      });
    }

    return {
      skipped: false,
      log: updatedLog,
      recomputedCount,
    };
  } catch (fatalErr) {
    const finishedAt = new Date();
    const message = fatalErr instanceof Error ? fatalErr.message : String(fatalErr);
    const [failedLog] = await db
      .update(schema.jobExecutionLog)
      .set({
        status: "FAILED",
        recordsFetched: totalFetched,
        recordsSaved: totalSaved,
        recordsFailed: Math.max(1, failedRegions.length),
        errorMessage: message.slice(0, 500),
        metadata: {
          start_date: startDate,
          end_date: endDate,
          target_count: targetCodes.length,
          failed_regions: failedRegions,
          errors: allErrors,
        },
        finishedAt,
      })
      .where(eq(schema.jobExecutionLog.id, logId))
      .returning();

    await notifyAdmins(db, {
      tipe: "JOB_GAGAL",
      judul: `Pengambilan Harga PIHPS Error (${adapter})`,
      pesan: `Job price:fetch-pihps berhenti tidak terduga: ${message.slice(0, 300)}`,
      now: finishedAt,
    }).catch(() => {});

    return { skipped: false, log: failedLog, recomputedCount: 0 };
  } finally {
    // Hanya hapus lock jika masih milik eksekusi ini
    const current = await redis.get(lockKey).catch(() => null);
    if (current === lockToken) {
      await redis.del(lockKey).catch(() => {});
    }
  }
}
