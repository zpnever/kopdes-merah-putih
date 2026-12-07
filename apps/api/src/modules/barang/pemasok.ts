import { getInternalRwDb, schema } from "@kopdes/db/internal";
import { generateUuidV7 } from "@kopdes/shared/format";
import { paginationQuerySchema, uuidSchema } from "@kopdes/shared/schemas";
import { and, asc, count, eq, ilike, or } from "drizzle-orm";
import { Elysia } from "elysia";
import { z } from "zod";
import { AppError, isPgUniqueViolation } from "../../lib/errors.ts";
import { buildPaginationMeta, extractRequestMeta, ok, parseZod } from "../../lib/http.ts";
import { assertKopdesScope, assertRole, requireAuth } from "../../middleware/auth.ts";
import { writeAuditTrail } from "../audit/service.ts";
import {
  assertNoForeignKopdesIdInBody,
  booleanQuerySchema,
  getOwnKopdesOrThrow,
  resolveScopedKopdesReadCondition,
} from "./helpers.ts";

const listPemasokQuerySchema = paginationQuerySchema.extend({
  kopdes_id: uuidSchema.optional(),
  aktif: booleanQuerySchema,
  terverifikasi: booleanQuerySchema,
  q: z.string().trim().max(120).optional(),
});

const createPemasokSchema = z.object({
  kode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9._-]{2,24}$/, "Kode pemasok harus 2–24 karakter huruf kapital, angka, ., _, -"),
  nama: z.string().trim().min(2, "Nama pemasok minimal 2 karakter").max(160),
  kontak: z
    .string()
    .trim()
    .max(64)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional(),
  alamat: z
    .string()
    .trim()
    .max(500)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional(),
  terverifikasi: z.boolean().default(true),
});

const patchPemasokSchema = z.object({
  kode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9._-]{2,24}$/, "Kode pemasok harus 2–24 karakter huruf kapital, angka, ., _, -")
    .optional(),
  nama: z.string().trim().min(2).max(160).optional(),
  kontak: z
    .string()
    .trim()
    .max(64)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional(),
  alamat: z
    .string()
    .trim()
    .max(500)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional(),
  terverifikasi: z.boolean().optional(),
  aktif: z.boolean().optional(),
});

