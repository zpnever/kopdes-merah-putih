import { drizzle } from "drizzle-orm/expo-sqlite";
import * as SQLite from "expo-sqlite";
import { type PosDrizzleDb, runLocalSqliteMigrations } from "./adapter";
import { localSchema } from "./schema";

const DB_NAME = "kopdes_pos_v1.db";

let cachedDb: PosDrizzleDb | null = null;
let cachedRaw: SQLite.SQLiteDatabase | null = null;

/**
 * Membuka database lokal `expo-sqlite` dengan Drizzle ORM (`WAL` + `foreign_keys = ON`)
 * dan menjalankan migrasi idempoten 13 tabel (`DATABASE_SCHEMA.md` §6).
 */
export function getLocalPosDb(): PosDrizzleDb {
  if (cachedDb) return cachedDb;
  const raw = SQLite.openDatabaseSync(DB_NAME);
  runLocalSqliteMigrations(raw);
  const db = drizzle(raw, { schema: localSchema }) as unknown as PosDrizzleDb;
  cachedRaw = raw;
  cachedDb = db;
  return db;
}

export function getRawExpoSqlite(): SQLite.SQLiteDatabase | null {
  return cachedRaw;
}

export function closeLocalPosDb(): void {
  if (cachedRaw) {
    cachedRaw.closeSync();
    cachedRaw = null;
  }
  cachedDb = null;
}
