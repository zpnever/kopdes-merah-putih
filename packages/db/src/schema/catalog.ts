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
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { kopdes, pengguna } from "./core.ts";
import { jenisMutasiEnum, jenisPromoEnum } from "./enums.ts";

// 6. komoditas_referensi
export const komoditasReferensi = pgTable("komoditas_referensi", {
  id: uuid("id").primaryKey(),
  kode: varchar("kode", { length: 32 }).notNull().unique(),
  namaBaku: varchar("nama_baku", { length: 120 }).notNull(),
  kategori: varchar("kategori", { length: 64 }).notNull(),
  satuanBaku: varchar("satuan_baku", { length: 24 }).notNull(),
  kodePihps: varchar("kode_pihps", { length: 64 }),
  kodeHargaAcuan: varchar("kode_harga_acuan", { length: 64 }),
  isKomoditasTeregulasiDefault: boolean("is_komoditas_teregulasi_default").notNull().default(false),
  aktif: boolean("aktif").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// 7. barang
export const barang = pgTable(
  "barang",
  {
    id: uuid("id").primaryKey(),
    kopdesId: uuid("kopdes_id")
      .notNull()
      .references(() => kopdes.id, { onDelete: "restrict" }),
    kodeSku: varchar("kode_sku", { length: 40 }).notNull(),
    barcode: varchar("barcode", { length: 64 }),
    nama: varchar("nama", { length: 160 }).notNull(),
    kategori: varchar("kategori", { length: 64 }).notNull(),
    satuan: varchar("satuan", { length: 24 }).notNull(),
    faktorKonversiSatuan: numeric("faktor_konversi_satuan", { precision: 12, scale: 4 })
      .notNull()
      .default("1.0000"),
    hargaBeli: bigint("harga_beli", { mode: "number" }).notNull(),
    hargaJual: bigint("harga_jual", { mode: "number" }).notNull(),
    teregulasi: boolean("teregulasi").notNull().default(false),
    kenaPpn: boolean("kena_ppn").notNull().default(false),
    tarifPpnPersen: numeric("tarif_ppn_persen", { precision: 5, scale: 2 })
      .notNull()
      .default("0.00"),
    stokMinimum: numeric("stok_minimum", { precision: 12, scale: 3 }).notNull().default("5.000"),
    komoditasReferensiId: uuid("komoditas_referensi_id").references(() => komoditasReferensi.id, {
      onDelete: "restrict",
    }),
    fotoUrl: varchar("foto_url", { length: 255 }),
    isQuickSku: boolean("is_quick_sku").notNull().default(false),
    aktif: boolean("aktif").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("chk_barang_harga_beli", sql`${t.hargaBeli} >= 0`),
    check("chk_barang_harga_jual", sql`${t.hargaJual} > 0`),
    check("chk_barang_konversi", sql`${t.faktorKonversiSatuan} > 0`),
    unique("uq_barang_kopdes_sku").on(t.kopdesId, t.kodeSku),
    uniqueIndex("uq_barang_kopdes_barcode")
      .on(t.kopdesId, t.barcode)
      .where(sql`${t.barcode} IS NOT NULL`),
    index("idx_barang_delta_sync").on(t.kopdesId, t.aktif, t.updatedAt),
    index("idx_barang_komoditas_ref").on(t.komoditasReferensiId),
  ],
);

// 8. riwayat_harga_barang
export const riwayatHargaBarang = pgTable(
  "riwayat_harga_barang",
  {
    id: uuid("id").primaryKey(),
    barangId: uuid("barang_id")
      .notNull()
      .references(() => barang.id, { onDelete: "restrict" }),
    kopdesId: uuid("kopdes_id")
      .notNull()
      .references(() => kopdes.id, { onDelete: "restrict" }),
    hargaLama: bigint("harga_lama", { mode: "number" }).notNull(),
    hargaBaru: bigint("harga_baru", { mode: "number" }).notNull(),
    alasan: text("alasan"),
    diubahOleh: uuid("diubah_oleh")
      .notNull()
      .references(() => pengguna.id, { onDelete: "restrict" }),
    waktu: timestamp("waktu", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_riwayat_harga_barang_waktu").on(t.barangId, desc(t.waktu))],
);

// 9. promo_barang (BR-17)
export const promoBarang = pgTable(
  "promo_barang",
  {
    id: uuid("id").primaryKey(),
    kopdesId: uuid("kopdes_id")
      .notNull()
      .references(() => kopdes.id, { onDelete: "restrict" }),
    barangId: uuid("barang_id")
      .notNull()
      .references(() => barang.id, { onDelete: "restrict" }),
    namaLabel: varchar("nama_label", { length: 80 }).notNull(),
    jenis: jenisPromoEnum("jenis").notNull(),
    minQty: numeric("min_qty", { precision: 12, scale: 3 }).notNull().default("1.000"),
    nilai: bigint("nilai", { mode: "number" }).notNull(),
    berlakuMulai: timestamp("berlaku_mulai", { withTimezone: true }).notNull(),
    berlakuSelesai: timestamp("berlaku_selesai", { withTimezone: true }),
    aktif: boolean("aktif").notNull().default(true),
    dibuatOleh: uuid("dibuat_oleh")
      .notNull()
      .references(() => pengguna.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("chk_promo_nilai", sql`${t.nilai} > 0`),
    check("chk_promo_min_qty", sql`${t.minQty} > 0`),
    index("idx_promo_kopdes_barang_aktif").on(t.kopdesId, t.barangId, t.aktif),
  ],
);

// 10. pemasok
export const pemasok = pgTable(
  "pemasok",
  {
    id: uuid("id").primaryKey(),
    kopdesId: uuid("kopdes_id")
      .notNull()
      .references(() => kopdes.id, { onDelete: "restrict" }),
    kode: varchar("kode", { length: 24 }).notNull(),
    nama: varchar("nama", { length: 160 }).notNull(),
    kontak: varchar("kontak", { length: 64 }),
    alamat: text("alamat"),
    terverifikasi: boolean("terverifikasi").notNull().default(true),
    aktif: boolean("aktif").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("uq_pemasok_kopdes_kode").on(t.kopdesId, t.kode)],
);

// 11. stok (1:1 dengan barang)
export const stok = pgTable("stok", {
  barangId: uuid("barang_id")
    .primaryKey()
    .references(() => barang.id, { onDelete: "restrict" }),
  kopdesId: uuid("kopdes_id")
    .notNull()
    .references(() => kopdes.id, { onDelete: "restrict" }),
  saldo: numeric("saldo", { precision: 12, scale: 3 }).notNull().default("0.000"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// 12. mutasi_stok (Append-Only — dilindungi trigger PostgreSQL)
export const mutasiStok = pgTable(
  "mutasi_stok",
  {
    id: uuid("id").primaryKey(),
    kopdesId: uuid("kopdes_id")
      .notNull()
      .references(() => kopdes.id, { onDelete: "restrict" }),
    barangId: uuid("barang_id")
      .notNull()
      .references(() => barang.id, { onDelete: "restrict" }),
    jenis: jenisMutasiEnum("jenis").notNull(),
    jumlahDelta: numeric("jumlah_delta", { precision: 12, scale: 3 }).notNull(),
    saldoSesudah: numeric("saldo_sesudah", { precision: 12, scale: 3 }).notNull(),
    referensiTipe: varchar("referensi_tipe", { length: 32 }).notNull(),
    referensiId: uuid("referensi_id").notNull(),
    alasan: text("alasan"),
    dibuatOleh: uuid("dibuat_oleh")
      .notNull()
      .references(() => pengguna.id, { onDelete: "restrict" }),
    waktu: timestamp("waktu", { withTimezone: true }).notNull(),
  },
  (t) => [
    index("idx_mutasi_stok_barang_waktu").on(t.barangId, desc(t.waktu)),
    index("idx_mutasi_stok_kopdes_waktu").on(t.kopdesId, desc(t.waktu)),
  ],
);

// 13. stok_opname
export const stokOpname = pgTable(
  "stok_opname",
  {
    id: uuid("id").primaryKey(),
    kopdesId: uuid("kopdes_id")
      .notNull()
      .references(() => kopdes.id, { onDelete: "restrict" }),
    barangId: uuid("barang_id")
      .notNull()
      .references(() => barang.id, { onDelete: "restrict" }),
    stokSistem: numeric("stok_sistem", { precision: 12, scale: 3 }).notNull(),
    stokFisik: numeric("stok_fisik", { precision: 12, scale: 3 }).notNull(),
    selisih: numeric("selisih", { precision: 12, scale: 3 }).notNull(),
    alasan: text("alasan").notNull(),
    dibuatOleh: uuid("dibuat_oleh")
      .notNull()
      .references(() => pengguna.id, { onDelete: "restrict" }),
    waktu: timestamp("waktu", { withTimezone: true }).notNull(),
  },
  (t) => [index("idx_stok_opname_kopdes_waktu").on(t.kopdesId, desc(t.waktu))],
);
