import type {
  JenisAnomali,
  JobStatus,
  KategoriPengeluaran,
  MetodeBayar,
  StatusAnomali,
  StatusKewajaran,
  SumberBayar,
  TingkatKeparahan,
} from "@kopdes/shared/enums";

export type AnalyticsGranularity = "harian" | "mingguan" | "bulanan";
export type AnalyticsGranularityFilter = "auto" | AnalyticsGranularity;

export interface AnalyticsSourceMetaDto {
  source: "clickhouse" | "postgres";
  configured_driver: "clickhouse" | "postgres";
  fallback: boolean;
  fallback_reason: string | null;
  last_synced_at: string | null;
}

export interface SalesKpiDto {
  omzet_neto: number;
  total_pembelian: number;
  jumlah_trx_total: number;
  jumlah_trx_normal: number;
  avg_basket: number;
  total_diskon: number;
  total_ppn: number;
  jumlah_void: number;
  void_rate_persen: number;
  jumlah_override: number;
  override_rate_persen: number;
}

export interface SalesSeriesPointDto {
  bucket: string;
  omzet_neto: number;
  omzet_tunai: number;
  omzet_qris: number;
  total_pembelian: number;
  jumlah_trx_total: number;
  jumlah_trx_normal: number;
  jumlah_void: number;
  jumlah_override: number;
  total_diskon: number;
  total_ppn: number;
}

export interface RegionalSalesRowDto {
  kode: string;
  nama: string;
  level: "PROVINSI" | "KAB_KOTA";
  jumlah_kopdes: number;
  omzet_neto: number;
  total_pembelian: number;
  jumlah_trx_normal: number;
  avg_basket: number;
  jumlah_void: number;
  void_rate_persen: number;
}

export interface KopdesSalesRankRowDto {
  kopdes_id: string;
  kode: string;
  nama: string;
  provinsi_kode: string;
  provinsi_nama: string;
  kab_kota_kode: string;
  kab_kota_nama: string;
  omzet_neto: number;
  total_pembelian: number;
  jumlah_trx_normal: number;
  avg_basket: number;
  jumlah_void: number;
  jumlah_override: number;
}

export interface SalesAnalyticsDto {
  from_date: string;
  to_date: string;
  prev_from_date: string;
  prev_to_date: string;
  granularity: AnalyticsGranularity;
  kpi: SalesKpiDto;
  prev_kpi: SalesKpiDto;
  delta_persen: {
    omzet_neto: number | null;
    total_pembelian: number | null;
    jumlah_trx_normal: number | null;
    avg_basket: number | null;
    total_diskon: number | null;
    jumlah_void: number | null;
    jumlah_override: number | null;
  };
  series: SalesSeriesPointDto[];
  by_metode_bayar: Array<{
    metode_bayar: MetodeBayar;
    omzet_neto: number;
    jumlah_trx: number;
    jumlah_trx_normal: number;
    share_persen: number;
  }>;
  by_wilayah: RegionalSalesRowDto[];
  kopdes_ranking: {
    top: KopdesSalesRankRowDto[];
    bottom: KopdesSalesRankRowDto[];
  };
  analytics_meta: AnalyticsSourceMetaDto;
}

export interface TimePatternHourDto {
  jam_lokal: number;
  label: string;
  jumlah_trx: number;
  omzet_neto: number;
  share_persen: number;
}

export interface TimePatternDayDto {
  hari_minggu: number;
  label: string;
  jumlah_trx: number;
  omzet_neto: number;
  share_persen: number;
}

export interface TimePatternAnalyticsDto {
  from_date: string;
  to_date: string;
  total_trx: number;
  total_omzet: number;
  peak_hour: TimePatternHourDto | null;
  peak_day: TimePatternDayDto | null;
  by_hour: TimePatternHourDto[];
  by_day: TimePatternDayDto[];
  heatmap: Array<{
    hari_minggu: number;
    jam_lokal: number;
    jumlah_trx: number;
    omzet_neto: number;
  }>;
  analytics_meta: AnalyticsSourceMetaDto;
}

export interface ProductRankRowDto {
  barang_id: string;
  kopdes_id: string | null;
  kode_sku: string;
  nama_barang: string;
  kategori: string;
  satuan: string;
  teregulasi: boolean;
  qty_terjual: number;
  omzet_neto: number;
  omzet_promo: number;
  total_diskon: number;
  jumlah_trx_item: number;
  share_omzet_persen: number;
}

