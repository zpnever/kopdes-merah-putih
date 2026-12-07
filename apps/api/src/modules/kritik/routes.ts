import { getInternalRwDb, schema } from "@kopdes/db/internal";
import { KATEGORI_KRITIK_VALUES, STATUS_KRITIK_VALUES } from "@kopdes/shared/enums";
import { paginationQuerySchema, uuidSchema } from "@kopdes/shared/schemas";
import { and, count, desc, eq, ilike, or, sql } from "drizzle-orm";
import { Elysia } from "elysia";
import { z } from "zod";
import { AppError } from "../../lib/errors.ts";
import { buildPaginationMeta, extractRequestMeta, ok, parseZod } from "../../lib/http.ts";
import {
  assertKopdesScope,
  assertRole,
  buildKopdesScopeCondition,
  requireAuth,
} from "../../middleware/auth.ts";
import { writeAuditTrail } from "../audit/service.ts";

const listKritikQuerySchema = paginationQuerySchema.extend({
  kopdes_id: uuidSchema.optional(),
  kategori: z.enum(KATEGORI_KRITIK_VALUES).optional(),
  status: z.enum(STATUS_KRITIK_VALUES).optional(),
  q: z.string().trim().max(120).optional(),
});

const tanggapiKritikSchema = z
  .object({
    status: z.enum(["DITINJAU", "SELESAI"]),
    tanggapan: z
      .string()
      .trim()
      .min(5, "Tanggapan minimal 5 karakter.")
      .max(2000, "Tanggapan maksimal 2.000 karakter."),
  })
  .refine((d) => d.status !== "SELESAI" || d.tanggapan.length >= 10, {
    message: "Tanggapan penutupan (SELESAI) minimal 10 karakter agar informatif bagi warga.",
    path: ["tanggapan"],
  });

/**
 * UC-28: Manajemen & Tanggapan Kritik dan Saran (FR-KRS-03, FR-KRS-04).
 * - PENGURUS: membaca & membalas masukan Kopdes sendiri.
 * - PEMERINTAH: membaca (read-only) masukan lintas Kopdes sesuai wilayah kewenangan.
 * - `ip_hash` tidak pernah dikembalikan ke API.
 */
