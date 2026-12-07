import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  char,
  check,
  index,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { entityStatusEnum, scopeLevelEnum, userRoleEnum, zonaWaktuEnum } from "./enums.ts";

// 1. wilayah
export const wilayah = pgTable("wilayah", {
  kode: varchar("kode", { length: 16 }).primaryKey(),
  nama: varchar("nama", { length: 120 }).notNull(),
  level: scopeLevelEnum("level").notNull(),
  parentKode: varchar("parent_kode", { length: 16 }).references((): AnyPgColumn => wilayah.kode, {
    onDelete: "restrict",
  }),
});

// 2. kopdes
export const kopdes = pgTable(
  "kopdes",
  {
    id: uuid("id").primaryKey(),
    kode: varchar("kode", { length: 16 }).notNull().unique(),
    slug: varchar("slug", { length: 100 }).notNull().unique(),
    nama: varchar("nama", { length: 160 }).notNull(),
    alamat: text("alamat").notNull(),
    desaKelurahan: varchar("desa_kelurahan", { length: 100 }).notNull(),
    kecamatan: varchar("kecamatan", { length: 100 }).notNull(),
    kabKotaKode: varchar("kab_kota_kode", { length: 16 })
      .notNull()
      .references(() => wilayah.kode, { onDelete: "restrict" }),
    kabKotaNama: varchar("kab_kota_nama", { length: 100 }).notNull(),
    provinsiKode: varchar("provinsi_kode", { length: 16 })
      .notNull()
      .references(() => wilayah.kode, { onDelete: "restrict" }),
    provinsiNama: varchar("provinsi_nama", { length: 100 }).notNull(),
    zonaWaktu: zonaWaktuEnum("zona_waktu").notNull().default("Asia/Jakarta"),
    qrisImagePath: varchar("qris_image_path", { length: 255 }),
    qrisNmid: varchar("qris_nmid", { length: 64 }),
    telepon: varchar("telepon", { length: 32 }),
    status: entityStatusEnum("status").notNull().default("AKTIF"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_kopdes_wilayah").on(t.provinsiKode, t.kabKotaKode),
    index("idx_kopdes_status").on(t.status),
  ],
);

// 3. pengguna
export const pengguna = pgTable(
  "pengguna",
  {
    id: uuid("id").primaryKey(),
    nama: varchar("nama", { length: 120 }).notNull(),
    username: varchar("username", { length: 64 }).notNull().unique(),
    passwordHash: text("password_hash").notNull(),
    peran: userRoleEnum("peran").notNull(),
    kopdesId: uuid("kopdes_id").references(() => kopdes.id, { onDelete: "restrict" }),
    scopeLevel: scopeLevelEnum("scope_level"),
    scopeRegionCode: varchar("scope_region_code", { length: 16 }).references(() => wilayah.kode, {
      onDelete: "restrict",
    }),
    instansi: varchar("instansi", { length: 160 }),
    noSuratTugas: varchar("no_surat_tugas", { length: 100 }),
    noHp: varchar("no_hp", { length: 32 }),
    wajibGantiSandi: boolean("wajib_ganti_sandi").notNull().default(false),
    status: entityStatusEnum("status").notNull().default("AKTIF"),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      "chk_pengguna_kopdes_role",
      sql`((${t.peran} IN ('KASIR', 'PENGURUS')) = (${t.kopdesId} IS NOT NULL))`,
    ),
    check(
      "chk_pengguna_pemerintah_scope",
      sql`((${t.peran} = 'PEMERINTAH') = (${t.scopeLevel} IS NOT NULL AND ${t.scopeRegionCode} IS NOT NULL))`,
    ),
    index("idx_pengguna_kopdes").on(t.kopdesId),
    index("idx_pengguna_peran_status").on(t.peran, t.status),
  ],
);

// 4. perangkat_pos
export const perangkatPos = pgTable(
  "perangkat_pos",
  {
    id: uuid("id").primaryKey(),
    kopdesId: uuid("kopdes_id")
      .notNull()
      .references(() => kopdes.id, { onDelete: "restrict" }),
    kodePerangkat: varchar("kode_perangkat", { length: 12 }).notNull(),
    nama: varchar("nama", { length: 80 }).notNull(),
    deviceFingerprint: varchar("device_fingerprint", { length: 128 }),
    status: entityStatusEnum("status").notNull().default("AKTIF"),
    lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("uq_perangkat_kopdes_kode").on(t.kopdesId, t.kodePerangkat)],
);

// 5. refresh_tokens
export const refreshTokens = pgTable(
  "refresh_tokens",
  {
    id: uuid("id").primaryKey(),
    penggunaId: uuid("pengguna_id")
      .notNull()
      .references(() => pengguna.id, { onDelete: "restrict" }),
    familyId: uuid("family_id").notNull(),
    tokenHash: char("token_hash", { length: 64 }).notNull().unique(),
    clientType: varchar("client_type", { length: 16 }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    replacedById: uuid("replaced_by_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("chk_refresh_client_type", sql`${t.clientType} IN ('WEB', 'POS_MOBILE')`),
    index("idx_refresh_pengguna_revoked").on(t.penggunaId, t.revokedAt),
    index("idx_refresh_family").on(t.familyId),
  ],
);