export interface SlowMovingProductRowDto {
  barang_id: string;
  kode_sku: string;
  nama_barang: string;
  kategori: string;
  satuan: string;
  teregulasi: boolean;
  stok_saldo: number;
  stok_minimum: number;
  harga_jual: number;
  qty_terjual: number;
  omzet_neto: number;
}

export interface ProductAnalyticsDto {
  from_date: string;
  to_date: string;
  summary: {
    total_sku_aktif: number;
    total_sku_terjual: number;
    total_sku_tanpa_penjualan: number;
    total_omzet_item: number;
    total_qty_terjual: number;
    omzet_promo: number;
    promo_share_persen: number;
    total_diskon_item: number;
    omzet_het: number;
    omzet_non_het: number;
    het_share_persen: number;
    qty_het: number;
    qty_non_het: number;
  };
  top_by_omzet: ProductRankRowDto[];
  top_by_qty: ProductRankRowDto[];
  slow_moving: SlowMovingProductRowDto[];
  by_kategori: Array<{
    kategori: string;
    omzet_neto: number;
    qty_terjual: number;
    jumlah_trx_item: number;
    jumlah_sku: number;
    share_omzet_persen: number;
  }>;
  top_komoditas: Array<{
    komoditas_id: string;
    kode: string;
    nama_baku: string;
    kategori: string;
    satuan_baku: string;
    is_teregulasi: boolean;
    omzet_neto: number;
    qty_terjual: number;
    jumlah_kopdes: number;
    share_omzet_persen: number;
  }>;
  available_categories: string[];
  analytics_meta: AnalyticsSourceMetaDto;
}

export interface PurchaseAnalyticsDto {
  from_date: string;
  to_date: string;
  prev_from_date: string;
  prev_to_date: string;
  granularity: AnalyticsGranularity;
  kpi: {
    total_pembelian: number;
    jumlah_po: number;
    avg_po_value: number;
    jumlah_item: number;
    jumlah_margin_tipis: number;
    jumlah_tanpa_bukti: number;
    jumlah_pemasok_aktif: number;
  };
  prev_kpi: {
    total_pembelian: number;
    jumlah_po: number;
    avg_po_value: number;
    jumlah_item: number;
    jumlah_margin_tipis: number;
    jumlah_tanpa_bukti: number;
    jumlah_pemasok_aktif: number;
  };
  delta_persen: {
    total_pembelian: number | null;
    jumlah_po: number | null;
    avg_po_value: number | null;
    jumlah_margin_tipis: number | null;
  };
  series: Array<{
    bucket: string;
    total_pembelian: number;
    jumlah_po: number;
    jumlah_margin_tipis: number;
  }>;
  by_sumber_bayar: Array<{
    sumber_bayar: SumberBayar;
    total_pembelian: number;
    jumlah_po: number;
    share_persen: number;
  }>;
  top_pemasok: Array<{
    pemasok_id: string;
    pemasok_nama: string;
    jumlah_po: number;
    total_pembelian: number;
    jumlah_item: number;
    jumlah_margin_tipis: number;
    share_persen: number;
  }>;
  price_volatility: Array<{
    barang_id: string;
    nama_barang: string;
    kategori: string;
    satuan: string;
    qty_dibeli: number;
    total_pembelian: number;
    harga_beli_min: number;
    harga_beli_max: number;
    harga_beli_avg: number;
    harga_beli_awal: number;
    harga_beli_akhir: number;
    perubahan_persen: number | null;
    harga_jual_akhir: number;
    estimasi_margin_persen: number | null;
    jumlah_margin_tipis: number;
  }>;
  selected_barang_id: string | null;
  price_series: Array<{
    tanggal: string;
    harga_beli_min: number;
    harga_beli_avg: number;
    harga_beli_max: number;
    harga_jual_akhir: number;
    qty_dibeli: number;
    jumlah_margin_tipis: number;
  }>;
  analytics_meta: AnalyticsSourceMetaDto;
}

