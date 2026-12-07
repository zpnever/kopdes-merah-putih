import { getInternalRwDb, schema } from "@kopdes/db/internal";
import { JENIS_PROMO_VALUES, type JenisPromo } from "@kopdes/shared/enums";
import { generateUuidV7 } from "@kopdes/shared/format";
import { hitungPromoGrosir } from "@kopdes/shared/rules";
import { paginationQuerySchema, uuidSchema } from "@kopdes/shared/schemas";
import { and, asc, count, desc, eq, gte, ilike, isNull, lte, or } from "drizzle-orm";
import { Elysia } from "elysia";
import { z } from "zod";
import { AppError } from "../../lib/errors.ts";
import { buildPaginationMeta, extractRequestMeta, ok, parseZod } from "../../lib/http.ts";
import { assertKopdesScope, assertRole, requireAuth } from "../../middleware/auth.ts";
import { writeAuditTrail } from "../audit/service.ts";
import {
  assertNoForeignKopdesIdInBody,
  booleanQuerySchema,
  formatNumeric3,
  resolveScopedKopdesReadCondition,
} from "./helpers.ts";

const isoTimestampSchema = z
  .string()
  .trim()
  .refine((v) => !Number.isNaN(Date.parse(v)), {
    message: "Format waktu berlaku tidak valid (gunakan ISO 8601)",
  })
  .transform((v) => new Date(v));

const listPromoQuerySchema = paginationQuerySchema.extend({
  kopdes_id: uuidSchema.optional(),
  barang_id: uuidSchema.optional(),
  jenis: z.enum(JENIS_PROMO_VALUES).optional(),
  aktif: booleanQuerySchema,
  sedang_berlaku: booleanQuerySchema,
  q: z.string().trim().max(120).optional(),
});

const createPromoSchema = z.object({
  barang_id: uuidSchema,
  nama_label: z.string().trim().min(2, "Label promo minimal 2 karakter").max(80),
  jenis: z.enum(JENIS_PROMO_VALUES),
  min_qty: z.coerce.number().positive("Minimal qty harus lebih dari 0").max(100_000).default(1),
  nilai: z.coerce
    .number()
    .int("Nilai promo harus bilangan bulat")
    .positive("Nilai promo harus lebih dari 0")
    .max(1_000_000_000),
  berlaku_mulai: isoTimestampSchema,
  berlaku_selesai: z
    .union([isoTimestampSchema, z.literal(""), z.null()])
    .transform((v) => (v === "" ? null : v))
    .optional(),
  aktif: z.boolean().default(true),
});

const patchPromoSchema = z.object({
  nama_label: z.string().trim().min(2).max(80).optional(),
  jenis: z.enum(JENIS_PROMO_VALUES).optional(),
  min_qty: z.coerce.number().positive().max(100_000).optional(),
  nilai: z.coerce.number().int().positive().max(1_000_000_000).optional(),
  berlaku_mulai: isoTimestampSchema.optional(),
  berlaku_selesai: z
    .union([isoTimestampSchema, z.literal(""), z.null()])
    .transform((v) => (v === "" ? null : v))
    .optional(),
  aktif: z.boolean().optional(),
});

