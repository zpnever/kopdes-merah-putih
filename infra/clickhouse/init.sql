-- =============================================================================
-- Kopdes Merah Putih — ClickHouse 24.8 OLAP Schema (Phase 6 — DATABASE_SCHEMA.md §5)
-- Dipisah tegas menjadi 2 database untuk mematuhi isolasi publik vs internal (BR-10):
--   1. analytics_public   : HANYA data transparansi harga publik (nol keuangan/PII)
--   2. analytics_internal : Agregat keuangan, penjualan, anomali, kepatuhan & watermark ETL
-- Catatan produksi: ganti password user via ALTER USER setelah bootstrap.
-- =============================================================================

CREATE DATABASE IF NOT EXISTS analytics_public;
CREATE DATABASE IF NOT EXISTS analytics_internal;

-- -----------------------------------------------------------------------------
-- 1. Database `analytics_public` (BR-10: NOL data keuangan, stok, atau PII)
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS analytics_public.fact_harga_harian (
    provinsi_kode LowCardinality(String),
    kab_kota_kode LowCardinality(String),
    kopdes_id UUID,
    komoditas_id Nullable(UUID),
    barang_id UUID,
    tanggal Date,
    harga_kopdes_baku Int64,
    harga_pasar Nullable(Int64),
    harga_acuan Nullable(Int64),
    selisih_pasar_persen Nullable(Decimal(8, 2)),
    selisih_acuan_persen Nullable(Decimal(8, 2)),
    status_kewajaran LowCardinality(String),
    is_stale UInt8,
    sumber_pasar Nullable(String),
    sumber_acuan Nullable(String),
    waktu_pembaruan DateTime64(3, 'UTC')
)
ENGINE = ReplacingMergeTree(waktu_pembaruan)
PARTITION BY toYYYYMM(tanggal)
ORDER BY (provinsi_kode, kab_kota_kode, kopdes_id, komoditas_id, barang_id, tanggal)
SETTINGS allow_nullable_key = 1;

-- -----------------------------------------------------------------------------
-- 2. Database `analytics_internal` (Terbatas RBAC + Scope Wilayah)
-- -----------------------------------------------------------------------------

-- Dimensi ringkas Kopdes agar kueri perbandingan lintas Kopdes berjalan penuh di OLAP
CREATE TABLE IF NOT EXISTS analytics_internal.dim_kopdes (
    kopdes_id UUID,
    kode LowCardinality(String),
    nama String,
    provinsi_kode LowCardinality(String),
    provinsi_nama String,
    kab_kota_kode LowCardinality(String),
    kab_kota_nama String,
    status LowCardinality(String),
    updated_at DateTime64(3, 'UTC')
)
ENGINE = ReplacingMergeTree(updated_at)
ORDER BY (kopdes_id);

-- Rekap keuangan & RAB bulanan per Kopdes & kategori
-- Catatan: kategori 'PEMASUKAN' menyimpan pemasukan_nominal;
-- 5 kategori_pengeluaran menyimpan rab_nominal, pengeluaran_nominal, bukti & trx.
CREATE TABLE IF NOT EXISTS analytics_internal.fact_keuangan_bulanan (
    provinsi_kode LowCardinality(String),
    kab_kota_kode LowCardinality(String),
    kopdes_id UUID,
    periode FixedString(7),
    kategori LowCardinality(String),
    rab_nominal Int64,
    pengeluaran_nominal Int64,
    pemasukan_nominal Int64,
    jumlah_transaksi UInt32,
    jumlah_tanpa_bukti UInt32,
    jumlah_bukti_valid UInt32,
    updated_at DateTime64(3, 'UTC')
)
ENGINE = ReplacingMergeTree(updated_at)
ORDER BY (provinsi_kode, kab_kota_kode, kopdes_id, periode, kategori);