export interface FinanceRabAnalyticsDto {
  periodes: string[];
  prev_periodes: string[];
  summary: {
    total_pemasukan: number;
    total_pengeluaran: number;
    saldo_neto: number;
    total_rab: number;
    realisasi_persen: number | null;
    total_transaksi_pengeluaran: number;
    jumlah_bukti_valid: number;
    jumlah_tanpa_bukti: number;
    persen_bukti_valid: number;
  };
  prev_summary: {
    total_pemasukan: number;
    total_pengeluaran: number;
    saldo_neto: number;
    total_rab: number;
    realisasi_persen: number | null;
    total_transaksi_pengeluaran: number;
    jumlah_bukti_valid: number;
    jumlah_tanpa_bukti: number;
    persen_bukti_valid: number;
  };
  delta_persen: {
    total_pemasukan: number | null;
    total_pengeluaran: number | null;
    saldo_neto: number | null;
    total_rab: number | null;
  };
  monthly_series: Array<{
    periode: string;
    total_pemasukan: number;
    total_pengeluaran: number;
    saldo_periode: number;
    total_rab: number;
    realisasi_persen: number | null;
    jumlah_bukti_valid: number;
    jumlah_tanpa_bukti: number;
    jumlah_transaksi_pengeluaran: number;
  }>;
  by_kategori: Array<{
    kategori: KategoriPengeluaran;
    rab_nominal: number;
    pengeluaran_nominal: number;
    selisih_nominal: number;
    realisasi_persen: number | null;
    jumlah_transaksi: number;
    jumlah_bukti_valid: number;
    jumlah_tanpa_bukti: number;
    persen_bukti_valid: number;
  }>;
  analytics_meta: AnalyticsSourceMetaDto;
}

export interface PriceComplianceDto {
  from_date: string;
  to_date: string;
  selected_komoditas_id: string | null;
  summary: {
    total_observasi: number;
    normal: number;
    perlu_perhatian: number;
    anomali: number;
    belum_ada_pembanding: number;
    stale_count: number;
    avg_selisih_pasar_persen: number | null;
    avg_selisih_acuan_persen: number | null;
    persen_wajar: number;
  };
  by_status: Array<{
    status: StatusKewajaran;
    jumlah: number;
    share_persen: number;
  }>;
  trend: Array<{
    tanggal: string;
    avg_harga_kopdes: number | null;
    avg_harga_pasar: number | null;
    avg_harga_acuan: number | null;
    avg_selisih_pasar_persen: number | null;
    jumlah_anomali: number;
    jumlah_observasi: number;
  }>;
  by_komoditas: Array<{
    komoditas_id: string;
    kode: string;
    nama_baku: string;
    satuan_baku: string;
    is_teregulasi: boolean;
    jumlah_observasi: number;
    avg_harga_kopdes: number | null;
    avg_harga_pasar: number | null;
    avg_harga_acuan: number | null;
    avg_selisih_pasar_persen: number | null;
    avg_selisih_acuan_persen: number | null;
    jumlah_normal: number;
    jumlah_perhatian: number;
    jumlah_anomali: number;
  }>;
  by_wilayah: Array<{
    kode: string;
    nama: string;
    level: "PROVINSI" | "KAB_KOTA";
    jumlah_observasi: number;
    normal: number;
    perlu_perhatian: number;
    anomali: number;
    belum_ada_pembanding: number;
    avg_selisih_pasar_persen: number | null;
    persen_wajar: number;
  }>;
  analytics_meta: AnalyticsSourceMetaDto;
}

