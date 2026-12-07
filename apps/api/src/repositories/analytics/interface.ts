import type { KategoriKepatuhan, StatusAnomali, TingkatKeparahan } from "@kopdes/shared/enums";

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
}
