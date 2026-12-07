import { desc, sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  index,
  numeric,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { barang, pemasok, promoBarang } from "./catalog.ts";
import { kopdes, pengguna, perangkatPos } from "./core.ts";
import {
  metodeBayarEnum,
  statusBuktiEnum,
  statusPenjualanEnum,
  statusSesiEnum,
  sumberBayarEnum,
} from "./enums.ts";

// 14. sesi_kasir
export const sesiKasir = pgTable(
  "sesi_kasir",
  {
    id: uuid("id").primaryKey(),
    kopdesId: uuid("kopdes_id")
      .notNull()
      .references(() => kopdes.id, { onDelete: "restrict" }),
    kasirId: uuid("kasir_id")
      .notNull()
      .references(() => pengguna.id, { onDelete: "restrict" }),
    perangkatId: uuid("perangkat_id")
      .notNull()
      .references(() => perangkatPos.id, { onDelete: "restrict" }),
    waktuBuka: timestamp("waktu_buka", { withTimezone: true }).notNull(),
    waktuTutup: timestamp("waktu_tutup", { withTimezone: true }),
    modalAwal: bigint("modal_awal", { mode: "number" }).notNull().default(0),
    totalTunaiPenjualan: bigint("total_tunai_penjualan", { mode: "number" }).notNull().default(0),
    totalQrisPenjualan: bigint("total_qris_penjualan", { mode: "number" }).notNull().default(0),
    totalPembelianLaci: bigint("total_pembelian_laci", { mode: "number" }).notNull().default(0),
    kasEkspektasi: bigint("kas_ekspektasi", { mode: "number" }).notNull().default(0),
    kasAktual: bigint("kas_aktual", { mode: "number" }),
    selisihKas: bigint("selisih_kas", { mode: "number" }),
    catatan: text("catatan"),
    status: statusSesiEnum("status").notNull().default("TERBUKA"),
    syncedAt: timestamp("synced_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_sesi_kasir_kopdes_waktu").on(t.kopdesId, desc(t.waktuBuka)),
    index("idx_sesi_kasir_kasir_status").on(t.kasirId, t.status),
  ],
);

// 15. transaksi_penjualan (Imutabel / No Delete — BR-01)
export const transaksiPenjualan = pgTable(
  "transaksi_penjualan",
  {
    id: uuid("id").primaryKey(),
    nomorTransaksi: varchar("nomor_transaksi", { length: 48 }).notNull().unique(),
    kopdesId: uuid("kopdes_id")
      .notNull()
      .references(() => kopdes.id, { onDelete: "restrict" }),
    kasirId: uuid("kasir_id")
      .notNull()
      .references(() => pengguna.id, { onDelete: "restrict" }),
    perangkatId: uuid("perangkat_id")
      .notNull()
      .references(() => perangkatPos.id, { onDelete: "restrict" }),
    sesiKasirId: uuid("sesi_kasir_id").references(() => sesiKasir.id, { onDelete: "restrict" }),
    waktuTransaksi: timestamp("waktu_transaksi", { withTimezone: true }).notNull(),
    subtotalNormal: bigint("subtotal_normal", { mode: "number" }).notNull(),
    totalDiskon: bigint("total_diskon", { mode: "number" }).notNull().default(0),
    totalPpn: bigint("total_ppn", { mode: "number" }).notNull().default(0),
    total: bigint("total", { mode: "number" }).notNull(),
    metodeBayar: metodeBayarEnum("metode_bayar").notNull(),
    uangDiterima: bigint("uang_diterima", { mode: "number" }).notNull(),
    kembalian: bigint("kembalian", { mode: "number" }).notNull().default(0),
    referensiPembayaran: varchar("referensi_pembayaran", { length: 100 }),
    hasOverride: boolean("has_override").notNull().default(false),
    status: statusPenjualanEnum("status").notNull().default("NORMAL"),
    voidAlasan: text("void_alasan"),
    voidOleh: uuid("void_oleh").references(() => pengguna.id, { onDelete: "restrict" }),
    voidWaktu: timestamp("void_waktu", { withTimezone: true }),
    createdOffline: boolean("created_offline").notNull().default(false),
    syncedAt: timestamp("synced_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("chk_penjualan_total", sql`${t.total} >= 0`),
    check("chk_penjualan_uang_diterima", sql`${t.uangDiterima} >= ${t.total}`),
    check(
      "chk_penjualan_void_alasan",
      sql`${t.status} = 'NORMAL' OR (${t.voidAlasan} IS NOT NULL AND length(trim(${t.voidAlasan})) >= 5)`,
    ),
    index("idx_penjualan_kopdes_waktu").on(t.kopdesId, desc(t.waktuTransaksi)),
    index("idx_penjualan_kasir_waktu").on(t.kasirId, desc(t.waktuTransaksi)),
    index("idx_penjualan_status").on(t.status),
    index("idx_penjualan_synced_at").on(t.syncedAt),
  ],
);

// 16. detail_penjualan (Imutabel Snapshot — BR-02, BR-03, BR-17)
export const detailPenjualan = pgTable(
  "detail_penjualan",
  {
    id: uuid("id").primaryKey(),
    transaksiId: uuid("transaksi_id")
      .notNull()
      .references(() => transaksiPenjualan.id, { onDelete: "restrict" }),
    barangId: uuid("barang_id")
      .notNull()
      .references(() => barang.id, { onDelete: "restrict" }),
    kodeSkuSnapshot: varchar("kode_sku_snapshot", { length: 40 }).notNull(),
    namaBarangSnapshot: varchar("nama_barang_snapshot", { length: 160 }).notNull(),
    satuanSnapshot: varchar("satuan_snapshot", { length: 24 }).notNull(),
    teregulasiSnapshot: boolean("teregulasi_snapshot").notNull(),
    jumlah: numeric("jumlah", { precision: 12, scale: 3 }).notNull(),
    hargaStandar: bigint("harga_standar", { mode: "number" }).notNull(),
    promoId: uuid("promo_id").references(() => promoBarang.id, { onDelete: "restrict" }),
    promoLabelSnapshot: varchar("promo_label_snapshot", { length: 80 }),
    diskonSatuan: bigint("diskon_satuan", { mode: "number" }).notNull().default(0),
    hargaJualSnapshot: bigint("harga_jual_snapshot", { mode: "number" }).notNull(),
    tarifPpnPersen: numeric("tarif_ppn_persen", { precision: 5, scale: 2 })
      .notNull()
      .default("0.00"),
    nominalPpn: bigint("nominal_ppn", { mode: "number" }).notNull().default(0),
    subtotal: bigint("subtotal", { mode: "number" }).notNull(),
    isOverride: boolean("is_override").notNull().default(false),
    alasanOverride: text("alasan_override"),
  },
  (t) => [
    check("chk_detail_penjualan_jumlah", sql`${t.jumlah} > 0`),
    check("chk_detail_het_no_override", sql`NOT (${t.teregulasiSnapshot} AND ${t.isOverride})`),
    check(
      "chk_detail_override_alasan",
      sql`NOT ${t.isOverride} OR (${t.alasanOverride} IS NOT NULL AND length(trim(${t.alasanOverride})) >= 5)`,
    ),
    index("idx_detail_penjualan_trx").on(t.transaksiId),
  ],
);

// 17. pembelian (Barang Masuk POS — No Delete, BR-18)
export const pembelian = pgTable(
  "pembelian",
  {
    id: uuid("id").primaryKey(),
    nomorPembelian: varchar("nomor_pembelian", { length: 48 }).notNull().unique(),
    kopdesId: uuid("kopdes_id")
      .notNull()
      .references(() => kopdes.id, { onDelete: "restrict" }),
    pemasokId: uuid("pemasok_id")
      .notNull()
      .references(() => pemasok.id, { onDelete: "restrict" }),
    kasirId: uuid("kasir_id")
      .notNull()
      .references(() => pengguna.id, { onDelete: "restrict" }),
    perangkatId: uuid("perangkat_id")
      .notNull()
      .references(() => perangkatPos.id, { onDelete: "restrict" }),
    sesiKasirId: uuid("sesi_kasir_id").references(() => sesiKasir.id, { onDelete: "restrict" }),
    nomorNotaPemasok: varchar("nomor_nota_pemasok", { length: 80 }),
    waktuPembelian: timestamp("waktu_pembelian", { withTimezone: true }).notNull(),
    total: bigint("total", { mode: "number" }).notNull(),
    sumberBayar: sumberBayarEnum("sumber_bayar").notNull().default("TRANSFER_PUSAT"),
    statusBukti: statusBuktiEnum("status_bukti").notNull().default("MENUNGGU_UNGGAH"),
    catatan: text("catatan"),
    createdOffline: boolean("created_offline").notNull().default(false),
    syncedAt: timestamp("synced_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("chk_pembelian_total", sql`${t.total} > 0`),
    index("idx_pembelian_kopdes_waktu").on(t.kopdesId, desc(t.waktuPembelian)),
  ],
);

// 18. detail_pembelian
export const detailPembelian = pgTable(
  "detail_pembelian",
  {
    id: uuid("id").primaryKey(),
    pembelianId: uuid("pembelian_id")
      .notNull()
      .references(() => pembelian.id, { onDelete: "restrict" }),
    barangId: uuid("barang_id")
      .notNull()
      .references(() => barang.id, { onDelete: "restrict" }),
    jumlah: numeric("jumlah", { precision: 12, scale: 3 }).notNull(),
    hargaBeliSatuan: bigint("harga_beli_satuan", { mode: "number" }).notNull(),
    hargaBeliSebelumnya: bigint("harga_beli_sebelumnya", { mode: "number" }),
    hargaJualSaatItu: bigint("harga_jual_saat_itu", { mode: "number" }).notNull(),
    isMarginTipis: boolean("is_margin_tipis").notNull().default(false),
    subtotal: bigint("subtotal", { mode: "number" }).notNull(),
  },
  (t) => [
    check("chk_detail_pembelian_jumlah", sql`${t.jumlah} > 0`),
    check("chk_detail_pembelian_harga", sql`${t.hargaBeliSatuan} >= 0`),
    index("idx_detail_pembelian_parent").on(t.pembelianId),
  ],
);