export interface AnomalyComplianceDto {
  periodes: string[];
  prev_periodes: string[];
  anomaly_summary: {
    total: number;
    prev_total: number;
    delta_total_persen: number | null;
    terbuka: number;
    terbuka_tinggi: number;
    selesai_terbukti: number;
    selesai_dibenarkan: number;
    rasio_selesai_persen: number;
  };
  anomaly_trend: Array<{
    periode: string;
    total: number;
    tinggi: number;
    sedang: number;
    rendah: number;
    terbuka: number;
    selesai_terbukti: number;
    selesai_dibenarkan: number;
  }>;
  anomaly_by_jenis: Array<{
    jenis: JenisAnomali;
    total: number;
    terbuka: number;
    tinggi: number;
    sedang: number;
    rendah: number;
  }>;
  anomaly_by_status: Array<{
    status: StatusAnomali;
    total: number;
    share_persen: number;
  }>;
  anomaly_by_keparahan: Array<{
    keparahan: TingkatKeparahan;
    total: number;
    share_persen: number;
  }>;
  compliance_summary: {
    periode_akhir: string;
    jumlah_kopdes: number;
    avg_skor_total: number;
    prev_avg_skor_total: number | null;
    delta_skor: number | null;
    avg_skor_bukti: number;
    avg_skor_sinkron: number;
    avg_skor_anomali: number;
    avg_skor_rab: number;
    patuh: number;
    cukup: number;
    perlu_pembinaan: number;
  };
  compliance_trend: Array<{
    periode: string;
    jumlah_kopdes: number;
    avg_skor_total: number;
    avg_skor_bukti: number;
    avg_skor_sinkron: number;
    avg_skor_anomali: number;
    avg_skor_rab: number;
    patuh: number;
    cukup: number;
    perlu_pembinaan: number;
  }>;
  compliance_by_wilayah: Array<{
    kode: string;
    nama: string;
    level: "PROVINSI" | "KAB_KOTA";
    jumlah_kopdes: number;
    avg_skor_total: number;
    avg_skor_bukti: number;
    avg_skor_sinkron: number;
    avg_skor_anomali: number;
    avg_skor_rab: number;
    patuh: number;
    cukup: number;
    perlu_pembinaan: number;
  }>;
  analytics_meta: AnalyticsSourceMetaDto;
}

export interface OlapStreamStatusDto {
  stream_name: string;
  database: "analytics_public" | "analytics_internal";
  table_name: string;
  label: string;
  last_watermark: string | null;
  rows_last_synced: number;
  updated_at: string | null;
  stored_rows: number;
}

export interface OlapStatusDto {
  clickhouse_status: "ok" | "unavailable";
  configured_driver: "clickhouse" | "postgres";
  clickhouse_host: string;
  olap_sync_enabled: boolean;
  olap_sync_cron: string;
  sync_running: boolean;
  last_synced_at: string | null;
  can_trigger: boolean;
  streams: OlapStreamStatusDto[];
  recent_logs: Array<{
    id: string;
    job_name: string;
    adapter_name: string | null;
    triggered_by: string;
    triggered_by_user_nama: string | null;
    status: JobStatus;
    records_saved: number;
    records_failed: number;
    error_message: string | null;
    metadata: Record<string, unknown> | null;
    duration_ms: number | null;
    started_at: string;
    finished_at: string | null;
  }>;
}

export interface SimulatorRecentEventDto {
  waktu: string;
  jenis: "PENJUALAN" | "VOID" | "PEMBELIAN" | "ANOMALI" | "SYNC";
  kopdes_kode: string;
  ringkasan: string;
  nominal?: number;
}

export interface SimulatorStatusDto {
  enabled: boolean;
  is_production: boolean;
  running: boolean;
  burst_running: boolean;
  run_id: string | null;
  started_at: string | null;
  stopped_at: string | null;
  stop_reason: string | null;
  elapsed_sec: number;
  config: {
    kopdes_ids: string[];
    rate_per_sec: number;
    max_duration_sec: number;
    max_transactions: number;
    sync_interval_sec: number;
    qris_ratio: number;
    void_ratio: number;
    override_ratio: number;
    include_restock: boolean;
    include_anomalies: boolean;
    margin_tipis_ratio: number;
    tanpa_bukti_ratio: number;
  } | null;
  target_kopdes: Array<{ id: string; kode: string; nama: string; kab_kota_nama: string }>;
  stats: {
    generated_sales: number;
    generated_voids: number;
    generated_overrides: number;
    generated_purchases: number;
    generated_anomalies: number;
    total_omzet_neto: number;
    total_pembelian: number;
    actual_tps: number;
    sync_runs: number;
    last_synced_at: string | null;
    last_sync_status: "idle" | "ok" | "clickhouse_unavailable" | "error";
  };
  last_error: string | null;
  recent_events: SimulatorRecentEventDto[];
}

export interface SimulatorBurstResultDto {
  kopdes_count: number;
  days: number;
  from_date: string;
  to_date: string;
  duration_ms: number;
  generated_sales: number;
  generated_voids: number;
  generated_overrides: number;
  generated_purchases: number;
  generated_rab: number;
  generated_operational_expenses: number;
  generated_anomalies: number;
  total_omzet_neto: number;
  total_pembelian: number;
  periodes_recomputed: string[];
  clickhouse_sync: "synced" | "skipped_unavailable" | "skipped_busy" | "disabled";
}
