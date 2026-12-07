// Konstanta default berdasarkan PRD §2.2 (TBD-07, TBD-09) & §8 (NFR-SAF-03, NFR-SEC-07).

export const DISCLAIMER_HARGA_INDONESIA =
  "Status kewajaran harga dan temuan anomali merupakan indikasi otomatis berdasarkan data pembanding pada tanggal yang tercantum, bukan bukti pelanggaran. Periksa konteks wilayah dan tanggal pembaruan.";

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

export const ALLOWED_EVIDENCE_MIMES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
] as const;

export const ALLOWED_IMAGE_MIMES = ["image/jpeg", "image/png", "image/webp"] as const;

// Unambiguous uppercase alphanumeric charset (tanpa 0, O, 1, I, L)
export const TRACKING_CODE_CHARSET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export const DEFAULT_THRESHOLDS = {
  ambangHargaPerhatianPersen: 10,
  ambangHargaAnomaliPersen: 20,
  ambangHargaTinggiPersen: 35,
  toleransiHargaAcuanPersen: 0,
  batasUsangHari: 3,
  ambangBesarPersenRab: 20,
  ambangBesarNominal: 5_000_000,
  berulangMinCount: 3,
  berulangWindowHari: 7,
  berulangToleransiPersen: 5,
  marginTipisPersen: 5,
  marginTipisNominal: 500,
  overrideHarianMinCount: 3,
  overrideMingguanMinCount: 5,
} as const;

export const DEFAULT_BOBOT_KEPATUHAN = {
  bukti: 35,
  sinkron: 20,
  anomali: 25,
  rab: 20,
} as const;

export const PENALTI_ANOMALI = {
  TINGGI: 15,
  SEDANG: 7,
  RENDAH: 3,
} as const;

export const ZONA_WAKTU_LABELS = {
  "Asia/Jakarta": "WIB",
  "Asia/Makassar": "WITA",
  "Asia/Jayapura": "WIT",
} as const;

// Daftar field sensitif yang DILARANG muncul di endpoint /api/v1/public/* (BR-10)
export const FORBIDDEN_PUBLIC_FIELDS = [
  "harga_beli",
  "hargaBeli",
  "password_hash",
  "passwordHash",
  "saldo",
  "saldo_periode",
  "saldo_kumulatif",
  "total_pemasukan",
  "total_pengeluaran",
  "total_anggaran",
  "realisasi_persen",
  "nama_pelapor",
  "kontak_pelapor",
  "ip_hash",
  "storage_path",
  "berkas_path",
  "token_hash",
] as const;
