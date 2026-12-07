import { ApiClientError, createPublicClient } from "@kopdes/api-client/public";
import type {
  KategoriKritik,
  StatusKewajaran,
  StatusKritik,
  ZonaWaktu,
} from "@kopdes/shared/enums";
import type { PaginationMeta, SuccessEnvelope } from "@kopdes/shared/schemas";

// BR-10: Same-origin rewrite `/api/v1/public/:path*` dengan `credentials: "omit"`.
export const publicApi = createPublicClient({ baseUrl: "" });

export async function publicGet<T>(path: string): Promise<SuccessEnvelope<T>> {
  const res = await publicApi.get<T>(path);
  if (!res.success) {
    throw new ApiClientError(500, res);
  }
  return res;
}

export async function publicPost<T>(path: string, body: unknown): Promise<SuccessEnvelope<T>> {
  const res = await publicApi.post<T>(path, body);
  if (!res.success) {
    throw new ApiClientError(500, res);
  }
  return res;
}

export { ApiClientError };

// =============================================================================
// Public DTOs (100% bebas data keuangan, stok internal, & PII)
// =============================================================================

export interface PublicWilayahDto {
  kode: string;
  nama: string;
  level: "NASIONAL" | "PROVINSI" | "KAB_KOTA";
  parent_kode: string | null;
}

export interface PublicKomoditasDto {
  id: string;
  kode: string;
  nama_baku: string;
  kategori: string;
  satuan_baku: string;
  teregulasi_default: boolean;
}

export interface PublicHargaSummaryCounts {
  total: number;
  normal: number;
  perhatian: number;
  anomali: number;
  belum_ada_pembanding: number;
  usang?: number;
}

export interface PublicKopdesDto {
  id: string;
  kode: string;
  slug: string;
  nama: string;
  alamat: string | null;
  desa_kelurahan: string;
  kecamatan: string;
  kab_kota_kode: string;
  kab_kota_nama: string;
  provinsi_kode: string;
  provinsi_nama: string;
  zona_waktu: ZonaWaktu;
  terakhir_diperbarui: string | null;
  ringkasan_harga: PublicHargaSummaryCounts;
}

export interface PublicHargaItemDto {
  barang_id: string;
  kopdes: {
    id: string;
    kode: string;
    slug: string;
    nama: string;
    kab_kota_kode: string;
    kab_kota_nama: string;
    provinsi_kode: string;
    provinsi_nama: string;
    alamat?: string | null;
    desa_kelurahan?: string;
    kecamatan?: string;
    zona_waktu?: ZonaWaktu;
  };
  kode_sku: string;
  nama_barang: string;
  kategori: string;
  satuan: string;
  faktor_konversi_satuan: number;
  teregulasi: boolean;
  foto_url: string | null;
  komoditas_id: string | null;
  komoditas_kode: string | null;
  komoditas_nama: string | null;
  harga_kopdes_asli: number;
  harga_kopdes_baku: number;
  satuan_baku: string;
  harga_pasar: number | null;
  sumber_pasar: string | null;
  tanggal_pasar: string | null;
  harga_acuan: number | null;
  sumber_acuan: string | null;
  no_regulasi: string | null;
  tanggal_acuan: string | null;
  selisih_pasar_nominal: number | null;
  selisih_pasar_persen: number | null;
  selisih_acuan_nominal: number | null;
  selisih_acuan_persen: number | null;
  status_kewajaran: StatusKewajaran;
  is_stale: boolean;
  waktu_pembaruan: string;
}

export interface PublicHargaListData {
  items: PublicHargaItemDto[];
  ringkasan: {
    total_kopdes_aktif: number;
    total_komoditas_dipantau: number;
    total_barang: number;
    normal: number;
    perhatian: number;
    anomali: number;
    belum_ada_pembanding: number;
    persen_normal: number | null;
  };
  kategori_tersedia: string[];
  terakhir_diperbarui: string | null;
  disclaimer: string;
  pagination?: PaginationMeta;
}

export interface PublicKopdesDetailData {
  kopdes: Omit<PublicKopdesDto, "ringkasan_harga" | "terakhir_diperbarui">;
  ringkasan_harga: PublicHargaSummaryCounts;
  kategori_tersedia: string[];
  items: PublicHargaItemDto[];
  terakhir_diperbarui: string | null;
  disclaimer: string;
}

export interface PublicHargaHistoryRow {
  tanggal: string;
  harga_kopdes_baku: number;
  harga_pasar: number | null;
  harga_acuan: number | null;
  status_kewajaran: StatusKewajaran;
  is_stale: boolean;
  waktu_pembaruan: string;
}

export interface PublicHargaDetailDto extends PublicHargaItemDto {
  riwayat_harga: PublicHargaHistoryRow[];
  aturan_ambang_default: {
    perhatian_persen: number;
    anomali_persen: number;
    tinggi_persen: number;
    toleransi_het_persen: number;
    batas_usang_hari: number;
  };
  disclaimer: string;
}

export interface PublicTrenPoint {
  tanggal: string;
  harga_kopdes_baku: number;
  harga_pasar: number | null;
  harga_acuan: number | null;
  status_kewajaran: StatusKewajaran;
  is_stale: boolean;
}

export interface PublicTrenData {
  range: "7d" | "30d" | "90d" | "1y";
  from: string;
  to: string;
  series: PublicTrenPoint[];
  sumber: string[];
  terakhir_diperbarui: string | null;
  disclaimer: string;
}

export interface PublicKritikSubmitResult {
  tracking_code: string;
  kopdes_nama: string;
  kategori: KategoriKritik;
  status: StatusKritik;
  created_at: string;
}

export interface PublicKritikTrackDto {
  tracking_code: string;
  kopdes_id: string;
  kopdes_nama: string;
  kopdes_slug: string;
  kategori: KategoriKritik;
  pesan: string;
  status: StatusKritik;
  tanggapan: string | null;
  created_at: string;
  waktu_tanggapan: string | null;
}

export const KATEGORI_KRITIK_LABELS: Record<KategoriKritik, string> = {
  HARGA: "Harga Barang",
  KUALITAS_BARANG: "Kualitas Barang",
  PELAYANAN: "Pelayanan Gerai",
  STOK: "Ketersediaan Stok",
  LAINNYA: "Lainnya",
};

export function formatShortIsoDate(isoDate: string | null | undefined): string {
  if (!isoDate) return "—";
  const parts = isoDate.split("-").map(Number);
  if (parts.length < 3) return isoDate;
  const dt = new Date(Date.UTC(parts[0] ?? 2026, (parts[1] ?? 1) - 1, parts[2] ?? 1));
  if (Number.isNaN(dt.getTime())) return isoDate;
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "UTC",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(dt);
}
