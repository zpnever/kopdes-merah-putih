import { desc, sql } from "drizzle-orm";
import {
  bigint,
  boolean,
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
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { barang, komoditasReferensi } from "./catalog.ts";
import { kopdes, pengguna, wilayah } from "./core.ts";
import { jenisHargaRefEnum, jobStatusEnum, statusKewajaranEnum } from "./enums.ts";

// 25. harga_referensi
export const hargaReferensi = pgTable(
  "harga_referensi",
  {
    id: uuid("id").primaryKey(),
    komoditasId: uuid("komoditas_id")
      .notNull()
      .references(() => komoditasReferensi.id, { onDelete: "restrict" }),
    jenis: jenisHargaRefEnum("jenis").notNull(),
    wilayahKode: varchar("wilayah_kode", { length: 16 })
      .notNull()
      .references(() => wilayah.kode, { onDelete: "restrict" }),
    tanggal: date("tanggal").notNull(),
    berlakuSelesai: date("berlaku_selesai"),
    harga: bigint("harga", { mode: "number" }).notNull(),
    sumber: varchar("sumber", { length: 120 }).notNull(),
    noRegulasi: varchar("no_regulasi", { length: 100 }),
    sumberUrl: text("sumber_url"),
    diverifikasiOleh: uuid("diverifikasi_oleh").references(() => pengguna.id, {
      onDelete: "restrict",
    }),
    waktuAmbil: timestamp("waktu_ambil", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("chk_harga_ref_positif", sql`${t.harga} > 0`),
    unique("uq_harga_ref_entry").on(t.komoditasId, t.jenis, t.wilayahKode, t.tanggal, t.sumber),
    index("idx_harga_ref_lookup").on(t.komoditasId, t.jenis, t.wilayahKode, desc(t.tanggal)),
  ],
);

// 26. perbandingan_harga
export const perbandinganHarga = pgTable(
  "perbandingan_harga",
  {
    id: uuid("id").primaryKey(),
    kopdesId: uuid("kopdes_id")
      .notNull()
      .references(() => kopdes.id, { onDelete: "restrict" }),
    barangId: uuid("barang_id")
      .notNull()
      .references(() => barang.id, { onDelete: "restrict" }),
    komoditasId: uuid("komoditas_id").references(() => komoditasReferensi.id, {
      onDelete: "restrict",
    }),
    tanggal: date("tanggal").notNull(),
    hargaKopdesAsli: bigint("harga_kopdes_asli", { mode: "number" }).notNull(),
    hargaKopdesBaku: bigint("harga_kopdes_baku", { mode: "number" }).notNull(),
    hargaPasarId: uuid("harga_pasar_id").references(() => hargaReferensi.id, {
      onDelete: "restrict",
    }),
    hargaPasar: bigint("harga_pasar", { mode: "number" }),
    hargaAcuanId: uuid("harga_acuan_id").references(() => hargaReferensi.id, {
      onDelete: "restrict",
    }),
    hargaAcuan: bigint("harga_acuan", { mode: "number" }),
    selisihPasarNominal: bigint("selisih_pasar_nominal", { mode: "number" }),
    selisihPasarPersen: numeric("selisih_pasar_persen", { precision: 6, scale: 2 }),
    selisihAcuanNominal: bigint("selisih_acuan_nominal", { mode: "number" }),
    selisihAcuanPersen: numeric("selisih_acuan_persen", { precision: 6, scale: 2 }),
    statusKewajaran: statusKewajaranEnum("status_kewajaran").notNull(),
    isStale: boolean("is_stale").notNull().default(false),
    waktuPembaruan: timestamp("waktu_pembaruan", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("uq_perbandingan_barang_tanggal").on(t.barangId, t.tanggal),
    index("idx_perbandingan_kopdes_tgl").on(t.kopdesId, desc(t.tanggal)),
    index("idx_perbandingan_status").on(t.statusKewajaran),
  ],
);

// 27. job_execution_log
export const jobExecutionLog = pgTable(
  "job_execution_log",
  {
    id: uuid("id").primaryKey(),
    jobName: varchar("job_name", { length: 64 }).notNull(),
    adapterName: varchar("adapter_name", { length: 48 }),
    triggeredBy: varchar("triggered_by", { length: 16 }).notNull(),
    triggeredByUserId: uuid("triggered_by_user_id").references(() => pengguna.id, {
      onDelete: "restrict",
    }),
    status: jobStatusEnum("status").notNull(),
    recordsFetched: integer("records_fetched").notNull().default(0),
    recordsSaved: integer("records_saved").notNull().default(0),
    recordsFailed: integer("records_failed").notNull().default(0),
    errorMessage: text("error_message"),
    metadata: jsonb("metadata"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [
    check("chk_job_triggered_by", sql`${t.triggeredBy} IN ('SCHEDULE', 'MANUAL')`),
    index("idx_job_log_name_started").on(t.jobName, desc(t.startedAt)),
  ],
);
