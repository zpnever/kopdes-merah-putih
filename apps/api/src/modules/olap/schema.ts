import { type ClickHouseClientOptions, execClickHouseCommand } from "../../lib/clickhouse.ts";

/**
 * Daftar DDL idempoten (`CREATE TABLE IF NOT EXISTS`) untuk tabel tambahan
 * `analytics_internal` agar volume ClickHouse yang sudah terinisialisasi sebelum
 * pembaruan fitur Analitik tetap otomatis mendapatkan tabel baru tanpa reset volume.
 */
const ANALYTICS_INTERNAL_DDL: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS analytics_internal.dim_komoditas (
    komoditas_id UUID,
    kode LowCardinality(String),
    nama_baku String,
    kategori LowCardinality(String),
    satuan_baku LowCardinality(String),
    is_teregulasi UInt8,
    aktif UInt8,
    updated_at DateTime64(3, 'UTC')
  )
  ENGINE = ReplacingMergeTree(updated_at)
  ORDER BY (komoditas_id)`,

  `CREATE TABLE IF NOT EXISTS analytics_internal.dim_barang (
    barang_id UUID,
    kopdes_id UUID,
    provinsi_kode LowCardinality(String),
    kab_kota_kode LowCardinality(String),
    komoditas_id Nullable(UUID),
    kode_sku String,
    nama String,
    kategori LowCardinality(String),
    satuan LowCardinality(String),
    harga_beli Int64,
    harga_jual Int64,
    teregulasi UInt8,
    aktif UInt8,
    stok_saldo Decimal(14, 3),
    stok_minimum Decimal(14, 3),
    updated_at DateTime64(3, 'UTC')
  )
  ENGINE = ReplacingMergeTree(updated_at)
  ORDER BY (kopdes_id, barang_id)`,

  `CREATE TABLE IF NOT EXISTS analytics_internal.fact_penjualan_item_harian (
    provinsi_kode LowCardinality(String),
    kab_kota_kode LowCardinality(String),
    kopdes_id UUID,
    tanggal Date,
    barang_id UUID,
    komoditas_id Nullable(UUID),
    kode_sku String,
    nama_barang String,
    kategori LowCardinality(String),
    satuan LowCardinality(String),
    teregulasi UInt8,
    qty_terjual Decimal(14, 3),
    omzet_neto Int64,
    omzet_promo Int64,
    total_diskon Int64,
    jumlah_trx_item UInt32,
    jumlah_trx_promo UInt32,
    updated_at DateTime64(3, 'UTC')
  )
  ENGINE = ReplacingMergeTree(updated_at)
  PARTITION BY toYYYYMM(tanggal)
  ORDER BY (provinsi_kode, kab_kota_kode, kopdes_id, tanggal, barang_id)`,

  `CREATE TABLE IF NOT EXISTS analytics_internal.fact_penjualan_jam (
    provinsi_kode LowCardinality(String),
    kab_kota_kode LowCardinality(String),
    kopdes_id UUID,
    tanggal Date,
    hari_minggu UInt8,
    jam_lokal UInt8,
    jumlah_trx UInt32,
    omzet_neto Int64,
    updated_at DateTime64(3, 'UTC')
  )
  ENGINE = ReplacingMergeTree(updated_at)
  PARTITION BY toYYYYMM(tanggal)
  ORDER BY (provinsi_kode, kab_kota_kode, kopdes_id, tanggal, jam_lokal)`,

  `CREATE TABLE IF NOT EXISTS analytics_internal.fact_pembelian_harian (
    provinsi_kode LowCardinality(String),
    kab_kota_kode LowCardinality(String),
    kopdes_id UUID,
    tanggal Date,
    pemasok_id UUID,
    pemasok_nama String,
    sumber_bayar LowCardinality(String),
    jumlah_po UInt32,
    total_pembelian Int64,
    jumlah_item UInt32,
    jumlah_margin_tipis UInt32,
    jumlah_tanpa_bukti UInt32,
    updated_at DateTime64(3, 'UTC')
  )
  ENGINE = ReplacingMergeTree(updated_at)
  PARTITION BY toYYYYMM(tanggal)
  ORDER BY (provinsi_kode, kab_kota_kode, kopdes_id, tanggal, pemasok_id, sumber_bayar)`,

  `CREATE TABLE IF NOT EXISTS analytics_internal.fact_pembelian_item_harian (
    provinsi_kode LowCardinality(String),
    kab_kota_kode LowCardinality(String),
    kopdes_id UUID,
    tanggal Date,
    barang_id UUID,
    nama_barang String,
    kategori LowCardinality(String),
    satuan LowCardinality(String),
    qty_dibeli Decimal(14, 3),
    total_pembelian Int64,
    harga_beli_min Int64,
    harga_beli_max Int64,
    harga_beli_avg Int64,
    harga_jual_akhir Int64,
    jumlah_margin_tipis UInt32,
    jumlah_baris UInt32,
    updated_at DateTime64(3, 'UTC')
  )
  ENGINE = ReplacingMergeTree(updated_at)
  PARTITION BY toYYYYMM(tanggal)
  ORDER BY (provinsi_kode, kab_kota_kode, kopdes_id, tanggal, barang_id)`,
];

let ensuredForBaseUrl: string | null = null;

export async function ensureClickHouseAnalyticsSchema(
  options?: ClickHouseClientOptions,
  force = false,
): Promise<void> {
  const key = options?.baseUrl ?? "__default__";
  if (!force && ensuredForBaseUrl === key) return;
  for (const ddl of ANALYTICS_INTERNAL_DDL) {
    await execClickHouseCommand(ddl, { ...options, database: "analytics_internal" });
  }
  ensuredForBaseUrl = key;
}

export function resetEnsuredClickHouseSchemaCache(): void {
  ensuredForBaseUrl = null;
}