-- Ringkasan penjualan POS harian per Kopdes & metode bayar
CREATE TABLE IF NOT EXISTS analytics_internal.fact_penjualan_harian (
    provinsi_kode LowCardinality(String),
    kab_kota_kode LowCardinality(String),
    kopdes_id UUID,
    tanggal Date,
    metode_bayar LowCardinality(String),
    jumlah_trx UInt32,
    jumlah_void UInt32,
    jumlah_override UInt32,
    omzet_neto Int64,
    total_diskon Int64,
    total_ppn Int64,
    updated_at DateTime64(3, 'UTC')
)
ENGINE = ReplacingMergeTree(updated_at)
PARTITION BY toYYYYMM(tanggal)
ORDER BY (provinsi_kode, kab_kota_kode, kopdes_id, tanggal, metode_bayar);

-- Ringkasan anomali per Kopdes, periode YYYY-MM, jenis, keparahan, dan status
CREATE TABLE IF NOT EXISTS analytics_internal.fact_anomali_ringkas (
    provinsi_kode LowCardinality(String),
    kab_kota_kode LowCardinality(String),
    kopdes_id UUID,
    periode FixedString(7),
    jenis LowCardinality(String),
    keparahan LowCardinality(String),
    status LowCardinality(String),
    jumlah UInt32,
    updated_at DateTime64(3, 'UTC')
)
ENGINE = ReplacingMergeTree(updated_at)
ORDER BY (provinsi_kode, kab_kota_kode, kopdes_id, periode, jenis, keparahan, status);

-- Granularitas event anomali untuk parity eksak ketika filter timestamp from/to digunakan
CREATE TABLE IF NOT EXISTS analytics_internal.fact_anomali_events (
    anomali_id UUID,
    kopdes_id UUID,
    provinsi_kode LowCardinality(String),
    kab_kota_kode LowCardinality(String),
    jenis LowCardinality(String),
    keparahan LowCardinality(String),
    status LowCardinality(String),
    waktu_deteksi DateTime64(3, 'UTC'),
    updated_at DateTime64(3, 'UTC')
)
ENGINE = ReplacingMergeTree(updated_at)
PARTITION BY toYYYYMM(waktu_deteksi)
ORDER BY (kopdes_id, anomali_id);

-- Skor kepatuhan bulanan BR-19 (0-100)
CREATE TABLE IF NOT EXISTS analytics_internal.fact_kepatuhan_bulanan (
    provinsi_kode LowCardinality(String),
    kab_kota_kode LowCardinality(String),
    periode FixedString(7),
    kopdes_id UUID,
    skor_total Decimal(6, 2),
    kategori LowCardinality(String),
    skor_bukti Decimal(6, 2),
    skor_sinkron Decimal(6, 2),
    skor_anomali Decimal(6, 2),
    skor_rab Decimal(6, 2),
    dihitung_pada DateTime64(3, 'UTC')
)
ENGINE = ReplacingMergeTree(dihitung_pada)
ORDER BY (provinsi_kode, kab_kota_kode, periode, kopdes_id);

-- Watermark inkremental BullMQ ETL worker `olap:sync-clickhouse`
CREATE TABLE IF NOT EXISTS analytics_internal.etl_watermarks (
    stream_name LowCardinality(String),
    last_watermark DateTime64(3, 'UTC'),
    rows_synced UInt64,
    updated_at DateTime64(3, 'UTC')
)
ENGINE = ReplacingMergeTree(updated_at)
ORDER BY (stream_name);

-- -----------------------------------------------------------------------------
-- 3. Dual ClickHouse Users — Defense-in-Depth Isolasi Publik (BR-10)
-- -----------------------------------------------------------------------------

CREATE USER IF NOT EXISTS kopdes_ch_public_ro
    IDENTIFIED WITH sha256_password BY 'kopdes_ch_public_ro_dev_only';

CREATE USER IF NOT EXISTS kopdes_ch_app_rw
    IDENTIFIED WITH sha256_password BY 'kopdes_ch_app_rw_dev_only';

REVOKE ALL ON *.* FROM kopdes_ch_public_ro;
GRANT SELECT ON analytics_public.* TO kopdes_ch_public_ro;

GRANT SELECT, INSERT, ALTER, TRUNCATE, OPTIMIZE, CREATE TABLE ON analytics_public.* TO kopdes_ch_app_rw;
GRANT SELECT, INSERT, ALTER, TRUNCATE, OPTIMIZE, CREATE TABLE ON analytics_internal.* TO kopdes_ch_app_rw;
