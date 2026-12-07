import { getInternalRwDb, schema } from "@kopdes/db/internal";
import { SCOPE_LEVELS } from "@kopdes/shared/enums";
import { and, asc, eq } from "drizzle-orm";
import { Elysia } from "elysia";
import { z } from "zod";
import { ok, parseZod } from "../../lib/http.ts";
import { requireAuth } from "../../middleware/auth.ts";

const querySchema = z.object({
  level: z.enum(SCOPE_LEVELS).optional(),
  parent_kode: z.string().trim().min(1).max(16).optional(),
});

export const wilayahRoutes = new Elysia({ prefix: "/wilayah", detail: { tags: ["Wilayah"] } }).get(
  "/",
  async ({ request, query }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    await requireAuth(request);
    const params = parseZod(querySchema, query);

    const db = getInternalRwDb();
    const conditions = [];
    if (params.level) conditions.push(eq(schema.wilayah.level, params.level));
    if (params.parent_kode) conditions.push(eq(schema.wilayah.parentKode, params.parent_kode));

    const rows = await db
      .select()
      .from(schema.wilayah)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(asc(schema.wilayah.kode));

    return ok(
      rows.map((r) => ({
        kode: r.kode,
        nama: r.nama,
        level: r.level,
        parent_kode: r.parentKode,
      })),
      requestId,
    );
  },
);
