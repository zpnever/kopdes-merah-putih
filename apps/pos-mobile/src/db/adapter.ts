import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";
import { SQLITE_INIT_STATEMENTS } from "./migrations";
import type { localSchema } from "./schema";

export type PosDrizzleDb = BaseSQLiteDatabase<"sync", unknown, typeof localSchema>;

export interface RawSqlRunner {
  execSync(sql: string): void;
}

/**
 * Inisialisasi seluruh 13 tabel & index SQLite lokal secara idempoten.
 * Digunakan oleh runtime `expo-sqlite` (Android tablet) maupun `bun:sqlite` (automated test).
 */
export function runLocalSqliteMigrations(runner: RawSqlRunner): void {
  for (const stmt of SQLITE_INIT_STATEMENTS) {
    runner.execSync(stmt);
  }
}
