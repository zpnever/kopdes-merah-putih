import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

const DEFAULT_PUBLIC_URL =
  "postgresql://kopdes_public_ro:kopdes_public_ro_dev_only@127.0.0.1:5432/kopdes";

let cachedClient: postgres.Sql | null = null;

/**
 * Pool PostgreSQL KHUSUS namespace publik (/api/v1/public/*).
 * Terhubung memakai role `kopdes_public_ro` yang HANYA memiliki SELECT pada
 * `wilayah`, `komoditas_referensi`, 4 view `v_public_*`, dan EXECUTE `fn_public_submit_kritik`.
 */
export function getPublicSqlClient(url?: string): postgres.Sql {
  if (url) {
    return postgres(url, { max: 5, prepare: false });
  }
  if (!cachedClient) {
    cachedClient = postgres(process.env.DATABASE_PUBLIC_URL ?? DEFAULT_PUBLIC_URL, {
      max: 10,
      prepare: false,
    });
  }
  return cachedClient;
}

export function getPublicRoDb(url?: string) {
  return drizzle(getPublicSqlClient(url));
}

export async function closePublicRoDb(): Promise<void> {
  if (cachedClient) {
    await cachedClient.end();
    cachedClient = null;
  }
}