export const kritikSaranRoutes = new Elysia({
  prefix: "/kritik-saran",
  detail: { tags: ["Kritik & Saran"] },
})
  .get("/", async ({ request, query }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["PENGURUS", "PEMERINTAH"], meta, "KRITIK_SARAN");

    const params = parseZod(listKritikQuerySchema, query);
    const db = getInternalRwDb();

    // Cek scope eksplisit jika filter kopdes_id diberikan (BR-14: log ACCESS_DENIED bila lintas scope)
    if (params.kopdes_id) {
      const [targetKopdes] = await db
        .select({
          id: schema.kopdes.id,
          provinsiKode: schema.kopdes.provinsiKode,
          kabKotaKode: schema.kopdes.kabKotaKode,
        })
        .from(schema.kopdes)
        .where(eq(schema.kopdes.id, params.kopdes_id))
        .limit(1);

      if (targetKopdes) {
        await assertKopdesScope(user, targetKopdes, meta, "KRITIK_SARAN", targetKopdes.id);
      } else if (user.role === "PENGURUS" && user.kopdesId !== params.kopdes_id) {
        await assertKopdesScope(
          user,
          { id: params.kopdes_id, provinsiKode: "", kabKotaKode: "" },
          meta,
          "KRITIK_SARAN",
          params.kopdes_id,
        );
      }
    }

    const scopeCond = buildKopdesScopeCondition(user);
    const conditions = [scopeCond];
    if (params.kopdes_id) {
      conditions.push(eq(schema.kritikSaran.kopdesId, params.kopdes_id));
    }
    if (params.kategori) {
      conditions.push(eq(schema.kritikSaran.kategori, params.kategori));
    }
    if (params.status) {
      conditions.push(eq(schema.kritikSaran.status, params.status));
    }
    if (params.q) {
      const like = `%${params.q}%`;
      const cond = or(
        ilike(schema.kritikSaran.trackingCode, like),
        ilike(schema.kritikSaran.pesan, like),
        ilike(schema.kritikSaran.tanggapan, like),
        ilike(schema.kopdes.nama, like),
      );
      if (cond) conditions.push(cond);
    }

    const whereClause = and(...conditions);
    const summaryWhere = params.kopdes_id
      ? and(scopeCond, eq(schema.kritikSaran.kopdesId, params.kopdes_id))
      : scopeCond;
    const offset = (params.page - 1) * params.limit;

    const [[totalRow], rows, [summaryRow]] = await Promise.all([
      db
        .select({ total: count() })
        .from(schema.kritikSaran)
        .innerJoin(schema.kopdes, eq(schema.kritikSaran.kopdesId, schema.kopdes.id))
        .where(whereClause),
      db
        .select({
          ks: schema.kritikSaran,
          kopdesNama: schema.kopdes.nama,
          kopdesSlug: schema.kopdes.slug,
          kopdesKode: schema.kopdes.kode,
          kabKotaNama: schema.kopdes.kabKotaNama,
          provinsiNama: schema.kopdes.provinsiNama,
          penanggapNama: schema.pengguna.nama,
        })
        .from(schema.kritikSaran)
        .innerJoin(schema.kopdes, eq(schema.kritikSaran.kopdesId, schema.kopdes.id))
        .leftJoin(schema.pengguna, eq(schema.kritikSaran.ditanggapiOleh, schema.pengguna.id))
        .where(whereClause)
        .orderBy(
          sql`CASE ${schema.kritikSaran.status} WHEN 'BARU' THEN 0 WHEN 'DITINJAU' THEN 1 ELSE 2 END`,
          desc(schema.kritikSaran.createdAt),
        )
        .limit(params.limit)
        .offset(offset),
      db
        .select({
          total: count(),
          baru: sql<number>`count(*) FILTER (WHERE ${schema.kritikSaran.status} = 'BARU')::int`,
          ditinjau: sql<number>`count(*) FILTER (WHERE ${schema.kritikSaran.status} = 'DITINJAU')::int`,
          selesai: sql<number>`count(*) FILTER (WHERE ${schema.kritikSaran.status} = 'SELESAI')::int`,
          avgHours: sql<
            string | null
          >`ROUND(AVG(EXTRACT(EPOCH FROM (${schema.kritikSaran.waktuTanggapan} - ${schema.kritikSaran.createdAt})) / 3600.0) FILTER (WHERE ${schema.kritikSaran.waktuTanggapan} IS NOT NULL)::numeric, 1)::text`,
        })
        .from(schema.kritikSaran)
        .innerJoin(schema.kopdes, eq(schema.kritikSaran.kopdesId, schema.kopdes.id))
        .where(summaryWhere),
    ]);

    const isPengurus = user.role === "PENGURUS";
    const items = rows.map((r) => ({
      id: r.ks.id,
      tracking_code: r.ks.trackingCode,
      kopdes_id: r.ks.kopdesId,
      kopdes_kode: r.kopdesKode,
      kopdes_slug: r.kopdesSlug,
      kopdes_nama: r.kopdesNama,
      kab_kota_nama: r.kabKotaNama,
      provinsi_nama: r.provinsiNama,
      kategori: r.ks.kategori,
      pesan: r.ks.pesan,
      // Minimasi data UU PDP: kontak/nama pelapor hanya dapat dilihat PENGURUS Kopdes tujuan
      nama_pelapor: isPengurus ? (r.ks.namaPelapor ?? null) : null,
      kontak_pelapor: isPengurus ? (r.ks.kontakPelapor ?? null) : null,
      anonim: !r.ks.namaPelapor && !r.ks.kontakPelapor,
      status: r.ks.status,
      tanggapan: r.ks.tanggapan ?? null,
      ditanggapi_oleh: r.ks.ditanggapiOleh ?? null,
      ditanggapi_oleh_nama: r.penanggapNama ?? null,
      waktu_tanggapan: r.ks.waktuTanggapan ? r.ks.waktuTanggapan.toISOString() : null,
      created_at: r.ks.createdAt.toISOString(),
    }));

    const base = ok(
      items,
      requestId,
      buildPaginationMeta(params.page, params.limit, Number(totalRow?.total ?? 0)),
    );
    return {
      ...base,
      meta: {
        ...base.meta,
        ringkasan: {
          total: Number(summaryRow?.total ?? 0),
          baru: Number(summaryRow?.baru ?? 0),
          ditinjau: Number(summaryRow?.ditinjau ?? 0),
          selesai: Number(summaryRow?.selesai ?? 0),
          rata_rata_respons_jam:
            summaryRow?.avgHours !== null && summaryRow?.avgHours !== undefined
              ? Number(summaryRow.avgHours)
              : null,
        },
      },
    };
  })
  .patch("/:id/tanggapi", async ({ request, params, body }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    // UC-28: Hanya PENGURUS yang dapat menanggapi kritik/saran (PEMERINTAH read-only!)
    await assertRole(user, ["PENGURUS"], meta, "KRITIK_SARAN", params.id);

    const id = parseZod(uuidSchema, params.id);
    const input = parseZod(tanggapiKritikSchema, body);
    const db = getInternalRwDb();

    const [existing] = await db
      .select({
        ks: schema.kritikSaran,
        kopdes: {
          id: schema.kopdes.id,
          nama: schema.kopdes.nama,
          slug: schema.kopdes.slug,
          kode: schema.kopdes.kode,
          provinsiKode: schema.kopdes.provinsiKode,
          kabKotaKode: schema.kopdes.kabKotaKode,
          kabKotaNama: schema.kopdes.kabKotaNama,
          provinsiNama: schema.kopdes.provinsiNama,
        },
      })
      .from(schema.kritikSaran)
      .innerJoin(schema.kopdes, eq(schema.kritikSaran.kopdesId, schema.kopdes.id))
      .where(eq(schema.kritikSaran.id, id))
      .limit(1);

    if (!existing) {
      throw new AppError(404, "NOT_FOUND", "Tiket kritik & saran tidak ditemukan.");
    }

    await assertKopdesScope(user, existing.kopdes, meta, "KRITIK_SARAN", existing.ks.id);

    if (existing.ks.status === "SELESAI" && input.status === "DITINJAU") {
      throw new AppError(
        409,
        "INVALID_STATE_TRANSITION",
        "Tiket yang sudah berstatus SELESAI tidak dapat dikembalikan ke DITINJAU.",
      );
    }

    const now = new Date();
    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(schema.kritikSaran)
        .set({
          status: input.status,
          tanggapan: input.tanggapan,
          ditanggapiOleh: user.id,
          waktuTanggapan: now,
        })
        .where(eq(schema.kritikSaran.id, existing.ks.id))
        .returning();

      if (!row) {
        throw new AppError(500, "INTERNAL_ERROR", "Gagal menyimpan tanggapan kritik & saran.");
      }

      // Audit trail fail-closed tanpa menyertakan PII pelapor
      await writeAuditTrail(tx, {
        penggunaId: user.id,
        peran: user.role,
        kopdesId: existing.kopdes.id,
        aksi: "UPDATE",
        objekTipe: "KRITIK_SARAN",
        objekId: row.id,
        nilaiSebelum: {
          tracking_code: existing.ks.trackingCode,
          status: existing.ks.status,
          tanggapan: existing.ks.tanggapan,
        },
        nilaiSesudah: {
          tracking_code: row.trackingCode,
          status: row.status,
          tanggapan: row.tanggapan,
          waktu_tanggapan: now.toISOString(),
        },
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      return row;
    });

    return ok(
      {
        id: updated.id,
        tracking_code: updated.trackingCode,
        kopdes_id: updated.kopdesId,
        kopdes_kode: existing.kopdes.kode,
        kopdes_slug: existing.kopdes.slug,
        kopdes_nama: existing.kopdes.nama,
        kab_kota_nama: existing.kopdes.kabKotaNama,
        provinsi_nama: existing.kopdes.provinsiNama,
        kategori: updated.kategori,
        pesan: updated.pesan,
        nama_pelapor: updated.namaPelapor ?? null,
        kontak_pelapor: updated.kontakPelapor ?? null,
        anonim: !updated.namaPelapor && !updated.kontakPelapor,
        status: updated.status,
        tanggapan: updated.tanggapan ?? null,
        ditanggapi_oleh: updated.ditanggapiOleh ?? null,
        waktu_tanggapan: updated.waktuTanggapan ? updated.waktuTanggapan.toISOString() : null,
        created_at: updated.createdAt.toISOString(),
      },
      requestId,
    );
  });
