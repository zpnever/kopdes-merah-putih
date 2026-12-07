import type {
  AuditAksi,
  EntityStatus,
  JenisAnomali,
  JenisBukti,
  JenisHargaRef,
  JenisMutasi,
  JenisPromo,
  JobStatus,
  KategoriKepatuhan,
  KategoriKritik,
  KategoriPengeluaran,
  MetodeBayar,
  ScopeLevel,
  StatusAnomali,
  StatusBukti,
  StatusKewajaran,
  StatusKritik,
  StatusPenjualan,
  StatusVerifikasi,
  SumberBayar,
  SumberPemasukan,
  TingkatKeparahan,
  UserRole,
  ZonaWaktu,
} from "@kopdes/shared/enums";
import type { PaginationMeta } from "@kopdes/shared/schemas";

export interface WilayahDto {
  kode: string;
  nama: string;
  level: ScopeLevel;
  parent_kode: string | null;
}

export interface KopdesSummaryDto {
  id: string;
  kode: string;
  slug: string;
  nama: string;
  provinsi_kode: string;
  provinsi_nama: string;
  kab_kota_kode: string;
  kab_kota_nama: string;
  zona_waktu: ZonaWaktu;
}

export interface KopdesDto extends KopdesSummaryDto {
  alamat: string;
  desa_kelurahan: string;
  kecamatan: string;
  qris_image_path: string | null;
  qris_has_image?: boolean;
  qris_signed_url?: string | null;
  qris_signed_url_expires_at?: string | null;
  qris_nmid: string | null;
  telepon: string | null;
  status: EntityStatus;
  created_at: string;
  updated_at: string;
}

export type StokStatus = "AMAN" | "RENDAH" | "HABIS";

export interface KomoditasReferensiDto {
  id: string;
  kode: string;
  nama_baku: string;
  kategori: string;
  satuan_baku: string;
  kode_pihps: string | null;
  kode_harga_acuan: string | null;
  is_komoditas_teregulasi_default: boolean;
  aktif: boolean;
  het_nasional_terkini: {
    harga: number;
    tanggal: string;
    sumber: string;
    no_regulasi: string | null;
  } | null;
  created_at: string;
  updated_at: string;
}

export interface HargaReferensiDto {
  id: string;
  komoditas_id: string;
  komoditas_kode: string;
  komoditas_nama: string;
  satuan_baku: string;
  jenis: JenisHargaRef;
  wilayah_kode: string;
  wilayah_nama: string;
  tanggal: string;
  berlaku_selesai: string | null;
  harga: number;
  sumber: string;
  no_regulasi: string | null;
  sumber_url: string | null;
  diverifikasi_oleh: string | null;
  diverifikasi_oleh_nama: string | null;
  waktu_ambil: string;
  is_stale: boolean;
  is_expired: boolean;
}

export interface BarangDto {
  id: string;
  kopdes_id: string;
  kopdes_kode?: string;
  kopdes_nama?: string;
  kode_sku: string;
  barcode: string | null;
  nama: string;
  kategori: string;
  satuan: string;
  faktor_konversi_satuan: number;
  harga_beli: number;
  harga_jual: number;
  teregulasi: boolean;
  kena_ppn: boolean;
  tarif_ppn_persen: number;
  stok_minimum: number;
  stok_saldo: number;
  stok_status: StokStatus;
  stok_updated_at?: string;
  promo_aktif_count?: number;
  komoditas_referensi_id: string | null;
  komoditas_referensi?: {
    id: string | null;
    kode: string;
    nama_baku: string | null;
    satuan_baku: string | null;
  } | null;
  foto_url: string | null;
  is_quick_sku: boolean;
  aktif: boolean;
  created_at: string;
  updated_at: string;
}

export interface RiwayatHargaDto {
  id: string;
  harga_lama: number;
  harga_baru: number;
  selisih: number;
  alasan: string | null;
  diubah_oleh: string;
  diubah_oleh_nama: string;
  waktu: string;
}

