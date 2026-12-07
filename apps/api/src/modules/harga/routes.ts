import { getInternalRwDb, schema } from "@kopdes/db/internal";
import { JENIS_HARGA_REF_VALUES, USER_ROLES } from "@kopdes/shared/enums";
import { generateUuidV7 } from "@kopdes/shared/format";
import { isTanggalHargaUsang } from "@kopdes/shared/rules";
import { paginationQuerySchema, uuidSchema } from "@kopdes/shared/schemas";
import { and, asc, count, desc, eq, gte, ilike, inArray, lte, or } from "drizzle-orm";
import { Elysia } from "elysia";
import { z } from "zod";
import { env } from "../../lib/env.ts";
import { AppError, isPgUniqueViolation } from "../../lib/errors.ts";
import { buildPaginationMeta, extractRequestMeta, ok, parseZod } from "../../lib/http.ts";
import { assertRole, requireAuth } from "../../middleware/auth.ts";
import { writeAuditTrail, writeStandaloneAudit } from "../audit/service.ts";
import { recomputeBarangPriceComparison } from "./comparison.ts";
import {
  ingestCsvHargaReferensi,
  recomputeAllActiveComparisons,
  todayIsoWib,
  upsertNormalizedPriceRecords,
} from "./price-engine.ts";

const booleanQuerySchema = z
  .enum(["true", "false"])
  .transform((v) => v === "true")
  .optional();

const isoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal harus YYYY-MM-DD");

const listKomoditasQuerySchema = paginationQuerySchema.extend({
  kategori: z.string().trim().max(64).optional(),
  aktif: booleanQuerySchema,
  teregulasi_default: booleanQuerySchema,
  q: z.string().trim().max(120).optional(),
});

const createKomoditasSchema = z.object({
  kode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9_]{2,32}$/, "Kode komoditas harus 2–32 karakter huruf kapital, angka, atau _"),
  nama_baku: z.string().trim().min(2, "Nama baku minimal 2 karakter").max(120),
  kategori: z.string().trim().min(2, "Kategori minimal 2 karakter").max(64),
  satuan_baku: z.string().trim().min(1, "Satuan baku wajib diisi").max(24),
  kode_pihps: z
    .string()
    .trim()
    .max(64)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional(),
  kode_harga_acuan: z
    .string()
    .trim()
    .max(64)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional(),
  is_komoditas_teregulasi_default: z.boolean().default(false),
});

const patchKomoditasSchema = z.object({
  nama_baku: z.string().trim().min(2).max(120).optional(),
  kategori: z.string().trim().min(2).max(64).optional(),
  satuan_baku: z.string().trim().min(1).max(24).optional(),
  kode_pihps: z
    .string()
    .trim()
    .max(64)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional(),
  kode_harga_acuan: z
    .string()
    .trim()
    .max(64)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional(),
  is_komoditas_teregulasi_default: z.boolean().optional(),
  aktif: z.boolean().optional(),
});

const listHargaRefQuerySchema = paginationQuerySchema.extend({
  komoditas_id: uuidSchema.optional(),
  jenis: z.enum(JENIS_HARGA_REF_VALUES).optional(),
  wilayah_kode: z.string().trim().max(16).optional(),
  from: isoDateSchema.optional(),
  to: isoDateSchema.optional(),
});

const createHargaRefSchema = z
  .object({
    komoditas_id: uuidSchema,
    jenis: z.enum(JENIS_HARGA_REF_VALUES),
    wilayah_kode: z.string().trim().min(2).max(16),
    tanggal: isoDateSchema,
    berlaku_selesai: z
      .union([isoDateSchema, z.literal(""), z.null()])
      .transform((v) => (v === "" ? null : v))
      .optional(),
    harga: z.coerce
      .number()
      .int("Harga harus bilangan bulat Rupiah")
      .positive("Harga harus lebih besar dari Rp0")
      .max(1_000_000_000, "Nominal harga terlalu besar"),
    sumber: z.string().trim().min(2, "Sumber data minimal 2 karakter").max(120),
    no_regulasi: z
      .string()
      .trim()
      .max(100)
      .transform((v) => (v === "" ? null : v))
      .nullable()
      .optional(),
    sumber_url: z
      .union([
        z.string().trim().url("Format URL sumber tidak valid").max(500),
        z.literal(""),
        z.null(),
      ])
      .transform((v) => (v === "" ? null : v))
      .optional(),
  })
  .refine((d) => !d.berlaku_selesai || d.berlaku_selesai >= d.tanggal, {
    message: "Tanggal berlaku selesai harus sama atau setelah tanggal berlaku mulai.",
    path: ["berlaku_selesai"],
  });

