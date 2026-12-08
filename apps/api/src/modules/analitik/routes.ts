import { getInternalRwDb, schema } from "@kopdes/db/internal";
import { uuidSchema } from "@kopdes/shared/schemas";
import { and, eq } from "drizzle-orm";
import { Elysia } from "elysia";
import ExcelJS from "exceljs";
import { z } from "zod";
import { AppError } from "../../lib/errors.ts";
import { type RequestMeta, extractRequestMeta, ok, parseZod } from "../../lib/http.ts";
import {
  type AuthUserContext,
  assertRole,
  buildKopdesScopeCondition,
  requireAuth,
} from "../../middleware/auth.ts";
import {
  type AnalyticsGranularity,
  defaultAnalyticsDateRangeWib,
  diffDaysInclusive,
  resolveAutoGranularity,
  runWithAnalyticsFallback,
} from "../../repositories/analytics/index.ts";
import { writeStandaloneAudit } from "../audit/service.ts";
import { resolveScopedKopdesReadCondition } from "../barang/helpers.ts";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_RANGE_DAYS = 731; // Maks 2 tahun inklusif

const baseAnalyticsQuerySchema = z.object({
  from: z.string().trim().regex(ISO_DATE_RE, "Format tanggal 'from' harus YYYY-MM-DD").optional(),
  to: z.string().trim().regex(ISO_DATE_RE, "Format tanggal 'to' harus YYYY-MM-DD").optional(),
  kopdes_id: uuidSchema.optional(),
  provinsi_kode: z.string().trim().max(16).optional(),
  kab_kota_kode: z.string().trim().max(16).optional(),
  auto_refresh: z
    .enum(["true", "false", "1", "0"])
    .optional()
    .transform((v) => v === "true" || v === "1"),
});

const salesQuerySchema = baseAnalyticsQuerySchema.extend({
  granularity: z.enum(["auto", "harian", "mingguan", "bulanan"]).default("auto"),
  ranking_limit: z.coerce.number().int().min(1).max(25).default(8),
});

const productQuerySchema = baseAnalyticsQuerySchema.extend({
  kategori: z.string().trim().max(64).optional(),
  teregulasi: z
    .enum(["true", "false", "all"])
    .optional()
    .transform((v) => (v === "true" ? true : v === "false" ? false : undefined)),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});

const purchaseQuerySchema = baseAnalyticsQuerySchema.extend({
  granularity: z.enum(["auto", "harian", "mingguan", "bulanan"]).default("auto"),
  barang_id: uuidSchema.optional(),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});

const priceQuerySchema = baseAnalyticsQuerySchema.extend({
  komoditas_id: uuidSchema.optional(),
});

const EXPORT_TABS = [
  "penjualan",
  "pola-waktu",
  "produk",
  "pembelian",
  "keuangan-rab",
  "harga",
  "anomali-kepatuhan",
] as const;

const exportQuerySchema = baseAnalyticsQuerySchema.extend({
  tab: z.enum(EXPORT_TABS),
  format: z.enum(["csv", "xlsx"]),
  granularity: z.enum(["auto", "harian", "mingguan", "bulanan"]).default("auto"),
  kategori: z.string().trim().max(64).optional(),
  teregulasi: z
    .enum(["true", "false", "all"])
    .optional()
    .transform((v) => (v === "true" ? true : v === "false" ? false : undefined)),
  barang_id: uuidSchema.optional(),
  komoditas_id: uuidSchema.optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

function resolveDateRange(rawFrom?: string, rawTo?: string): { fromDate: string; toDate: string } {
  const def = defaultAnalyticsDateRangeWib(30);
  const fromDate = rawFrom ?? def.fromDate;
  const toDate = rawTo ?? def.toDate;
  if (fromDate > toDate) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "Parameter 'to' harus sama atau setelah parameter 'from'.",
    );
  }
  const span = diffDaysInclusive(fromDate, toDate);
  if (span > MAX_RANGE_DAYS) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      `Rentang tanggal analitik maksimal 2 tahun (${MAX_RANGE_DAYS} hari). Rentang diminta: ${span} hari.`,
    );
  }
  return { fromDate, toDate };
}

function pickGranularity(
  raw: "auto" | AnalyticsGranularity,
  fromDate: string,
  toDate: string,
): AnalyticsGranularity {
  return raw === "auto" ? resolveAutoGranularity(fromDate, toDate) : raw;
}

/**
 * Validasi ketat cakupan RBAC + wilayah server-side (BR-14).
 * Jika pengguna PEMERINTAH meminta wilayah di luar kewenangannya, lempar 403 + tulis audit ACCESS_DENIED.
 */
