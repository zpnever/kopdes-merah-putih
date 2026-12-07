import { desc, sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  char,
  check,
  date,
  index,
  integer,
  jsonb,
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
import {
  jenisBuktiEnum,
  kategoriKepatuhanEnum,
  kategoriPengeluaranEnum,
  statusBuktiEnum,
  statusVerifikasiEnum,
  sumberBayarEnum,
  sumberPemasukanEnum,
} from "./enums.ts";
import { pembelian, transaksiPenjualan } from "./pos.ts";

// 19. pemasukan (Imutabel / No Delete — BR-01, BR-10)
export const pemasukan = pgTable(
  "pemasukan",
  {
    id: uuid("id").primaryKey(),
    kopdesId: uuid("kopdes_id")
      .notNull()
      .references(() => kopdes.id, { onDelete: "restrict" }),
    sumber: sumberPemasukanEnum("sumber").notNull(),
    nominal: bigint("nominal", { mode: "number" }).notNull(),
    tanggal: date("tanggal").notNull(),
    keterangan: text("keterangan").notNull(),
    transaksiPenjualanId: uuid("transaksi_penjualan_id").references(() => transaksiPenjualan.id, {
      onDelete: "restrict",
    }),
    entriKoreksi: boolean("entri_koreksi").notNull().default(false),
    referensiKoreksiId: uuid("referensi_koreksi_id").references((): AnyPgColumn => pemasukan.id, {
      onDelete: "restrict",
    }),
    alasanKoreksi: text("alasan_koreksi"),
    dibuatOleh: uuid("dibuat_oleh")
      .notNull()
      .references(() => pengguna.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("chk_pemasukan_nominal", sql`${t.entriKoreksi} OR ${t.nominal} > 0`),
    check(
      "chk_pemasukan_koreksi_alasan",
      sql`NOT ${t.entriKoreksi} OR (${t.alasanKoreksi} IS NOT NULL AND length(trim(${t.alasanKoreksi})) >= 5)`,
    ),
    uniqueIndex("uq_pemasukan_penjualan_normal")
      .on(t.transaksiPenjualanId)
      .where(sql`${t.transaksiPenjualanId} IS NOT NULL AND ${t.entriKoreksi} = false`),
    index("idx_pemasukan_kopdes_tanggal").on(t.kopdesId, desc(t.tanggal)),
  ],
);

// 20. pengeluaran (Imutabel / No Delete — BR-01, BR-10, BR-18)
export const pengeluaran = pgTable(
  "pengeluaran",
  {
    id: uuid("id").primaryKey(),
    kopdesId: uuid("kopdes_id")
      .notNull()
      .references(() => kopdes.id, { onDelete: "restrict" }),
    kategori: kategoriPengeluaranEnum("kategori").notNull(),
    nominal: bigint("nominal", { mode: "number" }).notNull(),
    tanggal: date("tanggal").notNull(),
    penerima: varchar("penerima", { length: 160 }),
    keterangan: text("keterangan").notNull(),
    sumberBayar: sumberBayarEnum("sumber_bayar").notNull().default("TRANSFER_PUSAT"),
    statusBukti: statusBuktiEnum("status_bukti").notNull().default("TANPA_BUKTI"),
    pembelianId: uuid("pembelian_id").references(() => pembelian.id, { onDelete: "restrict" }),
    entriKoreksi: boolean("entri_koreksi").notNull().default(false),
    referensiKoreksiId: uuid("referensi_koreksi_id").references((): AnyPgColumn => pengeluaran.id, {
      onDelete: "restrict",
    }),
    alasanKoreksi: text("alasan_koreksi"),
    dibuatOleh: uuid("dibuat_oleh")
      .notNull()
      .references(() => pengguna.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("chk_pengeluaran_nominal", sql`${t.entriKoreksi} OR ${t.nominal} > 0`),
    check(
      "chk_pengeluaran_koreksi_alasan",
      sql`NOT ${t.entriKoreksi} OR (${t.alasanKoreksi} IS NOT NULL AND length(trim(${t.alasanKoreksi})) >= 5)`,
    ),
    uniqueIndex("uq_pengeluaran_pembelian_normal")
      .on(t.pembelianId)
      .where(sql`${t.pembelianId} IS NOT NULL AND ${t.entriKoreksi} = false`),
    index("idx_pengeluaran_kopdes_tanggal").on(t.kopdesId, desc(t.tanggal)),
    index("idx_pengeluaran_kopdes_kategori_tgl").on(t.kopdesId, t.kategori, t.tanggal),
  ],
);

// 21. bukti_transaksi
export const buktiTransaksi = pgTable(
  "bukti_transaksi",
  {
    id: uuid("id").primaryKey(),
    kopdesId: uuid("kopdes_id")
      .notNull()
      .references(() => kopdes.id, { onDelete: "restrict" }),
    pengeluaranId: uuid("pengeluaran_id").references(() => pengeluaran.id, {
      onDelete: "restrict",
    }),
    pembelianId: uuid("pembelian_id").references(() => pembelian.id, { onDelete: "restrict" }),
    jenis: jenisBuktiEnum("jenis").notNull(),
    storagePath: varchar("storage_path", { length: 255 }).notNull(),
    originalFilename: varchar("original_filename", { length: 255 }).notNull(),
    mimeType: varchar("mime_type", { length: 64 }).notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    sha256Checksum: char("sha256_checksum", { length: 64 }).notNull(),
    statusVerifikasi: statusVerifikasiEnum("status_verifikasi")
      .notNull()
      .default("BELUM_DIVERIFIKASI"),
    diverifikasiOleh: uuid("diverifikasi_oleh").references(() => pengguna.id, {
      onDelete: "restrict",
    }),
    catatanVerifikasi: text("catatan_verifikasi"),
    waktuVerifikasi: timestamp("waktu_verifikasi", { withTimezone: true }),
    diunggahOleh: uuid("diunggah_oleh")
      .notNull()
      .references(() => pengguna.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("chk_bukti_size", sql`${t.sizeBytes} > 0 AND ${t.sizeBytes} <= 5242880`),
    check(
      "chk_bukti_parent",
      sql`(${t.pengeluaranId} IS NOT NULL OR ${t.pembelianId} IS NOT NULL)`,
    ),
    index("idx_bukti_kopdes_status").on(t.kopdesId, t.statusVerifikasi),
    index("idx_bukti_pengeluaran").on(t.pengeluaranId),
    index("idx_bukti_pembelian").on(t.pembelianId),
    index("idx_bukti_sha256").on(t.sha256Checksum),
  ],
);

// 22. anggaran (RAB — TBD-01)
export const anggaran = pgTable(
  "anggaran",
  {
    id: uuid("id").primaryKey(),
    kopdesId: uuid("kopdes_id")
      .notNull()
      .references(() => kopdes.id, { onDelete: "restrict" }),
    periode: char("periode", { length: 7 }).notNull(),
    kategori: kategoriPengeluaranEnum("kategori").notNull(),
    nominal: bigint("nominal", { mode: "number" }).notNull(),
    catatan: text("catatan"),
    dibuatOleh: uuid("dibuat_oleh")
      .notNull()
      .references(() => pengguna.id, { onDelete: "restrict" }),
    terkunci: boolean("terkunci").notNull().default(false),
    dikunciOleh: uuid("dikunci_oleh").references(() => pengguna.id, { onDelete: "restrict" }),
    dikunciPada: timestamp("dikunci_pada", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("chk_anggaran_periode", sql`${t.periode} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`),
    check("chk_anggaran_nominal", sql`${t.nominal} >= 0`),
    unique("uq_anggaran_kopdes_periode_kat").on(t.kopdesId, t.periode, t.kategori),
  ],
);

// 23. rekap_keuangan
export const rekapKeuangan = pgTable(
  "rekap_keuangan",
  {
    id: uuid("id").primaryKey(),
    kopdesId: uuid("kopdes_id")
      .notNull()
      .references(() => kopdes.id, { onDelete: "restrict" }),
    periode: char("periode", { length: 7 }).notNull(),
    totalPemasukan: bigint("total_pemasukan", { mode: "number" }).notNull().default(0),
    totalPengeluaran: bigint("total_pengeluaran", { mode: "number" }).notNull().default(0),
    totalAnggaran: bigint("total_anggaran", { mode: "number" }).notNull().default(0),
    saldoPeriode: bigint("saldo_periode", { mode: "number" }).notNull().default(0),
    saldoKumulatif: bigint("saldo_kumulatif", { mode: "number" }).notNull().default(0),
    realisasiPersen: numeric("realisasi_persen", { precision: 6, scale: 2 }),
    rincianKategori: jsonb("rincian_kategori").notNull().default({}),
    dataLengkap: boolean("data_lengkap").notNull().default(true),
    dihitungPada: timestamp("dihitung_pada", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("chk_rekap_periode", sql`${t.periode} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`),
    unique("uq_rekap_kopdes_periode").on(t.kopdesId, t.periode),
  ],
);

// 24. indikator_kepatuhan (BR-19)
export const indikatorKepatuhan = pgTable(
  "indikator_kepatuhan",
  {
    id: uuid("id").primaryKey(),
    kopdesId: uuid("kopdes_id")
      .notNull()
      .references(() => kopdes.id, { onDelete: "restrict" }),
    periode: char("periode", { length: 7 }).notNull(),
    skorTotal: numeric("skor_total", { precision: 6, scale: 2 }).notNull(),
    kategori: kategoriKepatuhanEnum("kategori").notNull(),
    skorBukti: numeric("skor_bukti", { precision: 6, scale: 2 }).notNull(),
    skorSinkron: numeric("skor_sinkron", { precision: 6, scale: 2 }).notNull(),
    skorAnomali: numeric("skor_anomali", { precision: 6, scale: 2 }).notNull(),
    skorRab: numeric("skor_rab", { precision: 6, scale: 2 }).notNull(),
    bobotSnapshot: jsonb("bobot_snapshot").notNull(),
    detailKomponen: jsonb("detail_komponen").notNull(),
    dihitungPada: timestamp("dihitung_pada", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("chk_kepatuhan_periode", sql`${t.periode} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`),
    unique("uq_kepatuhan_kopdes_periode").on(t.kopdesId, t.periode),
  ],
);