function toKomoditasDto(
  row: typeof schema.komoditasReferensi.$inferSelect,
  hetLatest?: { harga: number; tanggal: string; sumber: string; no_regulasi: string | null } | null,
) {
  return {
    id: row.id,
    kode: row.kode,
    nama_baku: row.namaBaku,
    kategori: row.kategori,
    satuan_baku: row.satuanBaku,
    kode_pihps: row.kodePihps,
    kode_harga_acuan: row.kodeHargaAcuan,
    is_komoditas_teregulasi_default: row.isKomoditasTeregulasiDefault,
    aktif: row.aktif,
    het_nasional_terkini: hetLatest ?? null,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
}

export const komoditasReferensiRoutes = new Elysia({
  prefix: "/komoditas-referensi",
  detail: { tags: ["Harga Referensi"] },
})
  .get("/", async ({ request, query }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, USER_ROLES, meta, "KOMODITAS_REFERENSI");

    const params = parseZod(listKomoditasQuerySchema, query);
    const conditions = [];
    if (params.kategori) {
      conditions.push(eq(schema.komoditasReferensi.kategori, params.kategori));
    }
    if (params.aktif !== undefined) {
      conditions.push(eq(schema.komoditasReferensi.aktif, params.aktif));
    }
    if (params.teregulasi_default !== undefined) {
      conditions.push(
        eq(schema.komoditasReferensi.isKomoditasTeregulasiDefault, params.teregulasi_default),
      );
    }
    if (params.q) {
      const like = `%${params.q}%`;
      const cond = or(
        ilike(schema.komoditasReferensi.kode, like),
        ilike(schema.komoditasReferensi.namaBaku, like),
        ilike(schema.komoditasReferensi.kategori, like),
        ilike(schema.komoditasReferensi.kodePihps, like),
        ilike(schema.komoditasReferensi.kodeHargaAcuan, like),
      );
      if (cond) conditions.push(cond);
    }

    const db = getInternalRwDb();
    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const offset = (params.page - 1) * params.limit;

    const [totalRow] = await db
      .select({ total: count() })
      .from(schema.komoditasReferensi)
      .where(whereClause);

    const rows = await db
      .select()
      .from(schema.komoditasReferensi)
      .where(whereClause)
      .orderBy(asc(schema.komoditasReferensi.kategori), asc(schema.komoditasReferensi.namaBaku))
      .limit(params.limit)
      .offset(offset);

    const hetMap = new Map<
      string,
      { harga: number; tanggal: string; sumber: string; no_regulasi: string | null }
    >();
    if (rows.length > 0) {
      const ids = rows.map((r) => r.id);
      const hetRows = await db
        .select()
        .from(schema.hargaReferensi)
        .where(
          and(
            inArray(schema.hargaReferensi.komoditasId, ids),
            eq(schema.hargaReferensi.jenis, "HARGA_ACUAN_HET"),
            eq(schema.hargaReferensi.wilayahKode, "00"),
          ),
        )
        .orderBy(desc(schema.hargaReferensi.tanggal), desc(schema.hargaReferensi.waktuAmbil));

      for (const h of hetRows) {
        if (!hetMap.has(h.komoditasId)) {
          hetMap.set(h.komoditasId, {
            harga: h.harga,
            tanggal: h.tanggal,
            sumber: h.sumber,
            no_regulasi: h.noRegulasi,
          });
        }
      }
    }

    return ok(
      rows.map((r) => toKomoditasDto(r, hetMap.get(r.id) ?? null)),
      requestId,
      buildPaginationMeta(params.page, params.limit, Number(totalRow?.total ?? 0)),
    );
  })
  .get("/:id", async ({ request, params }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, USER_ROLES, meta, "KOMODITAS_REFERENSI", params.id);

    const id = parseZod(uuidSchema, params.id);
    const db = getInternalRwDb();
    const [row] = await db
      .select()
      .from(schema.komoditasReferensi)
      .where(eq(schema.komoditasReferensi.id, id))
      .limit(1);

    if (!row) {
      throw new AppError(404, "NOT_FOUND", "Komoditas referensi tidak ditemukan.");
    }

    const [latestHet] = await db
      .select()
      .from(schema.hargaReferensi)
      .where(
        and(
          eq(schema.hargaReferensi.komoditasId, row.id),
          eq(schema.hargaReferensi.jenis, "HARGA_ACUAN_HET"),
          eq(schema.hargaReferensi.wilayahKode, "00"),
        ),
      )
      .orderBy(desc(schema.hargaReferensi.tanggal), desc(schema.hargaReferensi.waktuAmbil))
      .limit(1);

    return ok(
      toKomoditasDto(
        row,
        latestHet
          ? {
              harga: latestHet.harga,
              tanggal: latestHet.tanggal,
              sumber: latestHet.sumber,
              no_regulasi: latestHet.noRegulasi,
            }
          : null,
      ),
      requestId,
    );
  })
  .post("/", async ({ request, body, set }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["ADMINISTRATOR"], meta, "KOMODITAS_REFERENSI");

    const input = parseZod(createKomoditasSchema, body);
    const db = getInternalRwDb();
    const id = generateUuidV7();

    try {
      const created = await db.transaction(async (tx) => {
        const [inserted] = await tx
          .insert(schema.komoditasReferensi)
          .values({
            id,
            kode: input.kode,
            namaBaku: input.nama_baku,
            kategori: input.kategori,
            satuanBaku: input.satuan_baku,
            kodePihps: input.kode_pihps ?? null,
            kodeHargaAcuan: input.kode_harga_acuan ?? null,
            isKomoditasTeregulasiDefault: input.is_komoditas_teregulasi_default,
            aktif: true,
          })
          .returning();

        if (!inserted) {
          throw new AppError(500, "INTERNAL_ERROR", "Gagal menyimpan komoditas referensi.");
        }

        await writeAuditTrail(tx, {
          penggunaId: user.id,
          peran: user.role,
          aksi: "CREATE",
          objekTipe: "KOMODITAS_REFERENSI",
          objekId: inserted.id,
          nilaiSesudah: toKomoditasDto(inserted),
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });

        return inserted;
      });

      set.status = 201;
      return ok(toKomoditasDto(created), requestId);
    } catch (err) {
      if (isPgUniqueViolation(err).isDuplicate) {
        throw new AppError(
          409,
          "DUPLICATE_RESOURCE",
          `Kode komoditas '${input.kode}' sudah terdaftar.`,
          { details: [{ field: "kode", issue: "Sudah digunakan" }] },
        );
      }
      throw err;
    }
  })
  .patch("/:id", async ({ request, params, body }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["ADMINISTRATOR"], meta, "KOMODITAS_REFERENSI", params.id);

    const id = parseZod(uuidSchema, params.id);
    const input = parseZod(patchKomoditasSchema, body);
    const db = getInternalRwDb();

    const [existing] = await db
      .select()
      .from(schema.komoditasReferensi)
      .where(eq(schema.komoditasReferensi.id, id))
      .limit(1);

    if (!existing) {
      throw new AppError(404, "NOT_FOUND", "Komoditas referensi tidak ditemukan.");
    }

    if (Object.keys(input).length === 0) {
      return ok(toKomoditasDto(existing), requestId);
    }

    const isSoftDelete = existing.aktif && input.aktif === false;
    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(schema.komoditasReferensi)
        .set({
          namaBaku: input.nama_baku ?? existing.namaBaku,
          kategori: input.kategori ?? existing.kategori,
          satuanBaku: input.satuan_baku ?? existing.satuanBaku,
          kodePihps: input.kode_pihps !== undefined ? input.kode_pihps : existing.kodePihps,
          kodeHargaAcuan:
            input.kode_harga_acuan !== undefined ? input.kode_harga_acuan : existing.kodeHargaAcuan,
          isKomoditasTeregulasiDefault:
            input.is_komoditas_teregulasi_default ?? existing.isKomoditasTeregulasiDefault,
          aktif: input.aktif ?? existing.aktif,
          updatedAt: new Date(),
        })
        .where(eq(schema.komoditasReferensi.id, existing.id))
        .returning();

      if (!row) {
        throw new AppError(500, "INTERNAL_ERROR", "Gagal memperbarui komoditas referensi.");
      }

      await writeAuditTrail(tx, {
        penggunaId: user.id,
        peran: user.role,
        aksi: isSoftDelete ? "SOFT_DELETE" : "UPDATE",
        objekTipe: "KOMODITAS_REFERENSI",
        objekId: row.id,
        nilaiSebelum: toKomoditasDto(existing),
        nilaiSesudah: toKomoditasDto(row),
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      return row;
    });

    return ok(toKomoditasDto(updated), requestId);
  });