function toPemasokDto(row: typeof schema.pemasok.$inferSelect) {
  return {
    id: row.id,
    kopdes_id: row.kopdesId,
    kode: row.kode,
    nama: row.nama,
    kontak: row.kontak,
    alamat: row.alamat,
    terverifikasi: row.terverifikasi,
    aktif: row.aktif,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
}

export const pemasokRoutes = new Elysia({ prefix: "/pemasok", detail: { tags: ["Pemasok"] } })
  .get("/", async ({ request, query }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["KASIR", "PENGURUS", "PEMERINTAH"], meta, "PEMASOK");

    const params = parseZod(listPemasokQuerySchema, query);
    const scopeCond = await resolveScopedKopdesReadCondition(
      user,
      params.kopdes_id,
      meta,
      "PEMASOK",
    );

    const conditions = [scopeCond];
    if (params.aktif !== undefined) {
      conditions.push(eq(schema.pemasok.aktif, params.aktif));
    }
    if (params.terverifikasi !== undefined) {
      conditions.push(eq(schema.pemasok.terverifikasi, params.terverifikasi));
    }
    if (params.q) {
      const like = `%${params.q}%`;
      const cond = or(
        ilike(schema.pemasok.kode, like),
        ilike(schema.pemasok.nama, like),
        ilike(schema.pemasok.kontak, like),
        ilike(schema.pemasok.alamat, like),
      );
      if (cond) conditions.push(cond);
    }

    const db = getInternalRwDb();
    const whereClause = and(...conditions);
    const offset = (params.page - 1) * params.limit;

    const [totalRow] = await db
      .select({ total: count() })
      .from(schema.pemasok)
      .innerJoin(schema.kopdes, eq(schema.pemasok.kopdesId, schema.kopdes.id))
      .where(whereClause);

    const rows = await db
      .select({
        pemasok: schema.pemasok,
        kopdesNama: schema.kopdes.nama,
      })
      .from(schema.pemasok)
      .innerJoin(schema.kopdes, eq(schema.pemasok.kopdesId, schema.kopdes.id))
      .where(whereClause)
      .orderBy(asc(schema.pemasok.kode), asc(schema.pemasok.nama))
      .limit(params.limit)
      .offset(offset);

    return ok(
      rows.map((r) => ({
        ...toPemasokDto(r.pemasok),
        kopdes_nama: r.kopdesNama,
      })),
      requestId,
      buildPaginationMeta(params.page, params.limit, Number(totalRow?.total ?? 0)),
    );
  })
  .get("/:id", async ({ request, params }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["KASIR", "PENGURUS", "PEMERINTAH"], meta, "PEMASOK", params.id);

    const id = parseZod(uuidSchema, params.id);
    const db = getInternalRwDb();
    const [found] = await db
      .select({
        pemasok: schema.pemasok,
        kopdes: {
          id: schema.kopdes.id,
          nama: schema.kopdes.nama,
          provinsiKode: schema.kopdes.provinsiKode,
          kabKotaKode: schema.kopdes.kabKotaKode,
        },
      })
      .from(schema.pemasok)
      .innerJoin(schema.kopdes, eq(schema.pemasok.kopdesId, schema.kopdes.id))
      .where(eq(schema.pemasok.id, id))
      .limit(1);

    if (!found) {
      throw new AppError(404, "NOT_FOUND", "Pemasok tidak ditemukan.");
    }

    await assertKopdesScope(user, found.kopdes, meta, "PEMASOK", found.pemasok.id);
    return ok({ ...toPemasokDto(found.pemasok), kopdes_nama: found.kopdes.nama }, requestId);
  })
  .post("/", async ({ request, body, set }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["PENGURUS"], meta, "PEMASOK");
    await assertNoForeignKopdesIdInBody(user, body, meta, "PEMASOK");

    const input = parseZod(createPemasokSchema, body);
    const kopdesRow = await getOwnKopdesOrThrow(user);
    const db = getInternalRwDb();
    const id = generateUuidV7();

    try {
      const created = await db.transaction(async (tx) => {
        const [inserted] = await tx
          .insert(schema.pemasok)
          .values({
            id,
            kopdesId: kopdesRow.id,
            kode: input.kode,
            nama: input.nama,
            kontak: input.kontak ?? null,
            alamat: input.alamat ?? null,
            terverifikasi: input.terverifikasi,
            aktif: true,
          })
          .returning();

        if (!inserted) {
          throw new AppError(500, "INTERNAL_ERROR", "Gagal menyimpan data pemasok.");
        }

        await writeAuditTrail(tx, {
          penggunaId: user.id,
          peran: user.role,
          kopdesId: kopdesRow.id,
          aksi: "CREATE",
          objekTipe: "PEMASOK",
          objekId: inserted.id,
          nilaiSesudah: toPemasokDto(inserted),
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });

        return inserted;
      });

      set.status = 201;
      return ok(toPemasokDto(created), requestId);
    } catch (err) {
      if (isPgUniqueViolation(err).isDuplicate) {
        throw new AppError(
          409,
          "DUPLICATE_RESOURCE",
          `Kode pemasok '${input.kode}' sudah terdaftar di Kopdes Anda.`,
          { details: [{ field: "kode", issue: "Kode pemasok sudah digunakan" }] },
        );
      }
      throw err;
    }
  })
  .patch("/:id", async ({ request, params, body }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["PENGURUS"], meta, "PEMASOK", params.id);
    await assertNoForeignKopdesIdInBody(user, body, meta, "PEMASOK");

    const id = parseZod(uuidSchema, params.id);
    const input = parseZod(patchPemasokSchema, body);
    const db = getInternalRwDb();

    const [found] = await db
      .select({
        pemasok: schema.pemasok,
        kopdes: {
          id: schema.kopdes.id,
          provinsiKode: schema.kopdes.provinsiKode,
          kabKotaKode: schema.kopdes.kabKotaKode,
        },
      })
      .from(schema.pemasok)
      .innerJoin(schema.kopdes, eq(schema.pemasok.kopdesId, schema.kopdes.id))
      .where(eq(schema.pemasok.id, id))
      .limit(1);

    if (!found) {
      throw new AppError(404, "NOT_FOUND", "Pemasok tidak ditemukan.");
    }

    await assertKopdesScope(user, found.kopdes, meta, "PEMASOK", found.pemasok.id);
    const existing = found.pemasok;

    if (Object.keys(input).length === 0) {
      return ok(toPemasokDto(existing), requestId);
    }

    const isSoftDelete = existing.aktif && input.aktif === false;

    try {
      const updated = await db.transaction(async (tx) => {
        const [row] = await tx
          .update(schema.pemasok)
          .set({
            kode: input.kode ?? existing.kode,
            nama: input.nama ?? existing.nama,
            kontak: input.kontak !== undefined ? input.kontak : existing.kontak,
            alamat: input.alamat !== undefined ? input.alamat : existing.alamat,
            terverifikasi: input.terverifikasi ?? existing.terverifikasi,
            aktif: input.aktif ?? existing.aktif,
            updatedAt: new Date(),
          })
          .where(eq(schema.pemasok.id, existing.id))
          .returning();

        if (!row) {
          throw new AppError(500, "INTERNAL_ERROR", "Gagal memperbarui data pemasok.");
        }

        await writeAuditTrail(tx, {
          penggunaId: user.id,
          peran: user.role,
          kopdesId: row.kopdesId,
          aksi: isSoftDelete ? "SOFT_DELETE" : "UPDATE",
          objekTipe: "PEMASOK",
          objekId: row.id,
          nilaiSebelum: toPemasokDto(existing),
          nilaiSesudah: toPemasokDto(row),
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });

        return row;
      });

      return ok(toPemasokDto(updated), requestId);
    } catch (err) {
      if (isPgUniqueViolation(err).isDuplicate) {
        throw new AppError(
          409,
          "DUPLICATE_RESOURCE",
          `Kode pemasok '${input.kode ?? existing.kode}' sudah terdaftar di Kopdes Anda.`,
          { details: [{ field: "kode", issue: "Kode pemasok sudah digunakan" }] },
        );
      }
      throw err;
    }
  });
