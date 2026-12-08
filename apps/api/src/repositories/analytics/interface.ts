import type {
  JenisAnomali,
  KategoriKepatuhan,
  KategoriPengeluaran,
  MetodeBayar,
  StatusAnomali,
  StatusKewajaran,
  SumberBayar,
  TingkatKeparahan,
} from "@kopdes/shared/enums";
import type { AnalyticsGranularity } from "./helpers.ts";

export type { AnalyticsGranularity };

export interface AnalyticsSourceMeta {
  source: "clickhouse" | "postgres";
  configured_driver: "clickhouse" | "postgres";
  fallback: boolean;
  fallback_reason: string | null;
  last_synced_at: string | null;
}

export interface PublicTrendQuery {
  barangId?: string;
  komoditasId?: string;
  kopdesId?: string;
  wilayahKode?: string;
  fromDate: string;
  toDate: string;
}

export interface PriceTrendPoint {
  tanggal: string;
  harga_kopdes_baku: number | null;
  harga_pasar: number | null;
  harga_acuan: number | null;
  status_kewajaran: string | null;
  is_stale: boolean;
}

export interface FinanceTrendQuery {
  kopdesIds: string[];
  months: 6 | 12;
  endPeriode: string; // YYYY-MM
}

export interface FinanceTrendPoint {
  periode: string;
  total_pemasukan: number;
  total_pengeluaran: number;
  saldo_periode: number;
}

export interface NationalCompareQuery {
  kopdesIds: string[];
  periode: string;
  kategoriKepatuhan?: KategoriKepatuhan;
  sort?:
    | "skor_desc"
    | "skor_asc"
    | "realisasi_desc"
    | "realisasi_asc"
    | "anomali_desc"
    | "pemasukan_desc"
    | "pengeluaran_desc"
    | "nama_asc";
  page: number;
  limit: number;
}

export interface KopdesComparisonRow {
  kopdes_id: string;
  kode: string;
  nama: string;
  provinsi_kode: string;
  provinsi_nama: string;
  kab_kota_kode: string;
  kab_kota_nama: string;
  total_pemasukan: number;
  total_pengeluaran: number;
  saldo_periode: number;
  total_anggaran: number;
  realisasi_persen: number | null;
  anomali_terbuka: number;
  anomali_tinggi: number;
  skor_kepatuhan: number;
  kategori_kepatuhan: KategoriKepatuhan;
}

export interface PaginatedAnalyticsResult<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}

export interface AnomalySummaryQuery {
  kopdesIds: string[];
  from?: Date;
  to?: Date;
}

export interface AnomalySummaryStats {
  total: number;
  terbuka: number;
  terbuka_tinggi: number;
  by_status: Record<StatusAnomali, number>;
  by_keparahan: Record<TingkatKeparahan, number>;
}

// =============================================================================
// Kontrak Analitik Lengkap (Pengurus & Pemerintah — ClickHouse / PostgreSQL)
// =============================================================================

export interface DateRangeAnalyticsQuery {
  kopdesIds: string[];
  fromDate: string; // YYYY-MM-DD
  toDate: string; // YYYY-MM-DD
}

export interface SalesAnalyticsQuery extends DateRangeAnalyticsQuery {
  granularity: AnalyticsGranularity;
  includeRegionalBreakdown: boolean;
  rankingLimit?: number;
}

