import {
  METODE_BAYAR_VALUES,
  STATUS_BUKTI_VALUES,
  STATUS_PENJUALAN_VALUES,
  STATUS_SESI_VALUES,
  STATUS_VERIFIKASI_VALUES,
  SUMBER_BAYAR_VALUES,
  SYNC_ENTITY_TYPES,
} from "@kopdes/shared/enums";
import { paginationQuerySchema, uuidSchema } from "@kopdes/shared/schemas";
import { z } from "zod";
import { booleanQuerySchema } from "../barang/helpers.ts";

const isoTimestampSchema = z
  .string()
  .trim()
  .refine((v) => !Number.isNaN(Date.parse(v)), {
    message: "Format timestamp ISO 8601 UTC tidak valid",
  });

const optionalDateFilterSchema = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v === "" ? undefined : v))
  .refine((v) => v === undefined || !Number.isNaN(Date.parse(v)), {
    message: "Format tanggal tidak valid (gunakan YYYY-MM-DD atau ISO 8601)",
  });

export const masterDeltaQuerySchema = z.object({
  since: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v === "" ? undefined : v))
    .refine((v) => v === undefined || !Number.isNaN(Date.parse(v)), {
      message: "Parameter 'since' harus berupa timestamp ISO 8601 UTC yang valid",
    }),
});

export const syncBatchItemSchema = z.object({
  idempotency_key: z.string().trim().min(3).max(160),
  entity_type: z.enum(SYNC_ENTITY_TYPES),
  entity_id: uuidSchema,
  client_timestamp: isoTimestampSchema,
  payload: z.record(z.unknown()),
});

export const syncBatchRequestSchema = z.object({
  perangkat_id: uuidSchema.optional(),
  kode_perangkat: z
    .string()
    .trim()
    .min(2, "kode_perangkat minimal 2 karakter")
    .max(12, "kode_perangkat maksimal 12 karakter")
    .optional(),
  items: z
    .array(syncBatchItemSchema)
    .min(0)
    .max(50, "Maksimal 50 item per permintaan sinkronisasi batch"),
});

export const sesiBukaPayloadSchema = z.object({
  modal_awal: z.coerce.number().int().min(0, "Modal awal tidak boleh negatif").max(10_000_000_000),
  waktu_buka: isoTimestampSchema.optional(),
  catatan: z.string().trim().max(500).nullable().optional(),
});

export const sesiTutupPayloadSchema = z.object({
  sesi_kasir_id: uuidSchema.optional(),
  kas_aktual: z.coerce.number().int().min(0, "Kas aktual tidak boleh negatif").max(10_000_000_000),
  waktu_tutup: isoTimestampSchema.optional(),
  catatan: z.string().trim().max(500).nullable().optional(),
});

export const penjualanLinePayloadSchema = z.object({
  id: uuidSchema.optional(),
  barang_id: uuidSchema,
  jumlah: z.coerce
    .number()
    .positive("Jumlah barang harus lebih dari 0")
    .max(1_000_000, "Jumlah barang terlalu besar"),
  harga_standar: z.coerce.number().int().min(0).max(10_000_000_000),
  promo_id: uuidSchema.nullable().optional(),
  promo_label_snapshot: z.string().trim().max(80).nullable().optional(),
  diskon_satuan: z.coerce.number().int().min(0).max(10_000_000_000).default(0),
  harga_jual_snapshot: z.coerce.number().int().min(0).max(10_000_000_000),
  tarif_ppn_persen: z.coerce.number().min(0).max(100).default(0),
  is_override: z.boolean().default(false),
  alasan_override: z.string().trim().max(500).nullable().optional(),
  kode_sku_snapshot: z.string().trim().max(40).optional(),
  nama_barang_snapshot: z.string().trim().max(160).optional(),
  satuan_snapshot: z.string().trim().max(24).optional(),
});

export const penjualanPayloadSchema = z.object({
  nomor_transaksi: z
    .string()
    .trim()
    .min(8, "nomor_transaksi minimal 8 karakter")
    .max(48, "nomor_transaksi maksimal 48 karakter"),
  sesi_kasir_id: uuidSchema.nullable().optional(),
  waktu_transaksi: isoTimestampSchema.optional(),
  metode_bayar: z.enum(METODE_BAYAR_VALUES),
  uang_diterima: z.coerce.number().int().min(0).max(100_000_000_000),
  referensi_pembayaran: z.string().trim().max(100).nullable().optional(),
  allow_negative_stock: z.boolean().optional().default(false),
  negative_stock_reason: z.string().trim().max(500).nullable().optional(),
  created_offline: z.boolean().optional().default(false),
  items: z.array(penjualanLinePayloadSchema).min(1, "Transaksi minimal memiliki 1 item barang"),
});

