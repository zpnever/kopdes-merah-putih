import { desc, sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  char,
  check,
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
import { kopdes, pengguna, wilayah } from "./core.ts";
import {
  jenisAnomaliEnum,
  kategoriKritikEnum,
  scopeLevelEnum,
  statusAnomaliEnum,
  statusKritikEnum,
  tingkatKeparahanEnum,
} from "./enums.ts";

// 28. konfigurasi_ambang (Hierarki KAB_KOTA -> PROVINSI -> NASIONAL; HET & bobot hanya di NASIONAL)
export const konfigurasiAmbang = pgTable(
  "konfigurasi_ambang",
  {
    id: uuid("id").primaryKey(),
    scopeLevel: scopeLevelEnum("scope_level").notNull(),
    wilayahKode: varchar("wilayah_kode", { length: 16 })
      .notNull()
      .references(() => wilayah.kode, { onDelete: "restrict" }),
    kategoriKomoditas: varchar("kategori_komoditas", { length: 64 }).notNull().default("*"),
    ambangHargaPerhatianPersen: numeric("ambang_harga_perhatian_persen", { precision: 6, scale: 2 })
      .notNull()
      .default("10.00"),
    ambangHargaAnomaliPersen: numeric("ambang_harga_anomali_persen", { precision: 6, scale: 2 })
      .notNull()
      .default("20.00"),
    ambangHargaTinggiPersen: numeric("ambang_harga_tinggi_persen", { precision: 6, scale: 2 })
      .notNull()
      .default("35.00"),
    toleransiHargaAcuanPersen: numeric("toleransi_harga_acuan_persen", { precision: 6, scale: 2 }),
    batasUsangHari: integer("batas_usang_hari").notNull().default(3),
    ambangBesarPersenRab: numeric("ambang_besar_persen_rab", { precision: 6, scale: 2 })
      .notNull()
      .default("20.00"),
    ambangBesarNominal: bigint("ambang_besar_nominal", { mode: "number" })
      .notNull()
      .default(5_000_000),
    berulangMinCount: integer("berulang_min_count").notNull().default(3),
    berulangWindowHari: integer("berulang_window_hari").notNull().default(7),
    berulangToleransiPersen: numeric("berulang_toleransi_persen", { precision: 6, scale: 2 })
      .notNull()
      .default("5.00"),
    marginTipisPersen: numeric("margin_tipis_persen", { precision: 6, scale: 2 })
      .notNull()
      .default("5.00"),
    marginTipisNominal: bigint("margin_tipis_nominal", { mode: "number" }).notNull().default(500),
    bobotKepatuhan: jsonb("bobot_kepatuhan"),
    alasanPerubahan: text("alasan_perubahan").notNull(),
    diubahOleh: uuid("diubah_oleh")
      .notNull()
      .references(() => pengguna.id, { onDelete: "restrict" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      "chk_ambang_het_nasional_only",
      sql`${t.scopeLevel} = 'NASIONAL' OR (${t.toleransiHargaAcuanPersen} IS NULL AND ${t.bobotKepatuhan} IS NULL)`,
    ),
    unique("uq_konfigurasi_ambang_scope").on(t.scopeLevel, t.wilayahKode, t.kategoriKomoditas),
  ],
);

// 29. anomali (No Delete — BR-09)
export const anomali = pgTable(
  "anomali",
  {
    id: uuid("id").primaryKey(),
    dedupKey: varchar("dedup_key", { length: 160 }).notNull().unique(),
    kopdesId: uuid("kopdes_id")
      .notNull()
      .references(() => kopdes.id, { onDelete: "restrict" }),
    jenis: jenisAnomaliEnum("jenis").notNull(),
    keparahan: tingkatKeparahanEnum("keparahan").notNull(),
    referensiTipe: varchar("referensi_tipe", { length: 32 }).notNull(),
    referensiId: uuid("referensi_id").notNull(),
    judul: varchar("judul", { length: 200 }).notNull(),
    nilaiTerukur: numeric("nilai_terukur", { precision: 18, scale: 2 }),
    nilaiPembanding: numeric("nilai_pembanding", { precision: 18, scale: 2 }),
    keandalanRendah: boolean("keandalan_rendah").notNull().default(false),
    metadata: jsonb("metadata").notNull().default({}),
    status: statusAnomaliEnum("status").notNull().default("BARU"),
    kesimpulanAkhir: text("kesimpulan_akhir"),
    ditutupOleh: uuid("ditutup_oleh").references(() => pengguna.id, { onDelete: "restrict" }),
    ditutupPada: timestamp("ditutup_pada", { withTimezone: true }),
    waktuDeteksi: timestamp("waktu_deteksi", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      "chk_anomali_kesimpulan",
      sql`${t.status} NOT IN ('SELESAI_DIBENARKAN', 'SELESAI_TERBUKTI') OR (${t.kesimpulanAkhir} IS NOT NULL AND length(trim(${t.kesimpulanAkhir})) >= 10)`,
    ),
    index("idx_anomali_kopdes_status").on(t.kopdesId, t.status, desc(t.waktuDeteksi)),
    index("idx_anomali_jenis_keparahan").on(t.jenis, t.keparahan, t.status),
  ],
);

// 30. tindak_lanjut (Append-Only — dilindungi trigger PostgreSQL)
export const tindakLanjut = pgTable(
  "tindak_lanjut",
  {
    id: uuid("id").primaryKey(),
    anomaliId: uuid("anomali_id")
      .notNull()
      .references(() => anomali.id, { onDelete: "restrict" }),
    penggunaId: uuid("pengguna_id")
      .notNull()
      .references(() => pengguna.id, { onDelete: "restrict" }),
    statusSebelum: statusAnomaliEnum("status_sebelum").notNull(),
    statusSesudah: statusAnomaliEnum("status_sesudah").notNull(),
    catatan: text("catatan").notNull(),
    lampiranPath: varchar("lampiran_path", { length: 255 }),
    lampiranNama: varchar("lampiran_nama", { length: 255 }),
    lampiranMime: varchar("lampiran_mime", { length: 64 }),
    waktu: timestamp("waktu", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_tindak_lanjut_anomali").on(t.anomaliId, desc(t.waktu))],
);

// 31. notifikasi
export const notifikasi = pgTable(
  "notifikasi",
  {
    id: uuid("id").primaryKey(),
    penggunaId: uuid("pengguna_id")
      .notNull()
      .references(() => pengguna.id, { onDelete: "restrict" }),
    kopdesId: uuid("kopdes_id").references(() => kopdes.id, { onDelete: "restrict" }),
    anomaliId: uuid("anomali_id").references(() => anomali.id, { onDelete: "restrict" }),
    tipe: varchar("tipe", { length: 32 }).notNull(),
    judul: varchar("judul", { length: 160 }).notNull(),
    pesan: text("pesan").notNull(),
    dibaca: boolean("dibaca").notNull().default(false),
    dibacaPada: timestamp("dibaca_pada", { withTimezone: true }),
    waktu: timestamp("waktu", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_notifikasi_user_dibaca").on(t.penggunaId, t.dibaca, desc(t.waktu))],
);

// 32. audit_trail (STRICT APPEND-ONLY — BR-08, tanpa FK ketat di kopdes_id)
export const auditTrail = pgTable(
  "audit_trail",
  {
    id: uuid("id").primaryKey(),
    penggunaId: uuid("pengguna_id").references(() => pengguna.id, { onDelete: "restrict" }),
    peran: varchar("peran", { length: 24 }),
    kopdesId: uuid("kopdes_id"),
    aksi: varchar("aksi", { length: 32 }).notNull(),
    objekTipe: varchar("objek_tipe", { length: 48 }).notNull(),
    objekId: varchar("objek_id", { length: 64 }),
    nilaiSebelum: jsonb("nilai_sebelum"),
    nilaiSesudah: jsonb("nilai_sesudah"),
    requestId: varchar("request_id", { length: 64 }),
    ipAddress: varchar("ip_address", { length: 64 }),
    userAgent: text("user_agent"),
    waktu: timestamp("waktu", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_audit_waktu").on(desc(t.waktu)),
    index("idx_audit_kopdes_waktu").on(t.kopdesId, desc(t.waktu)),
    index("idx_audit_pengguna_waktu").on(t.penggunaId, desc(t.waktu)),
    index("idx_audit_objek").on(t.objekTipe, t.objekId),
  ],
);

// 33. kritik_saran (UC-04 & UC-28; PII terisolasi dari view publik!)
export const kritikSaran = pgTable(
  "kritik_saran",
  {
    id: uuid("id").primaryKey(),
    trackingCode: varchar("tracking_code", { length: 24 }).notNull().unique(),
    kopdesId: uuid("kopdes_id")
      .notNull()
      .references(() => kopdes.id, { onDelete: "restrict" }),
    kategori: kategoriKritikEnum("kategori").notNull(),
    pesan: text("pesan").notNull(),
    namaPelapor: varchar("nama_pelapor", { length: 120 }),
    kontakPelapor: varchar("kontak_pelapor", { length: 120 }),
    ipHash: char("ip_hash", { length: 64 }),
    status: statusKritikEnum("status").notNull().default("BARU"),
    tanggapan: text("tanggapan"),
    ditanggapiOleh: uuid("ditanggapi_oleh").references(() => pengguna.id, { onDelete: "restrict" }),
    waktuTanggapan: timestamp("waktu_tanggapan", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      "chk_kritik_pesan_len",
      sql`length(trim(${t.pesan})) >= 10 AND length(${t.pesan}) <= 2000`,
    ),
    index("idx_kritik_kopdes_status").on(t.kopdesId, t.status, desc(t.createdAt)),
  ],
);