function validatePromoRules(params: {
  jenis: JenisPromo;
  nilai: number;
  hargaJualStandar: number;
  berlakuMulai: Date;
  berlakuSelesai: Date | null;
}): void {
  if (params.berlakuSelesai && params.berlakuSelesai <= params.berlakuMulai) {
    throw new AppError(
      422,
      "VALIDATION_ERROR",
      "Waktu selesai promo harus setelah waktu mulai promo.",
      { details: [{ field: "berlaku_selesai", issue: "Harus setelah berlaku_mulai" }] },
    );
  }

  if (params.jenis === "DISKON_PERSEN" && (params.nilai < 1 || params.nilai > 100)) {
    throw new AppError(422, "VALIDATION_ERROR", "Diskon persen harus antara 1% hingga 100%.", {
      details: [{ field: "nilai", issue: "Rentang valid 1–100%" }],
    });
  }

  if (params.jenis === "DISKON_NOMINAL" && params.nilai >= params.hargaJualStandar) {
    throw new AppError(
      422,
      "VALIDATION_ERROR",
      "Diskon nominal harus lebih kecil dari harga jual standar barang.",
      { details: [{ field: "nilai", issue: "Harus kurang dari harga jual barang" }] },
    );
  }

  if (
    (params.jenis === "HARGA_SPESIAL" || params.jenis === "GROSIR_BERTINGKAT") &&
    params.nilai >= params.hargaJualStandar
  ) {
    throw new AppError(
      422,
      "VALIDATION_ERROR",
      "Harga spesial/grosir harus lebih murah dari harga jual standar barang.",
      { details: [{ field: "nilai", issue: "Harus lebih rendah dari harga jual standar" }] },
    );
  }
}

function toPromoDto(
  promo: typeof schema.promoBarang.$inferSelect,
  barangInfo?: {
    kodeSku: string;
    nama: string;
    satuan: string;
    hargaJual: number;
    teregulasi: boolean;
  },
) {
  const minQtyNum = Number(promo.minQty);
  const preview = barangInfo
    ? hitungPromoGrosir({
        hargaStandar: barangInfo.hargaJual,
        jumlah: minQtyNum,
        teregulasi: barangInfo.teregulasi,
        satuan: barangInfo.satuan,
        promos: [
          {
            id: promo.id,
            namaLabel: promo.namaLabel,
            jenis: promo.jenis,
            minQty: minQtyNum,
            nilai: promo.nilai,
            berlakuMulai: promo.berlakuMulai,
            berlakuSelesai: promo.berlakuSelesai,
            aktif: true,
          },
        ],
        now: promo.berlakuMulai,
      })
    : null;

  return {
    id: promo.id,
    kopdes_id: promo.kopdesId,
    barang_id: promo.barangId,
    ...(barangInfo
      ? {
          barang_kode_sku: barangInfo.kodeSku,
          barang_nama: barangInfo.nama,
          barang_satuan: barangInfo.satuan,
          barang_harga_jual: barangInfo.hargaJual,
          barang_teregulasi: barangInfo.teregulasi,
          harga_efektif_satuan: preview?.hargaFinalSatuan ?? barangInfo.hargaJual,
          diskon_satuan: preview?.diskonSatuan ?? 0,
        }
      : {}),
    nama_label: promo.namaLabel,
    jenis: promo.jenis,
    min_qty: minQtyNum,
    nilai: promo.nilai,
    berlaku_mulai: promo.berlakuMulai.toISOString(),
    berlaku_selesai: promo.berlakuSelesai?.toISOString() ?? null,
    aktif: promo.aktif,
    dibuat_oleh: promo.dibuatOleh,
    created_at: promo.createdAt.toISOString(),
    updated_at: promo.updatedAt.toISOString(),
  };
}

