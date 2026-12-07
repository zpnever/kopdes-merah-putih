import type { EntityStatus, ScopeLevel, UserRole, ZonaWaktu } from "@kopdes/shared/enums";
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
  qris_nmid: string | null;
  telepon: string | null;
  status: EntityStatus;
  created_at: string;
  updated_at: string;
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
