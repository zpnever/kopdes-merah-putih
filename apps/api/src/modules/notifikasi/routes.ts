import { getInternalRwDb, schema } from "@kopdes/db/internal";
import { paginationQuerySchema, uuidSchema } from "@kopdes/shared/schemas";
import { and, count, desc, eq } from "drizzle-orm";
import { Elysia } from "elysia";
import { z } from "zod";
import { AppError } from "../../lib/errors.ts";
import { buildPaginationMeta, extractRequestMeta, ok, parseZod } from "../../lib/http.ts";
import { assertRole, requireAuth } from "../../middleware/auth.ts";
import { booleanQuerySchema } from "../barang/helpers.ts";

const listNotifikasiQuerySchema = paginationQuerySchema.extend({
  unread_only: booleanQuerySchema,
});

export const notifikasiRoutes = new Elysia({
  prefix: "/notifikasi",
  detail: { tags: ["Notifikasi"] },
})
  .get("/", async ({ request, query }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["PENGURUS", "PEMERINTAH", "ADMINISTRATOR"], meta, "NOTIFIKASI");

    const q = parseZod(listNotifikasiQuerySchema, query);
    const db = getInternalRwDb();

    const conditions = [eq(schema.notifikasi.penggunaId, user.id)];
    if (q.unread_only === true) {
      conditions.push(eq(schema.notifikasi.dibaca, false));
    }

    const whereClause = and(...conditions);
    const offset = (q.page - 1) * q.limit;

    const [[totalRow], [unreadRow], rows] = await Promise.all([
      db.select({ total: count() }).from(schema.notifikasi).where(whereClause),
      db
        .select({ total: count() })
        .from(schema.notifikasi)
        .where(and(eq(schema.notifikasi.penggunaId, user.id), eq(schema.notifikasi.dibaca, false))),
      db
        .select({
          notif: schema.notifikasi,
          kopdesKode: schema.kopdes.kode,
          kopdesNama: schema.kopdes.nama,
        })
        .from(schema.notifikasi)
        .leftJoin(schema.kopdes, eq(schema.notifikasi.kopdesId, schema.kopdes.id))
        .where(whereClause)
        .orderBy(desc(schema.notifikasi.waktu))
        .limit(q.limit)
        .offset(offset),
    ]);

    const pagination = buildPaginationMeta(q.page, q.limit, Number(totalRow?.total ?? 0));
    const envelope = ok(
      rows.map((r) => ({
        id: r.notif.id,
        kopdes_id: r.notif.kopdesId,
        kopdes_kode: r.kopdesKode,
        kopdes_nama: r.kopdesNama,
        anomali_id: r.notif.anomaliId,
        tipe: r.notif.tipe,
        judul: r.notif.judul,
        pesan: r.notif.pesan,
        dibaca: r.notif.dibaca,
        dibaca_pada: r.notif.dibacaPada?.toISOString() ?? null,
        waktu: r.notif.waktu.toISOString(),
      })),
      requestId,
      pagination,
    );

    return {
      ...envelope,
      meta: {
        ...envelope.meta,
        unread_count: Number(unreadRow?.total ?? 0),
      },
    };
  })
  .patch("/:id/baca", async ({ request, params }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["PENGURUS", "PEMERINTAH", "ADMINISTRATOR"], meta, "NOTIFIKASI");

    const id = parseZod(uuidSchema, params.id);
    const db = getInternalRwDb();
    const now = new Date();

    const [updated] = await db
      .update(schema.notifikasi)
      .set({ dibaca: true, dibacaPada: now })
      .where(and(eq(schema.notifikasi.id, id), eq(schema.notifikasi.penggunaId, user.id)))
      .returning();

    if (!updated) {
      throw new AppError(404, "NOT_FOUND", "Notifikasi tidak ditemukan.");
    }

    return ok(
      {
        id: updated.id,
        dibaca: updated.dibaca,
        dibaca_pada: updated.dibacaPada?.toISOString() ?? null,
      },
      requestId,
    );
  })
  .post("/baca-semua", async ({ request }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["PENGURUS", "PEMERINTAH", "ADMINISTRATOR"], meta, "NOTIFIKASI");

    const db = getInternalRwDb();
    const now = new Date();

    const updated = await db
      .update(schema.notifikasi)
      .set({ dibaca: true, dibacaPada: now })
      .where(and(eq(schema.notifikasi.penggunaId, user.id), eq(schema.notifikasi.dibaca, false)))
      .returning({ id: schema.notifikasi.id });

    return ok({ marked_count: updated.length }, requestId);
  });
