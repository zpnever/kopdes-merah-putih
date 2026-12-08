import { getInternalRwDb, schema } from "@kopdes/db/internal";
import { KATEGORI_KEPATUHAN_VALUES } from "@kopdes/shared/enums";
import { paginationQuerySchema, periodeSchema, uuidSchema } from "@kopdes/shared/schemas";
import { and, count, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { Elysia } from "elysia";
import { z } from "zod";
import { buildPaginationMeta, extractRequestMeta, ok, parseZod } from "../../lib/http.ts";
import { assertRole, buildKopdesScopeCondition, requireAuth } from "../../middleware/auth.ts";
import { runWithAnalyticsFallback } from "../../repositories/analytics/index.ts";
import { monthDateBounds } from "../anomali/detector.ts";
import { writeStandaloneAudit } from "../audit/service.ts";
import { resolveScopedKopdesReadCondition } from "../barang/helpers.ts";
import { calculateAndPersistCompliance, currentPeriodeWib } from "../kepatuhan/service.ts";
import { computeAndPersistRekap } from "../keuangan/rekap.ts";

const ringkasanQuerySchema = z.object({
  periode: periodeSchema.optional(),
  kopdes_id: uuidSchema.optional(),
});

const keuanganTrenQuerySchema = z.object({
  kopdes_id: uuidSchema.optional(),
  provinsi_kode: z.string().trim().max(16).optional(),
  kab_kota_kode: z.string().trim().max(16).optional(),
  months: z.coerce
    .number()
    .int()
    .refine((v) => v === 6 || v === 12, { message: "Parameter months harus 6 atau 12." })
    .default(6),
  periode: periodeSchema.optional(),
});

const nasionalQuerySchema = paginationQuerySchema.extend({
  provinsi_kode: z.string().trim().max(16).optional(),
  kab_kota_kode: z.string().trim().max(16).optional(),
  periode: periodeSchema.optional(),
  kategori_kepatuhan: z.enum(KATEGORI_KEPATUHAN_VALUES).optional(),
  sort: z
    .enum([
      "skor_desc",
      "skor_asc",
      "realisasi_desc",
      "realisasi_asc",
      "anomali_desc",
      "pemasukan_desc",
      "pengeluaran_desc",
      "nama_asc",
    ])
    .default("skor_desc"),
  q: z.string().trim().max(120).optional(),
});

export const dashboardRoutes = new Elysia({
  prefix: "/dashboard",
  detail: { tags: ["Dashboard"] },
})
  .get("/ringkasan", async ({ request, query }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["PENGURUS", "PEMERINTAH", "ADMINISTRATOR"], meta, "DASHBOARD");

    const q = parseZod(ringkasanQuerySchema, query);
    const periode = q.periode ?? currentPeriodeWib();
    const db = getInternalRwDb();

    if (user.role === "ADMINISTRATOR") {
      const [
        [kopdesRow],
        [userRow],
        [komoditasRow],
        [anomaliRow],
        [wilayahRow],
        [kritikRow],
        [latestJob],
      ] = await Promise.all([
        db.select({ total: count() }).from(schema.kopdes).where(eq(schema.kopdes.status, "AKTIF")),
        db
          .select({ total: count() })
          .from(schema.pengguna)
          .where(eq(schema.pengguna.status, "AKTIF")),
        db
          .select({ total: count() })
          .from(schema.komoditasReferensi)
          .where(eq(schema.komoditasReferensi.aktif, true)),
        db
          .select({ total: count() })
          .from(schema.anomali)
          .where(inArray(schema.anomali.status, ["BARU", "DITINJAU", "DALAM_PEMERIKSAAN"])),
        db.select({ total: count() }).from(schema.wilayah),
        db
          .select({ total: count() })
          .from(schema.kritikSaran)
          .where(inArray(schema.kritikSaran.status, ["BARU", "DITINJAU"])),
        db
          .select()
          .from(schema.jobExecutionLog)
          .where(eq(schema.jobExecutionLog.jobName, "price:fetch-pihps"))
          .orderBy(desc(schema.jobExecutionLog.startedAt))
          .limit(1),
      ]);

      return ok(
        {
          peran: "ADMINISTRATOR",
          periode,
          kopdes_aktif: Number(kopdesRow?.total ?? 0),
          pengguna_aktif: Number(userRow?.total ?? 0),
          komoditas_aktif: Number(komoditasRow?.total ?? 0),
          anomali_terbuka_sistem: Number(anomaliRow?.total ?? 0),
          wilayah_terdaftar: Number(wilayahRow?.total ?? 0),
          kritik_terbuka_sistem: Number(kritikRow?.total ?? 0),
          latest_price_job: latestJob
            ? {
                id: latestJob.id,
                adapter_name: latestJob.adapterName,
                status: latestJob.status,
                records_fetched: latestJob.recordsFetched,
                records_saved: latestJob.recordsSaved,
                records_failed: latestJob.recordsFailed,
                started_at: latestJob.startedAt.toISOString(),
                finished_at: latestJob.finishedAt ? latestJob.finishedAt.toISOString() : null,
                error_message: latestJob.errorMessage,
              }
            : null,
        },
        requestId,
      );
    }

    if (user.role === "PENGURUS" && user.kopdesId) {
      const [rekap, kepatuhan, [stokRow], [kritikRow], [buktiRow], alertRows] = await Promise.all([
        computeAndPersistRekap(db, { kopdesId: user.kopdesId, periode }),
        calculateAndPersistCompliance(db, { kopdesId: user.kopdesId, periode }),
        db
          .select({
            rendah: sql<number>`COUNT(*) FILTER (WHERE COALESCE(${schema.stok.saldo}, 0) > 0 AND COALESCE(${schema.stok.saldo}, 0) <= ${schema.barang.stokMinimum})`,
            habis: sql<number>`COUNT(*) FILTER (WHERE COALESCE(${schema.stok.saldo}, 0) <= 0)`,
          })
          .from(schema.barang)
          .leftJoin(schema.stok, eq(schema.barang.id, schema.stok.barangId))
          .where(and(eq(schema.barang.kopdesId, user.kopdesId), eq(schema.barang.aktif, true))),
        db
          .select({ total: count() })
          .from(schema.kritikSaran)
          .where(
            and(
              eq(schema.kritikSaran.kopdesId, user.kopdesId),
              eq(schema.kritikSaran.status, "BARU"),
            ),
          ),
        db
          .select({ total: count() })
          .from(schema.buktiTransaksi)
          .where(
            and(
              eq(schema.buktiTransaksi.kopdesId, user.kopdesId),
              eq(schema.buktiTransaksi.statusVerifikasi, "TIDAK_VALID"),
            ),
          ),
        db
          .select({
            id: schema.anomali.id,
            jenis: schema.anomali.jenis,
            keparahan: schema.anomali.keparahan,
            judul: schema.anomali.judul,
            status: schema.anomali.status,
            waktuDeteksi: schema.anomali.waktuDeteksi,
          })
          .from(schema.anomali)
          .where(
            and(
              eq(schema.anomali.kopdesId, user.kopdesId),
              inArray(schema.anomali.jenis, ["MARGIN_TIPIS", "BUKTI_TIDAK_VALID"]),
              inArray(schema.anomali.status, ["BARU", "DITINJAU", "DALAM_PEMERIKSAAN"]),
            ),
          )
          .limit(10),
      ]);

      await writeStandaloneAudit({
        penggunaId: user.id,
        peran: user.role,
        kopdesId: user.kopdesId,
        aksi: "READ_FINANCIAL",
        objekTipe: "DASHBOARD",
        nilaiSesudah: { periode },
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      return ok(
        {
          peran: "PENGURUS",
          periode,
          kopdes_id: user.kopdesId,
          total_pemasukan: rekap.total_pemasukan,
          total_pengeluaran: rekap.total_pengeluaran,
          saldo_periode: rekap.saldo_periode,
          saldo_kumulatif: rekap.saldo_kumulatif,
          total_anggaran: rekap.total_anggaran,
          realisasi_persen: rekap.realisasi_persen,
          rab_terkunci: rekap.rab_terkunci,
          stok_rendah_habis: Number(stokRow?.rendah ?? 0) + Number(stokRow?.habis ?? 0),
          kritik_baru: Number(kritikRow?.total ?? 0),
          bukti_tidak_valid: Number(buktiRow?.total ?? 0),
          skor_kepatuhan: kepatuhan.skor_total,
          kategori_kepatuhan: kepatuhan.kategori,
          alerts: alertRows.map((a) => ({
            id: a.id,
            jenis: a.jenis,
            keparahan: a.keparahan,
            judul: a.judul,
            status: a.status,
            waktu_deteksi: a.waktuDeteksi.toISOString(),
          })),
        },
        requestId,
      );
    }

    // PEMERINTAH: agregat wilayah / nasional
    const scopeCond = buildKopdesScopeCondition(user);
    const kopdesRows = await db
      .select({ id: schema.kopdes.id })
      .from(schema.kopdes)
      .where(and(scopeCond, eq(schema.kopdes.status, "AKTIF")));
    const kopdesIds = kopdesRows.map((k) => k.id);

    const { startDate, endDate } = monthDateBounds(periode);

    const [comparisonRes, anomSummaryRes, [buktiPendingRow], [pemRow], [pengRow]] =
      await Promise.all([
        runWithAnalyticsFallback("dashboard:ringkasan:compare", (repo) =>
          repo.getNationalKopdesComparison({
            kopdesIds,
            periode,
            page: 1,
            limit: Math.max(100, kopdesIds.length || 1),
          }),
        ),
        runWithAnalyticsFallback("dashboard:ringkasan:anomaly", (repo) =>
          repo.getAnomalySummary({ kopdesIds }),
        ),
        kopdesIds.length > 0
          ? db
              .select({ total: count() })
              .from(schema.buktiTransaksi)
              .where(
                and(
                  inArray(schema.buktiTransaksi.kopdesId, kopdesIds),
                  eq(schema.buktiTransaksi.statusVerifikasi, "BELUM_DIVERIFIKASI"),
                ),
              )
          : Promise.resolve([{ total: 0 }]),
        kopdesIds.length > 0
          ? db
              .select({ total: sql<number>`COALESCE(SUM(${schema.pemasukan.nominal}), 0)` })
              .from(schema.pemasukan)
              .where(
                and(
                  inArray(schema.pemasukan.kopdesId, kopdesIds),
                  gte(schema.pemasukan.tanggal, startDate),
                  lte(schema.pemasukan.tanggal, endDate),
                ),
              )
          : Promise.resolve([{ total: 0 }]),
        kopdesIds.length > 0
          ? db
              .select({ total: sql<number>`COALESCE(SUM(${schema.pengeluaran.nominal}), 0)` })
              .from(schema.pengeluaran)
              .where(
                and(
                  inArray(schema.pengeluaran.kopdesId, kopdesIds),
                  gte(schema.pengeluaran.tanggal, startDate),
                  lte(schema.pengeluaran.tanggal, endDate),
                ),
              )
          : Promise.resolve([{ total: 0 }]),
      ]);
    const comparison = comparisonRes.data;
    const anomSummary = anomSummaryRes.data;

    const realisasiItems = comparison.items.filter((i) => i.realisasi_persen !== null);
    const avgRealisasi =
      realisasiItems.length > 0
        ? Math.round(
            (realisasiItems.reduce((s, i) => s + (i.realisasi_persen ?? 0), 0) /
              realisasiItems.length) *
              100,
          ) / 100
        : null;
    const avgKepatuhan =
      comparison.items.length > 0
        ? Math.round(
            (comparison.items.reduce((s, i) => s + i.skor_kepatuhan, 0) / comparison.items.length) *
              100,
          ) / 100
        : 0;

    await writeStandaloneAudit({
      penggunaId: user.id,
      peran: user.role,
      kopdesId: null,
      aksi: "READ_FINANCIAL",
      objekTipe: "DASHBOARD",
      nilaiSesudah: { periode, total_kopdes: kopdesIds.length },
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return ok(
      {
        peran: "PEMERINTAH",
        scope_level: user.scopeLevel,
        scope_region_code: user.scopeRegionCode,
        periode,
        total_kopdes: kopdesIds.length,
        total_pemasukan: Number(pemRow?.total ?? 0),
        total_pengeluaran: Number(pengRow?.total ?? 0),
        saldo_periode: Number(pemRow?.total ?? 0) - Number(pengRow?.total ?? 0),
        rata_rata_realisasi_rab: avgRealisasi,
        rata_rata_skor_kepatuhan: avgKepatuhan,
        anomali_terbuka: anomSummary.terbuka,
        anomali_terbuka_tinggi: anomSummary.terbuka_tinggi,
        bukti_menunggu_verifikasi: Number(buktiPendingRow?.total ?? 0),
      },
      requestId,
    );
  })
  .get("/keuangan-tren", async ({ request, query }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["PENGURUS", "PEMERINTAH"], meta, "DASHBOARD");

    const q = parseZod(keuanganTrenQuerySchema, query);
    const endPeriode = q.periode ?? currentPeriodeWib();
    const scopeCond = await resolveScopedKopdesReadCondition(user, q.kopdes_id, meta, "DASHBOARD");
    const db = getInternalRwDb();

    const conditions = [scopeCond];
    if (q.provinsi_kode) conditions.push(eq(schema.kopdes.provinsiKode, q.provinsi_kode));
    if (q.kab_kota_kode) conditions.push(eq(schema.kopdes.kabKotaKode, q.kab_kota_kode));

    const kopdesRows = await db
      .select({ id: schema.kopdes.id })
      .from(schema.kopdes)
      .where(and(...conditions));

    const { data: series, sourceMeta } = await runWithAnalyticsFallback(
      "dashboard:keuangan-tren",
      (repo) =>
        repo.getFinanceMonthlyTrends({
          kopdesIds: kopdesRows.map((k) => k.id),
          months: q.months as 6 | 12,
          endPeriode,
        }),
    );

    await writeStandaloneAudit({
      penggunaId: user.id,
      peran: user.role,
      kopdesId: q.kopdes_id ?? user.kopdesId,
      aksi: "READ_FINANCIAL",
      objekTipe: "DASHBOARD_TREN",
      nilaiSesudah: {
        months: q.months,
        end_periode: endPeriode,
        kopdes_count: kopdesRows.length,
        source: sourceMeta.source,
      },
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return ok(
      { end_periode: endPeriode, months: q.months, series, analytics_meta: sourceMeta },
      requestId,
    );
  })
  .get("/nasional", async ({ request, query }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["PEMERINTAH"], meta, "DASHBOARD_NASIONAL");

    const q = parseZod(nasionalQuerySchema, query);
    const periode = q.periode ?? currentPeriodeWib();
    const scopeCond = buildKopdesScopeCondition(user);
    const db = getInternalRwDb();

    const conditions = [scopeCond, eq(schema.kopdes.status, "AKTIF")];
    if (q.provinsi_kode) conditions.push(eq(schema.kopdes.provinsiKode, q.provinsi_kode));
    if (q.kab_kota_kode) conditions.push(eq(schema.kopdes.kabKotaKode, q.kab_kota_kode));
    if (q.q) {
      const like = `%${q.q.toLowerCase()}%`;
      conditions.push(
        sql`(LOWER(${schema.kopdes.nama}) LIKE ${like} OR LOWER(${schema.kopdes.kode}) LIKE ${like})`,
      );
    }

    const kopdesRows = await db
      .select({ id: schema.kopdes.id })
      .from(schema.kopdes)
      .where(and(...conditions));

    const { data: result, sourceMeta } = await runWithAnalyticsFallback(
      "dashboard:nasional",
      (repo) =>
        repo.getNationalKopdesComparison({
          kopdesIds: kopdesRows.map((k) => k.id),
          periode,
          kategoriKepatuhan: q.kategori_kepatuhan,
          sort: q.sort,
          page: q.page,
          limit: q.limit,
        }),
    );

    await writeStandaloneAudit({
      penggunaId: user.id,
      peran: user.role,
      kopdesId: null,
      aksi: "READ_FINANCIAL",
      objekTipe: "DASHBOARD_NASIONAL",
      nilaiSesudah: { periode, total: result.total, source: sourceMeta.source },
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return ok(
      result.items,
      requestId,
      buildPaginationMeta(result.page, result.limit, result.total),
    );
  });
