import { type getInternalRwDb, schema } from "@kopdes/db/internal";
import { KATEGORI_PENGELUARAN_VALUES } from "@kopdes/shared/enums";
import { generateUuidV7 } from "@kopdes/shared/format";
import { and, eq, gte, inArray, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import {
  type ClickHouseClientOptions,
  execClickHouseCommand,
  insertClickHouseRows,
  queryInternalClickHouse,
  toClickHouseDateTime64,
} from "../../lib/clickhouse.ts";
import { logger } from "../../lib/logger.ts";
import { calculateAndPersistCompliance, currentPeriodeWib } from "../kepatuhan/service.ts";
import { ensureClickHouseAnalyticsSchema } from "./schema.ts";

type InternalDb = ReturnType<typeof getInternalRwDb>;

export type OlapSyncMode = "incremental" | "full";

export interface OlapSyncOptions {
  mode?: OlapSyncMode;
  triggeredBy?: "SCHEDULE" | "MANUAL";
  triggeredByUserId?: string | null;
  recordLog?: boolean;
  /** Paksa pastikan kepatuhan periode tertentu terhitung & tersinkron (mis. periode uji). */
  ensurePeriodes?: string[];
  clickhouse?: ClickHouseClientOptions;
}

export interface OlapSyncCounts {
  kopdes: number;
  komoditas: number;
  barang: number;
  harga_harian: number;
  keuangan_bulanan: number;
  penjualan_harian: number;
  penjualan_item_harian: number;
  penjualan_jam: number;
  pembelian_harian: number;
  pembelian_item_harian: number;
  anomali_events: number;
  anomali_ringkas: number;
  kepatuhan_bulanan: number;
}

export interface OlapSyncResult {
  mode: OlapSyncMode;
  status: "SUCCESS" | "FAILED";
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  counts: OlapSyncCounts;
  totalRows: number;
  logId: string | null;
}

const STREAM_NAMES = {
  kopdes: "dim_kopdes",
  komoditas: "dim_komoditas",
  barang: "dim_barang",
  harga: "fact_harga_harian",
  keuangan: "fact_keuangan_bulanan",
  penjualan: "fact_penjualan_harian",
  penjualanItem: "fact_penjualan_item_harian",
  penjualanJam: "fact_penjualan_jam",
  pembelian: "fact_pembelian_harian",
  pembelianItem: "fact_pembelian_item_harian",
  anomali: "fact_anomali",
  kepatuhan: "fact_kepatuhan_bulanan",
} as const;

export const OLAP_STREAM_TABLES: ReadonlyArray<{
  stream_name: string;
  database: "analytics_public" | "analytics_internal";
  table_name: string;
  label: string;
}> = [
  {
    stream_name: "dim_kopdes",
    database: "analytics_internal",
    table_name: "dim_kopdes",
    label: "Dimensi Kopdes",
  },
  {
    stream_name: "dim_komoditas",
    database: "analytics_internal",
    table_name: "dim_komoditas",
    label: "Dimensi Komoditas Referensi",
  },
  {
    stream_name: "dim_barang",
    database: "analytics_internal",
    table_name: "dim_barang",
    label: "Dimensi Barang & Stok",
  },
  {
    stream_name: "fact_harga_harian",
    database: "analytics_public",
    table_name: "fact_harga_harian",
    label: "Fakta Harga Harian (Publik)",
  },
  {
    stream_name: "fact_keuangan_bulanan",
    database: "analytics_internal",
    table_name: "fact_keuangan_bulanan",
    label: "Fakta Keuangan & RAB Bulanan",
  },
  {
    stream_name: "fact_penjualan_harian",
    database: "analytics_internal",
    table_name: "fact_penjualan_harian",
    label: "Fakta Penjualan POS Harian",
  },
  {
    stream_name: "fact_penjualan_item_harian",
    database: "analytics_internal",
    table_name: "fact_penjualan_item_harian",
    label: "Fakta Item Penjualan Harian",
  },
  {
    stream_name: "fact_penjualan_jam",
    database: "analytics_internal",
    table_name: "fact_penjualan_jam",
    label: "Fakta Pola Jam Ramai POS",
  },
  {
    stream_name: "fact_pembelian_harian",
    database: "analytics_internal",
    table_name: "fact_pembelian_harian",
    label: "Fakta Pembelian Stok & Pemasok",
  },
  {
    stream_name: "fact_pembelian_item_harian",
    database: "analytics_internal",
    table_name: "fact_pembelian_item_harian",
    label: "Fakta Harga Beli Item Harian",
  },
  {
    stream_name: "fact_anomali",
    database: "analytics_internal",
    table_name: "fact_anomali_events",
    label: "Fakta Anomali (Event & Ringkas)",
  },
  {
    stream_name: "fact_kepatuhan_bulanan",
    database: "analytics_internal",
    table_name: "fact_kepatuhan_bulanan",
    label: "Fakta Kepatuhan BR-19 Bulanan",
  },
];

let cachedLastSyncedAt: { value: string | null; expiresAt: number } | null = null;
let inProcessSyncPromise: Promise<OlapSyncResult> | null = null;

export function isOlapSyncRunningInProcess(): boolean {
  return inProcessSyncPromise !== null;
}

export async function getLastOlapSyncedAt(
  chOpts?: ClickHouseClientOptions,
): Promise<string | null> {
  if (!chOpts && cachedLastSyncedAt && Date.now() < cachedLastSyncedAt.expiresAt) {
    return cachedLastSyncedAt.value;
  }
  try {
    const rows = await queryInternalClickHouse<{ max_ts: string | null }>(
      "SELECT toString(max(updated_at)) AS max_ts FROM analytics_internal.etl_watermarks",
      {},
      chOpts,
    );
    const parsed = parseChUtcTimestamp(rows[0]?.max_ts);
    // ClickHouse max() pada tabel kosong mengembalikan epoch 1970-01-01
    const iso = parsed && parsed.getTime() > 86_400_000 ? parsed.toISOString() : null;
    if (!chOpts) {
      cachedLastSyncedAt = { value: iso, expiresAt: Date.now() + 5_000 };
    }
    return iso;
  } catch {
    return null;
  }
}

export interface OlapStreamStatusRow {
  stream_name: string;
  database: "analytics_public" | "analytics_internal";
  table_name: string;
  label: string;
  last_watermark: string | null;
  rows_last_synced: number;
  updated_at: string | null;
  stored_rows: number;
}

export async function loadOlapStreamStatuses(
  chOpts?: ClickHouseClientOptions,
): Promise<OlapStreamStatusRow[]> {
  await ensureClickHouseAnalyticsSchema(chOpts);

  const [wmRows, partRows] = await Promise.all([
    queryInternalClickHouse<{
      stream_name: string;
      last_watermark: string;
      rows_synced: string | number;
      updated_at: string;
    }>(
      `
      SELECT
        stream_name,
        toString(argMax(last_watermark, updated_at)) AS last_watermark,
        argMax(rows_synced, updated_at) AS rows_synced,
        toString(max(updated_at)) AS updated_at
      FROM analytics_internal.etl_watermarks
      GROUP BY stream_name
      `,
      {},
      chOpts,
    ),
    queryInternalClickHouse<{
      database: string;
      table: string;
      rows: string | number;
    }>(
      `
      SELECT
        database,
        table,
        sum(rows) AS rows
      FROM system.parts
      WHERE active = 1
        AND database IN ('analytics_public', 'analytics_internal')
      GROUP BY database, table
      `,
      {},
      chOpts,
    ),
  ]);

  const wmMap = new Map(wmRows.map((r) => [r.stream_name, r]));
  const partMap = new Map(partRows.map((r) => [`${r.database}.${r.table}`, Number(r.rows ?? 0)]));

  return OLAP_STREAM_TABLES.map((meta) => {
    const wm = wmMap.get(meta.stream_name);
    const parsedWm = parseChUtcTimestamp(wm?.last_watermark);
    const parsedUpd = parseChUtcTimestamp(wm?.updated_at);
    return {
      ...meta,
      last_watermark: parsedWm && parsedWm.getTime() > 86_400_000 ? parsedWm.toISOString() : null,
      rows_last_synced: wm ? Number(wm.rows_synced ?? 0) : 0,
      updated_at: parsedUpd && parsedUpd.getTime() > 86_400_000 ? parsedUpd.toISOString() : null,
      stored_rows: partMap.get(`${meta.database}.${meta.table_name}`) ?? 0,
    };
  });
}

/**
 * Menjalankan sinkronisasi OLAP secara single-flight dalam proses API agar
 * trigger manual & auto-sync simulator tidak saling bertabrakan.
 */
export async function runOlapSyncSingleFlight(
  db: InternalDb,
  options?: OlapSyncOptions,
): Promise<{ skipped: boolean; result: OlapSyncResult | null }> {
  if (inProcessSyncPromise) {
    return { skipped: true, result: null };
  }
  const p = syncPostgresToClickHouse(db, options);
  inProcessSyncPromise = p;
  try {
    const result = await p;
    return { skipped: false, result };
  } finally {
    if (inProcessSyncPromise === p) {
      inProcessSyncPromise = null;
    }
  }
}

const WATERMARK_OVERLAP_MS = 5_000;
const EPOCH_DATE = new Date(0);

function parseChUtcTimestamp(raw: string | null | undefined): Date | null {
  if (!raw) return null;
  const iso = raw.includes("T") ? raw : `${raw.replace(" ", "T")}Z`;
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

async function loadWatermarks(chOpts?: ClickHouseClientOptions): Promise<Map<string, Date>> {
  const rows = await queryInternalClickHouse<{
    stream_name: string;
    last_watermark: string;
  }>(
    `
    SELECT
      stream_name,
      toString(argMax(last_watermark, updated_at)) AS last_watermark
    FROM analytics_internal.etl_watermarks
    GROUP BY stream_name
    `,
    {},
    chOpts,
  );
  const map = new Map<string, Date>();
  for (const r of rows) {
    const dt = parseChUtcTimestamp(r.last_watermark);
    if (dt) map.set(r.stream_name, dt);
  }
  return map;
}

function getEffectiveSince(wmMap: Map<string, Date>, stream: string, isFull: boolean): Date {
  if (isFull) return EPOCH_DATE;
  const existing = wmMap.get(stream);
  if (!existing) return EPOCH_DATE;
  return new Date(Math.max(0, existing.getTime() - WATERMARK_OVERLAP_MS));
}

async function saveWatermarks(
  updates: Array<{ streamName: string; watermark: Date; rowsSynced: number }>,
  now: Date,
  chOpts?: ClickHouseClientOptions,
): Promise<void> {
  if (updates.length === 0) return;
  const updatedStr = toClickHouseDateTime64(now);
  await insertClickHouseRows(
    "analytics_internal.etl_watermarks",
    updates.map((u) => ({
      stream_name: u.streamName,
      last_watermark: toClickHouseDateTime64(u.watermark),
      rows_synced: u.rowsSynced,
      updated_at: updatedStr,
    })),
    chOpts,
  );
}

interface KopdesGeo {
  id: string;
  kode: string;
  nama: string;
  provinsiKode: string;
  provinsiNama: string;
  kabKotaKode: string;
  kabKotaNama: string;
  status: string;
  updatedAt: Date;
}

/**
 * Sinkronisasi PostgreSQL (OLTP) -> ClickHouse 24.8 (OLAP).
 * - `mode: "incremental"` membaca watermark terakhir tiap stream di `analytics_internal.etl_watermarks`
 *   (dipakai BullMQ worker `olap:sync-clickhouse` tiap 5 menit).
 * - `mode: "full"` melakukan TRUNCATE & backfill penuh seluruh 2 database (`analytics_public` & `analytics_internal`)
 *   (dipakai `bun run olap:backfill`).
 *
 * Isolasi BR-10: `analytics_public.fact_harga_harian` HANYA diisi kolom perbandingan harga publik
 * (tanpa `harga_beli`, keuangan, stok, bukti, audit trail, atau PII).
 */
export async function syncPostgresToClickHouse(
  db: InternalDb,
  options?: OlapSyncOptions,
): Promise<OlapSyncResult> {
  const mode: OlapSyncMode = options?.mode ?? "incremental";
  const isFull = mode === "full";
  const triggeredBy = options?.triggeredBy ?? "SCHEDULE";
  const recordLog = options?.recordLog ?? true;
  const chOpts = options?.clickhouse;

  const startedDate = new Date();
  const startedMs = performance.now();
  let logId: string | null = null;

  if (recordLog) {
    logId = generateUuidV7(startedDate.getTime());
    await db.insert(schema.jobExecutionLog).values({
      id: logId,
      jobName: "olap:sync-clickhouse",
      adapterName: "clickhouse",
      triggeredBy,
      triggeredByUserId: options?.triggeredByUserId ?? null,
      status: "RUNNING",
      recordsFetched: 0,
      recordsSaved: 0,
      recordsFailed: 0,
      metadata: { mode },
      startedAt: startedDate,
    });
  }

  const counts: OlapSyncCounts = {
    kopdes: 0,
    komoditas: 0,
    barang: 0,
    harga_harian: 0,
    keuangan_bulanan: 0,
    penjualan_harian: 0,
    penjualan_item_harian: 0,
    penjualan_jam: 0,
    pembelian_harian: 0,
    pembelian_item_harian: 0,
    anomali_events: 0,
    anomali_ringkas: 0,
    kepatuhan_bulanan: 0,
  };

  try {
    // Pastikan tabel analitik tambahan sudah ada (idempoten pada volume lama)
    await ensureClickHouseAnalyticsSchema(chOpts);

    if (isFull) {
      await Promise.all([
        execClickHouseCommand(
          "TRUNCATE TABLE IF EXISTS analytics_public.fact_harga_harian",
          chOpts,
        ),
        execClickHouseCommand("TRUNCATE TABLE IF EXISTS analytics_internal.dim_kopdes", chOpts),
        execClickHouseCommand("TRUNCATE TABLE IF EXISTS analytics_internal.dim_komoditas", chOpts),
        execClickHouseCommand("TRUNCATE TABLE IF EXISTS analytics_internal.dim_barang", chOpts),
        execClickHouseCommand(
          "TRUNCATE TABLE IF EXISTS analytics_internal.fact_keuangan_bulanan",
          chOpts,
        ),
        execClickHouseCommand(
          "TRUNCATE TABLE IF EXISTS analytics_internal.fact_penjualan_harian",
          chOpts,
        ),
        execClickHouseCommand(
          "TRUNCATE TABLE IF EXISTS analytics_internal.fact_penjualan_item_harian",
          chOpts,
        ),
        execClickHouseCommand(
          "TRUNCATE TABLE IF EXISTS analytics_internal.fact_penjualan_jam",
          chOpts,
        ),
        execClickHouseCommand(
          "TRUNCATE TABLE IF EXISTS analytics_internal.fact_pembelian_harian",
          chOpts,
        ),
        execClickHouseCommand(
          "TRUNCATE TABLE IF EXISTS analytics_internal.fact_pembelian_item_harian",
          chOpts,
        ),
        execClickHouseCommand(
          "TRUNCATE TABLE IF EXISTS analytics_internal.fact_anomali_ringkas",
          chOpts,
        ),
        execClickHouseCommand(
          "TRUNCATE TABLE IF EXISTS analytics_internal.fact_anomali_events",
          chOpts,
        ),
        execClickHouseCommand(
          "TRUNCATE TABLE IF EXISTS analytics_internal.fact_kepatuhan_bulanan",
          chOpts,
        ),
      ]);
    }

    const wmMap = isFull ? new Map<string, Date>() : await loadWatermarks(chOpts);
    const syncStamp = new Date();
    const syncStampCh = toClickHouseDateTime64(syncStamp);

    // -------------------------------------------------------------------------
    // 1. dim_kopdes (dibutuhkan sebagai lookup wilayah semua fact table)
    // -------------------------------------------------------------------------
    const allKopdes: KopdesGeo[] = await db
      .select({
        id: schema.kopdes.id,
        kode: schema.kopdes.kode,
        nama: schema.kopdes.nama,
        provinsiKode: schema.kopdes.provinsiKode,
        provinsiNama: schema.kopdes.provinsiNama,
        kabKotaKode: schema.kopdes.kabKotaKode,
        kabKotaNama: schema.kopdes.kabKotaNama,
        status: schema.kopdes.status,
        updatedAt: schema.kopdes.updatedAt,
      })
      .from(schema.kopdes);

    const kopdesMap = new Map(allKopdes.map((k) => [k.id, k]));
    const sinceKopdes = getEffectiveSince(wmMap, STREAM_NAMES.kopdes, isFull);
    const changedKopdes = isFull ? allKopdes : allKopdes.filter((k) => k.updatedAt >= sinceKopdes);

    if (changedKopdes.length > 0) {
      counts.kopdes = await insertClickHouseRows(
        "analytics_internal.dim_kopdes",
        changedKopdes.map((k) => ({
          kopdes_id: k.id,
          kode: k.kode,
          nama: k.nama,
          provinsi_kode: k.provinsiKode,
          provinsi_nama: k.provinsiNama,
          kab_kota_kode: k.kabKotaKode,
          kab_kota_nama: k.kabKotaNama,
          status: k.status,
          updated_at: toClickHouseDateTime64(k.updatedAt),
        })),
        chOpts,
      );
    }

    // -------------------------------------------------------------------------
    // 1b. dim_komoditas & dim_barang (termasuk saldo stok terkini)
    // -------------------------------------------------------------------------
    const sinceKomoditas = getEffectiveSince(wmMap, STREAM_NAMES.komoditas, isFull);
    const komRows = await db
      .select({
        id: schema.komoditasReferensi.id,
        kode: schema.komoditasReferensi.kode,
        namaBaku: schema.komoditasReferensi.namaBaku,
        kategori: schema.komoditasReferensi.kategori,
        satuanBaku: schema.komoditasReferensi.satuanBaku,
        isTeregulasi: schema.komoditasReferensi.isKomoditasTeregulasiDefault,
        aktif: schema.komoditasReferensi.aktif,
        updatedAt: schema.komoditasReferensi.updatedAt,
      })
      .from(schema.komoditasReferensi)
      .where(isFull ? undefined : gte(schema.komoditasReferensi.updatedAt, sinceKomoditas));

    if (komRows.length > 0) {
      counts.komoditas = await insertClickHouseRows(
        "analytics_internal.dim_komoditas",
        komRows.map((km) => ({
          komoditas_id: km.id,
          kode: km.kode,
          nama_baku: km.namaBaku,
          kategori: km.kategori,
          satuan_baku: km.satuanBaku,
          is_teregulasi: km.isTeregulasi ? 1 : 0,
          aktif: km.aktif ? 1 : 0,
          updated_at: toClickHouseDateTime64(km.updatedAt),
        })),
        chOpts,
      );
    }

    const sinceBarang = getEffectiveSince(wmMap, STREAM_NAMES.barang, isFull);
    const brgRows = await db
      .select({
        id: schema.barang.id,
        kopdesId: schema.barang.kopdesId,
        komoditasId: schema.barang.komoditasReferensiId,
        kodeSku: schema.barang.kodeSku,
        nama: schema.barang.nama,
        kategori: schema.barang.kategori,
        satuan: schema.barang.satuan,
        hargaBeli: schema.barang.hargaBeli,
        hargaJual: schema.barang.hargaJual,
        teregulasi: schema.barang.teregulasi,
        aktif: schema.barang.aktif,
        stokMinimum: schema.barang.stokMinimum,
        stokSaldo: schema.stok.saldo,
        barangUpdatedAt: schema.barang.updatedAt,
        stokUpdatedAt: schema.stok.updatedAt,
      })
      .from(schema.barang)
      .leftJoin(schema.stok, eq(schema.barang.id, schema.stok.barangId))
      .where(
        isFull
          ? undefined
          : or(gte(schema.barang.updatedAt, sinceBarang), gte(schema.stok.updatedAt, sinceBarang)),
      );

    if (brgRows.length > 0) {
      const chBarangRows = brgRows
        .map((b) => {
          const k = kopdesMap.get(b.kopdesId);
          if (!k) return null;
          const versionDt =
            b.stokUpdatedAt && b.stokUpdatedAt > b.barangUpdatedAt
              ? b.stokUpdatedAt
              : b.barangUpdatedAt;
          return {
            barang_id: b.id,
            kopdes_id: b.kopdesId,
            provinsi_kode: k.provinsiKode,
            kab_kota_kode: k.kabKotaKode,
            komoditas_id: b.komoditasId ?? null,
            kode_sku: b.kodeSku,
            nama: b.nama,
            kategori: b.kategori,
            satuan: b.satuan,
            harga_beli: Number(b.hargaBeli),
            harga_jual: Number(b.hargaJual),
            teregulasi: b.teregulasi ? 1 : 0,
            aktif: b.aktif ? 1 : 0,
            stok_saldo: Number(b.stokSaldo ?? 0),
            stok_minimum: Number(b.stokMinimum ?? 0),
            updated_at: toClickHouseDateTime64(versionDt),
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      counts.barang = await insertClickHouseRows(
        "analytics_internal.dim_barang",
        chBarangRows,
        chOpts,
      );
    }

    // -------------------------------------------------------------------------
    // 2. analytics_public.fact_harga_harian (HANYA kolom publik — BR-10!)
    // -------------------------------------------------------------------------
    const sinceHarga = getEffectiveSince(wmMap, STREAM_NAMES.harga, isFull);
    const refPasar = alias(schema.hargaReferensi, "ref_pasar");
    const refAcuan = alias(schema.hargaReferensi, "ref_acuan");

    const hargaRows = await db
      .select({
        kopdesId: schema.perbandinganHarga.kopdesId,
        komoditasId: schema.perbandinganHarga.komoditasId,
        barangId: schema.perbandinganHarga.barangId,
        tanggal: schema.perbandinganHarga.tanggal,
        hargaKopdesBaku: schema.perbandinganHarga.hargaKopdesBaku,
        hargaPasar: schema.perbandinganHarga.hargaPasar,
        hargaAcuan: schema.perbandinganHarga.hargaAcuan,
        selisihPasarPersen: schema.perbandinganHarga.selisihPasarPersen,
        selisihAcuanPersen: schema.perbandinganHarga.selisihAcuanPersen,
        statusKewajaran: schema.perbandinganHarga.statusKewajaran,
        isStale: schema.perbandinganHarga.isStale,
        sumberPasar: refPasar.sumber,
        sumberAcuan: refAcuan.sumber,
        waktuPembaruan: schema.perbandinganHarga.waktuPembaruan,
      })
      .from(schema.perbandinganHarga)
      .leftJoin(refPasar, eq(schema.perbandinganHarga.hargaPasarId, refPasar.id))
      .leftJoin(refAcuan, eq(schema.perbandinganHarga.hargaAcuanId, refAcuan.id))
      .where(isFull ? undefined : gte(schema.perbandinganHarga.waktuPembaruan, sinceHarga));

    if (hargaRows.length > 0) {
      const payload = hargaRows
        .map((r) => {
          const k = kopdesMap.get(r.kopdesId);
          if (!k) return null;
          return {
            provinsi_kode: k.provinsiKode,
            kab_kota_kode: k.kabKotaKode,
            kopdes_id: r.kopdesId,
            komoditas_id: r.komoditasId ?? null,
            barang_id: r.barangId,
            tanggal: r.tanggal,
            harga_kopdes_baku: Number(r.hargaKopdesBaku),
            harga_pasar: r.hargaPasar !== null ? Number(r.hargaPasar) : null,
            harga_acuan: r.hargaAcuan !== null ? Number(r.hargaAcuan) : null,
            selisih_pasar_persen:
              r.selisihPasarPersen !== null ? Number(r.selisihPasarPersen) : null,
            selisih_acuan_persen:
              r.selisihAcuanPersen !== null ? Number(r.selisihAcuanPersen) : null,
            status_kewajaran: r.statusKewajaran,
            is_stale: r.isStale ? 1 : 0,
            sumber_pasar: r.sumberPasar ?? null,
            sumber_acuan: r.sumberAcuan ?? null,
            waktu_pembaruan: toClickHouseDateTime64(r.waktuPembaruan),
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      counts.harga_harian = await insertClickHouseRows(
        "analytics_public.fact_harga_harian",
        payload,
        { ...chOpts, database: "analytics_public" },
      );
    }

    // Track (kopdesId|periode) yang berubah untuk sinkronisasi kepatuhan & parity
    const touchedComplianceSlices = new Set<string>();
    const activePeriodes = new Set<string>([
      currentPeriodeWib(syncStamp),
      ...(options?.ensurePeriodes ?? []),
    ]);

    // -------------------------------------------------------------------------
    // 3. analytics_internal.fact_keuangan_bulanan
    // -------------------------------------------------------------------------
    const sinceKeu = getEffectiveSince(wmMap, STREAM_NAMES.keuangan, isFull);
    const affectedKeuSlices = new Set<string>();

    const [pemSlices, pengSlices, rabSlices, buktiSlices] = await Promise.all([
      db
        .selectDistinct({
          kopdesId: schema.pemasukan.kopdesId,
          periode: sql<string>`to_char(${schema.pemasukan.tanggal}::date, 'YYYY-MM')`,
        })
        .from(schema.pemasukan)
        .where(isFull ? undefined : gte(schema.pemasukan.createdAt, sinceKeu)),
      db
        .selectDistinct({
          kopdesId: schema.pengeluaran.kopdesId,
          periode: sql<string>`to_char(${schema.pengeluaran.tanggal}::date, 'YYYY-MM')`,
        })
        .from(schema.pengeluaran)
        .where(isFull ? undefined : gte(schema.pengeluaran.createdAt, sinceKeu)),
      db
        .selectDistinct({
          kopdesId: schema.anggaran.kopdesId,
          periode: schema.anggaran.periode,
        })
        .from(schema.anggaran)
        .where(isFull ? undefined : gte(schema.anggaran.updatedAt, sinceKeu)),
      db
        .selectDistinct({
          kopdesId: schema.pengeluaran.kopdesId,
          periode: sql<string>`to_char(${schema.pengeluaran.tanggal}::date, 'YYYY-MM')`,
        })
        .from(schema.buktiTransaksi)
        .innerJoin(
          schema.pengeluaran,
          or(
            eq(schema.buktiTransaksi.pengeluaranId, schema.pengeluaran.id),
            eq(schema.buktiTransaksi.pembelianId, schema.pengeluaran.pembelianId),
          ),
        )
        .where(
          isFull
            ? undefined
            : or(
                gte(schema.buktiTransaksi.createdAt, sinceKeu),
                gte(schema.buktiTransaksi.waktuVerifikasi, sinceKeu),
              ),
        ),
    ]);

    for (const s of [...pemSlices, ...pengSlices, ...rabSlices, ...buktiSlices]) {
      const key = `${s.kopdesId}|${s.periode}`;
      affectedKeuSlices.add(key);
      touchedComplianceSlices.add(key);
      activePeriodes.add(s.periode);
    }

    if (affectedKeuSlices.size > 0) {
      const sliceKopdesIds = [...new Set([...affectedKeuSlices].map((k) => k.split("|")[0] ?? ""))];
      const slicePeriodes = [...new Set([...affectedKeuSlices].map((k) => k.split("|")[1] ?? ""))];

      const [pemAgg, pengAgg, rabAgg, validBuktiAgg] = await Promise.all([
        db
          .select({
            kopdesId: schema.pemasukan.kopdesId,
            periode: sql<string>`to_char(${schema.pemasukan.tanggal}::date, 'YYYY-MM')`,
            total: sql<number>`COALESCE(SUM(${schema.pemasukan.nominal}), 0)`,
            cnt: sql<number>`COUNT(*)`,
          })
          .from(schema.pemasukan)
          .where(
            and(
              inArray(schema.pemasukan.kopdesId, sliceKopdesIds),
              sql`to_char(${schema.pemasukan.tanggal}::date, 'YYYY-MM') IN (${sql.join(
                slicePeriodes.map((p) => sql`${p}`),
                sql`, `,
              )})`,
            ),
          )
          .groupBy(
            schema.pemasukan.kopdesId,
            sql`to_char(${schema.pemasukan.tanggal}::date, 'YYYY-MM')`,
          ),
        db
          .select({
            kopdesId: schema.pengeluaran.kopdesId,
            periode: sql<string>`to_char(${schema.pengeluaran.tanggal}::date, 'YYYY-MM')`,
            kategori: schema.pengeluaran.kategori,
            total: sql<number>`COALESCE(SUM(${schema.pengeluaran.nominal}), 0)`,
            cnt: sql<number>`COUNT(*)`,
            tanpaBukti: sql<number>`COUNT(*) FILTER (WHERE ${schema.pengeluaran.entriKoreksi} = false AND ${schema.pengeluaran.statusBukti} = 'TANPA_BUKTI')`,
          })
          .from(schema.pengeluaran)
          .where(
            and(
              inArray(schema.pengeluaran.kopdesId, sliceKopdesIds),
              sql`to_char(${schema.pengeluaran.tanggal}::date, 'YYYY-MM') IN (${sql.join(
                slicePeriodes.map((p) => sql`${p}`),
                sql`, `,
              )})`,
            ),
          )
          .groupBy(
            schema.pengeluaran.kopdesId,
            sql`to_char(${schema.pengeluaran.tanggal}::date, 'YYYY-MM')`,
            schema.pengeluaran.kategori,
          ),
        db
          .select({
            kopdesId: schema.anggaran.kopdesId,
            periode: schema.anggaran.periode,
            kategori: schema.anggaran.kategori,
            total: sql<number>`COALESCE(SUM(${schema.anggaran.nominal}), 0)`,
          })
          .from(schema.anggaran)
          .where(
            and(
              inArray(schema.anggaran.kopdesId, sliceKopdesIds),
              inArray(schema.anggaran.periode, slicePeriodes),
            ),
          )
          .groupBy(schema.anggaran.kopdesId, schema.anggaran.periode, schema.anggaran.kategori),
        db
          .select({
            kopdesId: schema.pengeluaran.kopdesId,
            periode: sql<string>`to_char(${schema.pengeluaran.tanggal}::date, 'YYYY-MM')`,
            kategori: schema.pengeluaran.kategori,
            validCnt: sql<number>`COUNT(DISTINCT ${schema.pengeluaran.id})`,
          })
          .from(schema.pengeluaran)
          .innerJoin(
            schema.buktiTransaksi,
            and(
              eq(schema.buktiTransaksi.statusVerifikasi, "VALID"),
              or(
                eq(schema.buktiTransaksi.pengeluaranId, schema.pengeluaran.id),
                eq(schema.buktiTransaksi.pembelianId, schema.pengeluaran.pembelianId),
              ),
            ),
          )
          .where(
            and(
              eq(schema.pengeluaran.entriKoreksi, false),
              inArray(schema.pengeluaran.kopdesId, sliceKopdesIds),
              sql`to_char(${schema.pengeluaran.tanggal}::date, 'YYYY-MM') IN (${sql.join(
                slicePeriodes.map((p) => sql`${p}`),
                sql`, `,
              )})`,
            ),
          )
          .groupBy(
            schema.pengeluaran.kopdesId,
            sql`to_char(${schema.pengeluaran.tanggal}::date, 'YYYY-MM')`,
            schema.pengeluaran.kategori,
          ),
      ]);

      const pemMap = new Map(
        pemAgg.map((r) => [
          `${r.kopdesId}|${r.periode}`,
          { total: Number(r.total), cnt: Number(r.cnt) },
        ]),
      );
      const pengMap = new Map(
        pengAgg.map((r) => [
          `${r.kopdesId}|${r.periode}|${r.kategori}`,
          { total: Number(r.total), cnt: Number(r.cnt), tanpaBukti: Number(r.tanpaBukti) },
        ]),
      );
      const rabMap = new Map(
        rabAgg.map((r) => [`${r.kopdesId}|${r.periode}|${r.kategori}`, Number(r.total)]),
      );
      const validMap = new Map(
        validBuktiAgg.map((r) => [`${r.kopdesId}|${r.periode}|${r.kategori}`, Number(r.validCnt)]),
      );

      const keuRows: Array<Record<string, unknown>> = [];
      for (const slice of affectedKeuSlices) {
        const [kopdesId, periode] = slice.split("|");
        if (!kopdesId || !periode) continue;
        const k = kopdesMap.get(kopdesId);
        if (!k) continue;

        const pem = pemMap.get(slice) ?? { total: 0, cnt: 0 };
        keuRows.push({
          provinsi_kode: k.provinsiKode,
          kab_kota_kode: k.kabKotaKode,
          kopdes_id: kopdesId,
          periode,
          kategori: "PEMASUKAN",
          rab_nominal: 0,
          pengeluaran_nominal: 0,
          pemasukan_nominal: pem.total,
          jumlah_transaksi: pem.cnt,
          jumlah_tanpa_bukti: 0,
          jumlah_bukti_valid: 0,
          updated_at: syncStampCh,
        });

        for (const kat of KATEGORI_PENGELUARAN_VALUES) {
          const catKey = `${kopdesId}|${periode}|${kat}`;
          const peng = pengMap.get(catKey) ?? { total: 0, cnt: 0, tanpaBukti: 0 };
          const rab = rabMap.get(catKey) ?? 0;
          const validCnt = validMap.get(catKey) ?? 0;
          // Pada full backfill lewati kategori kosong; pada incremental tetap tulis 0 agar replace aman
          if (isFull && peng.total === 0 && peng.cnt === 0 && rab === 0 && validCnt === 0) {
            continue;
          }
          keuRows.push({
            provinsi_kode: k.provinsiKode,
            kab_kota_kode: k.kabKotaKode,
            kopdes_id: kopdesId,
            periode,
            kategori: kat,
            rab_nominal: rab,
            pengeluaran_nominal: peng.total,
            pemasukan_nominal: 0,
            jumlah_transaksi: peng.cnt,
            jumlah_tanpa_bukti: peng.tanpaBukti,
            jumlah_bukti_valid: validCnt,
            updated_at: syncStampCh,
          });
        }
      }

      counts.keuangan_bulanan = await insertClickHouseRows(
        "analytics_internal.fact_keuangan_bulanan",
        keuRows,
        chOpts,
      );
    }

    // -------------------------------------------------------------------------
    // 4. analytics_internal.fact_penjualan_harian
    // -------------------------------------------------------------------------
    const sincePenj = getEffectiveSince(wmMap, STREAM_NAMES.penjualan, isFull);
    const affectedPenjSlices = await db
      .selectDistinct({
        kopdesId: schema.transaksiPenjualan.kopdesId,
        tanggal: sql<string>`to_char(${schema.transaksiPenjualan.waktuTransaksi} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`,
      })
      .from(schema.transaksiPenjualan)
      .where(
        isFull
          ? undefined
          : or(
              gte(schema.transaksiPenjualan.syncedAt, sincePenj),
              gte(schema.transaksiPenjualan.voidWaktu, sincePenj),
            ),
      );

    if (affectedPenjSlices.length > 0) {
      for (const s of affectedPenjSlices) {
        const periode = s.tanggal.slice(0, 7);
        touchedComplianceSlices.add(`${s.kopdesId}|${periode}`);
        activePeriodes.add(periode);
      }

      const penjKopdesIds = [...new Set(affectedPenjSlices.map((s) => s.kopdesId))];
      const penjDates = [...new Set(affectedPenjSlices.map((s) => s.tanggal))];
      const allowedSet = new Set(affectedPenjSlices.map((s) => `${s.kopdesId}|${s.tanggal}`));

      const penjAgg = await db
        .select({
          kopdesId: schema.transaksiPenjualan.kopdesId,
          tanggal: sql<string>`to_char(${schema.transaksiPenjualan.waktuTransaksi} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`,
          metodeBayar: schema.transaksiPenjualan.metodeBayar,
          jumlahTrx: sql<number>`COUNT(*)`,
          jumlahVoid: sql<number>`COUNT(*) FILTER (WHERE ${schema.transaksiPenjualan.status} = 'VOID')`,
          jumlahOverride: sql<number>`COUNT(*) FILTER (WHERE ${schema.transaksiPenjualan.hasOverride} = true)`,
          omzetNeto: sql<number>`COALESCE(SUM(CASE WHEN ${schema.transaksiPenjualan.status} = 'NORMAL' THEN ${schema.transaksiPenjualan.total} ELSE 0 END), 0)`,
          totalDiskon: sql<number>`COALESCE(SUM(CASE WHEN ${schema.transaksiPenjualan.status} = 'NORMAL' THEN ${schema.transaksiPenjualan.totalDiskon} ELSE 0 END), 0)`,
          totalPpn: sql<number>`COALESCE(SUM(CASE WHEN ${schema.transaksiPenjualan.status} = 'NORMAL' THEN ${schema.transaksiPenjualan.totalPpn} ELSE 0 END), 0)`,
        })
        .from(schema.transaksiPenjualan)
        .where(
          and(
            inArray(schema.transaksiPenjualan.kopdesId, penjKopdesIds),
            sql`to_char(${schema.transaksiPenjualan.waktuTransaksi} AT TIME ZONE 'UTC', 'YYYY-MM-DD') IN (${sql.join(
              penjDates.map((d) => sql`${d}`),
              sql`, `,
            )})`,
          ),
        )
        .groupBy(
          schema.transaksiPenjualan.kopdesId,
          sql`to_char(${schema.transaksiPenjualan.waktuTransaksi} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`,
          schema.transaksiPenjualan.metodeBayar,
        );

      const penjRows = penjAgg
        .filter((r) => allowedSet.has(`${r.kopdesId}|${r.tanggal}`))
        .map((r) => {
          const k = kopdesMap.get(r.kopdesId);
          if (!k) return null;
          return {
            provinsi_kode: k.provinsiKode,
            kab_kota_kode: k.kabKotaKode,
            kopdes_id: r.kopdesId,
            tanggal: r.tanggal,
            metode_bayar: r.metodeBayar,
            jumlah_trx: Number(r.jumlahTrx),
            jumlah_void: Number(r.jumlahVoid),
            jumlah_override: Number(r.jumlahOverride),
            omzet_neto: Number(r.omzetNeto),
            total_diskon: Number(r.totalDiskon),
            total_ppn: Number(r.totalPpn),
            updated_at: syncStampCh,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      counts.penjualan_harian = await insertClickHouseRows(
        "analytics_internal.fact_penjualan_harian",
        penjRows,
        chOpts,
      );

      // -----------------------------------------------------------------------
      // 4b. analytics_internal.fact_penjualan_item_harian (hanya status NORMAL)
      // -----------------------------------------------------------------------
      const itemAgg = await db
        .select({
          kopdesId: schema.transaksiPenjualan.kopdesId,
          tanggal: sql<string>`to_char(${schema.transaksiPenjualan.waktuTransaksi} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`,
          barangId: schema.detailPenjualan.barangId,
          komoditasId: schema.barang.komoditasReferensiId,
          kodeSku: sql<string>`MAX(${schema.detailPenjualan.kodeSkuSnapshot})`,
          namaBarang: sql<string>`MAX(${schema.detailPenjualan.namaBarangSnapshot})`,
          kategori: schema.barang.kategori,
          satuan: sql<string>`MAX(${schema.detailPenjualan.satuanSnapshot})`,
          teregulasi: sql<boolean>`BOOL_OR(${schema.detailPenjualan.teregulasiSnapshot})`,
          qtyTerjual: sql<number>`COALESCE(SUM(${schema.detailPenjualan.jumlah}), 0)`,
          omzetNeto: sql<number>`COALESCE(SUM(${schema.detailPenjualan.subtotal}), 0)`,
          omzetPromo: sql<number>`COALESCE(SUM(CASE WHEN ${schema.detailPenjualan.promoId} IS NOT NULL OR ${schema.detailPenjualan.diskonSatuan} > 0 THEN ${schema.detailPenjualan.subtotal} ELSE 0 END), 0)`,
          totalDiskon: sql<number>`COALESCE(SUM(ROUND(${schema.detailPenjualan.diskonSatuan} * ${schema.detailPenjualan.jumlah})), 0)`,
          jumlahTrxItem: sql<number>`COUNT(*)`,
          jumlahTrxPromo: sql<number>`COUNT(*) FILTER (WHERE ${schema.detailPenjualan.promoId} IS NOT NULL OR ${schema.detailPenjualan.diskonSatuan} > 0)`,
        })
        .from(schema.detailPenjualan)
        .innerJoin(
          schema.transaksiPenjualan,
          eq(schema.detailPenjualan.transaksiId, schema.transaksiPenjualan.id),
        )
        .innerJoin(schema.barang, eq(schema.detailPenjualan.barangId, schema.barang.id))
        .where(
          and(
            eq(schema.transaksiPenjualan.status, "NORMAL"),
            inArray(schema.transaksiPenjualan.kopdesId, penjKopdesIds),
            sql`to_char(${schema.transaksiPenjualan.waktuTransaksi} AT TIME ZONE 'UTC', 'YYYY-MM-DD') IN (${sql.join(
              penjDates.map((d) => sql`${d}`),
              sql`, `,
            )})`,
          ),
        )
        .groupBy(
          schema.transaksiPenjualan.kopdesId,
          sql`to_char(${schema.transaksiPenjualan.waktuTransaksi} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`,
          schema.detailPenjualan.barangId,
          schema.barang.komoditasReferensiId,
          schema.barang.kategori,
        );

      const itemBucketMap = new Map<string, Record<string, unknown>>();
      for (const r of itemAgg) {
        if (!allowedSet.has(`${r.kopdesId}|${r.tanggal}`)) continue;
        const k = kopdesMap.get(r.kopdesId);
        if (!k) continue;
        itemBucketMap.set(`${r.kopdesId}|${r.tanggal}|${r.barangId}`, {
          provinsi_kode: k.provinsiKode,
          kab_kota_kode: k.kabKotaKode,
          kopdes_id: r.kopdesId,
          tanggal: r.tanggal,
          barang_id: r.barangId,
          komoditas_id: r.komoditasId ?? null,
          kode_sku: r.kodeSku,
          nama_barang: r.namaBarang,
          kategori: r.kategori,
          satuan: r.satuan,
          teregulasi: r.teregulasi ? 1 : 0,
          qty_terjual: Number(r.qtyTerjual ?? 0),
          omzet_neto: Math.round(Number(r.omzetNeto ?? 0)),
          omzet_promo: Math.round(Number(r.omzetPromo ?? 0)),
          total_diskon: Math.round(Number(r.totalDiskon ?? 0)),
          jumlah_trx_item: Number(r.jumlahTrxItem ?? 0),
          jumlah_trx_promo: Number(r.jumlahTrxPromo ?? 0),
          updated_at: syncStampCh,
        });
      }

      // Pada mode incremental, nol-kan item lama yang seluruh transaksinya di-VOID
      if (!isFull) {
        const existingItems = await queryInternalClickHouse<{
          kopdes_id_str: string;
          tanggal_str: string;
          barang_id_str: string;
          latest_sku: string;
          latest_nama: string;
          latest_kategori: string;
          latest_satuan: string;
          latest_komoditas: string | null;
          latest_teregulasi: number;
          latest_qty: string | number;
        }>(
          `
          SELECT
            toString(kopdes_id) AS kopdes_id_str,
            toString(tanggal) AS tanggal_str,
            toString(barang_id) AS barang_id_str,
            argMax(kode_sku, updated_at) AS latest_sku,
            argMax(nama_barang, updated_at) AS latest_nama,
            argMax(kategori, updated_at) AS latest_kategori,
            argMax(satuan, updated_at) AS latest_satuan,
            argMax(komoditas_id, updated_at) AS latest_komoditas,
            argMax(teregulasi, updated_at) AS latest_teregulasi,
            argMax(qty_terjual, updated_at) AS latest_qty
          FROM analytics_internal.fact_penjualan_item_harian
          WHERE kopdes_id IN {kopdesIds:Array(UUID)}
            AND toString(tanggal) IN {dates:Array(String)}
          GROUP BY kopdes_id, tanggal, barang_id
          HAVING latest_qty > 0
          `,
          { kopdesIds: penjKopdesIds, dates: penjDates },
          chOpts,
        );
        for (const old of existingItems) {
          if (!allowedSet.has(`${old.kopdes_id_str}|${old.tanggal_str}`)) continue;
          const key = `${old.kopdes_id_str}|${old.tanggal_str}|${old.barang_id_str}`;
          if (!itemBucketMap.has(key)) {
            const k = kopdesMap.get(old.kopdes_id_str);
            if (!k) continue;
            itemBucketMap.set(key, {
              provinsi_kode: k.provinsiKode,
              kab_kota_kode: k.kabKotaKode,
              kopdes_id: old.kopdes_id_str,
              tanggal: old.tanggal_str,
              barang_id: old.barang_id_str,
              komoditas_id: old.latest_komoditas ?? null,
              kode_sku: old.latest_sku,
              nama_barang: old.latest_nama,
              kategori: old.latest_kategori,
              satuan: old.latest_satuan,
              teregulasi: Number(old.latest_teregulasi ?? 0),
              qty_terjual: 0,
              omzet_neto: 0,
              omzet_promo: 0,
              total_diskon: 0,
              jumlah_trx_item: 0,
              jumlah_trx_promo: 0,
              updated_at: syncStampCh,
            });
          }
        }
      }

      counts.penjualan_item_harian = await insertClickHouseRows(
        "analytics_internal.fact_penjualan_item_harian",
        [...itemBucketMap.values()],
        chOpts,
      );
    }

    // -------------------------------------------------------------------------
    // 4c. analytics_internal.fact_penjualan_jam (zona waktu lokal Kopdes!)
    // -------------------------------------------------------------------------
    const sinceJam = getEffectiveSince(wmMap, STREAM_NAMES.penjualanJam, isFull);
    const affectedJamSlices = await db
      .selectDistinct({
        kopdesId: schema.transaksiPenjualan.kopdesId,
        tanggal: sql<string>`to_char(${schema.transaksiPenjualan.waktuTransaksi} AT TIME ZONE ${schema.kopdes.zonaWaktu}::text, 'YYYY-MM-DD')`,
      })
      .from(schema.transaksiPenjualan)
      .innerJoin(schema.kopdes, eq(schema.transaksiPenjualan.kopdesId, schema.kopdes.id))
      .where(
        isFull
          ? undefined
          : or(
              gte(schema.transaksiPenjualan.syncedAt, sinceJam),
              gte(schema.transaksiPenjualan.voidWaktu, sinceJam),
            ),
      );

    if (affectedJamSlices.length > 0) {
      const jamKopdesIds = [...new Set(affectedJamSlices.map((s) => s.kopdesId))];
      const jamDates = [...new Set(affectedJamSlices.map((s) => s.tanggal))];
      const jamAllowed = new Set(affectedJamSlices.map((s) => `${s.kopdesId}|${s.tanggal}`));

      const jamAgg = await db
        .select({
          kopdesId: schema.transaksiPenjualan.kopdesId,
          tanggal: sql<string>`to_char(${schema.transaksiPenjualan.waktuTransaksi} AT TIME ZONE ${schema.kopdes.zonaWaktu}::text, 'YYYY-MM-DD')`,
          hariMinggu: sql<number>`EXTRACT(DOW FROM (${schema.transaksiPenjualan.waktuTransaksi} AT TIME ZONE ${schema.kopdes.zonaWaktu}::text))::int`,
          jamLokal: sql<number>`EXTRACT(HOUR FROM (${schema.transaksiPenjualan.waktuTransaksi} AT TIME ZONE ${schema.kopdes.zonaWaktu}::text))::int`,
          jumlahTrx: sql<number>`COUNT(*)`,
          omzetNeto: sql<number>`COALESCE(SUM(${schema.transaksiPenjualan.total}), 0)`,
        })
        .from(schema.transaksiPenjualan)
        .innerJoin(schema.kopdes, eq(schema.transaksiPenjualan.kopdesId, schema.kopdes.id))
        .where(
          and(
            eq(schema.transaksiPenjualan.status, "NORMAL"),
            inArray(schema.transaksiPenjualan.kopdesId, jamKopdesIds),
            sql`to_char(${schema.transaksiPenjualan.waktuTransaksi} AT TIME ZONE ${schema.kopdes.zonaWaktu}::text, 'YYYY-MM-DD') IN (${sql.join(
              jamDates.map((d) => sql`${d}`),
              sql`, `,
            )})`,
          ),
        )
        .groupBy(
          schema.transaksiPenjualan.kopdesId,
          sql`to_char(${schema.transaksiPenjualan.waktuTransaksi} AT TIME ZONE ${schema.kopdes.zonaWaktu}::text, 'YYYY-MM-DD')`,
          sql`EXTRACT(DOW FROM (${schema.transaksiPenjualan.waktuTransaksi} AT TIME ZONE ${schema.kopdes.zonaWaktu}::text))::int`,
          sql`EXTRACT(HOUR FROM (${schema.transaksiPenjualan.waktuTransaksi} AT TIME ZONE ${schema.kopdes.zonaWaktu}::text))::int`,
        );

      const jamBucketMap = new Map<string, Record<string, unknown>>();
      for (const r of jamAgg) {
        if (!jamAllowed.has(`${r.kopdesId}|${r.tanggal}`)) continue;
        const k = kopdesMap.get(r.kopdesId);
        if (!k) continue;
        jamBucketMap.set(`${r.kopdesId}|${r.tanggal}|${r.jamLokal}`, {
          provinsi_kode: k.provinsiKode,
          kab_kota_kode: k.kabKotaKode,
          kopdes_id: r.kopdesId,
          tanggal: r.tanggal,
          hari_minggu: Number(r.hariMinggu),
          jam_lokal: Number(r.jamLokal),
          jumlah_trx: Number(r.jumlahTrx),
          omzet_neto: Math.round(Number(r.omzetNeto ?? 0)),
          updated_at: syncStampCh,
        });
      }

      if (!isFull) {
        const existingJam = await queryInternalClickHouse<{
          kopdes_id_str: string;
          tanggal_str: string;
          hari_minggu: number;
          jam_lokal: number;
          latest_trx: string | number;
        }>(
          `
          SELECT
            toString(kopdes_id) AS kopdes_id_str,
            toString(tanggal) AS tanggal_str,
            argMax(hari_minggu, updated_at) AS hari_minggu,
            jam_lokal,
            argMax(jumlah_trx, updated_at) AS latest_trx
          FROM analytics_internal.fact_penjualan_jam
          WHERE kopdes_id IN {kopdesIds:Array(UUID)}
            AND toString(tanggal) IN {dates:Array(String)}
          GROUP BY kopdes_id, tanggal, jam_lokal
          HAVING latest_trx > 0
          `,
          { kopdesIds: jamKopdesIds, dates: jamDates },
          chOpts,
        );
        for (const old of existingJam) {
          if (!jamAllowed.has(`${old.kopdes_id_str}|${old.tanggal_str}`)) continue;
          const key = `${old.kopdes_id_str}|${old.tanggal_str}|${old.jam_lokal}`;
          if (!jamBucketMap.has(key)) {
            const k = kopdesMap.get(old.kopdes_id_str);
            if (!k) continue;
            jamBucketMap.set(key, {
              provinsi_kode: k.provinsiKode,
              kab_kota_kode: k.kabKotaKode,
              kopdes_id: old.kopdes_id_str,
              tanggal: old.tanggal_str,
              hari_minggu: Number(old.hari_minggu),
              jam_lokal: Number(old.jam_lokal),
              jumlah_trx: 0,
              omzet_neto: 0,
              updated_at: syncStampCh,
            });
          }
        }
      }

      counts.penjualan_jam = await insertClickHouseRows(
        "analytics_internal.fact_penjualan_jam",
        [...jamBucketMap.values()],
        chOpts,
      );
    }

    // -------------------------------------------------------------------------
    // 4d. analytics_internal.fact_pembelian_harian & fact_pembelian_item_harian
    // -------------------------------------------------------------------------
    const sincePemb = getEffectiveSince(wmMap, STREAM_NAMES.pembelian, isFull);
    const affectedPembSlices = await db
      .selectDistinct({
        kopdesId: schema.pembelian.kopdesId,
        tanggal: sql<string>`to_char(${schema.pembelian.waktuPembelian} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`,
      })
      .from(schema.pembelian)
      .innerJoin(schema.pemasok, eq(schema.pembelian.pemasokId, schema.pemasok.id))
      .where(
        isFull
          ? undefined
          : or(gte(schema.pembelian.syncedAt, sincePemb), gte(schema.pemasok.updatedAt, sincePemb)),
      );

    if (affectedPembSlices.length > 0) {
      const pembKopdesIds = [...new Set(affectedPembSlices.map((s) => s.kopdesId))];
      const pembDates = [...new Set(affectedPembSlices.map((s) => s.tanggal))];
      const pembAllowed = new Set(affectedPembSlices.map((s) => `${s.kopdesId}|${s.tanggal}`));

      const [pembAgg, pembItemMetrics, pembItemAgg] = await Promise.all([
        db
          .select({
            kopdesId: schema.pembelian.kopdesId,
            tanggal: sql<string>`to_char(${schema.pembelian.waktuPembelian} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`,
            pemasokId: schema.pembelian.pemasokId,
            pemasokNama: schema.pemasok.nama,
            sumberBayar: schema.pembelian.sumberBayar,
            jumlahPo: sql<number>`COUNT(*)`,
            totalPembelian: sql<number>`COALESCE(SUM(${schema.pembelian.total}), 0)`,
            jumlahTanpaBukti: sql<number>`COUNT(*) FILTER (WHERE ${schema.pembelian.statusBukti} = 'TANPA_BUKTI')`,
          })
          .from(schema.pembelian)
          .innerJoin(schema.pemasok, eq(schema.pembelian.pemasokId, schema.pemasok.id))
          .where(
            and(
              inArray(schema.pembelian.kopdesId, pembKopdesIds),
              sql`to_char(${schema.pembelian.waktuPembelian} AT TIME ZONE 'UTC', 'YYYY-MM-DD') IN (${sql.join(
                pembDates.map((d) => sql`${d}`),
                sql`, `,
              )})`,
            ),
          )
          .groupBy(
            schema.pembelian.kopdesId,
            sql`to_char(${schema.pembelian.waktuPembelian} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`,
            schema.pembelian.pemasokId,
            schema.pemasok.nama,
            schema.pembelian.sumberBayar,
          ),
        db
          .select({
            kopdesId: schema.pembelian.kopdesId,
            tanggal: sql<string>`to_char(${schema.pembelian.waktuPembelian} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`,
            pemasokId: schema.pembelian.pemasokId,
            sumberBayar: schema.pembelian.sumberBayar,
            jumlahItem: sql<number>`COUNT(${schema.detailPembelian.id})`,
            jumlahMarginTipis: sql<number>`COUNT(*) FILTER (WHERE ${schema.detailPembelian.isMarginTipis} = true)`,
          })
          .from(schema.detailPembelian)
          .innerJoin(schema.pembelian, eq(schema.detailPembelian.pembelianId, schema.pembelian.id))
          .where(
            and(
              inArray(schema.pembelian.kopdesId, pembKopdesIds),
              sql`to_char(${schema.pembelian.waktuPembelian} AT TIME ZONE 'UTC', 'YYYY-MM-DD') IN (${sql.join(
                pembDates.map((d) => sql`${d}`),
                sql`, `,
              )})`,
            ),
          )
          .groupBy(
            schema.pembelian.kopdesId,
            sql`to_char(${schema.pembelian.waktuPembelian} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`,
            schema.pembelian.pemasokId,
            schema.pembelian.sumberBayar,
          ),
        db
          .select({
            kopdesId: schema.pembelian.kopdesId,
            tanggal: sql<string>`to_char(${schema.pembelian.waktuPembelian} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`,
            barangId: schema.detailPembelian.barangId,
            namaBarang: schema.barang.nama,
            kategori: schema.barang.kategori,
            satuan: schema.barang.satuan,
            qtyDibeli: sql<number>`COALESCE(SUM(${schema.detailPembelian.jumlah}), 0)`,
            totalPembelian: sql<number>`COALESCE(SUM(${schema.detailPembelian.subtotal}), 0)`,
            hargaBeliMin: sql<number>`MIN(${schema.detailPembelian.hargaBeliSatuan})`,
            hargaBeliMax: sql<number>`MAX(${schema.detailPembelian.hargaBeliSatuan})`,
            hargaBeliAvg: sql<number>`ROUND(AVG(${schema.detailPembelian.hargaBeliSatuan}))`,
            hargaJualAkhir: sql<number>`MAX(${schema.detailPembelian.hargaJualSaatItu})`,
            jumlahMarginTipis: sql<number>`COUNT(*) FILTER (WHERE ${schema.detailPembelian.isMarginTipis} = true)`,
            jumlahBaris: sql<number>`COUNT(*)`,
          })
          .from(schema.detailPembelian)
          .innerJoin(schema.pembelian, eq(schema.detailPembelian.pembelianId, schema.pembelian.id))
          .innerJoin(schema.barang, eq(schema.detailPembelian.barangId, schema.barang.id))
          .where(
            and(
              inArray(schema.pembelian.kopdesId, pembKopdesIds),
              sql`to_char(${schema.pembelian.waktuPembelian} AT TIME ZONE 'UTC', 'YYYY-MM-DD') IN (${sql.join(
                pembDates.map((d) => sql`${d}`),
                sql`, `,
              )})`,
            ),
          )
          .groupBy(
            schema.pembelian.kopdesId,
            sql`to_char(${schema.pembelian.waktuPembelian} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`,
            schema.detailPembelian.barangId,
            schema.barang.nama,
            schema.barang.kategori,
            schema.barang.satuan,
          ),
      ]);

      const metricsMap = new Map(
        pembItemMetrics.map((m) => [
          `${m.kopdesId}|${m.tanggal}|${m.pemasokId}|${m.sumberBayar}`,
          {
            jumlahItem: Number(m.jumlahItem ?? 0),
            jumlahMarginTipis: Number(m.jumlahMarginTipis ?? 0),
          },
        ]),
      );

      const chPembRows = pembAgg
        .filter((r) => pembAllowed.has(`${r.kopdesId}|${r.tanggal}`))
        .map((r) => {
          const k = kopdesMap.get(r.kopdesId);
          if (!k) return null;
          const m = metricsMap.get(
            `${r.kopdesId}|${r.tanggal}|${r.pemasokId}|${r.sumberBayar}`,
          ) ?? {
            jumlahItem: 0,
            jumlahMarginTipis: 0,
          };
          return {
            provinsi_kode: k.provinsiKode,
            kab_kota_kode: k.kabKotaKode,
            kopdes_id: r.kopdesId,
            tanggal: r.tanggal,
            pemasok_id: r.pemasokId,
            pemasok_nama: r.pemasokNama,
            sumber_bayar: r.sumberBayar,
            jumlah_po: Number(r.jumlahPo ?? 0),
            total_pembelian: Math.round(Number(r.totalPembelian ?? 0)),
            jumlah_item: m.jumlahItem,
            jumlah_margin_tipis: m.jumlahMarginTipis,
            jumlah_tanpa_bukti: Number(r.jumlahTanpaBukti ?? 0),
            updated_at: syncStampCh,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      const chPembItemRows = pembItemAgg
        .filter((r) => pembAllowed.has(`${r.kopdesId}|${r.tanggal}`))
        .map((r) => {
          const k = kopdesMap.get(r.kopdesId);
          if (!k) return null;
          return {
            provinsi_kode: k.provinsiKode,
            kab_kota_kode: k.kabKotaKode,
            kopdes_id: r.kopdesId,
            tanggal: r.tanggal,
            barang_id: r.barangId,
            nama_barang: r.namaBarang,
            kategori: r.kategori,
            satuan: r.satuan,
            qty_dibeli: Number(r.qtyDibeli ?? 0),
            total_pembelian: Math.round(Number(r.totalPembelian ?? 0)),
            harga_beli_min: Math.round(Number(r.hargaBeliMin ?? 0)),
            harga_beli_max: Math.round(Number(r.hargaBeliMax ?? 0)),
            harga_beli_avg: Math.round(Number(r.hargaBeliAvg ?? 0)),
            harga_jual_akhir: Math.round(Number(r.hargaJualAkhir ?? 0)),
            jumlah_margin_tipis: Number(r.jumlahMarginTipis ?? 0),
            jumlah_baris: Number(r.jumlahBaris ?? 0),
            updated_at: syncStampCh,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      [counts.pembelian_harian, counts.pembelian_item_harian] = await Promise.all([
        insertClickHouseRows("analytics_internal.fact_pembelian_harian", chPembRows, chOpts),
        insertClickHouseRows(
          "analytics_internal.fact_pembelian_item_harian",
          chPembItemRows,
          chOpts,
        ),
      ]);
    }

    // -------------------------------------------------------------------------
    // 5. analytics_internal.fact_anomali_events & fact_anomali_ringkas
    // -------------------------------------------------------------------------
    const sinceAnom = getEffectiveSince(wmMap, STREAM_NAMES.anomali, isFull);
    const changedAnom = await db
      .select({
        id: schema.anomali.id,
        kopdesId: schema.anomali.kopdesId,
        jenis: schema.anomali.jenis,
        keparahan: schema.anomali.keparahan,
        status: schema.anomali.status,
        waktuDeteksi: schema.anomali.waktuDeteksi,
        updatedAt: schema.anomali.updatedAt,
      })
      .from(schema.anomali)
      .where(isFull ? undefined : gte(schema.anomali.updatedAt, sinceAnom));

    if (changedAnom.length > 0) {
      const eventRows = changedAnom
        .map((a) => {
          const k = kopdesMap.get(a.kopdesId);
          if (!k) return null;
          return {
            anomali_id: a.id,
            kopdes_id: a.kopdesId,
            provinsi_kode: k.provinsiKode,
            kab_kota_kode: k.kabKotaKode,
            jenis: a.jenis,
            keparahan: a.keparahan,
            status: a.status,
            waktu_deteksi: toClickHouseDateTime64(a.waktuDeteksi),
            updated_at: toClickHouseDateTime64(a.updatedAt),
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      counts.anomali_events = await insertClickHouseRows(
        "analytics_internal.fact_anomali_events",
        eventRows,
        chOpts,
      );

      // Re-agregasi slice (kopdes_id, periode) yang berubah agar transisi status tidak menyisakan hitungan basi
      const affectedAnomSlices = new Set<string>();
      for (const a of changedAnom) {
        const periode = a.waktuDeteksi.toISOString().slice(0, 7);
        const key = `${a.kopdesId}|${periode}`;
        affectedAnomSlices.add(key);
        touchedComplianceSlices.add(key);
        activePeriodes.add(periode);
      }

      const anomKopdesIds = [...new Set([...affectedAnomSlices].map((s) => s.split("|")[0] ?? ""))];
      const anomPeriodes = [...new Set([...affectedAnomSlices].map((s) => s.split("|")[1] ?? ""))];

      const pgAnomAgg = await db
        .select({
          kopdesId: schema.anomali.kopdesId,
          periode: sql<string>`to_char(${schema.anomali.waktuDeteksi} AT TIME ZONE 'UTC', 'YYYY-MM')`,
          jenis: schema.anomali.jenis,
          keparahan: schema.anomali.keparahan,
          status: schema.anomali.status,
          jumlah: sql<number>`COUNT(*)`,
        })
        .from(schema.anomali)
        .where(
          and(
            inArray(schema.anomali.kopdesId, anomKopdesIds),
            sql`to_char(${schema.anomali.waktuDeteksi} AT TIME ZONE 'UTC', 'YYYY-MM') IN (${sql.join(
              anomPeriodes.map((p) => sql`${p}`),
              sql`, `,
            )})`,
          ),
        )
        .groupBy(
          schema.anomali.kopdesId,
          sql`to_char(${schema.anomali.waktuDeteksi} AT TIME ZONE 'UTC', 'YYYY-MM')`,
          schema.anomali.jenis,
          schema.anomali.keparahan,
          schema.anomali.status,
        );

      const bucketMap = new Map<string, number>();
      for (const r of pgAnomAgg) {
        if (!affectedAnomSlices.has(`${r.kopdesId}|${r.periode}`)) continue;
        bucketMap.set(
          `${r.kopdesId}|${r.periode}|${r.jenis}|${r.keparahan}|${r.status}`,
          Number(r.jumlah),
        );
      }

      // Pada mode incremental, nol-kan kombinasi (jenis, keparahan, status) lama yang sudah pindah status
      if (!isFull) {
        const existingChBuckets = await queryInternalClickHouse<{
          kopdes_id_str: string;
          periode_str: string;
          jenis: string;
          keparahan: string;
          status: string;
          latest_jumlah: string | number;
        }>(
          `
          SELECT
            toString(kopdes_id) AS kopdes_id_str,
            toString(periode) AS periode_str,
            jenis,
            keparahan,
            status,
            argMax(jumlah, updated_at) AS latest_jumlah
          FROM analytics_internal.fact_anomali_ringkas
          WHERE kopdes_id IN {kopdesIds:Array(UUID)}
            AND toString(periode) IN {periodes:Array(String)}
          GROUP BY kopdes_id, periode, jenis, keparahan, status
          HAVING latest_jumlah > 0
          `,
          { kopdesIds: anomKopdesIds, periodes: anomPeriodes },
          chOpts,
        );
        for (const old of existingChBuckets) {
          if (!affectedAnomSlices.has(`${old.kopdes_id_str}|${old.periode_str}`)) continue;
          const bKey = `${old.kopdes_id_str}|${old.periode_str}|${old.jenis}|${old.keparahan}|${old.status}`;
          if (!bucketMap.has(bKey)) {
            bucketMap.set(bKey, 0);
          }
        }
      }

      const ringkasRows: Array<Record<string, unknown>> = [];
      for (const [bKey, jumlah] of bucketMap.entries()) {
        const [kopdesId, periode, jenis, keparahan, status] = bKey.split("|");
        if (!kopdesId || !periode || !jenis || !keparahan || !status) continue;
        const k = kopdesMap.get(kopdesId);
        if (!k) continue;
        ringkasRows.push({
          provinsi_kode: k.provinsiKode,
          kab_kota_kode: k.kabKotaKode,
          kopdes_id: kopdesId,
          periode,
          jenis,
          keparahan,
          status,
          jumlah,
          updated_at: syncStampCh,
        });
      }

      counts.anomali_ringkas = await insertClickHouseRows(
        "analytics_internal.fact_anomali_ringkas",
        ringkasRows,
        chOpts,
      );
    }

    // -------------------------------------------------------------------------
    // 6. analytics_internal.fact_kepatuhan_bulanan (BR-19 parity 100%)
    // -------------------------------------------------------------------------
    const sinceKep = getEffectiveSince(wmMap, STREAM_NAMES.kepatuhan, isFull);

    if (isFull) {
      const existingKepPeriodes = await db
        .selectDistinct({ periode: schema.indikatorKepatuhan.periode })
        .from(schema.indikatorKepatuhan);
      for (const p of existingKepPeriodes) activePeriodes.add(p.periode);

      // Pastikan skor kepatuhan mutakhir untuk seluruh Kopdes pada periode aktif (termasuk current WIB)
      for (const periode of activePeriodes) {
        await Promise.all(
          allKopdes.map((k) =>
            calculateAndPersistCompliance(db, { kopdesId: k.id, periode, now: syncStamp }),
          ),
        );
      }
    } else if (touchedComplianceSlices.size > 0 || (options?.ensurePeriodes?.length ?? 0) > 0) {
      for (const p of options?.ensurePeriodes ?? []) {
        for (const k of allKopdes) touchedComplianceSlices.add(`${k.id}|${p}`);
      }
      const slices = [...touchedComplianceSlices];
      for (let i = 0; i < slices.length; i += 10) {
        const batch = slices.slice(i, i + 10);
        await Promise.all(
          batch.map((slice) => {
            const [kopdesId, periode] = slice.split("|");
            if (!kopdesId || !periode) return Promise.resolve();
            return calculateAndPersistCompliance(db, { kopdesId, periode, now: syncStamp });
          }),
        );
      }
    }

    const kepRows = await db
      .select({
        kopdesId: schema.indikatorKepatuhan.kopdesId,
        periode: schema.indikatorKepatuhan.periode,
        skorTotal: schema.indikatorKepatuhan.skorTotal,
        kategori: schema.indikatorKepatuhan.kategori,
        skorBukti: schema.indikatorKepatuhan.skorBukti,
        skorSinkron: schema.indikatorKepatuhan.skorSinkron,
        skorAnomali: schema.indikatorKepatuhan.skorAnomali,
        skorRab: schema.indikatorKepatuhan.skorRab,
        dihitungPada: schema.indikatorKepatuhan.dihitungPada,
      })
      .from(schema.indikatorKepatuhan)
      .where(isFull ? undefined : gte(schema.indikatorKepatuhan.dihitungPada, sinceKep));

    if (kepRows.length > 0) {
      const chKepRows = kepRows
        .map((r) => {
          const k = kopdesMap.get(r.kopdesId);
          if (!k) return null;
          return {
            provinsi_kode: k.provinsiKode,
            kab_kota_kode: k.kabKotaKode,
            periode: r.periode,
            kopdes_id: r.kopdesId,
            skor_total: Number(r.skorTotal),
            kategori: r.kategori,
            skor_bukti: Number(r.skorBukti),
            skor_sinkron: Number(r.skorSinkron),
            skor_anomali: Number(r.skorAnomali),
            skor_rab: Number(r.skorRab),
            dihitung_pada: toClickHouseDateTime64(r.dihitungPada),
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      counts.kepatuhan_bulanan = await insertClickHouseRows(
        "analytics_internal.fact_kepatuhan_bulanan",
        chKepRows,
        chOpts,
      );
    }

    // Simpan watermark terbaru untuk seluruh 12 stream
    const watermarkNow = new Date();
    await saveWatermarks(
      [
        { streamName: STREAM_NAMES.kopdes, watermark: syncStamp, rowsSynced: counts.kopdes },
        { streamName: STREAM_NAMES.komoditas, watermark: syncStamp, rowsSynced: counts.komoditas },
        { streamName: STREAM_NAMES.barang, watermark: syncStamp, rowsSynced: counts.barang },
        { streamName: STREAM_NAMES.harga, watermark: syncStamp, rowsSynced: counts.harga_harian },
        {
          streamName: STREAM_NAMES.keuangan,
          watermark: syncStamp,
          rowsSynced: counts.keuangan_bulanan,
        },
        {
          streamName: STREAM_NAMES.penjualan,
          watermark: syncStamp,
          rowsSynced: counts.penjualan_harian,
        },
        {
          streamName: STREAM_NAMES.penjualanItem,
          watermark: syncStamp,
          rowsSynced: counts.penjualan_item_harian,
        },
        {
          streamName: STREAM_NAMES.penjualanJam,
          watermark: syncStamp,
          rowsSynced: counts.penjualan_jam,
        },
        {
          streamName: STREAM_NAMES.pembelian,
          watermark: syncStamp,
          rowsSynced: counts.pembelian_harian,
        },
        {
          streamName: STREAM_NAMES.pembelianItem,
          watermark: syncStamp,
          rowsSynced: counts.pembelian_item_harian,
        },
        {
          streamName: STREAM_NAMES.anomali,
          watermark: syncStamp,
          rowsSynced: counts.anomali_events + counts.anomali_ringkas,
        },
        {
          streamName: STREAM_NAMES.kepatuhan,
          watermark: syncStamp,
          rowsSynced: counts.kepatuhan_bulanan,
        },
      ],
      watermarkNow,
      chOpts,
    );
    if (!chOpts) {
      cachedLastSyncedAt = { value: watermarkNow.toISOString(), expiresAt: Date.now() + 5_000 };
    }

    const finishedDate = new Date();
    const durationMs = Math.round(performance.now() - startedMs);
    const totalRows =
      counts.kopdes +
      counts.komoditas +
      counts.barang +
      counts.harga_harian +
      counts.keuangan_bulanan +
      counts.penjualan_harian +
      counts.penjualan_item_harian +
      counts.penjualan_jam +
      counts.pembelian_harian +
      counts.pembelian_item_harian +
      counts.anomali_events +
      counts.anomali_ringkas +
      counts.kepatuhan_bulanan;

    if (logId) {
      await db
        .update(schema.jobExecutionLog)
        .set({
          status: "SUCCESS",
          recordsFetched: totalRows,
          recordsSaved: totalRows,
          recordsFailed: 0,
          metadata: { mode, duration_ms: durationMs, counts },
          finishedAt: finishedDate,
        })
        .where(eq(schema.jobExecutionLog.id, logId));
    }

    logger.info({ mode, durationMs, totalRows, counts }, "Sinkronisasi OLAP ClickHouse selesai");

    return {
      mode,
      status: "SUCCESS",
      startedAt: startedDate.toISOString(),
      finishedAt: finishedDate.toISOString(),
      durationMs,
      counts,
      totalRows,
      logId,
    };
  } catch (err) {
    const finishedDate = new Date();
    const durationMs = Math.round(performance.now() - startedMs);
    const message = err instanceof Error ? err.message : String(err);

    if (logId) {
      await db
        .update(schema.jobExecutionLog)
        .set({
          status: "FAILED",
          errorMessage: message.slice(0, 2000),
          metadata: { mode, duration_ms: durationMs, counts },
          finishedAt: finishedDate,
        })
        .where(eq(schema.jobExecutionLog.id, logId))
        .catch(() => {});
    }

    logger.error({ mode, durationMs, err: message }, "Sinkronisasi OLAP ClickHouse gagal");
    throw err;
  }
}
