import { getInternalRwDb, schema } from "@kopdes/db/internal";
import {
  KATEGORI_PENGELUARAN_VALUES,
  STATUS_BUKTI_VALUES,
  SUMBER_BAYAR_VALUES,
  SUMBER_PEMASUKAN_VALUES,
} from "@kopdes/shared/enums";
import { formatRupiah, generateUuidV7 } from "@kopdes/shared/format";
import { paginationQuerySchema, periodeSchema, uuidSchema } from "@kopdes/shared/schemas";
import { and, count, desc, eq, gte, ilike, inArray, lte, or } from "drizzle-orm";
import { Elysia } from "elysia";
import { z } from "zod";
import { AppError } from "../../lib/errors.ts";
import { buildPaginationMeta, extractRequestMeta, ok, parseZod } from "../../lib/http.ts";
import { assertKopdesScope, assertRole, requireAuth } from "../../middleware/auth.ts";
import { enqueueComplianceRecalc } from "../../queues/index.ts";
import { evaluatePengeluaranAnomalies } from "../anomali/detector.ts";
import { writeAuditTrail, writeStandaloneAudit } from "../audit/service.ts";
import { resolveScopedKopdesReadCondition } from "../barang/helpers.ts";
import { calculateAndPersistCompliance, currentPeriodeWib } from "../kepatuhan/service.ts";
import { notifyPengurusForKopdes } from "../notifikasi/service.ts";
import { computeAndPersistRekap } from "./rekap.ts";

const isoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal harus YYYY-MM-DD");

const listPemasukanQuerySchema = paginationQuerySchema.extend({
  kopdes_id: uuidSchema.optional(),
  sumber: z.enum(SUMBER_PEMASUKAN_VALUES).optional(),
  from: isoDateSchema.optional(),
  to: isoDateSchema.optional(),
  q: z.string().trim().max(120).optional(),
});

const createPemasukanSchema = z.object({
  sumber: z.enum(SUMBER_PEMASUKAN_VALUES).refine((v) => v !== "PENJUALAN_POS", {
    message: "Sumber PENJUALAN_POS hanya dicatat otomatis dari transaksi POS.",
  }),
  nominal: z.coerce.number().int().positive("Nominal pemasukan wajib lebih dari Rp0."),
  tanggal: isoDateSchema,
  keterangan: z.string().trim().min(3, "Keterangan wajib minimal 3 karakter.").max(500),
});

const koreksiSchema = z.object({
  nominal_koreksi: z.coerce
    .number()
    .int()
    .refine((v) => v !== 0, { message: "Nominal koreksi tidak boleh 0." }),
  alasan: z.string().trim().min(5, "Alasan koreksi wajib diisi minimal 5 karakter.").max(500),
});

const listPengeluaranQuerySchema = paginationQuerySchema.extend({
  kopdes_id: uuidSchema.optional(),
  kategori: z.enum(KATEGORI_PENGELUARAN_VALUES).optional(),
  status_bukti: z.enum(STATUS_BUKTI_VALUES).optional(),
  from: isoDateSchema.optional(),
  to: isoDateSchema.optional(),
  q: z.string().trim().max(120).optional(),
});

const createPengeluaranSchema = z.object({
  kategori: z.enum(KATEGORI_PENGELUARAN_VALUES),
  nominal: z.coerce.number().int().positive("Nominal pengeluaran wajib lebih dari Rp0."),
  tanggal: isoDateSchema,
  penerima: z.string().trim().max(160).nullable().optional(),
  keterangan: z.string().trim().min(3, "Keterangan wajib minimal 3 karakter.").max(500),
  sumber_bayar: z.enum(SUMBER_BAYAR_VALUES).default("TRANSFER_PUSAT"),
});

const rabQuerySchema = z.object({
  kopdes_id: uuidSchema.optional(),
  periode: periodeSchema.optional(),
});

const upsertRabSchema = z.object({
  periode: periodeSchema,
  items: z
    .array(
      z.object({
        kategori: z.enum(KATEGORI_PENGELUARAN_VALUES),
        nominal: z.coerce.number().int().min(0, "Nominal RAB tidak boleh negatif."),
        catatan: z.string().trim().max(500).nullable().optional(),
      }),
    )
    .min(1, "Minimal 1 kategori RAB wajib diisi."),
});

const unlockRabSchema = z.object({
  alasan: z
    .string()
    .trim()
    .min(10, "Alasan pembukaan kunci RAB wajib diisi minimal 10 karakter.")
    .max(500),
});

async function resolveTargetKopdesForRead(
  user: Awaited<ReturnType<typeof requireAuth>>,
  requestedKopdesId: string | undefined,
  meta: ReturnType<typeof extractRequestMeta>,
  objekTipe: string,
) {
  const db = getInternalRwDb();
  const targetId = user.role === "PENGURUS" ? user.kopdesId : (requestedKopdesId ?? null);
  if (!targetId) {
    throw new AppError(422, "VALIDATION_ERROR", "Parameter kopdes_id wajib diisi.");
  }

  const [kopdesRow] = await db
    .select()
    .from(schema.kopdes)
    .where(eq(schema.kopdes.id, targetId))
    .limit(1);

  if (!kopdesRow) {
    throw new AppError(404, "NOT_FOUND", "Kopdes tidak ditemukan.");
  }
  await assertKopdesScope(user, kopdesRow, meta, objekTipe, kopdesRow.id);
  return kopdesRow;
}

