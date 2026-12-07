import {
  ENTITY_STATUSES,
  JENIS_ANOMALI_VALUES,
  JENIS_BUKTI_VALUES,
  JENIS_HARGA_REF_VALUES,
  JENIS_MUTASI_VALUES,
  JENIS_PROMO_VALUES,
  JOB_STATUS_VALUES,
  KATEGORI_KEPATUHAN_VALUES,
  KATEGORI_KRITIK_VALUES,
  KATEGORI_PENGELUARAN_VALUES,
  METODE_BAYAR_VALUES,
  SCOPE_LEVELS,
  STATUS_ANOMALI_VALUES,
  STATUS_BUKTI_VALUES,
  STATUS_KEWAJARAN_VALUES,
  STATUS_KRITIK_VALUES,
  STATUS_PENJUALAN_VALUES,
  STATUS_SESI_VALUES,
  STATUS_VERIFIKASI_VALUES,
  SUMBER_BAYAR_VALUES,
  SUMBER_PEMASUKAN_VALUES,
  TINGKAT_KEPARAHAN_VALUES,
  USER_ROLES,
  ZONA_WAKTU_VALUES,
} from "@kopdes/shared/enums";
import { pgEnum } from "drizzle-orm/pg-core";

export const userRoleEnum = pgEnum("user_role", USER_ROLES);
export const scopeLevelEnum = pgEnum("scope_level", SCOPE_LEVELS);
export const entityStatusEnum = pgEnum("entity_status", ENTITY_STATUSES);
export const zonaWaktuEnum = pgEnum("zona_waktu_enum", ZONA_WAKTU_VALUES);
export const jenisPromoEnum = pgEnum("jenis_promo", JENIS_PROMO_VALUES);
export const jenisMutasiEnum = pgEnum("jenis_mutasi", JENIS_MUTASI_VALUES);
export const metodeBayarEnum = pgEnum("metode_bayar", METODE_BAYAR_VALUES);
export const statusPenjualanEnum = pgEnum("status_penjualan", STATUS_PENJUALAN_VALUES);
export const statusSesiEnum = pgEnum("status_sesi", STATUS_SESI_VALUES);
export const sumberBayarEnum = pgEnum("sumber_bayar", SUMBER_BAYAR_VALUES);
export const sumberPemasukanEnum = pgEnum("sumber_pemasukan", SUMBER_PEMASUKAN_VALUES);
export const kategoriPengeluaranEnum = pgEnum("kategori_pengeluaran", KATEGORI_PENGELUARAN_VALUES);
export const statusBuktiEnum = pgEnum("status_bukti", STATUS_BUKTI_VALUES);
export const jenisBuktiEnum = pgEnum("jenis_bukti", JENIS_BUKTI_VALUES);
export const statusVerifikasiEnum = pgEnum("status_verifikasi", STATUS_VERIFIKASI_VALUES);
export const jenisHargaRefEnum = pgEnum("jenis_harga_ref", JENIS_HARGA_REF_VALUES);
export const statusKewajaranEnum = pgEnum("status_kewajaran", STATUS_KEWAJARAN_VALUES);
export const jenisAnomaliEnum = pgEnum("jenis_anomali", JENIS_ANOMALI_VALUES);
export const tingkatKeparahanEnum = pgEnum("tingkat_keparahan", TINGKAT_KEPARAHAN_VALUES);
export const statusAnomaliEnum = pgEnum("status_anomali", STATUS_ANOMALI_VALUES);
export const kategoriKepatuhanEnum = pgEnum("kategori_kepatuhan", KATEGORI_KEPATUHAN_VALUES);
export const kategoriKritikEnum = pgEnum("kategori_kritik", KATEGORI_KRITIK_VALUES);
export const statusKritikEnum = pgEnum("status_kritik", STATUS_KRITIK_VALUES);
export const jobStatusEnum = pgEnum("job_status", JOB_STATUS_VALUES);