export interface BarangDetailDto extends BarangDto {
  promo_aktif: Array<{
    id: string;
    nama_label: string;
    jenis: JenisPromo;
    min_qty: number;
    nilai: number;
    harga_efektif_satuan: number;
    diskon_satuan: number;
    berlaku_mulai: string;
    berlaku_selesai: string | null;
    aktif: boolean;
  }>;
  riwayat_harga: RiwayatHargaDto[];
  perbandingan_terkini: {
    tanggal: string;
    harga_kopdes_baku: number;
    harga_pasar: number | null;
    harga_acuan: number | null;
    selisih_pasar_nominal: number | null;
    selisih_pasar_persen: number | null;
    selisih_acuan_nominal: number | null;
    selisih_acuan_persen: number | null;
    status_kewajaran: StatusKewajaran;
    is_stale: boolean;
    waktu_pembaruan: string;
  } | null;
}

export interface PromoDto {
  id: string;
  kopdes_id: string;
  barang_id: string;
  barang_kode_sku: string;
  barang_nama: string;
  barang_satuan: string;
  barang_harga_jual: number;
  barang_teregulasi: boolean;
  harga_efektif_satuan: number;
  diskon_satuan: number;
  nama_label: string;
  jenis: JenisPromo;
  min_qty: number;
  nilai: number;
  berlaku_mulai: string;
  berlaku_selesai: string | null;
  aktif: boolean;
  dibuat_oleh: string;
  created_at: string;
  updated_at: string;
}

export interface PemasokDto {
  id: string;
  kopdes_id: string;
  kopdes_nama?: string;
  kode: string;
  nama: string;
  kontak: string | null;
  alamat: string | null;
  terverifikasi: boolean;
  aktif: boolean;
  created_at: string;
  updated_at: string;
}

export interface StokItemDto {
  barang_id: string;
  kopdes_id: string;
  kopdes_kode: string;
  kopdes_nama: string;
  kode_sku: string;
  barcode: string | null;
  nama: string;
  kategori: string;
  satuan: string;
  harga_jual: number;
  teregulasi: boolean;
  aktif: boolean;
  saldo: number;
  stok_minimum: number;
  status_stok: StokStatus;
  updated_at: string;
}

export interface StokRingkasanDto {
  total_sku: number;
  aman: number;
  rendah: number;
  habis: number;
  negatif: number;
}

export interface MutasiStokDto {
  id: string;
  kopdes_id: string;
  barang_id: string;
  jenis: JenisMutasi;
  jumlah_delta: number;
  saldo_sesudah: number;
  referensi_tipe: string;
  referensi_id: string;
  alasan: string | null;
  dibuat_oleh: string;
  dibuat_oleh_nama: string;
  dibuat_oleh_peran: UserRole;
  waktu: string;
}

export interface UserDto {
  id: string;
  nama: string;
  username: string;
  peran: UserRole;
  kopdes_id: string | null;
  kopdes?: KopdesSummaryDto | null;
  scope_level: ScopeLevel | null;
  scope_region_code: string | null;
  instansi: string | null;
  no_surat_tugas: string | null;
  no_hp: string | null;
  wajib_ganti_sandi: boolean;
  status: EntityStatus;
  last_login_at: string | null;
  created_at: string;
}

export interface PerangkatPosDto {
  id: string;
  kopdes_id: string;
  kode_perangkat: string;
  nama: string;
  device_fingerprint: string | null;
  status: EntityStatus;
  last_sync_at: string | null;
  created_at: string;
}

export interface FieldErrorDetail {
  field: string;
  issue: string;
}

export interface PaginatedData<T> {
  items: T[];
  pagination: PaginationMeta;
}

export function getHomePathForRole(role: UserRole): string {
  switch (role) {
    case "ADMINISTRATOR":
      return "/admin/kopdes";
    case "PENGURUS":
      return "/pengurus/pengguna";
    case "PEMERINTAH":
      return "/pemerintah";
    case "KASIR":
      return "/login";
  }
}

