// Canonical enums — IDENTIK dengan docs/DATABASE_SCHEMA.md §2.
// Catatan keras: TIDAK ADA peran PENGAWAS (semua fungsi pengawasan dipegang PEMERINTAH).

export const USER_ROLES = ["KASIR", "PENGURUS", "PEMERINTAH", "ADMINISTRATOR"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const SCOPE_LEVELS = ["NASIONAL", "PROVINSI", "KAB_KOTA"] as const;
export type ScopeLevel = (typeof SCOPE_LEVELS)[number];

export const ENTITY_STATUSES = ["AKTIF", "NONAKTIF"] as const;
export type EntityStatus = (typeof ENTITY_STATUSES)[number];

export const ZONA_WAKTU_VALUES = ["Asia/Jakarta", "Asia/Makassar", "Asia/Jayapura"] as const;
export type ZonaWaktu = (typeof ZONA_WAKTU_VALUES)[number];

export const JENIS_PROMO_VALUES = [
  "DISKON_NOMINAL",
  "DISKON_PERSEN",
  "HARGA_SPESIAL",
  "GROSIR_BERTINGKAT",
] as const;
export type JenisPromo = (typeof JENIS_PROMO_VALUES)[number];

export const JENIS_MUTASI_VALUES = [
  "PENJUALAN",
  "VOID_PENJUALAN",
  "PEMBELIAN",
  "KOREKSI_PEMBELIAN",
  "OPNAME_MASUK",
  "OPNAME_KELUAR",
  "PENYESUAIAN_MANUAL",
] as const;
export type JenisMutasi = (typeof JENIS_MUTASI_VALUES)[number];

export const METODE_BAYAR_VALUES = ["TUNAI", "QRIS_STATIS"] as const;
export type MetodeBayar = (typeof METODE_BAYAR_VALUES)[number];

export const STATUS_PENJUALAN_VALUES = ["NORMAL", "VOID"] as const;
export type StatusPenjualan = (typeof STATUS_PENJUALAN_VALUES)[number];

export const STATUS_SINKRON_VALUES = [
  "MENUNGGU_SINKRON",
  "SEDANG_SINKRON",
  "TERSINKRON",
  "GAGAL_SINKRON",
] as const;
export type StatusSinkron = (typeof STATUS_SINKRON_VALUES)[number];

export const STATUS_SESI_VALUES = ["TERBUKA", "DITUTUP"] as const;
export type StatusSesi = (typeof STATUS_SESI_VALUES)[number];

export const SUMBER_BAYAR_VALUES = ["TRANSFER_PUSAT", "LACI_KASIR"] as const;
export type SumberBayar = (typeof SUMBER_BAYAR_VALUES)[number];

export const SUMBER_PEMASUKAN_VALUES = [
  "PENJUALAN_POS",
  "SIMPANAN_ANGGOTA",
  "MODAL_HIBAH",
  "LAINNYA",
] as const;
export type SumberPemasukan = (typeof SUMBER_PEMASUKAN_VALUES)[number];

export const KATEGORI_PENGELUARAN_VALUES = [
  "PEMBELIAN_BARANG",
  "OPERASIONAL",
  "TRANSPORTASI",
  "GAJI",
  "LAIN_LAIN",
] as const;
export type KategoriPengeluaran = (typeof KATEGORI_PENGELUARAN_VALUES)[number];

export const STATUS_BUKTI_VALUES = ["LENGKAP", "MENUNGGU_UNGGAH", "TANPA_BUKTI"] as const;
export type StatusBukti = (typeof STATUS_BUKTI_VALUES)[number];

export const JENIS_BUKTI_VALUES = ["NOTA", "INVOICE", "BUKTI_BAYAR"] as const;
export type JenisBukti = (typeof JENIS_BUKTI_VALUES)[number];

export const STATUS_VERIFIKASI_VALUES = [
  "BELUM_DIVERIFIKASI",
  "VALID",
  "TIDAK_VALID",
  "PERLU_KLARIFIKASI",
] as const;
export type StatusVerifikasi = (typeof STATUS_VERIFIKASI_VALUES)[number];

export const JENIS_HARGA_REF_VALUES = ["PASAR_PIHPS", "HARGA_ACUAN_HET"] as const;
export type JenisHargaRef = (typeof JENIS_HARGA_REF_VALUES)[number];

export const STATUS_KEWAJARAN_VALUES = [
  "NORMAL",
  "PERLU_PERHATIAN",
  "ANOMALI",
  "BELUM_ADA_PEMBANDING",
] as const;
export type StatusKewajaran = (typeof STATUS_KEWAJARAN_VALUES)[number];

export const JENIS_ANOMALI_VALUES = [
  "HARGA_PASAR",
  "HARGA_HET",
  "OVER_BUDGET",
  "PENGELUARAN_LUAR_RAB",
  "PENGELUARAN_BERULANG",
  "TRANSAKSI_BESAR",
  "TANPA_BUKTI",
  "BUKTI_TIDAK_VALID",
  "OVERRIDE_HARGA_BERULANG",
  "STOK_NEGATIF",
  "SELISIH_OPNAME",
  "MARGIN_TIPIS",
] as const;
export type JenisAnomali = (typeof JENIS_ANOMALI_VALUES)[number];

export const TINGKAT_KEPARAHAN_VALUES = ["RENDAH", "SEDANG", "TINGGI"] as const;
export type TingkatKeparahan = (typeof TINGKAT_KEPARAHAN_VALUES)[number];

export const STATUS_ANOMALI_VALUES = [
  "BARU",
  "DITINJAU",
  "DALAM_PEMERIKSAAN",
  "SELESAI_DIBENARKAN",
  "SELESAI_TERBUKTI",
] as const;
export type StatusAnomali = (typeof STATUS_ANOMALI_VALUES)[number];

export const KATEGORI_KEPATUHAN_VALUES = ["PATUH", "CUKUP", "PERLU_PEMBINAAN"] as const;
export type KategoriKepatuhan = (typeof KATEGORI_KEPATUHAN_VALUES)[number];

export const KATEGORI_KRITIK_VALUES = [
  "HARGA",
  "KUALITAS_BARANG",
  "PELAYANAN",
  "STOK",
  "LAINNYA",
] as const;
export type KategoriKritik = (typeof KATEGORI_KRITIK_VALUES)[number];

export const STATUS_KRITIK_VALUES = ["BARU", "DITINJAU", "SELESAI"] as const;
export type StatusKritik = (typeof STATUS_KRITIK_VALUES)[number];

export const JOB_STATUS_VALUES = ["RUNNING", "SUCCESS", "PARTIAL", "FAILED"] as const;
export type JobStatus = (typeof JOB_STATUS_VALUES)[number];

export const AUDIT_AKSI_VALUES = [
  "LOGIN",
  "LOGIN_FAILED",
  "LOGOUT",
  "ACCESS_DENIED",
  "CREATE",
  "UPDATE",
  "SOFT_DELETE",
  "VOID",
  "CORRECT",
  "LOCK",
  "UNLOCK",
  "VERIFY",
  "EXPORT",
  "READ_FINANCIAL",
  "DOWNLOAD_EVIDENCE",
  "SYNC_BATCH",
  "CONFIG_CHANGE",
  "TRIGGER_JOB",
] as const;
export type AuditAksi = (typeof AUDIT_AKSI_VALUES)[number];

export const SYNC_ENTITY_TYPES = [
  "SESI_BUKA",
  "PENJUALAN",
  "VOID",
  "PEMBELIAN",
  "OPNAME",
  "SESI_TUTUP",
] as const;
export type SyncEntityType = (typeof SYNC_ENTITY_TYPES)[number];

export const ERROR_CODES = [
  "BAD_REQUEST",
  "UNAUTHORIZED",
  "TOKEN_EXPIRED",
  "FORBIDDEN_ROLE",
  "FORBIDDEN_SCOPE",
  "NOT_FOUND",
  "DUPLICATE_RESOURCE",
  "RAB_LOCKED",
  "JOB_ALREADY_RUNNING",
  "INVALID_STATE_TRANSITION",
  "FILE_TOO_LARGE",
  "UNSUPPORTED_FILE_TYPE",
  "VALIDATION_ERROR",
  "HET_OVERRIDE_FORBIDDEN",
  "HET_PROMO_FORBIDDEN",
  "INSUFFICIENT_STOCK",
  "CONCLUSION_REQUIRED",
  "RATE_LIMITED",
  "ACCOUNT_LOCKED",
  "INTERNAL_ERROR",
  "AUDIT_WRITE_FAILED",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];