export interface SalesKpiMetrics {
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

export interface SalesSeriesPoint {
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

export interface SalesByMetodeRow {
  metode_bayar: MetodeBayar;
  omzet_neto: number;
  jumlah_trx: number;
  jumlah_trx_normal: number;
  share_persen: number;
}

export interface RegionalSalesRow {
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

export interface KopdesSalesRankRow {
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

export interface SalesAnalyticsResult {
  from_date: string;
  to_date: string;
  prev_from_date: string;
  prev_to_date: string;
  granularity: AnalyticsGranularity;
  kpi: SalesKpiMetrics;
  prev_kpi: SalesKpiMetrics;
  delta_persen: {
    omzet_neto: number | null;
    total_pembelian: number | null;
    jumlah_trx_normal: number | null;
    avg_basket: number | null;
    total_diskon: number | null;
    jumlah_void: number | null;
    jumlah_override: number | null;
  };
  series: SalesSeriesPoint[];
  by_metode_bayar: SalesByMetodeRow[];
  by_wilayah: RegionalSalesRow[];
  kopdes_ranking: {
    top: KopdesSalesRankRow[];
    bottom: KopdesSalesRankRow[];
  };
}

export interface TimePatternHourRow {
  jam_lokal: number;
  label: string;
  jumlah_trx: number;
  omzet_neto: number;
  share_persen: number;
}

export interface TimePatternDayRow {
  hari_minggu: number; // 0=Minggu .. 6=Sabtu
  label: string;
  jumlah_trx: number;
  omzet_neto: number;
  share_persen: number;
}

export interface TimePatternCell {
  hari_minggu: number;
  jam_lokal: number;
  jumlah_trx: number;
  omzet_neto: number;
}

export interface TimePatternAnalyticsResult {
  from_date: string;
  to_date: string;
  total_trx: number;
  total_omzet: number;
  peak_hour: TimePatternHourRow | null;
  peak_day: TimePatternDayRow | null;
  by_hour: TimePatternHourRow[];
  by_day: TimePatternDayRow[];
  heatmap: TimePatternCell[];
}

export interface ProductAnalyticsQuery extends DateRangeAnalyticsQuery {
  kategori?: string;
  teregulasi?: boolean;
  limit?: number;
  includeSlowMoving: boolean;
  includeKomoditasBreakdown: boolean;
}

export interface ProductRankRow {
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

export interface SlowMovingProductRow {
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

export interface CategorySalesRow {
  kategori: string;
  omzet_neto: number;
  qty_terjual: number;
  jumlah_trx_item: number;
  jumlah_sku: number;
  share_omzet_persen: number;
}

export interface CommoditySalesRow {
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
}

export interface ProductAnalyticsResult {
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
  top_by_omzet: ProductRankRow[];
  top_by_qty: ProductRankRow[];
  slow_moving: SlowMovingProductRow[];
  by_kategori: CategorySalesRow[];
  top_komoditas: CommoditySalesRow[];
  available_categories: string[];
}

export interface PurchaseAnalyticsQuery extends DateRangeAnalyticsQuery {
  granularity: AnalyticsGranularity;
  barangId?: string;
  limit?: number;
}

export interface PurchaseKpiMetrics {
  total_pembelian: number;
  jumlah_po: number;
  avg_po_value: number;
  jumlah_item: number;
  jumlah_margin_tipis: number;
  jumlah_tanpa_bukti: number;
  jumlah_pemasok_aktif: number;
}

export interface PurchaseSeriesPoint {
  bucket: string;
  total_pembelian: number;
  jumlah_po: number;
  jumlah_margin_tipis: number;
}

export interface PurchaseBySumberRow {
  sumber_bayar: SumberBayar;
  total_pembelian: number;
  jumlah_po: number;
  share_persen: number;
}

export interface SupplierRankRow {
  pemasok_id: string;
  pemasok_nama: string;
  jumlah_po: number;
  total_pembelian: number;
  jumlah_item: number;
  jumlah_margin_tipis: number;
  share_persen: number;
}

export interface PurchasePriceVolatilityRow {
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
}

export interface PurchaseItemPricePoint {
  tanggal: string;
  harga_beli_min: number;
  harga_beli_avg: number;
  harga_beli_max: number;
  harga_jual_akhir: number;
  qty_dibeli: number;
  jumlah_margin_tipis: number;
}

export interface PurchaseAnalyticsResult {
  from_date: string;
  to_date: string;
  prev_from_date: string;
  prev_to_date: string;
  granularity: AnalyticsGranularity;
  kpi: PurchaseKpiMetrics;
  prev_kpi: PurchaseKpiMetrics;
  delta_persen: {
    total_pembelian: number | null;
    jumlah_po: number | null;
    avg_po_value: number | null;
    jumlah_margin_tipis: number | null;
  };
  series: PurchaseSeriesPoint[];
  by_sumber_bayar: PurchaseBySumberRow[];
  top_pemasok: SupplierRankRow[];
  price_volatility: PurchasePriceVolatilityRow[];
  selected_barang_id: string | null;
  price_series: PurchaseItemPricePoint[];
}

export interface FinanceRabSummary {
  total_pemasukan: number;
  total_pengeluaran: number;
  saldo_neto: number;
  total_rab: number;
  realisasi_persen: number | null;
  total_transaksi_pengeluaran: number;
  jumlah_bukti_valid: number;
  jumlah_tanpa_bukti: number;
  persen_bukti_valid: number;
}

export interface FinanceRabMonthlyPoint {
  periode: string;
  total_pemasukan: number;
  total_pengeluaran: number;
  saldo_periode: number;
  total_rab: number;
  realisasi_persen: number | null;
  jumlah_bukti_valid: number;
  jumlah_tanpa_bukti: number;
  jumlah_transaksi_pengeluaran: number;
}

export interface FinanceRabCategoryRow {
  kategori: KategoriPengeluaran;
  rab_nominal: number;
  pengeluaran_nominal: number;
  selisih_nominal: number;
  realisasi_persen: number | null;
  jumlah_transaksi: number;
  jumlah_bukti_valid: number;
  jumlah_tanpa_bukti: number;
  persen_bukti_valid: number;
}

export interface FinanceRabAnalyticsResult {
  periodes: string[];
  prev_periodes: string[];
  summary: FinanceRabSummary;
  prev_summary: FinanceRabSummary;
  delta_persen: {
    total_pemasukan: number | null;
    total_pengeluaran: number | null;
    saldo_neto: number | null;
    total_rab: number | null;
  };
  monthly_series: FinanceRabMonthlyPoint[];
  by_kategori: FinanceRabCategoryRow[];
}

export interface PriceComplianceQuery extends DateRangeAnalyticsQuery {
  komoditasId?: string;
}

export interface PriceComplianceTrendPoint {
  tanggal: string;
  avg_harga_kopdes: number | null;
  avg_harga_pasar: number | null;
  avg_harga_acuan: number | null;
  avg_selisih_pasar_persen: number | null;
  jumlah_anomali: number;
  jumlah_observasi: number;
}

export interface PriceComplianceCommodityRow {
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
}

export interface PriceComplianceRegionRow {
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
}

export interface PriceComplianceResult {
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
  trend: PriceComplianceTrendPoint[];
  by_komoditas: PriceComplianceCommodityRow[];
  by_wilayah: PriceComplianceRegionRow[];
}

export interface AnomalyComplianceTrendPoint {
  periode: string;
  total: number;
  tinggi: number;
  sedang: number;
  rendah: number;
  terbuka: number;
  selesai_terbukti: number;
  selesai_dibenarkan: number;
}

export interface ComplianceTrendPoint {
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
}

export interface ComplianceRegionRow {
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
}

export interface AnomalyComplianceResult {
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
  anomaly_trend: AnomalyComplianceTrendPoint[];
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
  compliance_trend: ComplianceTrendPoint[];
  compliance_by_wilayah: ComplianceRegionRow[];
}

/**
 * Abstraksi OLTP -> OLAP (ARCHITECTURE.md §9).
 * Phase 4-5 menggunakan `PostgresAnalyticsRepository`; Phase 6 menambahkan `ClickHouseAnalyticsRepository`.
 */
export interface AnalyticsRepository {
  getPublicPriceTrends(params: PublicTrendQuery): Promise<PriceTrendPoint[]>;
  getFinanceMonthlyTrends(params: FinanceTrendQuery): Promise<FinanceTrendPoint[]>;
  getNationalKopdesComparison(
    params: NationalCompareQuery,
  ): Promise<PaginatedAnalyticsResult<KopdesComparisonRow>>;
  getAnomalySummary(params: AnomalySummaryQuery): Promise<AnomalySummaryStats>;

  // Analitik Lengkap (Pengurus & Pemerintah)
  getSalesAnalytics(params: SalesAnalyticsQuery): Promise<SalesAnalyticsResult>;
  getTimePatternAnalytics(params: DateRangeAnalyticsQuery): Promise<TimePatternAnalyticsResult>;
  getProductAnalytics(params: ProductAnalyticsQuery): Promise<ProductAnalyticsResult>;
  getPurchaseAnalytics(params: PurchaseAnalyticsQuery): Promise<PurchaseAnalyticsResult>;
  getFinanceRabAnalytics(params: DateRangeAnalyticsQuery): Promise<FinanceRabAnalyticsResult>;
  getPriceComplianceAnalytics(params: PriceComplianceQuery): Promise<PriceComplianceResult>;
  getAnomalyComplianceAnalytics(params: DateRangeAnalyticsQuery): Promise<AnomalyComplianceResult>;
}