export function extractFieldErrors(details: unknown): Record<string, string> {
  if (!Array.isArray(details)) return {};
  const map: Record<string, string> = {};
  for (const item of details) {
    if (
      item &&
      typeof item === "object" &&
      "field" in item &&
      "issue" in item &&
      typeof (item as FieldErrorDetail).field === "string" &&
      typeof (item as FieldErrorDetail).issue === "string"
    ) {
      map[(item as FieldErrorDetail).field] = (item as FieldErrorDetail).issue;
    }
  }
  return map;
}

// =============================================================================
// Phase 4 — Keuangan, RAB, Anomali, Kepatuhan, Dashboard, Audit & Notifikasi
// =============================================================================

export interface PemasukanDto {
  id: string;
  kopdes_id: string;
  kopdes_kode: string;
  kopdes_nama: string;
  sumber: SumberPemasukan;
  nominal: number;
  tanggal: string;
  keterangan: string;
  transaksi_penjualan_id: string | null;
  entri_koreksi: boolean;
  referensi_koreksi_id: string | null;
  alasan_koreksi: string | null;
  memiliki_koreksi: boolean;
  dibuat_oleh: string;
  dibuat_oleh_nama: string;
  created_at: string;
}

export interface PengeluaranDto {
  id: string;
  kopdes_id: string;
  kopdes_kode: string;
  kopdes_nama: string;
  kategori: KategoriPengeluaran;
  nominal: number;
  tanggal: string;
  penerima: string | null;
  keterangan: string;
  sumber_bayar: SumberBayar;
  status_bukti: StatusBukti;
  pembelian_id: string | null;
  entri_koreksi: boolean;
  referensi_koreksi_id: string | null;
  alasan_koreksi: string | null;
  memiliki_koreksi: boolean;
  bukti: Array<{
    id: string;
    jenis: JenisBukti;
    original_filename: string;
    mime_type: string;
    status_verifikasi: StatusVerifikasi;
    catatan_verifikasi: string | null;
  }>;
  status_verifikasi_terbaru: StatusVerifikasi | null;
  dibuat_oleh: string;
  dibuat_oleh_nama: string;
  created_at: string;
}

export interface BuktiTransaksiDto {
  id: string;
  kopdes_id: string;
  kopdes_kode: string;
  kopdes_nama: string;
  kab_kota_nama: string;
  provinsi_nama: string;
  pengeluaran_id: string | null;
  pembelian_id: string | null;
  pembelian_nomor: string | null;
  pengeluaran: {
    kategori: KategoriPengeluaran | null;
    nominal: number | null;
    tanggal: string | null;
    penerima: string | null;
    keterangan: string | null;
  } | null;
  jenis: JenisBukti;
  original_filename: string;
  mime_type: string;
  size_bytes: number;
  sha256_checksum: string;
  status_verifikasi: StatusVerifikasi;
  diverifikasi_oleh: string | null;
  catatan_verifikasi: string | null;
  waktu_verifikasi: string | null;
  diunggah_oleh: string;
  diunggah_oleh_nama: string;
  created_at: string;
}

export interface RabItemDto {
  id: string | null;
  kategori: KategoriPengeluaran;
  nominal: number;
  catatan: string | null;
  pengeluaran_neto: number;
  sisa_anggaran: number | null;
  realisasi_persen: number | null;
  status_rab: "BELUM_DITETAPKAN" | "AMAN" | "MENDEKATI_BATAS" | "OVER_BUDGET";
  penanda: string | null;
  terkunci: boolean;
  updated_at: string | null;
}

export interface RabPeriodeDto {
  kopdes_id: string;
  kopdes_kode: string;
  kopdes_nama: string;
  periode: string;
  terkunci: boolean;
  dikunci_oleh: string | null;
  dikunci_oleh_nama: string | null;
  dikunci_pada: string | null;
  total_anggaran: number;
  total_pengeluaran: number;
  realisasi_persen: number | null;
  penanda_rab: string | null;
  items: RabItemDto[];
}