async function resolveAnalyticsKopdesIds(
  user: AuthUserContext,
  filters: {
    kopdes_id?: string;
    provinsi_kode?: string;
    kab_kota_kode?: string;
  },
  meta: RequestMeta,
  objekTipe: string,
): Promise<string[]> {
  const db = getInternalRwDb();

  if (user.role === "PENGURUS") {
    const scopeCond = await resolveScopedKopdesReadCondition(
      user,
      filters.kopdes_id,
      meta,
      objekTipe,
    );
    const rows = await db.select({ id: schema.kopdes.id }).from(schema.kopdes).where(scopeCond);
    return rows.map((r) => r.id);
  }

  // PEMERINTAH: tolak filter provinsi/kab_kota yang melampaui scope_level
  if (user.scopeLevel === "PROVINSI" && user.scopeRegionCode) {
    if (filters.provinsi_kode && filters.provinsi_kode !== user.scopeRegionCode) {
      await writeStandaloneAudit({
        penggunaId: user.id,
        peran: user.role,
        kopdesId: null,
        aksi: "ACCESS_DENIED",
        objekTipe,
        nilaiSesudah: {
          alasan: "provinsi_kode di luar scope PROVINSI",
          requested: filters.provinsi_kode,
          allowed: user.scopeRegionCode,
        },
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      throw new AppError(
        403,
        "FORBIDDEN_SCOPE",
        "Anda hanya dapat mengakses analitik pada provinsi kewenangan Anda.",
      );
    }
    if (filters.kab_kota_kode && !filters.kab_kota_kode.startsWith(user.scopeRegionCode)) {
      await writeStandaloneAudit({
        penggunaId: user.id,
        peran: user.role,
        kopdesId: null,
        aksi: "ACCESS_DENIED",
        objekTipe,
        nilaiSesudah: {
          alasan: "kab_kota_kode di luar scope PROVINSI",
          requested: filters.kab_kota_kode,
          allowed: user.scopeRegionCode,
        },
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      throw new AppError(
        403,
        "FORBIDDEN_SCOPE",
        "Anda hanya dapat mengakses analitik pada kabupaten/kota dalam provinsi kewenangan Anda.",
      );
    }
  } else if (user.scopeLevel === "KAB_KOTA" && user.scopeRegionCode) {
    if (filters.kab_kota_kode && filters.kab_kota_kode !== user.scopeRegionCode) {
      await writeStandaloneAudit({
        penggunaId: user.id,
        peran: user.role,
        kopdesId: null,
        aksi: "ACCESS_DENIED",
        objekTipe,
        nilaiSesudah: {
          alasan: "kab_kota_kode di luar scope KAB_KOTA",
          requested: filters.kab_kota_kode,
          allowed: user.scopeRegionCode,
        },
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      throw new AppError(
        403,
        "FORBIDDEN_SCOPE",
        "Anda hanya dapat mengakses analitik pada kabupaten/kota kewenangan Anda.",
      );
    }
    if (filters.provinsi_kode && !user.scopeRegionCode.startsWith(filters.provinsi_kode)) {
      await writeStandaloneAudit({
        penggunaId: user.id,
        peran: user.role,
        kopdesId: null,
        aksi: "ACCESS_DENIED",
        objekTipe,
        nilaiSesudah: {
          alasan: "provinsi_kode di luar scope KAB_KOTA",
          requested: filters.provinsi_kode,
          allowed: user.scopeRegionCode,
        },
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      throw new AppError(
        403,
        "FORBIDDEN_SCOPE",
        "Anda hanya dapat mengakses analitik pada wilayah kewenangan Anda.",
      );
    }
  }

  if (filters.kopdes_id) {
    const scopeCond = await resolveScopedKopdesReadCondition(
      user,
      filters.kopdes_id,
      meta,
      objekTipe,
    );
    const rows = await db
      .select({ id: schema.kopdes.id })
      .from(schema.kopdes)
      .where(and(scopeCond, eq(schema.kopdes.status, "AKTIF")));
    return rows.map((r) => r.id);
  }

  const conditions = [buildKopdesScopeCondition(user), eq(schema.kopdes.status, "AKTIF")];
  if (filters.provinsi_kode) {
    conditions.push(eq(schema.kopdes.provinsiKode, filters.provinsi_kode));
  }
  if (filters.kab_kota_kode) {
    conditions.push(eq(schema.kopdes.kabKotaKode, filters.kab_kota_kode));
  }
  const rows = await db
    .select({ id: schema.kopdes.id })
    .from(schema.kopdes)
    .where(and(...conditions));
  return rows.map((r) => r.id);
}

async function maybeWriteReadAudit(params: {
  autoRefresh?: boolean;
  user: AuthUserContext;
  kopdesId: string | null;
  objekTipe: string;
  detail: Record<string, unknown>;
  meta: RequestMeta;
}): Promise<void> {
  if (params.autoRefresh) return;
  await writeStandaloneAudit({
    penggunaId: params.user.id,
    peran: params.user.role,
    kopdesId: params.kopdesId,
    aksi: "READ_FINANCIAL",
    objekTipe: params.objekTipe,
    nilaiSesudah: params.detail,
    requestId: params.meta.requestId,
    ipAddress: params.meta.ipAddress,
    userAgent: params.meta.userAgent,
  });
}

// =============================================================================
// Helper Ekspor CSV (UTF-8 BOM + proteksi formula injection) & Excel (.xlsx)
// =============================================================================

function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  let str = String(value).replace(/\r?\n/g, " ");
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (str.includes(",") || str.includes('"') || str.includes("\n")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function buildCsvBytes(headers: string[], rows: Array<Array<unknown>>): Uint8Array {
  const lines = [headers.map(escapeCsvCell).join(",")];
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(","));
  }
  return new TextEncoder().encode(`\uFEFF${lines.join("\r\n")}\r\n`);
}

function sanitizeExcelCell(value: unknown): string | number | boolean | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "boolean") return value;
  const str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

interface ExportSheetDef {
  name: string;
  title: string;
  headers: string[];
  rows: Array<Array<unknown>>;
}

async function buildAnalyticsXlsx(params: {
  metaLines: string[];
  sheets: ExportSheetDef[];
}): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Kopdes Merah Putih — Analitik OLAP";
  wb.created = new Date();

  for (const def of params.sheets) {
    const safeName = def.name.slice(0, 31).replace(/[*?:\\/[\]]/g, " ");
    const ws = wb.addWorksheet(safeName);
    const colCount = Math.max(1, def.headers.length);

    const titleRow = ws.addRow([sanitizeExcelCell(def.title)]);
    titleRow.font = { bold: true, size: 13, color: { argb: "FF1A2935" } };
    if (colCount > 1) ws.mergeCells(1, 1, 1, colCount);

    for (const line of params.metaLines) {
      const mRow = ws.addRow([sanitizeExcelCell(line)]);
      mRow.font = { size: 10, color: { argb: "FF4C5A64" } };
    }
    ws.addRow([]);

    const headerRow = ws.addRow(def.headers.map(sanitizeExcelCell));
    headerRow.eachCell((cell) => {
      cell.font = { bold: true, size: 10, color: { argb: "FFFFFFFF" } };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFB8432E" },
      };
      cell.alignment = { vertical: "middle", horizontal: "left" };
    });

    for (const r of def.rows) {
      ws.addRow(r.map(sanitizeExcelCell));
    }

    for (let c = 1; c <= colCount; c++) {
      let maxLen = String(def.headers[c - 1] ?? "").length;
      for (const r of def.rows.slice(0, 200)) {
        maxLen = Math.max(maxLen, String(r[c - 1] ?? "").length);
      }
      ws.getColumn(c).width = Math.min(42, Math.max(12, maxLen + 3));
    }
  }

  const arr = await wb.xlsx.writeBuffer();
  return new Uint8Array(arr as ArrayBuffer);
}

export const analitikRoutes = new Elysia({
  prefix: "/analitik",
  detail: { tags: ["Analitik OLAP"] },
})
  .get("/penjualan", async ({ request, query }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["PENGURUS", "PEMERINTAH"], meta, "ANALITIK_PENJUALAN");

    const q = parseZod(salesQuerySchema, query);
    const { fromDate, toDate } = resolveDateRange(q.from, q.to);
    const granularity = pickGranularity(q.granularity, fromDate, toDate);
    const kopdesIds = await resolveAnalyticsKopdesIds(user, q, meta, "ANALITIK_PENJUALAN");

    const { data, sourceMeta } = await runWithAnalyticsFallback("getSalesAnalytics", (repo) =>
      repo.getSalesAnalytics({
        kopdesIds,
        fromDate,
        toDate,
        granularity,
        includeRegionalBreakdown: user.role === "PEMERINTAH",
        rankingLimit: q.ranking_limit,
      }),
    );

    await maybeWriteReadAudit({
      autoRefresh: q.auto_refresh,
      user,
      kopdesId: q.kopdes_id ?? user.kopdesId,
      objekTipe: "ANALITIK_PENJUALAN",
      detail: {
        from: fromDate,
        to: toDate,
        granularity,
        kopdes_count: kopdesIds.length,
        source: sourceMeta.source,
        fallback: sourceMeta.fallback,
      },
      meta,
    });

    return ok({ ...data, analytics_meta: sourceMeta }, requestId);
  })
  .get("/pola-waktu", async ({ request, query }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["PENGURUS", "PEMERINTAH"], meta, "ANALITIK_POLA_WAKTU");

    const q = parseZod(baseAnalyticsQuerySchema, query);
    const { fromDate, toDate } = resolveDateRange(q.from, q.to);
    const kopdesIds = await resolveAnalyticsKopdesIds(user, q, meta, "ANALITIK_POLA_WAKTU");

    const { data, sourceMeta } = await runWithAnalyticsFallback("getTimePatternAnalytics", (repo) =>
      repo.getTimePatternAnalytics({ kopdesIds, fromDate, toDate }),
    );

    await maybeWriteReadAudit({
      autoRefresh: q.auto_refresh,
      user,
      kopdesId: q.kopdes_id ?? user.kopdesId,
      objekTipe: "ANALITIK_POLA_WAKTU",
      detail: {
        from: fromDate,
        to: toDate,
        kopdes_count: kopdesIds.length,
        source: sourceMeta.source,
      },
      meta,
    });

    return ok({ ...data, analytics_meta: sourceMeta }, requestId);
  })
  .get("/produk", async ({ request, query }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["PENGURUS", "PEMERINTAH"], meta, "ANALITIK_PRODUK");

    const q = parseZod(productQuerySchema, query);
    const { fromDate, toDate } = resolveDateRange(q.from, q.to);
    const kopdesIds = await resolveAnalyticsKopdesIds(user, q, meta, "ANALITIK_PRODUK");

    const { data, sourceMeta } = await runWithAnalyticsFallback("getProductAnalytics", (repo) =>
      repo.getProductAnalytics({
        kopdesIds,
        fromDate,
        toDate,
        kategori: q.kategori || undefined,
        teregulasi: q.teregulasi,
        limit: q.limit,
        includeSlowMoving: user.role === "PENGURUS" || Boolean(q.kopdes_id),
        includeKomoditasBreakdown: user.role === "PEMERINTAH",
      }),
    );

    await maybeWriteReadAudit({
      autoRefresh: q.auto_refresh,
      user,
      kopdesId: q.kopdes_id ?? user.kopdesId,
      objekTipe: "ANALITIK_PRODUK",
      detail: {
        from: fromDate,
        to: toDate,
        kategori: q.kategori ?? null,
        teregulasi: q.teregulasi ?? null,
        kopdes_count: kopdesIds.length,
        source: sourceMeta.source,
      },
      meta,
    });

    return ok({ ...data, analytics_meta: sourceMeta }, requestId);
  })
  .get("/pembelian", async ({ request, query }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["PENGURUS", "PEMERINTAH"], meta, "ANALITIK_PEMBELIAN");

    const q = parseZod(purchaseQuerySchema, query);
    const { fromDate, toDate } = resolveDateRange(q.from, q.to);
    const granularity = pickGranularity(q.granularity, fromDate, toDate);
    const kopdesIds = await resolveAnalyticsKopdesIds(user, q, meta, "ANALITIK_PEMBELIAN");

    const { data, sourceMeta } = await runWithAnalyticsFallback("getPurchaseAnalytics", (repo) =>
      repo.getPurchaseAnalytics({
        kopdesIds,
        fromDate,
        toDate,
        granularity,
        barangId: q.barang_id,
        limit: q.limit,
      }),
    );

    await maybeWriteReadAudit({
      autoRefresh: q.auto_refresh,
      user,
      kopdesId: q.kopdes_id ?? user.kopdesId,
      objekTipe: "ANALITIK_PEMBELIAN",
      detail: {
        from: fromDate,
        to: toDate,
        granularity,
        kopdes_count: kopdesIds.length,
        source: sourceMeta.source,
      },
      meta,
    });

    return ok({ ...data, analytics_meta: sourceMeta }, requestId);
  })
  .get("/keuangan-rab", async ({ request, query }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["PENGURUS", "PEMERINTAH"], meta, "ANALITIK_KEUANGAN_RAB");

    const q = parseZod(baseAnalyticsQuerySchema, query);
    const { fromDate, toDate } = resolveDateRange(q.from, q.to);
    const kopdesIds = await resolveAnalyticsKopdesIds(user, q, meta, "ANALITIK_KEUANGAN_RAB");

    const { data, sourceMeta } = await runWithAnalyticsFallback("getFinanceRabAnalytics", (repo) =>
      repo.getFinanceRabAnalytics({ kopdesIds, fromDate, toDate }),
    );

    await maybeWriteReadAudit({
      autoRefresh: q.auto_refresh,
      user,
      kopdesId: q.kopdes_id ?? user.kopdesId,
      objekTipe: "ANALITIK_KEUANGAN_RAB",
      detail: {
        from: fromDate,
        to: toDate,
        kopdes_count: kopdesIds.length,
        source: sourceMeta.source,
      },
      meta,
    });

    return ok({ ...data, analytics_meta: sourceMeta }, requestId);
  })
  .get("/harga", async ({ request, query }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["PEMERINTAH"], meta, "ANALITIK_HARGA");

    const q = parseZod(priceQuerySchema, query);
    const { fromDate, toDate } = resolveDateRange(q.from, q.to);
    const kopdesIds = await resolveAnalyticsKopdesIds(user, q, meta, "ANALITIK_HARGA");

    const { data, sourceMeta } = await runWithAnalyticsFallback(
      "getPriceComplianceAnalytics",
      (repo) =>
        repo.getPriceComplianceAnalytics({
          kopdesIds,
          fromDate,
          toDate,
          komoditasId: q.komoditas_id,
        }),
    );

    await maybeWriteReadAudit({
      autoRefresh: q.auto_refresh,
      user,
      kopdesId: q.kopdes_id ?? null,
      objekTipe: "ANALITIK_HARGA",
      detail: {
        from: fromDate,
        to: toDate,
        komoditas_id: q.komoditas_id ?? null,
        kopdes_count: kopdesIds.length,
        source: sourceMeta.source,
      },
      meta,
    });

    return ok({ ...data, analytics_meta: sourceMeta }, requestId);
  })
  .get("/anomali-kepatuhan", async ({ request, query }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["PEMERINTAH"], meta, "ANALITIK_ANOMALI_KEPATUHAN");

    const q = parseZod(baseAnalyticsQuerySchema, query);
    const { fromDate, toDate } = resolveDateRange(q.from, q.to);
    const kopdesIds = await resolveAnalyticsKopdesIds(user, q, meta, "ANALITIK_ANOMALI_KEPATUHAN");

    const { data, sourceMeta } = await runWithAnalyticsFallback(
      "getAnomalyComplianceAnalytics",
      (repo) => repo.getAnomalyComplianceAnalytics({ kopdesIds, fromDate, toDate }),
    );

    await maybeWriteReadAudit({
      autoRefresh: q.auto_refresh,
      user,
      kopdesId: q.kopdes_id ?? null,
      objekTipe: "ANALITIK_ANOMALI_KEPATUHAN",
      detail: {
        from: fromDate,
        to: toDate,
        kopdes_count: kopdesIds.length,
        source: sourceMeta.source,
      },
      meta,
    });

    return ok({ ...data, analytics_meta: sourceMeta }, requestId);
  })
  .get("/export", async ({ request, query }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["PENGURUS", "PEMERINTAH"], meta, "ANALITIK_EXPORT");

    const q = parseZod(exportQuerySchema, query);
    if ((q.tab === "harga" || q.tab === "anomali-kepatuhan") && user.role !== "PEMERINTAH") {
      await assertRole(user, ["PEMERINTAH"], meta, "ANALITIK_EXPORT");
    }

    const { fromDate, toDate } = resolveDateRange(q.from, q.to);
    const granularity = pickGranularity(q.granularity, fromDate, toDate);
    const kopdesIds = await resolveAnalyticsKopdesIds(user, q, meta, "ANALITIK_EXPORT");

    let sheets: ExportSheetDef[] = [];
    let activeSource = "postgres";

    if (q.tab === "penjualan") {
      const { data, sourceMeta } = await runWithAnalyticsFallback("export:sales", (repo) =>
        repo.getSalesAnalytics({
          kopdesIds,
          fromDate,
          toDate,
          granularity,
          includeRegionalBreakdown: user.role === "PEMERINTAH",
          rankingLimit: 25,
        }),
      );
      activeSource = sourceMeta.source;
      sheets = [
        {
          name: "Tren Penjualan",
          title: `Tren Penjualan POS (${fromDate} s.d. ${toDate})`,
          headers: [
            "Periode/Bucket",
            "Omzet Neto (Rp)",
            "Omzet Tunai (Rp)",
            "Omzet QRIS (Rp)",
            "Pembelian Stok (Rp)",
            "Trx Normal",
            "Trx Void",
            "Trx Override",
            "Diskon (Rp)",
            "PPN (Rp)",
          ],
          rows: data.series.map((s) => [
            s.bucket,
            s.omzet_neto,
            s.omzet_tunai,
            s.omzet_qris,
            s.total_pembelian,
            s.jumlah_trx_normal,
            s.jumlah_void,
            s.jumlah_override,
            s.total_diskon,
            s.total_ppn,
          ]),
        },
      ];
      if (user.role === "PEMERINTAH" && data.by_wilayah.length > 0) {
        sheets.push({
          name: "Per Wilayah",
          title: `Perbandingan Wilayah (${fromDate} s.d. ${toDate})`,
          headers: [
            "Kode Wilayah",
            "Nama Wilayah",
            "Level",
            "Jumlah Kopdes",
            "Omzet Neto (Rp)",
            "Pembelian Stok (Rp)",
            "Trx Normal",
            "Rata-rata Keranjang (Rp)",
            "Rasio Void (%)",
          ],
          rows: data.by_wilayah.map((w) => [
            w.kode,
            w.nama,
            w.level,
            w.jumlah_kopdes,
            w.omzet_neto,
            w.total_pembelian,
            w.jumlah_trx_normal,
            w.avg_basket,
            w.void_rate_persen,
          ]),
        });
      }
      if (user.role === "PEMERINTAH" && data.kopdes_ranking.top.length > 0) {
        sheets.push({
          name: "Peringkat Kopdes",
          title: `Peringkat Omzet Kopdes (${fromDate} s.d. ${toDate})`,
          headers: [
            "Kode",
            "Nama Kopdes",
            "Kab/Kota",
            "Provinsi",
            "Omzet Neto (Rp)",
            "Pembelian Stok (Rp)",
            "Trx Normal",
            "Rata-rata Keranjang (Rp)",
            "Void",
            "Override",
          ],
          rows: data.kopdes_ranking.top.map((k) => [
            k.kode,
            k.nama,
            k.kab_kota_nama,
            k.provinsi_nama,
            k.omzet_neto,
            k.total_pembelian,
            k.jumlah_trx_normal,
            k.avg_basket,
            k.jumlah_void,
            k.jumlah_override,
          ]),
        });
      }
    } else if (q.tab === "pola-waktu") {
      const { data, sourceMeta } = await runWithAnalyticsFallback("export:time", (repo) =>
        repo.getTimePatternAnalytics({ kopdesIds, fromDate, toDate }),
      );
      activeSource = sourceMeta.source;
      sheets = [
        {
          name: "Per Jam Lokal",
          title: `Pola Jam Ramai POS (${fromDate} s.d. ${toDate})`,
          headers: ["Jam Lokal", "Jumlah Transaksi", "Omzet Neto (Rp)", "Porsi (%)"],
          rows: data.by_hour.map((h) => [h.label, h.jumlah_trx, h.omzet_neto, h.share_persen]),
        },
        {
          name: "Per Hari",
          title: `Pola Hari Ramai POS (${fromDate} s.d. ${toDate})`,
          headers: ["Hari", "Jumlah Transaksi", "Omzet Neto (Rp)", "Porsi (%)"],
          rows: data.by_day.map((d) => [d.label, d.jumlah_trx, d.omzet_neto, d.share_persen]),
        },
      ];
    } else if (q.tab === "produk") {
      const { data, sourceMeta } = await runWithAnalyticsFallback("export:product", (repo) =>
        repo.getProductAnalytics({
          kopdesIds,
          fromDate,
          toDate,
          kategori: q.kategori || undefined,
          teregulasi: q.teregulasi,
          limit: q.limit,
          includeSlowMoving: user.role === "PENGURUS" || Boolean(q.kopdes_id),
          includeKomoditasBreakdown: user.role === "PEMERINTAH",
        }),
      );
      activeSource = sourceMeta.source;
      sheets = [
        {
          name: "Top Produk Omzet",
          title: `Produk Terlaris Berdasarkan Omzet (${fromDate} s.d. ${toDate})`,
          headers: [
            "SKU",
            "Nama Barang",
            "Kategori",
            "Satuan",
            "Status HET",
            "Qty Terjual",
            "Omzet Neto (Rp)",
            "Omzet Promo (Rp)",
            "Diskon (Rp)",
            "Porsi Omzet (%)",
          ],
          rows: data.top_by_omzet.map((p) => [
            p.kode_sku,
            p.nama_barang,
            p.kategori,
            p.satuan,
            p.teregulasi ? "HET Resmi" : "Non-HET",
            p.qty_terjual,
            p.omzet_neto,
            p.omzet_promo,
            p.total_diskon,
            p.share_omzet_persen,
          ]),
        },
        {
          name: "Per Kategori",
          title: `Penjualan Per Kategori (${fromDate} s.d. ${toDate})`,
          headers: ["Kategori", "Jumlah SKU", "Qty Terjual", "Omzet Neto (Rp)", "Porsi (%)"],
          rows: data.by_kategori.map((c) => [
            c.kategori,
            c.jumlah_sku,
            c.qty_terjual,
            c.omzet_neto,
            c.share_omzet_persen,
          ]),
        },
      ];
      if (data.slow_moving.length > 0) {
        sheets.push({
          name: "Produk Slow Moving",
          title: `Produk Lambat Laku (${fromDate} s.d. ${toDate})`,
          headers: [
            "SKU",
            "Nama Barang",
            "Kategori",
            "Stok Saat Ini",
            "Stok Min",
            "Harga Jual (Rp)",
            "Qty Terjual",
            "Omzet (Rp)",
          ],
          rows: data.slow_moving.map((s) => [
            s.kode_sku,
            s.nama_barang,
            s.kategori,
            s.stok_saldo,
            s.stok_minimum,
            s.harga_jual,
            s.qty_terjual,
            s.omzet_neto,
          ]),
        });
      }
      if (data.top_komoditas.length > 0) {
        sheets.push({
          name: "Top Komoditas",
          title: `Komoditas Referensi Terlaris (${fromDate} s.d. ${toDate})`,
          headers: [
            "Kode",
            "Nama Baku",
            "Kategori",
            "Satuan",
            "HET Default",
            "Jumlah Kopdes",
            "Qty Terjual",
            "Omzet Neto (Rp)",
            "Porsi (%)",
          ],
          rows: data.top_komoditas.map((km) => [
            km.kode,
            km.nama_baku,
            km.kategori,
            km.satuan_baku,
            km.is_teregulasi ? "Ya" : "Tidak",
            km.jumlah_kopdes,
            km.qty_terjual,
            km.omzet_neto,
            km.share_omzet_persen,
          ]),
        });
      }
    } else if (q.tab === "pembelian") {
      const { data, sourceMeta } = await runWithAnalyticsFallback("export:purchase", (repo) =>
        repo.getPurchaseAnalytics({
          kopdesIds,
          fromDate,
          toDate,
          granularity,
          barangId: q.barang_id,
          limit: q.limit,
        }),
      );
      activeSource = sourceMeta.source;
      sheets = [
        {
          name: "Tren Pembelian",
          title: `Tren Pembelian Stok / Kulakan (${fromDate} s.d. ${toDate})`,
          headers: ["Periode/Bucket", "Total Pembelian (Rp)", "Jumlah PO", "Item Margin Tipis"],
          rows: data.series.map((s) => [
            s.bucket,
            s.total_pembelian,
            s.jumlah_po,
            s.jumlah_margin_tipis,
          ]),
        },
        {
          name: "Top Pemasok",
          title: `Pemasok Utama (${fromDate} s.d. ${toDate})`,
          headers: [
            "Nama Pemasok",
            "Jumlah PO",
            "Jumlah Item",
            "Total Pembelian (Rp)",
            "Margin Tipis",
            "Porsi (%)",
          ],
          rows: data.top_pemasok.map((p) => [
            p.pemasok_nama,
            p.jumlah_po,
            p.jumlah_item,
            p.total_pembelian,
            p.jumlah_margin_tipis,
            p.share_persen,
          ]),
        },
        {
          name: "Fluktuasi Harga Beli",
          title: `Fluktuasi Harga Beli & Margin (${fromDate} s.d. ${toDate})`,
          headers: [
            "Nama Barang",
            "Kategori",
            "Qty Dibeli",
            "Harga Min (Rp)",
            "Harga Avg (Rp)",
            "Harga Max (Rp)",
            "Perubahan (%)",
            "Harga Jual Akhir (Rp)",
            "Est. Margin (%)",
            "Kasus Margin Tipis",
          ],
          rows: data.price_volatility.map((v) => [
            v.nama_barang,
            v.kategori,
            v.qty_dibeli,
            v.harga_beli_min,
            v.harga_beli_avg,
            v.harga_beli_max,
            v.perubahan_persen ?? "",
            v.harga_jual_akhir,
            v.estimasi_margin_persen ?? "",
            v.jumlah_margin_tipis,
          ]),
        },
      ];
    } else if (q.tab === "keuangan-rab") {
      const { data, sourceMeta } = await runWithAnalyticsFallback("export:finance", (repo) =>
        repo.getFinanceRabAnalytics({ kopdesIds, fromDate, toDate }),
      );
      activeSource = sourceMeta.source;
      sheets = [
        {
          name: "Realisasi Kategori",
          title: `Realisasi RAB per Kategori (${fromDate} s.d. ${toDate})`,
          headers: [
            "Kategori",
            "Pagu RAB (Rp)",
            "Pengeluaran (Rp)",
            "Sisa / Selisih (Rp)",
            "Realisasi (%)",
            "Jumlah Trx",
            "Bukti Valid",
            "Tanpa Bukti",
            "Bukti Valid (%)",
          ],
          rows: data.by_kategori.map((c) => [
            c.kategori,
            c.rab_nominal,
            c.pengeluaran_nominal,
            c.selisih_nominal,
            c.realisasi_persen ?? "Belum ada RAB",
            c.jumlah_transaksi,
            c.jumlah_bukti_valid,
            c.jumlah_tanpa_bukti,
            c.persen_bukti_valid,
          ]),
        },
        {
          name: "Tren Bulanan",
          title: `Tren Keuangan & RAB Bulanan (${fromDate} s.d. ${toDate})`,
          headers: [
            "Periode",
            "Pemasukan (Rp)",
            "Pengeluaran (Rp)",
            "Saldo (Rp)",
            "Total RAB (Rp)",
            "Realisasi (%)",
            "Bukti Valid",
            "Tanpa Bukti",
          ],
          rows: data.monthly_series.map((m) => [
            m.periode,
            m.total_pemasukan,
            m.total_pengeluaran,
            m.saldo_periode,
            m.total_rab,
            m.realisasi_persen ?? "",
            m.jumlah_bukti_valid,
            m.jumlah_tanpa_bukti,
          ]),
        },
      ];
    } else if (q.tab === "harga") {
      const { data, sourceMeta } = await runWithAnalyticsFallback("export:price", (repo) =>
        repo.getPriceComplianceAnalytics({
          kopdesIds,
          fromDate,
          toDate,
          komoditasId: q.komoditas_id,
        }),
      );
      activeSource = sourceMeta.source;
      sheets = [
        {
          name: "Harga per Komoditas",
          title: `Kewajaran Harga vs PIHPS & HET per Komoditas (${fromDate} s.d. ${toDate})`,
          headers: [
            "Kode",
            "Nama Baku",
            "Satuan",
            "HET Default",
            "Observasi",
            "Avg Kopdes (Rp)",
            "Avg Pasar PIHPS (Rp)",
            "Avg HET (Rp)",
            "Selisih Pasar (%)",
            "Selisih HET (%)",
            "Normal",
            "Perhatian",
            "Anomali",
          ],
          rows: data.by_komoditas.map((c) => [
            c.kode,
            c.nama_baku,
            c.satuan_baku,
            c.is_teregulasi ? "Ya" : "Tidak",
            c.jumlah_observasi,
            c.avg_harga_kopdes ?? "",
            c.avg_harga_pasar ?? "",
            c.avg_harga_acuan ?? "",
            c.avg_selisih_pasar_persen ?? "",
            c.avg_selisih_acuan_persen ?? "",
            c.jumlah_normal,
            c.jumlah_perhatian,
            c.jumlah_anomali,
          ]),
        },
        {
          name: "Harga per Wilayah",
          title: `Kewajaran Harga per Wilayah (${fromDate} s.d. ${toDate})`,
          headers: [
            "Kode",
            "Nama Wilayah",
            "Observasi",
            "Normal",
            "Perlu Perhatian",
            "Anomali",
            "Avg Selisih Pasar (%)",
            "Wajar (%)",
          ],
          rows: data.by_wilayah.map((w) => [
            w.kode,
            w.nama,
            w.jumlah_observasi,
            w.normal,
            w.perlu_perhatian,
            w.anomali,
            w.avg_selisih_pasar_persen ?? "",
            w.persen_wajar,
          ]),
        },
      ];
    } else {
      const { data, sourceMeta } = await runWithAnalyticsFallback("export:anomali", (repo) =>
        repo.getAnomalyComplianceAnalytics({ kopdesIds, fromDate, toDate }),
      );
      activeSource = sourceMeta.source;
      sheets = [
        {
          name: "Anomali per Jenis",
          title: `Sebaran Anomali per Jenis (${fromDate} s.d. ${toDate})`,
          headers: ["Jenis Anomali", "Total", "Terbuka", "Tinggi", "Sedang", "Rendah"],
          rows: data.anomaly_by_jenis.map((a) => [
            a.jenis,
            a.total,
            a.terbuka,
            a.tinggi,
            a.sedang,
            a.rendah,
          ]),
        },
        {
          name: "Tren Kepatuhan BR-19",
          title: `Tren Skor Kepatuhan BR-19 (${fromDate} s.d. ${toDate})`,
          headers: [
            "Periode",
            "Jumlah Kopdes",
            "Avg Total",
            "Avg Bukti",
            "Avg Sinkron",
            "Avg Anomali",
            "Avg RAB",
            "Patuh",
            "Cukup",
            "Perlu Pembinaan",
          ],
          rows: data.compliance_trend.map((c) => [
            c.periode,
            c.jumlah_kopdes,
            c.avg_skor_total,
            c.avg_skor_bukti,
            c.avg_skor_sinkron,
            c.avg_skor_anomali,
            c.avg_skor_rab,
            c.patuh,
            c.cukup,
            c.perlu_pembinaan,
          ]),
        },
      ];
    }

    await writeStandaloneAudit({
      penggunaId: user.id,
      peran: user.role,
      kopdesId: q.kopdes_id ?? user.kopdesId,
      aksi: "EXPORT",
      objekTipe: `ANALITIK_${q.tab.toUpperCase().replace(/-/g, "_")}`,
      nilaiSesudah: {
        tab: q.tab,
        format: q.format,
        from: fromDate,
        to: toDate,
        kopdes_count: kopdesIds.length,
        source: activeSource,
      },
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    const filename = `kopdes-analitik-${q.tab}-${fromDate}_${toDate}.${q.format}`;
    if (q.format === "csv") {
      const primary = sheets[0] ?? { headers: [], rows: [] };
      const bytes = buildCsvBytes(primary.headers, primary.rows);
      return new Response(bytes, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="${filename}"`,
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "private, no-store",
          "X-Request-Id": requestId,
        },
      });
    }

    const xlsxBytes = await buildAnalyticsXlsx({
      metaLines: [
        `Rentang: ${fromDate} s.d. ${toDate} | Cakupan: ${kopdesIds.length} Kopdes | Sumber OLAP: ${activeSource.toUpperCase()}`,
        `Diunduh oleh: ${user.role} (${user.id.slice(0, 8)}) pada ${new Date().toISOString()}`,
      ],
      sheets,
    });
    return new Response(xlsxBytes, {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
        "X-Request-Id": requestId,
      },
    });
  });
