import { getPublicSqlClient } from "@kopdes/db/public";
import { Elysia } from "elysia";

/**
 * Plugin namespace publik `/api/v1/public/*` (BR-10).
 * Hanya boleh mengimpor `@kopdes/db/public` (`kopdes_public_ro`).
 * Endpoint fitur harga & kritik/saran akan diimplementasikan pada Phase 5.
 */
export const publicPlugin = new Elysia({ prefix: "/api/v1/public" }).get("/ping", async () => {
  const sql = getPublicSqlClient();
  const [row] = await sql<{ count: string }[]>`SELECT count(*)::text AS count FROM v_public_kopdes`;
  return {
    success: true,
    data: {
      namespace: "public",
      active_kopdes_count: Number(row?.count ?? 0),
    },
    meta: {
      request_id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
    },
  };
});