export interface RekapKeuanganDto {
  kopdes_id: string;
  kopdes_kode: string;
  kopdes_nama: string;
  provinsi_nama: string;
  kab_kota_nama: string;
  periode: string;
  total_pemasukan: number;
  total_pengeluaran: number;
  total_anggaran: number;
  saldo_periode: number;
  saldo_kumulatif: number;
  realisasi_persen: number | null;
  penanda_rab: string | null;
  rab_terkunci: boolean;
  rincian_kategori: Array<{
    kategori: KategoriPengeluaran;
    anggaran: number;
    pengeluaran_neto: number;
    sisa_anggaran: number | null;
    realisasi_persen: number | null;
    status_rab: "BELUM_DITETAPKAN" | "AMAN" | "MENDEKATI_BATAS" | "OVER_BUDGET";
    penanda: string | null;
    terkunci: boolean;
  }>;
  data_lengkap: boolean;
  catatan_kelengkapan: string[];
  jumlah_bukti_belum_lengkap: number;
  dihitung_pada: string;
}

export interface AnomaliDto {
  id: string;
  dedup_key: string;
  kopdes_id: string;
  kopdes_kode: string;
  kopdes_nama: string;
  kab_kota_nama: string;
  provinsi_nama: string;
  jenis: JenisAnomali;
  keparahan: TingkatKeparahan;
  referensi_tipe: string;
  referensi_id: string;
  judul: string;
  nilai_terukur: number | null;
  nilai_pembanding: number | null;
  keandalan_rendah: boolean;
  metadata: Record<string, unknown>;
  status: StatusAnomali;
  kesimpulan_akhir: string | null;
  ditutup_oleh: string | null;
  ditutup_pada: string | null;
  waktu_deteksi: string;
  updated_at: string;
}

export interface AnomaliDetailDto {
  id: string;
  dedup_key: string;
  kopdes: {
    id: string;
    kode: string;
    nama: string;
    kab_kota_nama: string;
    provinsi_nama: string;
  };
  jenis: JenisAnomali;
  keparahan: TingkatKeparahan;
  referensi_tipe: string;
  referensi_id: string;
  judul: string;
  nilai_terukur: number | null;
  nilai_pembanding: number | null;
  keandalan_rendah: boolean;
  metadata: Record<string, unknown>;
  status: StatusAnomali;
  kesimpulan_akhir: string | null;
  ditutup_oleh: string | null;
  ditutup_oleh_nama: string | null;
  ditutup_pada: string | null;
  waktu_deteksi: string;
  updated_at: string;
  bukti_terkait: Array<{
    id: string;
    jenis: JenisBukti;
    original_filename: string;
    mime_type: string;
    status_verifikasi: StatusVerifikasi;
    catatan_verifikasi: string | null;
    preview_url: string;
  }>;
  tindak_lanjut: Array<{
    id: string;
    pengguna_id: string;
    pengguna_nama: string;
    pengguna_peran: UserRole;
    status_sebelum: StatusAnomali;
    status_sesudah: StatusAnomali;
    catatan: string;
    lampiran_nama: string | null;
    lampiran_mime: string | null;
    lampiran_url: string | null;
    waktu: string;
  }>;
  audit_trail: Array<{
    id: string;
    aksi: AuditAksi;
    objek_tipe: string;
    objek_id: string | null;
    pengguna_nama: string | null;
    peran: string | null;
    nilai_sebelum: unknown;
    nilai_sesudah: unknown;
    waktu: string;
  }>;
  disclaimer: string;
}

export interface AnomaliRingkasanDto {
  by_tab: Record<"ALL" | "HARGA" | "ANGGARAN" | "STOK" | "BUKTI" | "OVERRIDE", number>;
  by_status: Record<StatusAnomali, number>;
  terbuka_total: number;
  terbuka_tinggi: number;
  disclaimer: string;
}

export interface KepatuhanListItemDto {
  kopdes_id: string;
  kopdes_kode: string;
  kopdes_nama: string;
  provinsi_kode: string;
  provinsi_nama: string;
  kab_kota_kode: string;
  kab_kota_nama: string;
  periode: string;
  skor_total: number;
  kategori: KategoriKepatuhan;
  skor_bukti: number;
  skor_sinkron: number;
  skor_anomali: number;
  skor_rab: number;
  bobot: { bukti: number; sinkron: number; anomali: number; rab: number };
  dihitung_pada: string;
}