export const voidPayloadSchema = z.object({
  transaksi_id: uuidSchema.optional(),
  alasan: z
    .string()
    .trim()
    .min(5, "Alasan void wajib diisi minimal 5 karakter")
    .max(500, "Alasan void maksimal 500 karakter"),
  waktu_void: isoTimestampSchema.optional(),
});

export const pembelianLinePayloadSchema = z.object({
  id: uuidSchema.optional(),
  barang_id: uuidSchema,
  jumlah: z.coerce
    .number()
    .positive("Jumlah barang masuk harus lebih dari 0")
    .max(1_000_000, "Jumlah barang terlalu besar"),
  harga_beli_satuan: z.coerce
    .number()
    .int()
    .min(0, "Harga beli satuan tidak boleh negatif")
    .max(10_000_000_000),
});

export const pembelianPayloadSchema = z.object({
  nomor_pembelian: z
    .string()
    .trim()
    .min(8, "nomor_pembelian minimal 8 karakter")
    .max(48, "nomor_pembelian maksimal 48 karakter"),
  pemasok_id: uuidSchema,
  sesi_kasir_id: uuidSchema.nullable().optional(),
  nomor_nota_pemasok: z.string().trim().max(80).nullable().optional(),
  waktu_pembelian: isoTimestampSchema.optional(),
  sumber_bayar: z.enum(SUMBER_BAYAR_VALUES).default("TRANSFER_PUSAT"),
  has_photo: z.boolean().optional().default(true),
  catatan: z.string().trim().max(500).nullable().optional(),
  created_offline: z.boolean().optional().default(false),
  items: z.array(pembelianLinePayloadSchema).min(1, "Pembelian minimal memiliki 1 item barang"),
});

export const opnamePayloadSchema = z.object({
  barang_id: uuidSchema,
  stok_fisik: z.coerce
    .number()
    .min(0, "Stok fisik tidak boleh bernilai negatif")
    .max(999_999_999, "Stok fisik terlalu besar"),
  alasan: z
    .string()
    .trim()
    .min(5, "Alasan stok opname wajib diisi minimal 5 karakter")
    .max(500, "Alasan stok opname maksimal 500 karakter"),
  waktu: isoTimestampSchema.optional(),
});

export const listPenjualanQuerySchema = paginationQuerySchema.extend({
  kopdes_id: uuidSchema.optional(),
  kasir_id: uuidSchema.optional(),
  sesi_kasir_id: uuidSchema.optional(),
  metode_bayar: z.enum(METODE_BAYAR_VALUES).optional(),
  status: z.enum(STATUS_PENJUALAN_VALUES).optional(),
  has_override: booleanQuerySchema,
  from: optionalDateFilterSchema,
  to: optionalDateFilterSchema,
  q: z.string().trim().max(120).optional(),
});

export const listPembelianQuerySchema = paginationQuerySchema.extend({
  kopdes_id: uuidSchema.optional(),
  pemasok_id: uuidSchema.optional(),
  sesi_kasir_id: uuidSchema.optional(),
  sumber_bayar: z.enum(SUMBER_BAYAR_VALUES).optional(),
  status_bukti: z.enum(STATUS_BUKTI_VALUES).optional(),
  status_verifikasi: z.enum(STATUS_VERIFIKASI_VALUES).optional(),
  from: optionalDateFilterSchema,
  to: optionalDateFilterSchema,
  q: z.string().trim().max(120).optional(),
});

export const listSesiKasirQuerySchema = paginationQuerySchema.extend({
  kopdes_id: uuidSchema.optional(),
  kasir_id: uuidSchema.optional(),
  status: z.enum(STATUS_SESI_VALUES).optional(),
  from: optionalDateFilterSchema,
  to: optionalDateFilterSchema,
});

export const openSesiBodySchema = z.object({
  id: uuidSchema.optional(),
  perangkat_id: uuidSchema.optional(),
  kode_perangkat: z.string().trim().min(2).max(12).optional(),
  modal_awal: z.coerce.number().int().min(0, "Modal awal tidak boleh negatif").max(10_000_000_000),
  waktu_buka: isoTimestampSchema.optional(),
  catatan: z.string().trim().max(500).nullable().optional(),
});

export const closeSesiBodySchema = z.object({
  kas_aktual: z.coerce.number().int().min(0, "Kas aktual tidak boleh negatif").max(10_000_000_000),
  catatan: z.string().trim().max(500).nullable().optional(),
  waktu_tutup: isoTimestampSchema.optional(),
});

export const voidPenjualanBodySchema = z.object({
  alasan: z
    .string()
    .trim()
    .min(5, "Alasan void wajib diisi minimal 5 karakter")
    .max(500, "Alasan void maksimal 500 karakter"),
});

export type SyncBatchItemInput = z.infer<typeof syncBatchItemSchema>;