export const promoRoutes = new Elysia({ prefix: "/promo", detail: { tags: ["Promo & Grosir"] } })
  .get("/", async ({ request, query }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["KASIR", "PENGURUS", "PEMERINTAH"], meta, "PROMO_BARANG");

    const params = parseZod(listPromoQuerySchema, query);
    const scopeCond = await resolveScopedKopdesReadCondition(
      user,
      params.kopdes_id,
      meta,
      "PROMO_BARANG",
    );

    const conditions = [scopeCond];
    if (params.barang_id) {
      conditions.push(eq(schema.promoBarang.barangId, params.barang_id));
    }
    if (params.jenis) {
      conditions.push(eq(schema.promoBarang.jenis, params.jenis));
    }
    if (params.aktif !== undefined) {
      conditions.push(eq(schema.promoBarang.aktif, params.aktif));
    }
    if (params.sedang_berlaku === true) {
      const now = new Date();
      conditions.push(eq(schema.promoBarang.aktif, true));
      conditions.push(lte(schema.promoBarang.berlakuMulai, now));
      const endCond = or(
        isNull(schema.promoBarang.berlakuSelesai),
        gte(schema.promoBarang.berlakuSelesai, now),
      );
      if (endCond) conditions.push(endCond);
    }
    if (params.q) {
      const like = `%${params.q}%`;
      const cond = or(
        ilike(schema.promoBarang.namaLabel, like),
        ilike(schema.barang.nama, like),
        ilike(schema.barang.kodeSku, like),
      );
      if (cond) conditions.push(cond);
    }

    const db = getInternalRwDb();
    const whereClause = and(...conditions);
    const offset = (params.page - 1) * params.limit;

    const [totalRow] = await db
      .select({ total: count() })
      .from(schema.promoBarang)
      .innerJoin(schema.barang, eq(schema.promoBarang.barangId, schema.barang.id))
      .innerJoin(schema.kopdes, eq(schema.promoBarang.kopdesId, schema.kopdes.id))
      .where(whereClause);

    const rows = await db
      .select({
        promo: schema.promoBarang,
        barang: {
          kodeSku: schema.barang.kodeSku,
          nama: schema.barang.nama,
          satuan: schema.barang.satuan,
          hargaJual: schema.barang.hargaJual,
          teregulasi: schema.barang.teregulasi,
        },
      })
      .from(schema.promoBarang)
      .innerJoin(schema.barang, eq(schema.promoBarang.barangId, schema.barang.id))
      .innerJoin(schema.kopdes, eq(schema.promoBarang.kopdesId, schema.kopdes.id))
      .where(whereClause)
      .orderBy(
        desc(schema.promoBarang.aktif),
        asc(schema.barang.nama),
        asc(schema.promoBarang.minQty),
      )
      .limit(params.limit)
      .offset(offset);

    return ok(
      rows.map((r) => toPromoDto(r.promo, r.barang)),
      requestId,
      buildPaginationMeta(params.page, params.limit, Number(totalRow?.total ?? 0)),
    );
  })
  .get("/:id", async ({ request, params }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["KASIR", "PENGURUS", "PEMERINTAH"], meta, "PROMO_BARANG", params.id);

    const id = parseZod(uuidSchema, params.id);
    const db = getInternalRwDb();
    const [found] = await db
      .select({
        promo: schema.promoBarang,
        barang: {
          kodeSku: schema.barang.kodeSku,
          nama: schema.barang.nama,
          satuan: schema.barang.satuan,
          hargaJual: schema.barang.hargaJual,
          teregulasi: schema.barang.teregulasi,
        },
        kopdes: {
          id: schema.kopdes.id,
          provinsiKode: schema.kopdes.provinsiKode,
          kabKotaKode: schema.kopdes.kabKotaKode,
        },
      })
      .from(schema.promoBarang)
      .innerJoin(schema.barang, eq(schema.promoBarang.barangId, schema.barang.id))
      .innerJoin(schema.kopdes, eq(schema.promoBarang.kopdesId, schema.kopdes.id))
      .where(eq(schema.promoBarang.id, id))
      .limit(1);

    if (!found) {
      throw new AppError(404, "NOT_FOUND", "Aturan promo tidak ditemukan.");
    }

    await assertKopdesScope(user, found.kopdes, meta, "PROMO_BARANG", found.promo.id);
    return ok(toPromoDto(found.promo, found.barang), requestId);
  })
  .post("/", async ({ request, body, set }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["PENGURUS"], meta, "PROMO_BARANG");
    await assertNoForeignKopdesIdInBody(user, body, meta, "PROMO_BARANG");

    const input = parseZod(createPromoSchema, body);
    const db = getInternalRwDb();

    const [target] = await db
      .select({
        barang: schema.barang,
        kopdes: {
          id: schema.kopdes.id,
          provinsiKode: schema.kopdes.provinsiKode,
          kabKotaKode: schema.kopdes.kabKotaKode,
        },
      })
      .from(schema.barang)
      .innerJoin(schema.kopdes, eq(schema.barang.kopdesId, schema.kopdes.id))
      .where(eq(schema.barang.id, input.barang_id))
      .limit(1);

    if (!target) {
      throw new AppError(404, "NOT_FOUND", "Barang tujuan promo tidak ditemukan.");
    }

    await assertKopdesScope(user, target.kopdes, meta, "PROMO_BARANG", target.barang.id);

    // BR-17: KUNCI HET — Dilarang keras membuat promo/grosir untuk barang teregulasi = true!
    if (target.barang.teregulasi) {
      throw new AppError(
        422,
        "HET_PROMO_FORBIDDEN",
        "Promo dan harga grosir tidak diperbolehkan untuk barang teregulasi (HET).",
        {
          details: [
            {
              field: "barang_id",
              issue: `Barang ${target.barang.kodeSku} (${target.barang.nama}) berstatus teregulasi (HET)`,
            },
          ],
        },
      );
    }

    const berlakuSelesai = input.berlaku_selesai ?? null;
    validatePromoRules({
      jenis: input.jenis,
      nilai: input.nilai,
      hargaJualStandar: target.barang.hargaJual,
      berlakuMulai: input.berlaku_mulai,
      berlakuSelesai,
    });

    const id = generateUuidV7();
    const created = await db.transaction(async (tx) => {
      const [inserted] = await tx
        .insert(schema.promoBarang)
        .values({
          id,
          kopdesId: target.kopdes.id,
          barangId: target.barang.id,
          namaLabel: input.nama_label,
          jenis: input.jenis,
          minQty: formatNumeric3(input.min_qty),
          nilai: input.nilai,
          berlakuMulai: input.berlaku_mulai,
          berlakuSelesai,
          aktif: input.aktif,
          dibuatOleh: user.id,
        })
        .returning();

      if (!inserted) {
        throw new AppError(500, "INTERNAL_ERROR", "Gagal menyimpan aturan promo.");
      }

      await writeAuditTrail(tx, {
        penggunaId: user.id,
        peran: user.role,
        kopdesId: target.kopdes.id,
        aksi: "CREATE",
        objekTipe: "PROMO_BARANG",
        objekId: inserted.id,
        nilaiSesudah: toPromoDto(inserted, target.barang),
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      return inserted;
    });

    set.status = 201;
    return ok(toPromoDto(created, target.barang), requestId);
  })
  .patch("/:id", async ({ request, params, body }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["PENGURUS"], meta, "PROMO_BARANG", params.id);
    await assertNoForeignKopdesIdInBody(user, body, meta, "PROMO_BARANG");

    const id = parseZod(uuidSchema, params.id);
    const input = parseZod(patchPromoSchema, body);
    const db = getInternalRwDb();

    const [found] = await db
      .select({
        promo: schema.promoBarang,
        barang: schema.barang,
        kopdes: {
          id: schema.kopdes.id,
          provinsiKode: schema.kopdes.provinsiKode,
          kabKotaKode: schema.kopdes.kabKotaKode,
        },
      })
      .from(schema.promoBarang)
      .innerJoin(schema.barang, eq(schema.promoBarang.barangId, schema.barang.id))
      .innerJoin(schema.kopdes, eq(schema.promoBarang.kopdesId, schema.kopdes.id))
      .where(eq(schema.promoBarang.id, id))
      .limit(1);

    if (!found) {
      throw new AppError(404, "NOT_FOUND", "Aturan promo tidak ditemukan.");
    }

    await assertKopdesScope(user, found.kopdes, meta, "PROMO_BARANG", found.promo.id);
    const existing = found.promo;

    const nextAktif = input.aktif ?? existing.aktif;
    if (found.barang.teregulasi && nextAktif) {
      throw new AppError(
        422,
        "HET_PROMO_FORBIDDEN",
        "Promo tidak dapat diaktifkan karena barang berstatus teregulasi (HET).",
        {
          details: [
            {
              field: "aktif",
              issue: `Barang ${found.barang.kodeSku} berstatus teregulasi (HET)`,
            },
          ],
        },
      );
    }

    const nextJenis = input.jenis ?? existing.jenis;
    const nextNilai = input.nilai ?? existing.nilai;
    const nextMulai = input.berlaku_mulai ?? existing.berlakuMulai;
    const nextSelesai =
      input.berlaku_selesai !== undefined ? input.berlaku_selesai : existing.berlakuSelesai;

    if (nextAktif) {
      validatePromoRules({
        jenis: nextJenis,
        nilai: nextNilai,
        hargaJualStandar: found.barang.hargaJual,
        berlakuMulai: nextMulai,
        berlakuSelesai: nextSelesai,
      });
    }

    const isSoftDelete = existing.aktif && input.aktif === false;
    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(schema.promoBarang)
        .set({
          namaLabel: input.nama_label ?? existing.namaLabel,
          jenis: nextJenis,
          minQty: input.min_qty !== undefined ? formatNumeric3(input.min_qty) : existing.minQty,
          nilai: nextNilai,
          berlakuMulai: nextMulai,
          berlakuSelesai: nextSelesai,
          aktif: nextAktif,
          updatedAt: new Date(),
        })
        .where(eq(schema.promoBarang.id, existing.id))
        .returning();

      if (!row) {
        throw new AppError(500, "INTERNAL_ERROR", "Gagal memperbarui aturan promo.");
      }

      await writeAuditTrail(tx, {
        penggunaId: user.id,
        peran: user.role,
        kopdesId: row.kopdesId,
        aksi: isSoftDelete ? "SOFT_DELETE" : "UPDATE",
        objekTipe: "PROMO_BARANG",
        objekId: row.id,
        nilaiSebelum: toPromoDto(existing, found.barang),
        nilaiSesudah: toPromoDto(row, found.barang),
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      return row;
    });

    return ok(toPromoDto(updated, found.barang), requestId);
  })
  .delete("/:id", async ({ request, params }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["PENGURUS"], meta, "PROMO_BARANG", params.id);

    const id = parseZod(uuidSchema, params.id);
    const db = getInternalRwDb();

    const [found] = await db
      .select({
        promo: schema.promoBarang,
        barang: schema.barang,
        kopdes: {
          id: schema.kopdes.id,
          provinsiKode: schema.kopdes.provinsiKode,
          kabKotaKode: schema.kopdes.kabKotaKode,
        },
      })
      .from(schema.promoBarang)
      .innerJoin(schema.barang, eq(schema.promoBarang.barangId, schema.barang.id))
      .innerJoin(schema.kopdes, eq(schema.promoBarang.kopdesId, schema.kopdes.id))
      .where(eq(schema.promoBarang.id, id))
      .limit(1);

    if (!found) {
      throw new AppError(404, "NOT_FOUND", "Aturan promo tidak ditemukan.");
    }

    await assertKopdesScope(user, found.kopdes, meta, "PROMO_BARANG", found.promo.id);
    const existing = found.promo;

    if (!existing.aktif) {
      return ok(toPromoDto(existing, found.barang), requestId);
    }

    // Soft delete agar referensi detail_penjualan.promo_id tetap utuh (ON DELETE RESTRICT)
    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(schema.promoBarang)
        .set({ aktif: false, updatedAt: new Date() })
        .where(eq(schema.promoBarang.id, existing.id))
        .returning();

      if (!row) {
        throw new AppError(500, "INTERNAL_ERROR", "Gagal menonaktifkan aturan promo.");
      }

      await writeAuditTrail(tx, {
        penggunaId: user.id,
        peran: user.role,
        kopdesId: row.kopdesId,
        aksi: "SOFT_DELETE",
        objekTipe: "PROMO_BARANG",
        objekId: row.id,
        nilaiSebelum: toPromoDto(existing, found.barang),
        nilaiSesudah: toPromoDto(row, found.barang),
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      return row;
    });

    return ok(toPromoDto(updated, found.barang), requestId);
  });