export interface KepatuhanDrilldownDto extends KepatuhanListItemDto {
  komponen: {
    bukti: {
      pembilang: number;
      penyebut: number;
      skor: number;
      pemicu_penalti: Array<{
        pengeluaran_id: string;
        tanggal: string;
        kategori: KategoriPengeluaran;
        nominal: number;
        status_bukti: string;
        keterangan: string;
      }>;
    };
    sinkron: {
      pembilang: number;
      penyebut: number;
      skor: number;
      hari_terlambat: string[];
    };
    anomali: {
      tinggi: number;
      sedang: number;
      rendah: number;
      skor: number;
      pemicu_penalti: Array<{
        id: string;
        jenis: string;
        keparahan: string;
        status: string;
        judul: string;
        waktu_deteksi: string;
      }>;
    };
    rab: {
      pembilang: number;
      penyebut: number;
      ada_pengeluaran: boolean;
      skor: number;
      pemicu_penalti: Array<{
        kategori: KategoriPengeluaran;
        anggaran: number;
        pengeluaran_neto: number;
        realisasi_persen: number | null;
        alasan: string;
      }>;
    };
  };
}

export interface KonfigurasiAmbangDto {
  id: string;
  scope_level: ScopeLevel;
  wilayah_kode: string;
  wilayah_nama: string;
  kategori_komoditas: string;
  ambang_harga_perhatian_persen: number;
  ambang_harga_anomali_persen: number;
  ambang_harga_tinggi_persen: number;
  toleransi_harga_acuan_persen: number | null;
  batas_usang_hari: number;
  ambang_besar_persen_rab: number;
  ambang_besar_nominal: number;
  berulang_min_count: number;
  berulang_window_hari: number;
  berulang_toleransi_persen: number;
  margin_tipis_persen: number;
  margin_tipis_nominal: number;
  bobot_kepatuhan: { bukti: number; sinkron: number; anomali: number; rab: number } | null;
  alasan_perubahan: string;
  diubah_oleh: string;
  diubah_oleh_nama: string | null;
  updated_at: string;
}

export interface FinanceTrendPointDto {
  periode: string;
  total_pemasukan: number;
  total_pengeluaran: number;
  saldo_periode: number;
}