export const hargaReferensiRoutes = new Elysia({
  prefix: "/harga-referensi",
  detail: { tags: ["Harga Referensi"] },
})
  .get("/", async ({ request, query }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, USER_ROLES, meta, "HARGA_REFERENSI");

    const params = parseZod(listHargaRefQuerySchema, query);
    const conditions = [];
    if (params.komoditas_id) {
      conditions.push(eq(schema.hargaReferensi.komoditasId, params.komoditas_id));
    }
    if (params.jenis) {
      conditions.push(eq(schema.hargaReferensi.jenis, params.jenis));
    }
    if (params.wilayah_kode) {
      conditions.push(eq(schema.hargaReferensi.wilayahKode, params.wilayah_kode));
    }
    if (params.from) {
      conditions.push(gte(schema.hargaReferensi.tanggal, params.from));
    }
    if (params.to) {
      conditions.push(lte(schema.hargaReferensi.tanggal, params.to));
    }

    const db = getInternalRwDb();
    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const offset = (params.page - 1) * params.limit;

    const [totalRow] = await db
      .select({ total: count() })
      .from(schema.hargaReferensi)
      .where(whereClause);

    const rows = await db
      .select({
        ref: schema.hargaReferensi,
        komoditasKode: schema.komoditasReferensi.kode,
        komoditasNama: schema.komoditasReferensi.namaBaku,
        satuanBaku: schema.komoditasReferensi.satuanBaku,
        wilayahNama: schema.wilayah.nama,
        verifierNama: schema.pengguna.nama,
      })
      .from(schema.hargaReferensi)
      .innerJoin(
        schema.komoditasReferensi,
        eq(schema.hargaReferensi.komoditasId, schema.komoditasReferensi.id),
      )
      .innerJoin(schema.wilayah, eq(schema.hargaReferensi.wilayahKode, schema.wilayah.kode))
      .leftJoin(schema.pengguna, eq(schema.hargaReferensi.diverifikasiOleh, schema.pengguna.id))
      .where(whereClause)
      .orderBy(desc(schema.hargaReferensi.tanggal), desc(schema.hargaReferensi.waktuAmbil))
      .limit(params.limit)
      .offset(offset);

    const now = new Date();
    const todayWib = todayIsoWib(now);

    return ok(
      rows.map((r) => ({
        id: r.ref.id,
        komoditas_id: r.ref.komoditasId,
        komoditas_kode: r.komoditasKode,
        komoditas_nama: r.komoditasNama,
        satuan_baku: r.satuanBaku,
        jenis: r.ref.jenis,
        wilayah_kode: r.ref.wilayahKode,
        wilayah_nama: r.wilayahNama,
        tanggal: r.ref.tanggal,
        berlaku_selesai: r.ref.berlakuSelesai,
        harga: r.ref.harga,
        sumber: r.ref.sumber,
        no_regulasi: r.ref.noRegulasi,
        sumber_url: r.ref.sumberUrl,
        diverifikasi_oleh: r.ref.diverifikasiOleh,
        diverifikasi_oleh_nama: r.verifierNama ?? null,
        waktu_ambil: r.ref.waktuAmbil.toISOString(),
        // BR-06: hitung keusangan dari `tanggal` observasi harga (bukan waktu_ambil)
        is_stale:
          r.ref.jenis === "PASAR_PIHPS" ? isTanggalHargaUsang(r.ref.tanggal, todayWib, 3) : false,
        is_expired: Boolean(r.ref.berlakuSelesai && r.ref.berlakuSelesai < todayWib),
      })),
      requestId,
      buildPaginationMeta(params.page, params.limit, Number(totalRow?.total ?? 0)),
    );
  })
  .post("/", async ({ request, body, set }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["ADMINISTRATOR", "PEMERINTAH"], meta, "HARGA_REFERENSI");

    // Hanya ADMINISTRATOR & PEMERINTAH tingkat NASIONAL yang boleh input manual harga referensi (FR-HRG-02)
    if (user.role === "PEMERINTAH" && user.scopeLevel !== "NASIONAL") {
      await writeStandaloneAudit({
        penggunaId: user.id,
        peran: user.role,
        aksi: "ACCESS_DENIED",
        objekTipe: "HARGA_REFERENSI",
        nilaiSesudah: {
          reason: "FORBIDDEN_SCOPE",
          required_scope: "NASIONAL",
          actual_scope: user.scopeLevel,
          actual_region: user.scopeRegionCode,
        },
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      throw new AppError(
        403,
        "FORBIDDEN_SCOPE",
        "Hanya Administrator atau Pemerintah tingkat Nasional yang berwenang menginput harga referensi (HET/PIHPS).",
      );
    }

    const input = parseZod(createHargaRefSchema, body);
    const db = getInternalRwDb();

    const [[komoditas], [wilayahRow]] = await Promise.all([
      db
        .select()
        .from(schema.komoditasReferensi)
        .where(eq(schema.komoditasReferensi.id, input.komoditas_id))
        .limit(1),
      db.select().from(schema.wilayah).where(eq(schema.wilayah.kode, input.wilayah_kode)).limit(1),
    ]);

    if (!komoditas) {
      throw new AppError(422, "VALIDATION_ERROR", "Komoditas referensi tidak ditemukan.", {
        details: [{ field: "komoditas_id", issue: "Komoditas tidak valid" }],
      });
    }
    if (!wilayahRow) {
      throw new AppError(422, "VALIDATION_ERROR", "Kode wilayah tidak ditemukan.", {
        details: [{ field: "wilayah_kode", issue: "Wilayah tidak valid" }],
      });
    }

    const now = new Date();
    const id = generateUuidV7(now.getTime());

    try {
      const created = await db.transaction(async (tx) => {
        const [inserted] = await tx
          .insert(schema.hargaReferensi)
          .values({
            id,
            komoditasId: input.komoditas_id,
            jenis: input.jenis,
            wilayahKode: input.wilayah_kode,
            tanggal: input.tanggal,
            berlakuSelesai: input.berlaku_selesai ?? null,
            harga: input.harga,
            sumber: input.sumber,
            noRegulasi: input.no_regulasi ?? null,
            sumberUrl: input.sumber_url ?? null,
            diverifikasiOleh: user.id,
            waktuAmbil: now,
          })
          .returning();

        if (!inserted) {
          throw new AppError(500, "INTERNAL_ERROR", "Gagal menyimpan harga referensi.");
        }

        await writeAuditTrail(tx, {
          penggunaId: user.id,
          peran: user.role,
          aksi: "CREATE",
          objekTipe: "HARGA_REFERENSI",
          objekId: inserted.id,
          nilaiSesudah: {
            id: inserted.id,
            komoditas_id: inserted.komoditasId,
            komoditas_kode: komoditas.kode,
            jenis: inserted.jenis,
            wilayah_kode: inserted.wilayahKode,
            tanggal: inserted.tanggal,
            berlaku_selesai: inserted.berlakuSelesai,
            harga: inserted.harga,
            sumber: inserted.sumber,
            no_regulasi: inserted.noRegulasi,
          },
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });

        // Perbarui snapshot perbandingan harga untuk barang aktif yang memetakan komoditas ini
        const linkedBarang = await tx
          .select({
            barang: schema.barang,
            kopdes: {
              id: schema.kopdes.id,
              provinsiKode: schema.kopdes.provinsiKode,
              kabKotaKode: schema.kopdes.kabKotaKode,
              zonaWaktu: schema.kopdes.zonaWaktu,
            },
          })
          .from(schema.barang)
          .innerJoin(schema.kopdes, eq(schema.barang.kopdesId, schema.kopdes.id))
          .where(
            and(
              eq(schema.barang.komoditasReferensiId, komoditas.id),
              eq(schema.barang.aktif, true),
            ),
          );

        for (const row of linkedBarang) {
          await recomputeBarangPriceComparison(tx, row.barang, row.kopdes, now);
        }

        return inserted;
      });

      const todayWib = todayIsoWib(now);
      set.status = 201;
      return ok(
        {
          id: created.id,
          komoditas_id: created.komoditasId,
          komoditas_kode: komoditas.kode,
          komoditas_nama: komoditas.namaBaku,
          satuan_baku: komoditas.satuanBaku,
          jenis: created.jenis,
          wilayah_kode: created.wilayahKode,
          wilayah_nama: wilayahRow.nama,
          tanggal: created.tanggal,
          berlaku_selesai: created.berlakuSelesai,
          harga: created.harga,
          sumber: created.sumber,
          no_regulasi: created.noRegulasi,
          sumber_url: created.sumberUrl,
          diverifikasi_oleh: created.diverifikasiOleh,
          waktu_ambil: created.waktuAmbil.toISOString(),
          is_stale:
            created.jenis === "PASAR_PIHPS"
              ? isTanggalHargaUsang(created.tanggal, todayWib, 3)
              : false,
          is_expired: Boolean(created.berlakuSelesai && created.berlakuSelesai < todayWib),
        },
        requestId,
      );
    } catch (err) {
      if (isPgUniqueViolation(err).isDuplicate) {
        throw new AppError(
          409,
          "DUPLICATE_RESOURCE",
          "Entri harga referensi untuk komoditas, jenis, wilayah, tanggal, dan sumber yang sama sudah ada.",
          { details: [{ field: "tanggal", issue: "Duplikat entri harga referensi" }] },
        );
      }
      throw err;
    }
  })
  .post("/import-csv", async ({ request, set }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["ADMINISTRATOR", "PEMERINTAH"], meta, "HARGA_REFERENSI");

    if (user.role === "PEMERINTAH" && user.scopeLevel !== "NASIONAL") {
      await writeStandaloneAudit({
        penggunaId: user.id,
        peran: user.role,
        aksi: "ACCESS_DENIED",
        objekTipe: "HARGA_REFERENSI_IMPORT",
        nilaiSesudah: {
          reason: "FORBIDDEN_SCOPE",
          required_scope: "NASIONAL",
          actual_scope: user.scopeLevel,
          actual_region: user.scopeRegionCode,
        },
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      throw new AppError(
        403,
        "FORBIDDEN_SCOPE",
        "Hanya Administrator atau Pemerintah tingkat Nasional yang berwenang mengimpor CSV harga referensi.",
      );
    }

    const formData = await request.formData().catch(() => {
      throw new AppError(400, "BAD_REQUEST", "Permintaan harus berupa multipart/form-data.");
    });

    const fileEntry = formData.get("file");
    if (!fileEntry || typeof fileEntry === "string") {
      throw new AppError(422, "VALIDATION_ERROR", "Berkas CSV wajib diunggah pada field 'file'.", {
        details: [{ field: "file", issue: "Berkas wajib diisi" }],
      });
    }

    if (fileEntry.size > env.maxUploadBytes) {
      throw new AppError(
        413,
        "FILE_TOO_LARGE",
        `Ukuran berkas CSV melebihi batas maksimal ${Math.round(env.maxUploadBytes / (1024 * 1024))} MB.`,
      );
    }
    if (fileEntry.size === 0) {
      throw new AppError(422, "VALIDATION_ERROR", "Berkas CSV kosong.", {
        details: [{ field: "file", issue: "Berkas tidak boleh kosong" }],
      });
    }

    const metaFields = parseZod(
      z.object({
        jenis: z.enum(JENIS_HARGA_REF_VALUES).default("HARGA_ACUAN_HET"),
        sumber: z.string().trim().min(2, "Sumber data minimal 2 karakter").max(120),
      }),
      {
        jenis: String(formData.get("jenis") ?? "HARGA_ACUAN_HET"),
        sumber: String(formData.get("sumber") ?? ""),
      },
    );

    const bytes = new Uint8Array(await fileEntry.arrayBuffer());
    // Tolak file biner tersamar sebagai .csv (null byte / magic bytes PE, ELF, PDF, PNG, JPEG, ZIP)
    const sampleLen = Math.min(bytes.length, 512);
    let hasBinaryByte = false;
    for (let i = 0; i < sampleLen; i++) {
      if (bytes[i] === 0x00) {
        hasBinaryByte = true;
        break;
      }
    }
    const isMagicBinary =
      (bytes[0] === 0x4d && bytes[1] === 0x5a) || // MZ (EXE)
      (bytes[0] === 0x7f && bytes[1] === 0x45 && bytes[2] === 0x4c && bytes[3] === 0x46) || // ELF
      (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) || // PDF
      (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) || // PNG
      (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) || // JPEG
      (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04); // ZIP
    if (hasBinaryByte || isMagicBinary) {
      throw new AppError(
        415,
        "UNSUPPORTED_FILE_TYPE",
        "Berkas yang diunggah bukan teks CSV yang valid.",
      );
    }

    const parsed = await ingestCsvHargaReferensi({
      fileBytes: bytes,
      fileName: fileEntry.name || "harga-referensi.csv",
      jenis: metaFields.jenis,
      sumber: metaFields.sumber,
    });

    const db = getInternalRwDb();
    const now = new Date();
    const upserted = await upsertNormalizedPriceRecords(db, parsed.records, {
      diverifikasiOleh: user.id,
      matchMode: "csv_exact_or_pihps",
      now,
    });

    const recomputed =
      upserted.touchedKomoditasIds.length > 0
        ? await recomputeAllActiveComparisons(db, {
            komoditasIds: upserted.touchedKomoditasIds,
            now,
          })
        : { recomputedCount: 0 };

    const combinedErrors = [...parsed.errors, ...upserted.errors].slice(0, 100);

    await db.transaction(async (tx) => {
      await writeAuditTrail(tx, {
        penggunaId: user.id,
        peran: user.role,
        aksi: "CREATE",
        objekTipe: "HARGA_REFERENSI_IMPORT",
        objekId: generateUuidV7(now.getTime()),
        nilaiSesudah: {
          file_name: fileEntry.name,
          jenis: metaFields.jenis,
          sumber: metaFields.sumber,
          parser: parsed.parser,
          imported: upserted.savedCount,
          failed_count: parsed.failed_count + upserted.unmappedCount,
          recomputed_comparisons: recomputed.recomputedCount,
        },
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
    });

    set.status = 200;
    return ok(
      {
        parser: parsed.parser,
        jenis: metaFields.jenis,
        sumber: metaFields.sumber,
        normalized_count: parsed.normalized_count,
        imported: upserted.savedCount,
        skipped: parsed.failed_count + upserted.unmappedCount,
        failed_count: parsed.failed_count + upserted.unmappedCount,
        recomputed_comparisons: recomputed.recomputedCount,
        errors: combinedErrors,
      },
      requestId,
    );
  });