export const keuanganRoutes = new Elysia({
  prefix: "/keuangan",
  detail: { tags: ["Keuangan & RAB"] },
})
  // ===========================================================================
  // PEMASUKAN (FR-KEU-01, FR-KEU-07, UC-12)
  // ===========================================================================
  .get("/pemasukan", async ({ request, query }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["PENGURUS", "PEMERINTAH"], meta, "PEMASUKAN");

    const q = parseZod(listPemasukanQuerySchema, query);
    const scopeCond = await resolveScopedKopdesReadCondition(user, q.kopdes_id, meta, "PEMASUKAN");
    const db = getInternalRwDb();

    const conditions = [scopeCond];
    if (q.sumber) conditions.push(eq(schema.pemasukan.sumber, q.sumber));
    if (q.from) conditions.push(gte(schema.pemasukan.tanggal, q.from));
    if (q.to) conditions.push(lte(schema.pemasukan.tanggal, q.to));
    if (q.q) {
      const like = `%${q.q}%`;
      conditions.push(ilike(schema.pemasukan.keterangan, like));
    }

    const whereClause = and(...conditions);
    const offset = (q.page - 1) * q.limit;

    const [totalRow] = await db
      .select({ total: count() })
      .from(schema.pemasukan)
      .innerJoin(schema.kopdes, eq(schema.pemasukan.kopdesId, schema.kopdes.id))
      .where(whereClause);

    const rows = await db
      .select({
        pemasukan: schema.pemasukan,
        kopdesKode: schema.kopdes.kode,
        kopdesNama: schema.kopdes.nama,
        dibuatOlehNama: schema.pengguna.nama,
      })
      .from(schema.pemasukan)
      .innerJoin(schema.kopdes, eq(schema.pemasukan.kopdesId, schema.kopdes.id))
      .innerJoin(schema.pengguna, eq(schema.pemasukan.dibuatOleh, schema.pengguna.id))
      .where(whereClause)
      .orderBy(desc(schema.pemasukan.tanggal), desc(schema.pemasukan.createdAt))
      .limit(q.limit)
      .offset(offset);

    // Cari entri yang sudah memiliki koreksi agar UI menampilkan tanda "Dikoreksi" (FR-KEU-07)
    const ids = rows.map((r) => r.pemasukan.id);
    const correctedSet = new Set<string>();
    if (ids.length > 0) {
      const corrRows = await db
        .select({ refId: schema.pemasukan.referensiKoreksiId })
        .from(schema.pemasukan)
        .where(inArray(schema.pemasukan.referensiKoreksiId, ids));
      for (const c of corrRows) {
        if (c.refId) correctedSet.add(c.refId);
      }
    }

    await writeStandaloneAudit({
      penggunaId: user.id,
      peran: user.role,
      kopdesId: q.kopdes_id ?? user.kopdesId,
      aksi: "READ_FINANCIAL",
      objekTipe: "PEMASUKAN",
      nilaiSesudah: {
        filter: {
          kopdes_id: q.kopdes_id ?? null,
          sumber: q.sumber ?? null,
          from: q.from ?? null,
          to: q.to ?? null,
        },
        returned: rows.length,
      },
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return ok(
      rows.map((r) => ({
        id: r.pemasukan.id,
        kopdes_id: r.pemasukan.kopdesId,
        kopdes_kode: r.kopdesKode,
        kopdes_nama: r.kopdesNama,
        sumber: r.pemasukan.sumber,
        nominal: r.pemasukan.nominal,
        tanggal: r.pemasukan.tanggal,
        keterangan: r.pemasukan.keterangan,
        transaksi_penjualan_id: r.pemasukan.transaksiPenjualanId,
        entri_koreksi: r.pemasukan.entriKoreksi,
        referensi_koreksi_id: r.pemasukan.referensiKoreksiId,
        alasan_koreksi: r.pemasukan.alasanKoreksi,
        memiliki_koreksi: correctedSet.has(r.pemasukan.id),
        dibuat_oleh: r.pemasukan.dibuatOleh,
        dibuat_oleh_nama: r.dibuatOlehNama,
        created_at: r.pemasukan.createdAt.toISOString(),
      })),
      requestId,
      buildPaginationMeta(q.page, q.limit, Number(totalRow?.total ?? 0)),
    );
  })
  .post("/pemasukan", async ({ request, body, set }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["PENGURUS"], meta, "PEMASUKAN");

    if (!user.kopdesId) {
      throw new AppError(403, "FORBIDDEN_SCOPE", "Akun Pengurus tidak terikat pada Kopdes.");
    }

    const input = parseZod(createPemasukanSchema, body);
    const db = getInternalRwDb();
    const now = new Date();
    const id = generateUuidV7(now.getTime());

    const inserted = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(schema.pemasukan)
        .values({
          id,
          kopdesId: user.kopdesId as string,
          sumber: input.sumber,
          nominal: input.nominal,
          tanggal: input.tanggal,
          keterangan: input.keterangan,
          entriKoreksi: false,
          dibuatOleh: user.id,
          createdAt: now,
        })
        .returning();

      if (!row) {
        throw new AppError(500, "INTERNAL_ERROR", "Gagal menyimpan data pemasukan.");
      }

      await writeAuditTrail(tx, {
        penggunaId: user.id,
        peran: user.role,
        kopdesId: user.kopdesId,
        aksi: "CREATE",
        objekTipe: "PEMASUKAN",
        objekId: row.id,
        nilaiSesudah: {
          sumber: row.sumber,
          nominal: row.nominal,
          tanggal: row.tanggal,
          keterangan: row.keterangan,
        },
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      await computeAndPersistRekap(tx, {
        kopdesId: user.kopdesId as string,
        periode: input.tanggal.slice(0, 7),
        now,
      });

      return row;
    });

    set.status = 201;
    return ok(
      {
        id: inserted.id,
        kopdes_id: inserted.kopdesId,
        sumber: inserted.sumber,
        nominal: inserted.nominal,
        tanggal: inserted.tanggal,
        keterangan: inserted.keterangan,
        entri_koreksi: inserted.entriKoreksi,
        referensi_koreksi_id: inserted.referensiKoreksiId,
        alasan_koreksi: inserted.alasanKoreksi,
        created_at: inserted.createdAt.toISOString(),
      },
      requestId,
    );
  })
  .post("/pemasukan/:id/koreksi", async ({ request, params, body, set }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["PENGURUS"], meta, "PEMASUKAN", params.id);

    const targetId = parseZod(uuidSchema, params.id);
    const input = parseZod(koreksiSchema, body);
    const db = getInternalRwDb();

    const [found] = await db
      .select({
        pemasukan: schema.pemasukan,
        kopdes: {
          id: schema.kopdes.id,
          provinsiKode: schema.kopdes.provinsiKode,
          kabKotaKode: schema.kopdes.kabKotaKode,
        },
      })
      .from(schema.pemasukan)
      .innerJoin(schema.kopdes, eq(schema.pemasukan.kopdesId, schema.kopdes.id))
      .where(eq(schema.pemasukan.id, targetId))
      .limit(1);

    if (!found) {
      throw new AppError(404, "NOT_FOUND", "Data pemasukan yang akan dikoreksi tidak ditemukan.");
    }
    await assertKopdesScope(user, found.kopdes, meta, "PEMASUKAN", found.pemasukan.id);

    const now = new Date();
    const koreksiId = generateUuidV7(now.getTime());

    const inserted = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(schema.pemasukan)
        .values({
          id: koreksiId,
          kopdesId: found.kopdes.id,
          sumber: found.pemasukan.sumber,
          nominal: input.nominal_koreksi,
          tanggal: found.pemasukan.tanggal,
          keterangan: `Koreksi pemasukan: ${input.alasan}`,
          transaksiPenjualanId: found.pemasukan.transaksiPenjualanId,
          entriKoreksi: true,
          referensiKoreksiId: found.pemasukan.id,
          alasanKoreksi: input.alasan,
          dibuatOleh: user.id,
          createdAt: now,
        })
        .returning();

      if (!row) {
        throw new AppError(500, "INTERNAL_ERROR", "Gagal membuat entri koreksi pemasukan.");
      }

      await writeAuditTrail(tx, {
        penggunaId: user.id,
        peran: user.role,
        kopdesId: found.kopdes.id,
        aksi: "CORRECT",
        objekTipe: "PEMASUKAN",
        objekId: row.id,
        nilaiSebelum: {
          referensi_id: found.pemasukan.id,
          nominal_asal: found.pemasukan.nominal,
          keterangan_asal: found.pemasukan.keterangan,
        },
        nilaiSesudah: {
          koreksi_id: row.id,
          nominal_koreksi: row.nominal,
          alasan: input.alasan,
        },
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      await computeAndPersistRekap(tx, {
        kopdesId: found.kopdes.id,
        periode: found.pemasukan.tanggal.slice(0, 7),
        now,
      });

      return row;
    });

    set.status = 201;
    return ok(
      {
        id: inserted.id,
        kopdes_id: inserted.kopdesId,
        sumber: inserted.sumber,
        nominal: inserted.nominal,
        tanggal: inserted.tanggal,
        keterangan: inserted.keterangan,
        entri_koreksi: inserted.entriKoreksi,
        referensi_koreksi_id: inserted.referensiKoreksiId,
        alasan_koreksi: inserted.alasanKoreksi,
        created_at: inserted.createdAt.toISOString(),
      },
      requestId,
    );
  })

  // ===========================================================================
  // PENGELUARAN (FR-KEU-02, 03, 07, UC-13, BR-11, BR-12, BR-13, BR-20)
  // ===========================================================================
  .get("/pengeluaran", async ({ request, query }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["PENGURUS", "PEMERINTAH"], meta, "PENGELUARAN");

    const q = parseZod(listPengeluaranQuerySchema, query);
    const scopeCond = await resolveScopedKopdesReadCondition(
      user,
      q.kopdes_id,
      meta,
      "PENGELUARAN",
    );
    const db = getInternalRwDb();

    const conditions = [scopeCond];
    if (q.kategori) conditions.push(eq(schema.pengeluaran.kategori, q.kategori));
    if (q.status_bukti) conditions.push(eq(schema.pengeluaran.statusBukti, q.status_bukti));
    if (q.from) conditions.push(gte(schema.pengeluaran.tanggal, q.from));
    if (q.to) conditions.push(lte(schema.pengeluaran.tanggal, q.to));
    if (q.q) {
      const like = `%${q.q}%`;
      const cond = or(
        ilike(schema.pengeluaran.keterangan, like),
        ilike(schema.pengeluaran.penerima, like),
      );
      if (cond) conditions.push(cond);
    }

    const whereClause = and(...conditions);
    const offset = (q.page - 1) * q.limit;

    const [totalRow] = await db
      .select({ total: count() })
      .from(schema.pengeluaran)
      .innerJoin(schema.kopdes, eq(schema.pengeluaran.kopdesId, schema.kopdes.id))
      .where(whereClause);

    const rows = await db
      .select({
        pengeluaran: schema.pengeluaran,
        kopdesKode: schema.kopdes.kode,
        kopdesNama: schema.kopdes.nama,
        dibuatOlehNama: schema.pengguna.nama,
      })
      .from(schema.pengeluaran)
      .innerJoin(schema.kopdes, eq(schema.pengeluaran.kopdesId, schema.kopdes.id))
      .innerJoin(schema.pengguna, eq(schema.pengeluaran.dibuatOleh, schema.pengguna.id))
      .where(whereClause)
      .orderBy(desc(schema.pengeluaran.tanggal), desc(schema.pengeluaran.createdAt))
      .limit(q.limit)
      .offset(offset);

    const ids = rows.map((r) => r.pengeluaran.id);
    const correctedSet = new Set<string>();
    const buktiMap = new Map<
      string,
      Array<{
        id: string;
        jenis: string;
        original_filename: string;
        mime_type: string;
        status_verifikasi: string;
        catatan_verifikasi: string | null;
      }>
    >();

    if (ids.length > 0) {
      const [corrRows, buktiRows] = await Promise.all([
        db
          .select({ refId: schema.pengeluaran.referensiKoreksiId })
          .from(schema.pengeluaran)
          .where(inArray(schema.pengeluaran.referensiKoreksiId, ids)),
        db
          .select({
            id: schema.buktiTransaksi.id,
            pengeluaranId: schema.buktiTransaksi.pengeluaranId,
            jenis: schema.buktiTransaksi.jenis,
            originalFilename: schema.buktiTransaksi.originalFilename,
            mimeType: schema.buktiTransaksi.mimeType,
            statusVerifikasi: schema.buktiTransaksi.statusVerifikasi,
            catatanVerifikasi: schema.buktiTransaksi.catatanVerifikasi,
          })
          .from(schema.buktiTransaksi)
          .where(inArray(schema.buktiTransaksi.pengeluaranId, ids))
          .orderBy(desc(schema.buktiTransaksi.createdAt)),
      ]);

      for (const c of corrRows) {
        if (c.refId) correctedSet.add(c.refId);
      }
      for (const b of buktiRows) {
        if (!b.pengeluaranId) continue;
        const list = buktiMap.get(b.pengeluaranId) ?? [];
        list.push({
          id: b.id,
          jenis: b.jenis,
          original_filename: b.originalFilename,
          mime_type: b.mimeType,
          status_verifikasi: b.statusVerifikasi,
          catatan_verifikasi: b.catatanVerifikasi,
        });
        buktiMap.set(b.pengeluaranId, list);
      }
    }

    await writeStandaloneAudit({
      penggunaId: user.id,
      peran: user.role,
      kopdesId: q.kopdes_id ?? user.kopdesId,
      aksi: "READ_FINANCIAL",
      objekTipe: "PENGELUARAN",
      nilaiSesudah: {
        filter: {
          kopdes_id: q.kopdes_id ?? null,
          kategori: q.kategori ?? null,
          status_bukti: q.status_bukti ?? null,
        },
        returned: rows.length,
      },
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return ok(
      rows.map((r) => {
        const buktiList = buktiMap.get(r.pengeluaran.id) ?? [];
        return {
          id: r.pengeluaran.id,
          kopdes_id: r.pengeluaran.kopdesId,
          kopdes_kode: r.kopdesKode,
          kopdes_nama: r.kopdesNama,
          kategori: r.pengeluaran.kategori,
          nominal: r.pengeluaran.nominal,
          tanggal: r.pengeluaran.tanggal,
          penerima: r.pengeluaran.penerima,
          keterangan: r.pengeluaran.keterangan,
          sumber_bayar: r.pengeluaran.sumberBayar,
          status_bukti: r.pengeluaran.statusBukti,
          pembelian_id: r.pengeluaran.pembelianId,
          entri_koreksi: r.pengeluaran.entriKoreksi,
          referensi_koreksi_id: r.pengeluaran.referensiKoreksiId,
          alasan_koreksi: r.pengeluaran.alasanKoreksi,
          memiliki_koreksi: correctedSet.has(r.pengeluaran.id),
          bukti: buktiList,
          status_verifikasi_terbaru: buktiList[0]?.status_verifikasi ?? null,
          dibuat_oleh: r.pengeluaran.dibuatOleh,
          dibuat_oleh_nama: r.dibuatOlehNama,
          created_at: r.pengeluaran.createdAt.toISOString(),
        };
      }),
      requestId,
      buildPaginationMeta(q.page, q.limit, Number(totalRow?.total ?? 0)),
    );
  })
  .post("/pengeluaran", async ({ request, body, set }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["PENGURUS"], meta, "PENGELUARAN");

    if (!user.kopdesId) {
      throw new AppError(403, "FORBIDDEN_SCOPE", "Akun Pengurus tidak terikat pada Kopdes.");
    }

    const input = parseZod(createPengeluaranSchema, body);
    const db = getInternalRwDb();

    const [kopdesRow] = await db
      .select()
      .from(schema.kopdes)
      .where(eq(schema.kopdes.id, user.kopdesId))
      .limit(1);

    if (!kopdesRow) {
      throw new AppError(404, "NOT_FOUND", "Kopdes tidak ditemukan.");
    }

    const now = new Date();
    const id = generateUuidV7(now.getTime());
    const periode = input.tanggal.slice(0, 7);

    const { row: inserted, anomaliIds } = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(schema.pengeluaran)
        .values({
          id,
          kopdesId: kopdesRow.id,
          kategori: input.kategori,
          nominal: input.nominal,
          tanggal: input.tanggal,
          penerima: input.penerima?.trim() || null,
          keterangan: input.keterangan,
          sumberBayar: input.sumber_bayar,
          statusBukti: "TANPA_BUKTI",
          entriKoreksi: false,
          dibuatOleh: user.id,
          createdAt: now,
        })
        .returning();

      if (!row) {
        throw new AppError(500, "INTERNAL_ERROR", "Gagal menyimpan data pengeluaran.");
      }

      await writeAuditTrail(tx, {
        penggunaId: user.id,
        peran: user.role,
        kopdesId: kopdesRow.id,
        aksi: "CREATE",
        objekTipe: "PENGELUARAN",
        objekId: row.id,
        nilaiSesudah: {
          kategori: row.kategori,
          nominal: row.nominal,
          tanggal: row.tanggal,
          penerima: row.penerima,
          keterangan: row.keterangan,
          sumber_bayar: row.sumberBayar,
          status_bukti: row.statusBukti,
        },
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      const createdAnomaliIds = await evaluatePengeluaranAnomalies(tx, {
        kopdes: kopdesRow,
        pengeluaranRow: row,
        now,
      });

      await computeAndPersistRekap(tx, { kopdesId: kopdesRow.id, periode, now });
      await calculateAndPersistCompliance(tx, { kopdesId: kopdesRow.id, periode, now });

      return { row, anomaliIds: createdAnomaliIds };
    });

    await enqueueComplianceRecalc(kopdesRow.id, periode);

    set.status = 201;
    return ok(
      {
        id: inserted.id,
        kopdes_id: inserted.kopdesId,
        kategori: inserted.kategori,
        nominal: inserted.nominal,
        tanggal: inserted.tanggal,
        penerima: inserted.penerima,
        keterangan: inserted.keterangan,
        sumber_bayar: inserted.sumberBayar,
        status_bukti: inserted.statusBukti,
        entri_koreksi: inserted.entriKoreksi,
        anomali_terdeteksi_ids: anomaliIds,
        created_at: inserted.createdAt.toISOString(),
      },
      requestId,
    );
  })
  .post("/pengeluaran/:id/koreksi", async ({ request, params, body, set }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["PENGURUS"], meta, "PENGELUARAN", params.id);

    const targetId = parseZod(uuidSchema, params.id);
    const input = parseZod(koreksiSchema, body);
    const db = getInternalRwDb();

    const [found] = await db
      .select({
        pengeluaran: schema.pengeluaran,
        kopdes: schema.kopdes,
      })
      .from(schema.pengeluaran)
      .innerJoin(schema.kopdes, eq(schema.pengeluaran.kopdesId, schema.kopdes.id))
      .where(eq(schema.pengeluaran.id, targetId))
      .limit(1);

    if (!found) {
      throw new AppError(404, "NOT_FOUND", "Data pengeluaran yang akan dikoreksi tidak ditemukan.");
    }
    await assertKopdesScope(user, found.kopdes, meta, "PENGELUARAN", found.pengeluaran.id);

    const now = new Date();
    const koreksiId = generateUuidV7(now.getTime());
    const periode = found.pengeluaran.tanggal.slice(0, 7);

    const inserted = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(schema.pengeluaran)
        .values({
          id: koreksiId,
          kopdesId: found.kopdes.id,
          kategori: found.pengeluaran.kategori,
          nominal: input.nominal_koreksi,
          tanggal: found.pengeluaran.tanggal,
          penerima: found.pengeluaran.penerima,
          keterangan: `Koreksi pengeluaran: ${input.alasan}`,
          sumberBayar: found.pengeluaran.sumberBayar,
          statusBukti: found.pengeluaran.statusBukti,
          pembelianId: found.pengeluaran.pembelianId,
          entriKoreksi: true,
          referensiKoreksiId: found.pengeluaran.id,
          alasanKoreksi: input.alasan,
          dibuatOleh: user.id,
          createdAt: now,
        })
        .returning();

      if (!row) {
        throw new AppError(500, "INTERNAL_ERROR", "Gagal membuat entri koreksi pengeluaran.");
      }

      await writeAuditTrail(tx, {
        penggunaId: user.id,
        peran: user.role,
        kopdesId: found.kopdes.id,
        aksi: "CORRECT",
        objekTipe: "PENGELUARAN",
        objekId: row.id,
        nilaiSebelum: {
          referensi_id: found.pengeluaran.id,
          kategori: found.pengeluaran.kategori,
          nominal_asal: found.pengeluaran.nominal,
        },
        nilaiSesudah: {
          koreksi_id: row.id,
          nominal_koreksi: row.nominal,
          alasan: input.alasan,
        },
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      await evaluatePengeluaranAnomalies(tx, {
        kopdes: found.kopdes,
        pengeluaranRow: row,
        now,
      });

      await computeAndPersistRekap(tx, { kopdesId: found.kopdes.id, periode, now });
      await calculateAndPersistCompliance(tx, { kopdesId: found.kopdes.id, periode, now });

      return row;
    });

    await enqueueComplianceRecalc(found.kopdes.id, periode);

    set.status = 201;
    return ok(
      {
        id: inserted.id,
        kopdes_id: inserted.kopdesId,
        kategori: inserted.kategori,
        nominal: inserted.nominal,
        tanggal: inserted.tanggal,
        entri_koreksi: inserted.entriKoreksi,
        referensi_koreksi_id: inserted.referensiKoreksiId,
        alasan_koreksi: inserted.alasanKoreksi,
        created_at: inserted.createdAt.toISOString(),
      },
      requestId,
    );
  })

  // ===========================================================================
  // RAB / ANGGARAN (FR-KEU-05, TBD-01, UC-13, UC-21)
  // ===========================================================================
  .get("/rab", async ({ request, query }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["PENGURUS", "PEMERINTAH"], meta, "ANGGARAN");

    const q = parseZod(rabQuerySchema, query);
    const periode = q.periode ?? currentPeriodeWib();
    const kopdesRow = await resolveTargetKopdesForRead(user, q.kopdes_id, meta, "ANGGARAN");
    const db = getInternalRwDb();

    const [rabRows, rekap] = await Promise.all([
      db
        .select({
          rab: schema.anggaran,
          dikunciOlehNama: schema.pengguna.nama,
        })
        .from(schema.anggaran)
        .leftJoin(schema.pengguna, eq(schema.anggaran.dikunciOleh, schema.pengguna.id))
        .where(
          and(eq(schema.anggaran.kopdesId, kopdesRow.id), eq(schema.anggaran.periode, periode)),
        ),
      computeAndPersistRekap(db, { kopdesId: kopdesRow.id, periode }),
    ]);

    const rabByKat = new Map(rabRows.map((r) => [r.rab.kategori, r]));
    const lockedRow = rabRows.find((r) => r.rab.terkunci);

    await writeStandaloneAudit({
      penggunaId: user.id,
      peran: user.role,
      kopdesId: kopdesRow.id,
      aksi: "READ_FINANCIAL",
      objekTipe: "ANGGARAN",
      nilaiSesudah: { periode, total_anggaran: rekap.total_anggaran },
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return ok(
      {
        kopdes_id: kopdesRow.id,
        kopdes_kode: kopdesRow.kode,
        kopdes_nama: kopdesRow.nama,
        periode,
        terkunci: Boolean(lockedRow),
        dikunci_oleh: lockedRow?.rab.dikunciOleh ?? null,
        dikunci_oleh_nama: lockedRow?.dikunciOlehNama ?? null,
        dikunci_pada: lockedRow?.rab.dikunciPada?.toISOString() ?? null,
        total_anggaran: rekap.total_anggaran,
        total_pengeluaran: rekap.total_pengeluaran,
        realisasi_persen: rekap.realisasi_persen,
        penanda_rab: rekap.penanda_rab,
        items: rekap.rincian_kategori.map((rk) => {
          const found = rabByKat.get(rk.kategori);
          return {
            id: found?.rab.id ?? null,
            kategori: rk.kategori,
            nominal: rk.anggaran,
            catatan: found?.rab.catatan ?? null,
            pengeluaran_neto: rk.pengeluaran_neto,
            sisa_anggaran: rk.sisa_anggaran,
            realisasi_persen: rk.realisasi_persen,
            status_rab: rk.status_rab,
            penanda: rk.penanda,
            terkunci: rk.terkunci,
            updated_at: found?.rab.updatedAt.toISOString() ?? null,
          };
        }),
      },
      requestId,
    );
  })
  .put("/rab", async ({ request, body }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["PENGURUS"], meta, "ANGGARAN");

    if (!user.kopdesId) {
      throw new AppError(403, "FORBIDDEN_SCOPE", "Akun Pengurus tidak terikat pada Kopdes.");
    }

    const input = parseZod(upsertRabSchema, body);
    const db = getInternalRwDb();
    const now = new Date();

    const existingRows = await db
      .select()
      .from(schema.anggaran)
      .where(
        and(
          eq(schema.anggaran.kopdesId, user.kopdesId),
          eq(schema.anggaran.periode, input.periode),
        ),
      );

    // Tolak 409 RAB_LOCKED bila sudah dikunci Pemerintah (FR-KEU-05, TBD-01)
    if (existingRows.some((r) => r.terkunci)) {
      throw new AppError(
        409,
        "RAB_LOCKED",
        `RAB periode ${input.periode} telah dikunci oleh Pemerintah dan tidak dapat diubah oleh Pengurus.`,
      );
    }

    // Dedup input items by kategori (terakhir menang)
    const dedupMap = new Map(input.items.map((item) => [item.kategori, item]));
    const items = [...dedupMap.values()];

    const rekap = await db.transaction(async (tx) => {
      for (const item of items) {
        const existing = existingRows.find((r) => r.kategori === item.kategori);
        if (existing) {
          await tx
            .update(schema.anggaran)
            .set({
              nominal: item.nominal,
              catatan: item.catatan?.trim() || null,
              updatedAt: now,
            })
            .where(eq(schema.anggaran.id, existing.id));
        } else {
          await tx.insert(schema.anggaran).values({
            id: generateUuidV7(now.getTime()),
            kopdesId: user.kopdesId as string,
            periode: input.periode,
            kategori: item.kategori,
            nominal: item.nominal,
            catatan: item.catatan?.trim() || null,
            dibuatOleh: user.id,
            terkunci: false,
            createdAt: now,
            updatedAt: now,
          });
        }
      }

      await writeAuditTrail(tx, {
        penggunaId: user.id,
        peran: user.role,
        kopdesId: user.kopdesId,
        aksi: existingRows.length > 0 ? "UPDATE" : "CREATE",
        objekTipe: "ANGGARAN",
        objekId: `${user.kopdesId}:${input.periode}`,
        nilaiSebelum: existingRows.map((r) => ({
          kategori: r.kategori,
          nominal: r.nominal,
          catatan: r.catatan,
        })),
        nilaiSesudah: items.map((i) => ({
          kategori: i.kategori,
          nominal: i.nominal,
          catatan: i.catatan ?? null,
        })),
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      const computedRekap = await computeAndPersistRekap(tx, {
        kopdesId: user.kopdesId as string,
        periode: input.periode,
        now,
      });
      await calculateAndPersistCompliance(tx, {
        kopdesId: user.kopdesId as string,
        periode: input.periode,
        now,
      });
      return computedRekap;
    });

    await enqueueComplianceRecalc(user.kopdesId, input.periode);

    return ok(
      {
        kopdes_id: user.kopdesId,
        periode: input.periode,
        terkunci: false,
        total_anggaran: rekap.total_anggaran,
        realisasi_persen: rekap.realisasi_persen,
        rincian_kategori: rekap.rincian_kategori,
      },
      requestId,
    );
  })
  .post("/rab/:kopdesId/:periode/lock", async ({ request, params }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["PEMERINTAH"], meta, "ANGGARAN");

    const kopdesId = parseZod(uuidSchema, params.kopdesId);
    const periode = parseZod(periodeSchema, params.periode);
    const db = getInternalRwDb();

    const [kopdesRow] = await db
      .select()
      .from(schema.kopdes)
      .where(eq(schema.kopdes.id, kopdesId))
      .limit(1);

    if (!kopdesRow) {
      throw new AppError(404, "NOT_FOUND", "Kopdes tidak ditemukan.");
    }
    await assertKopdesScope(user, kopdesRow, meta, "ANGGARAN", kopdesRow.id);

    const existingRows = await db
      .select()
      .from(schema.anggaran)
      .where(and(eq(schema.anggaran.kopdesId, kopdesId), eq(schema.anggaran.periode, periode)));

    if (existingRows.length === 0) {
      throw new AppError(
        422,
        "VALIDATION_ERROR",
        `Draf RAB periode ${periode} belum diisi oleh Pengurus sehingga belum dapat dikunci.`,
      );
    }

    const now = new Date();
    await db.transaction(async (tx) => {
      await tx
        .update(schema.anggaran)
        .set({
          terkunci: true,
          dikunciOleh: user.id,
          dikunciPada: now,
          updatedAt: now,
        })
        .where(and(eq(schema.anggaran.kopdesId, kopdesId), eq(schema.anggaran.periode, periode)));

      await writeAuditTrail(tx, {
        penggunaId: user.id,
        peran: user.role,
        kopdesId,
        aksi: "LOCK",
        objekTipe: "ANGGARAN",
        objekId: `${kopdesId}:${periode}`,
        nilaiSebelum: { terkunci: false, periode },
        nilaiSesudah: {
          terkunci: true,
          periode,
          total_anggaran: existingRows.reduce((s, r) => s + r.nominal, 0),
        },
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      await notifyPengurusForKopdes(tx, {
        kopdesId,
        tipe: "RAB_DIKUNCI",
        judul: `RAB periode ${periode} telah disetujui & dikunci Pemerintah`,
        pesan: `RAB periode ${periode} senilai ${formatRupiah(existingRows.reduce((s, r) => s + r.nominal, 0))} telah dikunci oleh Pemerintah.`,
        now,
      });

      await computeAndPersistRekap(tx, { kopdesId, periode, now });
      await calculateAndPersistCompliance(tx, { kopdesId, periode, now });
    });

    await enqueueComplianceRecalc(kopdesId, periode);

    return ok(
      {
        kopdes_id: kopdesId,
        periode,
        terkunci: true,
        dikunci_oleh: user.id,
        dikunci_pada: now.toISOString(),
      },
      requestId,
    );
  })
  .post("/rab/:kopdesId/:periode/unlock", async ({ request, params, body }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["PEMERINTAH"], meta, "ANGGARAN");

    const kopdesId = parseZod(uuidSchema, params.kopdesId);
    const periode = parseZod(periodeSchema, params.periode);
    const input = parseZod(unlockRabSchema, body);
    const db = getInternalRwDb();

    const [kopdesRow] = await db
      .select()
      .from(schema.kopdes)
      .where(eq(schema.kopdes.id, kopdesId))
      .limit(1);

    if (!kopdesRow) {
      throw new AppError(404, "NOT_FOUND", "Kopdes tidak ditemukan.");
    }
    await assertKopdesScope(user, kopdesRow, meta, "ANGGARAN", kopdesRow.id);

    const existingRows = await db
      .select()
      .from(schema.anggaran)
      .where(and(eq(schema.anggaran.kopdesId, kopdesId), eq(schema.anggaran.periode, periode)));

    if (existingRows.length === 0) {
      throw new AppError(404, "NOT_FOUND", `RAB periode ${periode} tidak ditemukan.`);
    }

    const now = new Date();
    await db.transaction(async (tx) => {
      await tx
        .update(schema.anggaran)
        .set({
          terkunci: false,
          dikunciOleh: null,
          dikunciPada: null,
          updatedAt: now,
        })
        .where(and(eq(schema.anggaran.kopdesId, kopdesId), eq(schema.anggaran.periode, periode)));

      await writeAuditTrail(tx, {
        penggunaId: user.id,
        peran: user.role,
        kopdesId,
        aksi: "UNLOCK",
        objekTipe: "ANGGARAN",
        objekId: `${kopdesId}:${periode}`,
        nilaiSebelum: { terkunci: true, periode },
        nilaiSesudah: { terkunci: false, periode, alasan: input.alasan },
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      await notifyPengurusForKopdes(tx, {
        kopdesId,
        tipe: "RAB_DIBUKA",
        judul: `Kunci RAB periode ${periode} dibuka kembali oleh Pemerintah`,
        pesan: `Alasan pembukaan kunci: ${input.alasan}`,
        now,
      });

      await computeAndPersistRekap(tx, { kopdesId, periode, now });
      await calculateAndPersistCompliance(tx, { kopdesId, periode, now });
    });

    await enqueueComplianceRecalc(kopdesId, periode);

    return ok(
      {
        kopdes_id: kopdesId,
        periode,
        terkunci: false,
        alasan: input.alasan,
      },
      requestId,
    );
  })

  // ===========================================================================
  // REKAP KEUANGAN & REALISASI RAB (UC-27, FR-KEU-06, BR-13)
  // ===========================================================================
  .get("/rekap", async ({ request, query }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["PENGURUS", "PEMERINTAH"], meta, "REKAP_KEUANGAN");

    const q = parseZod(rabQuerySchema, query);
    const periode = q.periode ?? currentPeriodeWib();
    const kopdesRow = await resolveTargetKopdesForRead(user, q.kopdes_id, meta, "REKAP_KEUANGAN");
    const db = getInternalRwDb();

    const rekap = await computeAndPersistRekap(db, { kopdesId: kopdesRow.id, periode });

    await writeStandaloneAudit({
      penggunaId: user.id,
      peran: user.role,
      kopdesId: kopdesRow.id,
      aksi: "READ_FINANCIAL",
      objekTipe: "REKAP_KEUANGAN",
      objekId: `${kopdesRow.id}:${periode}`,
      nilaiSesudah: { periode, saldo_periode: rekap.saldo_periode },
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return ok(
      {
        ...rekap,
        kopdes_kode: kopdesRow.kode,
        kopdes_nama: kopdesRow.nama,
        provinsi_nama: kopdesRow.provinsiNama,
        kab_kota_nama: kopdesRow.kabKotaNama,
      },
      requestId,
    );
  });
