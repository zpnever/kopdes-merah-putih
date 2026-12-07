import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema/index.ts";

const DEFAULT_INTERNAL_URL =
  "postgresql://kopdes_app_rw:kopdes_app_rw_dev_only@127.0.0.1:5432/kopdes";

let cachedClient: postgres.Sql | null = null;

/**
 * Pool PostgreSQL KHUSUS namespace internal (/api/v1/internal/*) & BullMQ worker.
 * Terhubung memakai role `kopdes_app_rw` (diblokir UPDATE/DELETE pada audit_trail,
 * tindak_lanjut, mutasi_stok, serta DELETE pada tabel finansial).
 *
 * DILARANG diimpor oleh `apps/api/src/modules/public/**` maupun `apps/web-public/**` (BR-10).
 */
export function getInternalSqlClient(url?: string): postgres.Sql {
  if (url) {
    return postgres(url, { max: 5, prepare: false });
  }
  if (!cachedClient) {
    cachedClient = postgres(process.env.DATABASE_URL ?? DEFAULT_INTERNAL_URL, {
      max: 20,
      prepare: false,
    });
  }
  return cachedClient;
}

export function getInternalRwDb(url?: string) {
  return drizzle(getInternalSqlClient(url), { schema });
}

export async function closeInternalRwDb(): Promise<void> {
  if (cachedClient) {
    await cachedClient.end();
    cachedClient = null;
  }
}

export { schema };
export { PIHPS_DEFAULT_TARGET_CODES } from "./seed-reference-data.ts";