export interface KopdesComparisonRowDto {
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

export interface AuditTrailDto {
  id: string;
  pengguna_id: string | null;
  pengguna_nama: string | null;
  pengguna_username: string | null;
  peran: string | null;
  kopdes_id: string | null;
  kopdes_kode: string | null;
  kopdes_nama: string | null;
  aksi: AuditAksi;
  objek_tipe: string;
  objek_id: string | null;
  nilai_sebelum: unknown;
  nilai_sesudah: unknown;
  request_id: string | null;
  ip_address: string | null;
  user_agent: string | null;
  waktu: string;
}

export interface NotifikasiDto {
  id: string;
  kopdes_id: string | null;
  kopdes_kode: string | null;
  kopdes_nama: string | null;
  anomali_id: string | null;
  tipe: string;
  judul: string;
  pesan: string;
  dibaca: boolean;
  dibaca_pada: string | null;
  waktu: string;
}

export interface PosPenjualanDto {
  id: string;
  nomor_transaksi: string;
  kopdes_id: string;
  kopdes_kode?: string;
  kopdes_nama?: string;
  kasir_id: string;
  kasir_nama?: string;
  kode_perangkat?: string;
  waktu_transaksi: string;
  subtotal_normal: number;
  total_diskon: number;
  total_ppn: number;
  total: number;
  metode_bayar: MetodeBayar;
  uang_diterima: number;
  kembalian: number;
  referensi_pembayaran: string | null;
  has_override: boolean;
  status: StatusPenjualan;
  void_alasan: string | null;
  void_waktu: string | null;
  created_offline: boolean;
  synced_at: string;
}

export interface PosPembelianDto {
  id: string;
  nomor_pembelian: string;
  nomor_nota_pemasok: string | null;
  kopdes_id: string;
  kopdes_kode?: string;
  kopdes_nama?: string;
  pemasok_id: string;
  pemasok_nama?: string;
  dibuat_oleh_nama?: string;
  waktu_pembelian: string;
  total: number;
  sumber_bayar: SumberBayar;
  status_bukti: StatusBukti;
  catatan: string | null;
  bukti_terbaru?: {
    id: string;
    status_verifikasi: StatusVerifikasi;
    original_filename: string;
  } | null;
}

export interface PosSesiKasirDto {
  id: string;
  kopdes_id: string;
  kasir_id: string;
  kasir_nama?: string;
  kode_perangkat?: string;
  waktu_buka: string;
  waktu_tutup: string | null;
  modal_awal: number;
  total_tunai_penjualan: number;
  total_qris_penjualan: number;
  total_pembelian_laci: number;
  kas_ekspektasi: number;
  kas_aktual: number | null;
  selisih_kas: number | null;
  catatan: string | null;
  status: "TERBUKA" | "DITUTUP";
}

export interface JobFailedRegionDto {
  region_code: string;
  province_id?: number | null;
  regency_id?: number | null;
  status_code?: number | null;
  reason: string;
}

export interface JobExecutionLogDto {
  id: string;
  job_name: string;
  adapter_name: string | null;
  triggered_by: "SCHEDULE" | "MANUAL";
  triggered_by_user_id: string | null;
  triggered_by_user_nama: string | null;
  status: JobStatus;
  records_fetched: number;
  records_saved: number;
  records_failed: number;
  error_message: string | null;
  metadata: {
    start_date?: string;
    end_date?: string;
    target_count?: number;
    succeeded_regions_count?: number;
    failed_regions_count?: number;
    chunk_count?: number;
    chunk_size?: number;
    normalized_count?: number;
    skipped_count?: number;
    unmapped_count?: number;
    recomputed_comparisons?: number;
    failed_regions?: JobFailedRegionDto[];
    errors?: Array<{ raw: string; reason: string }>;
  } | null;
  duration_ms: number | null;
  started_at: string;
  finished_at: string | null;
}

export interface PriceEngineStatusDto {
  price_engine: {
    status: "ok" | "error";
    active_adapter?: string;
    oil_density_kg_per_l?: number;
    target_regions_count?: number;
    commodities_count?: number;
    error?: string;
  };
  default_adapter: "pihps" | "mock";
  cron_schedule: string;
  cron_description: string;
  lookback_days: number;
  oil_density_kg_per_l: number;
  chunk_size: number;
  default_target_count: number;
  is_running: boolean;
  lock_ttl_seconds: number;
  total_harga_referensi: number;
  latest_log: JobExecutionLogDto | null;
}

export interface CsvImportHargaResultDto {
  parser: "price-engine" | "local-fallback";
  jenis: JenisHargaRef;
  sumber: string;
  normalized_count: number;
  imported: number;
  skipped: number;
  failed_count: number;
  recomputed_comparisons: number;
  errors: Array<{ raw: string; reason: string }>;
}

export interface CsvImportBarangResultDto {
  total_rows: number;
  imported: number;
  skipped: number;
  imported_skus: string[];
  errors: Array<{
    row: number;
    kode_sku: string | null;
    field?: string;
    reason: string;
  }>;
}

export interface KritikSaranInternalDto {
  id: string;
  tracking_code: string;
  kopdes_id: string;
  kopdes_kode: string;
  kopdes_slug: string;
  kopdes_nama: string;
  kab_kota_nama: string;
  provinsi_nama: string;
  kategori: KategoriKritik;
  pesan: string;
  nama_pelapor: string | null;
  kontak_pelapor: string | null;
  anonim: boolean;
  status: StatusKritik;
  tanggapan: string | null;
  ditanggapi_oleh: string | null;
  ditanggapi_oleh_nama: string | null;
  waktu_tanggapan: string | null;
  created_at: string;
}

export interface KritikRingkasanDto {
  total: number;
  baru: number;
  ditinjau: number;
  selesai: number;
  rata_rata_respons_jam: number | null;
}
