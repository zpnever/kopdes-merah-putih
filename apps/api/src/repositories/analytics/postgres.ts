import { getInternalRwDb, schema } from "@kopdes/db/internal";
import type { StatusAnomali, TingkatKeparahan } from "@kopdes/shared/enums";
import { hitungRealisasiAnggaran } from "@kopdes/shared/rules";
import { and, asc, count, eq, gte, inArray, lte, or, sql } from "drizzle-orm";
import { monthDateBounds } from "../../modules/anomali/detector.ts";
import { calculateAndPersistCompliance } from "../../modules/kepatuhan/service.ts";
import {
  type RawFinanceMonthlyRow,
  type RawKopdesDim,
  buildAnomalyComplianceResult,
  buildFinanceRabAnalyticsResult,
  buildPriceComplianceResult,
  buildProductAnalyticsResult,
  buildPurchaseAnalyticsResult,
  buildSalesAnalyticsResult,
  buildTimePatternAnalyticsResult,
} from "./builders.ts";
import {
  buildMonthSequence,
  buildPeriodeRange,
  buildPreviousPeriodeRange,
  computePreviousDateRange,
} from "./helpers.ts";
import type {
  AnalyticsRepository,
  AnomalyComplianceResult,
  AnomalySummaryQuery,
  AnomalySummaryStats,
  DateRangeAnalyticsQuery,
  FinanceRabAnalyticsResult,
  FinanceTrendPoint,
  FinanceTrendQuery,
  KopdesComparisonRow,
  NationalCompareQuery,
  PaginatedAnalyticsResult,
  PriceComplianceQuery,
  PriceComplianceResult,
  PriceTrendPoint,
  ProductAnalyticsQuery,
  ProductAnalyticsResult,
  PublicTrendQuery,
  PurchaseAnalyticsQuery,
  PurchaseAnalyticsResult,
  SalesAnalyticsQuery,
  SalesAnalyticsResult,
  TimePatternAnalyticsResult,
} from "./interface.ts";

export class PostgresAnalyticsRepository implements AnalyticsRepository {
  async getPublicPriceTrends(params: PublicTrendQuery): Promise<PriceTrendPoint[]> {
    const db = getInternalRwDb();
    const conditions = [
      gte(schema.perbandinganHarga.tanggal, params.fromDate),
      lte(schema.perbandinganHarga.tanggal, params.toDate),
    ];
    if (params.barangId) {
      conditions.push(eq(schema.perbandinganHarga.barangId, params.barangId));
    }
    if (params.komoditasId) {
      conditions.push(eq(schema.perbandinganHarga.komoditasId, params.komoditasId));
    }
    if (params.kopdesId) {
      conditions.push(eq(schema.perbandinganHarga.kopdesId, params.kopdesId));
    }
    const wilayahCode = params.wilayahKode?.trim();
    const useKopdesJoin = Boolean(wilayahCode && wilayahCode !== "00");
    if (wilayahCode && wilayahCode !== "00") {
      if (wilayahCode.length === 2) {
        conditions.push(eq(schema.kopdes.provinsiKode, wilayahCode));
      } else {
        conditions.push(eq(schema.kopdes.kabKotaKode, wilayahCode));
      }
    }

    const baseQuery = db
      .select({
        tanggal: schema.perbandinganHarga.tanggal,
        hargaKopdesBaku: sql<number>`ROUND(AVG(${schema.perbandinganHarga.hargaKopdesBaku}))`,
        hargaPasar: sql<number | null>`ROUND(AVG(${schema.perbandinganHarga.hargaPasar}))`,
        hargaAcuan: sql<number | null>`ROUND(AVG(${schema.perbandinganHarga.hargaAcuan}))`,
        statusKewajaran: sql<string | null>`MAX(${schema.perbandinganHarga.statusKewajaran}::text)`,
        isStale: sql<boolean>`BOOL_OR(${schema.perbandinganHarga.isStale})`,
      })
      .from(schema.perbandinganHarga);

    const rows = await (useKopdesJoin
      ? baseQuery.innerJoin(schema.kopdes, eq(schema.perbandinganHarga.kopdesId, schema.kopdes.id))
      : baseQuery
    )
      .where(and(...conditions))
      .groupBy(schema.perbandinganHarga.tanggal)
      .orderBy(asc(schema.perbandinganHarga.tanggal));

    return rows.map((r) => ({
      tanggal: r.tanggal,
      harga_kopdes_baku: r.hargaKopdesBaku !== null ? Number(r.hargaKopdesBaku) : null,
      harga_pasar: r.hargaPasar !== null ? Number(r.hargaPasar) : null,
      harga_acuan: r.hargaAcuan !== null ? Number(r.hargaAcuan) : null,
      status_kewajaran: r.statusKewajaran,
      is_stale: Boolean(r.isStale),
    }));
  }

  async getFinanceMonthlyTrends(params: FinanceTrendQuery): Promise<FinanceTrendPoint[]> {
    const periodes = buildMonthSequence(params.endPeriode, params.months);
    if (params.kopdesIds.length === 0 || periodes.length === 0) {
      return periodes.map((p) => ({
        periode: p,
        total_pemasukan: 0,
        total_pengeluaran: 0,
        saldo_periode: 0,
      }));
    }

    const firstStart = monthDateBounds(periodes[0] as string).startDate;
    const lastEnd = monthDateBounds(periodes[periodes.length - 1] as string).endDate;
    const db = getInternalRwDb();

    const [pemRows, pengRows] = await Promise.all([
      db
        .select({
          periode: sql<string>`to_char(${schema.pemasukan.tanggal}::date, 'YYYY-MM')`,
          total: sql<number>`COALESCE(SUM(${schema.pemasukan.nominal}), 0)`,
        })
        .from(schema.pemasukan)
        .where(
          and(
            inArray(schema.pemasukan.kopdesId, params.kopdesIds),
            gte(schema.pemasukan.tanggal, firstStart),
            lte(schema.pemasukan.tanggal, lastEnd),
          ),
        )
        .groupBy(sql`to_char(${schema.pemasukan.tanggal}::date, 'YYYY-MM')`),
      db
        .select({
          periode: sql<string>`to_char(${schema.pengeluaran.tanggal}::date, 'YYYY-MM')`,
          total: sql<number>`COALESCE(SUM(${schema.pengeluaran.nominal}), 0)`,
        })
        .from(schema.pengeluaran)
        .where(
          and(
            inArray(schema.pengeluaran.kopdesId, params.kopdesIds),
            gte(schema.pengeluaran.tanggal, firstStart),
            lte(schema.pengeluaran.tanggal, lastEnd),
          ),
        )
        .groupBy(sql`to_char(${schema.pengeluaran.tanggal}::date, 'YYYY-MM')`),
    ]);

    const pemMap = new Map(pemRows.map((r) => [r.periode, Number(r.total ?? 0)]));
    const pengMap = new Map(pengRows.map((r) => [r.periode, Number(r.total ?? 0)]));

    return periodes.map((p) => {
      const totalPemasukan = pemMap.get(p) ?? 0;
      const totalPengeluaran = pengMap.get(p) ?? 0;
      return {
        periode: p,
        total_pemasukan: totalPemasukan,
        total_pengeluaran: totalPengeluaran,
        saldo_periode: totalPemasukan - totalPengeluaran,
      };
    });
  }

  async getNationalKopdesComparison(
    params: NationalCompareQuery,
  ): Promise<PaginatedAnalyticsResult<KopdesComparisonRow>> {
    if (params.kopdesIds.length === 0) {
      return { items: [], total: 0, page: params.page, limit: params.limit };
    }

    const db = getInternalRwDb();
    const { startDate, endDate } = monthDateBounds(params.periode);

    const [kopdesRows, pemRows, pengRows, rabRows, anomRows] = await Promise.all([
      db
        .select({
          id: schema.kopdes.id,
          kode: schema.kopdes.kode,
          nama: schema.kopdes.nama,
          provinsiKode: schema.kopdes.provinsiKode,
          provinsiNama: schema.kopdes.provinsiNama,
          kabKotaKode: schema.kopdes.kabKotaKode,
          kabKotaNama: schema.kopdes.kabKotaNama,
        })
        .from(schema.kopdes)
        .where(inArray(schema.kopdes.id, params.kopdesIds)),
      db
        .select({
          kopdesId: schema.pemasukan.kopdesId,
          total: sql<number>`COALESCE(SUM(${schema.pemasukan.nominal}), 0)`,
        })
        .from(schema.pemasukan)
        .where(
          and(
            inArray(schema.pemasukan.kopdesId, params.kopdesIds),
            gte(schema.pemasukan.tanggal, startDate),
            lte(schema.pemasukan.tanggal, endDate),
          ),
        )
        .groupBy(schema.pemasukan.kopdesId),
      db
        .select({
          kopdesId: schema.pengeluaran.kopdesId,
          total: sql<number>`COALESCE(SUM(${schema.pengeluaran.nominal}), 0)`,
        })
        .from(schema.pengeluaran)
        .where(
          and(
            inArray(schema.pengeluaran.kopdesId, params.kopdesIds),
            gte(schema.pengeluaran.tanggal, startDate),
            lte(schema.pengeluaran.tanggal, endDate),
          ),
        )
        .groupBy(schema.pengeluaran.kopdesId),
      db
        .select({
          kopdesId: schema.anggaran.kopdesId,
          total: sql<number>`COALESCE(SUM(${schema.anggaran.nominal}), 0)`,
        })
        .from(schema.anggaran)
        .where(
          and(
            inArray(schema.anggaran.kopdesId, params.kopdesIds),
            eq(schema.anggaran.periode, params.periode),
          ),
        )
        .groupBy(schema.anggaran.kopdesId),
      db
        .select({
          kopdesId: schema.anomali.kopdesId,
          terbuka: sql<number>`COUNT(*) FILTER (WHERE ${schema.anomali.status} IN ('BARU','DITINJAU','DALAM_PEMERIKSAAN'))`,
          tinggi: sql<number>`COUNT(*) FILTER (WHERE ${schema.anomali.status} IN ('BARU','DITINJAU','DALAM_PEMERIKSAAN') AND ${schema.anomali.keparahan} = 'TINGGI')`,
        })
        .from(schema.anomali)
        .where(inArray(schema.anomali.kopdesId, params.kopdesIds))
        .groupBy(schema.anomali.kopdesId),
    ]);

    const pemMap = new Map(pemRows.map((r) => [r.kopdesId, Number(r.total ?? 0)]));
    const pengMap = new Map(pengRows.map((r) => [r.kopdesId, Number(r.total ?? 0)]));
    const rabMap = new Map(rabRows.map((r) => [r.kopdesId, Number(r.total ?? 0)]));
    const anomMap = new Map(
      anomRows.map((r) => [
        r.kopdesId,
        { terbuka: Number(r.terbuka ?? 0), tinggi: Number(r.tinggi ?? 0) },
      ]),
    );

    const rows: KopdesComparisonRow[] = await Promise.all(
      kopdesRows.map(async (k) => {
        const comp = await calculateAndPersistCompliance(db, {
          kopdesId: k.id,
          periode: params.periode,
        });
        const totalPemasukan = pemMap.get(k.id) ?? 0;
        const totalPengeluaran = pengMap.get(k.id) ?? 0;
        const totalAnggaran = rabMap.get(k.id) ?? 0;
        const an = anomMap.get(k.id) ?? { terbuka: 0, tinggi: 0 };

        return {
          kopdes_id: k.id,
          kode: k.kode,
          nama: k.nama,
          provinsi_kode: k.provinsiKode,
          provinsi_nama: k.provinsiNama,
          kab_kota_kode: k.kabKotaKode,
          kab_kota_nama: k.kabKotaNama,
          total_pemasukan: totalPemasukan,
          total_pengeluaran: totalPengeluaran,
          saldo_periode: totalPemasukan - totalPengeluaran,
          total_anggaran: totalAnggaran,
          realisasi_persen: hitungRealisasiAnggaran(
            totalPengeluaran,
            totalAnggaran > 0 ? totalAnggaran : null,
          ),
          anomali_terbuka: an.terbuka,
          anomali_tinggi: an.tinggi,
          skor_kepatuhan: comp.skor_total,
          kategori_kepatuhan: comp.kategori,
        };
      }),
    );

    const filtered = params.kategoriKepatuhan
      ? rows.filter((r) => r.kategori_kepatuhan === params.kategoriKepatuhan)
      : rows;

    const sortKey = params.sort ?? "skor_desc";
    filtered.sort((a, b) => {
      switch (sortKey) {
        case "skor_asc":
          return a.skor_kepatuhan - b.skor_kepatuhan || a.nama.localeCompare(b.nama);
        case "realisasi_desc":
          return (b.realisasi_persen ?? -1) - (a.realisasi_persen ?? -1);
        case "realisasi_asc":
          return (a.realisasi_persen ?? 99999) - (b.realisasi_persen ?? 99999);
        case "anomali_desc":
          return b.anomali_terbuka - a.anomali_terbuka || b.anomali_tinggi - a.anomali_tinggi;
        case "pemasukan_desc":
          return b.total_pemasukan - a.total_pemasukan;
        case "pengeluaran_desc":
          return b.total_pengeluaran - a.total_pengeluaran;
        case "nama_asc":
          return a.nama.localeCompare(b.nama);
        default:
          return b.skor_kepatuhan - a.skor_kepatuhan || a.nama.localeCompare(b.nama);
      }
    });

    const offset = (params.page - 1) * params.limit;
    return {
      items: filtered.slice(offset, offset + params.limit),
      total: filtered.length,
      page: params.page,
      limit: params.limit,
    };
  }

  async getAnomalySummary(params: AnomalySummaryQuery): Promise<AnomalySummaryStats> {
    const byStatus: Record<StatusAnomali, number> = {
      BARU: 0,
      DITINJAU: 0,
      DALAM_PEMERIKSAAN: 0,
      SELESAI_DIBENARKAN: 0,
      SELESAI_TERBUKTI: 0,
    };
    const byKeparahan: Record<TingkatKeparahan, number> = {
      RENDAH: 0,
      SEDANG: 0,
      TINGGI: 0,
    };

    if (params.kopdesIds.length === 0) {
      return {
        total: 0,
        terbuka: 0,
        terbuka_tinggi: 0,
        by_status: byStatus,
        by_keparahan: byKeparahan,
      };
    }

    const db = getInternalRwDb();
    const conditions = [inArray(schema.anomali.kopdesId, params.kopdesIds)];
    if (params.from) conditions.push(gte(schema.anomali.waktuDeteksi, params.from));
    if (params.to) conditions.push(lte(schema.anomali.waktuDeteksi, params.to));

    const rows = await db
      .select({
        status: schema.anomali.status,
        keparahan: schema.anomali.keparahan,
        total: count(),
      })
      .from(schema.anomali)
      .where(and(...conditions))
      .groupBy(schema.anomali.status, schema.anomali.keparahan);

    let total = 0;
    let terbuka = 0;
    let terbukaTinggi = 0;
    for (const r of rows) {
      const n = Number(r.total);
      total += n;
      byStatus[r.status] += n;
      byKeparahan[r.keparahan] += n;
      if (r.status === "BARU" || r.status === "DITINJAU" || r.status === "DALAM_PEMERIKSAAN") {
        terbuka += n;
        if (r.keparahan === "TINGGI") terbukaTinggi += n;
      }
    }

    return {
      total,
      terbuka,
      terbuka_tinggi: terbukaTinggi,
      by_status: byStatus,
      by_keparahan: byKeparahan,
    };
  }

  private async fetchKopdesDims(kopdesIds: string[]): Promise<RawKopdesDim[]> {
    if (kopdesIds.length === 0) return [];
    const db = getInternalRwDb();
    const rows = await db
      .select({
        id: schema.kopdes.id,
        kode: schema.kopdes.kode,
        nama: schema.kopdes.nama,
        provinsiKode: schema.kopdes.provinsiKode,
        provinsiNama: schema.kopdes.provinsiNama,
        kabKotaKode: schema.kopdes.kabKotaKode,
        kabKotaNama: schema.kopdes.kabKotaNama,
      })
      .from(schema.kopdes)
      .where(inArray(schema.kopdes.id, kopdesIds));
    return rows.map((k) => ({
      kopdes_id: k.id,
      kode: k.kode,
      nama: k.nama,
      provinsi_kode: k.provinsiKode,
      provinsi_nama: k.provinsiNama,
      kab_kota_kode: k.kabKotaKode,
      kab_kota_nama: k.kabKotaNama,
    }));
  }

  async getSalesAnalytics(params: SalesAnalyticsQuery): Promise<SalesAnalyticsResult> {
    const { prevFrom, prevTo } = computePreviousDateRange(params.fromDate, params.toDate);
    if (params.kopdesIds.length === 0) {
      return buildSalesAnalyticsResult({
        fromDate: params.fromDate,
        toDate: params.toDate,
        prevFromDate: prevFrom,
        prevToDate: prevTo,
        granularity: params.granularity,
        includeRegionalBreakdown: params.includeRegionalBreakdown,
        rankingLimit: params.rankingLimit ?? 10,
        kopdesDims: [],
        currentSales: [],
        prevSales: [],
        currentPurchases: [],
        prevPurchaseTotal: 0,
      });
    }

    const db = getInternalRwDb();
    const fetchSalesRange = (from: string, to: string) => {
      const fromTs = new Date(`${from}T00:00:00.000Z`);
      const toTs = new Date(`${to}T23:59:59.999Z`);
      return db
        .select({
          kopdesId: schema.transaksiPenjualan.kopdesId,
          tanggal: sql<string>`to_char(${schema.transaksiPenjualan.waktuTransaksi} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`,
          metodeBayar: schema.transaksiPenjualan.metodeBayar,
          jumlahTrx: sql<number>`COUNT(*)`,
          jumlahVoid: sql<number>`COUNT(*) FILTER (WHERE ${schema.transaksiPenjualan.status} = 'VOID')`,
          jumlahOverride: sql<number>`COUNT(*) FILTER (WHERE ${schema.transaksiPenjualan.hasOverride} = true)`,
          omzetNeto: sql<number>`COALESCE(SUM(CASE WHEN ${schema.transaksiPenjualan.status} = 'NORMAL' THEN ${schema.transaksiPenjualan.total} ELSE 0 END), 0)`,
          totalDiskon: sql<number>`COALESCE(SUM(CASE WHEN ${schema.transaksiPenjualan.status} = 'NORMAL' THEN ${schema.transaksiPenjualan.totalDiskon} ELSE 0 END), 0)`,
          totalPpn: sql<number>`COALESCE(SUM(CASE WHEN ${schema.transaksiPenjualan.status} = 'NORMAL' THEN ${schema.transaksiPenjualan.totalPpn} ELSE 0 END), 0)`,
        })
        .from(schema.transaksiPenjualan)
        .where(
          and(
            inArray(schema.transaksiPenjualan.kopdesId, params.kopdesIds),
            gte(schema.transaksiPenjualan.waktuTransaksi, fromTs),
            lte(schema.transaksiPenjualan.waktuTransaksi, toTs),
          ),
        )
        .groupBy(
          schema.transaksiPenjualan.kopdesId,
          sql`to_char(${schema.transaksiPenjualan.waktuTransaksi} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`,
          schema.transaksiPenjualan.metodeBayar,
        );
    };

    const curFromTs = new Date(`${params.fromDate}T00:00:00.000Z`);
    const curToTs = new Date(`${params.toDate}T23:59:59.999Z`);
    const prevFromTs = new Date(`${prevFrom}T00:00:00.000Z`);
    const prevToTs = new Date(`${prevTo}T23:59:59.999Z`);

    const [kopdesDims, curSales, prevSales, curPemb, [prevPembRow]] = await Promise.all([
      params.includeRegionalBreakdown
        ? this.fetchKopdesDims(params.kopdesIds)
        : Promise.resolve([]),
      fetchSalesRange(params.fromDate, params.toDate),
      fetchSalesRange(prevFrom, prevTo),
      db
        .select({
          kopdesId: schema.pembelian.kopdesId,
          tanggal: sql<string>`to_char(${schema.pembelian.waktuPembelian} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`,
          totalPembelian: sql<number>`COALESCE(SUM(${schema.pembelian.total}), 0)`,
        })
        .from(schema.pembelian)
        .where(
          and(
            inArray(schema.pembelian.kopdesId, params.kopdesIds),
            gte(schema.pembelian.waktuPembelian, curFromTs),
            lte(schema.pembelian.waktuPembelian, curToTs),
          ),
        )
        .groupBy(
          schema.pembelian.kopdesId,
          sql`to_char(${schema.pembelian.waktuPembelian} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`,
        ),
      db
        .select({
          total: sql<number>`COALESCE(SUM(${schema.pembelian.total}), 0)`,
        })
        .from(schema.pembelian)
        .where(
          and(
            inArray(schema.pembelian.kopdesId, params.kopdesIds),
            gte(schema.pembelian.waktuPembelian, prevFromTs),
            lte(schema.pembelian.waktuPembelian, prevToTs),
          ),
        ),
    ]);

    const mapSales = (rows: typeof curSales) =>
      rows.map((r) => ({
        kopdes_id: r.kopdesId,
        tanggal: r.tanggal,
        metode_bayar: r.metodeBayar,
        jumlah_trx: Number(r.jumlahTrx ?? 0),
        jumlah_void: Number(r.jumlahVoid ?? 0),
        jumlah_override: Number(r.jumlahOverride ?? 0),
        omzet_neto: Number(r.omzetNeto ?? 0),
        total_diskon: Number(r.totalDiskon ?? 0),
        total_ppn: Number(r.totalPpn ?? 0),
      }));

    return buildSalesAnalyticsResult({
      fromDate: params.fromDate,
      toDate: params.toDate,
      prevFromDate: prevFrom,
      prevToDate: prevTo,
      granularity: params.granularity,
      includeRegionalBreakdown: params.includeRegionalBreakdown,
      rankingLimit: params.rankingLimit ?? 10,
      kopdesDims,
      currentSales: mapSales(curSales),
      prevSales: mapSales(prevSales),
      currentPurchases: curPemb.map((p) => ({
        kopdes_id: p.kopdesId,
        tanggal: p.tanggal,
        total_pembelian: Number(p.totalPembelian ?? 0),
      })),
      prevPurchaseTotal: Number(prevPembRow?.total ?? 0),
    });
  }

  async getTimePatternAnalytics(
    params: DateRangeAnalyticsQuery,
  ): Promise<TimePatternAnalyticsResult> {
    if (params.kopdesIds.length === 0) {
      return buildTimePatternAnalyticsResult({
        fromDate: params.fromDate,
        toDate: params.toDate,
        rows: [],
      });
    }

    const db = getInternalRwDb();
    const localDateExpr = sql<string>`to_char(${schema.transaksiPenjualan.waktuTransaksi} AT TIME ZONE ${schema.kopdes.zonaWaktu}::text, 'YYYY-MM-DD')`;
    const rows = await db
      .select({
        hariMinggu: sql<number>`EXTRACT(DOW FROM (${schema.transaksiPenjualan.waktuTransaksi} AT TIME ZONE ${schema.kopdes.zonaWaktu}::text))::int`,
        jamLokal: sql<number>`EXTRACT(HOUR FROM (${schema.transaksiPenjualan.waktuTransaksi} AT TIME ZONE ${schema.kopdes.zonaWaktu}::text))::int`,
        jumlahTrx: sql<number>`COUNT(*)`,
        omzetNeto: sql<number>`COALESCE(SUM(${schema.transaksiPenjualan.total}), 0)`,
      })
      .from(schema.transaksiPenjualan)
      .innerJoin(schema.kopdes, eq(schema.transaksiPenjualan.kopdesId, schema.kopdes.id))
      .where(
        and(
          eq(schema.transaksiPenjualan.status, "NORMAL"),
          inArray(schema.transaksiPenjualan.kopdesId, params.kopdesIds),
          sql`${localDateExpr} >= ${params.fromDate}`,
          sql`${localDateExpr} <= ${params.toDate}`,
        ),
      )
      .groupBy(
        sql`EXTRACT(DOW FROM (${schema.transaksiPenjualan.waktuTransaksi} AT TIME ZONE ${schema.kopdes.zonaWaktu}::text))::int`,
        sql`EXTRACT(HOUR FROM (${schema.transaksiPenjualan.waktuTransaksi} AT TIME ZONE ${schema.kopdes.zonaWaktu}::text))::int`,
      );

    return buildTimePatternAnalyticsResult({
      fromDate: params.fromDate,
      toDate: params.toDate,
      rows: rows.map((r) => ({
        hari_minggu: Number(r.hariMinggu),
        jam_lokal: Number(r.jamLokal),
        jumlah_trx: Number(r.jumlahTrx ?? 0),
        omzet_neto: Number(r.omzetNeto ?? 0),
      })),
    });
  }

  async getProductAnalytics(params: ProductAnalyticsQuery): Promise<ProductAnalyticsResult> {
    if (params.kopdesIds.length === 0) {
      return buildProductAnalyticsResult({
        fromDate: params.fromDate,
        toDate: params.toDate,
        limit: params.limit ?? 10,
        kategori: params.kategori,
        teregulasi: params.teregulasi,
        includeSlowMoving: params.includeSlowMoving,
        includeKomoditasBreakdown: params.includeKomoditasBreakdown,
        allActiveBarang: [],
        salesItems: [],
        komoditasDims: [],
      });
    }

    const db = getInternalRwDb();
    const fromTs = new Date(`${params.fromDate}T00:00:00.000Z`);
    const toTs = new Date(`${params.toDate}T23:59:59.999Z`);

    const [barangRows, itemRows, komRows] = await Promise.all([
      db
        .select({
          id: schema.barang.id,
          kopdesId: schema.barang.kopdesId,
          komoditasId: schema.barang.komoditasReferensiId,
          kodeSku: schema.barang.kodeSku,
          nama: schema.barang.nama,
          kategori: schema.barang.kategori,
          satuan: schema.barang.satuan,
          hargaJual: schema.barang.hargaJual,
          teregulasi: schema.barang.teregulasi,
          aktif: schema.barang.aktif,
          stokMinimum: schema.barang.stokMinimum,
          stokSaldo: schema.stok.saldo,
        })
        .from(schema.barang)
        .leftJoin(schema.stok, eq(schema.barang.id, schema.stok.barangId))
        .where(
          and(inArray(schema.barang.kopdesId, params.kopdesIds), eq(schema.barang.aktif, true)),
        ),
      db
        .select({
          kopdesId: schema.transaksiPenjualan.kopdesId,
          barangId: schema.detailPenjualan.barangId,
          komoditasId: schema.barang.komoditasReferensiId,
          kodeSku: sql<string>`MAX(${schema.detailPenjualan.kodeSkuSnapshot})`,
          namaBarang: sql<string>`MAX(${schema.detailPenjualan.namaBarangSnapshot})`,
          kategori: schema.barang.kategori,
          satuan: sql<string>`MAX(${schema.detailPenjualan.satuanSnapshot})`,
          teregulasi: sql<boolean>`BOOL_OR(${schema.detailPenjualan.teregulasiSnapshot})`,
          qtyTerjual: sql<number>`COALESCE(SUM(${schema.detailPenjualan.jumlah}), 0)`,
          omzetNeto: sql<number>`COALESCE(SUM(${schema.detailPenjualan.subtotal}), 0)`,
          omzetPromo: sql<number>`COALESCE(SUM(CASE WHEN ${schema.detailPenjualan.promoId} IS NOT NULL OR ${schema.detailPenjualan.diskonSatuan} > 0 THEN ${schema.detailPenjualan.subtotal} ELSE 0 END), 0)`,
          totalDiskon: sql<number>`COALESCE(SUM(ROUND(${schema.detailPenjualan.diskonSatuan} * ${schema.detailPenjualan.jumlah})), 0)`,
          jumlahTrxItem: sql<number>`COUNT(*)`,
        })
        .from(schema.detailPenjualan)
        .innerJoin(
          schema.transaksiPenjualan,
          eq(schema.detailPenjualan.transaksiId, schema.transaksiPenjualan.id),
        )
        .innerJoin(schema.barang, eq(schema.detailPenjualan.barangId, schema.barang.id))
        .where(
          and(
            eq(schema.transaksiPenjualan.status, "NORMAL"),
            inArray(schema.transaksiPenjualan.kopdesId, params.kopdesIds),
            gte(schema.transaksiPenjualan.waktuTransaksi, fromTs),
            lte(schema.transaksiPenjualan.waktuTransaksi, toTs),
          ),
        )
        .groupBy(
          schema.transaksiPenjualan.kopdesId,
          schema.detailPenjualan.barangId,
          schema.barang.komoditasReferensiId,
          schema.barang.kategori,
        ),
      params.includeKomoditasBreakdown
        ? db
            .select({
              id: schema.komoditasReferensi.id,
              kode: schema.komoditasReferensi.kode,
              namaBaku: schema.komoditasReferensi.namaBaku,
              kategori: schema.komoditasReferensi.kategori,
              satuanBaku: schema.komoditasReferensi.satuanBaku,
              isTeregulasi: schema.komoditasReferensi.isKomoditasTeregulasiDefault,
            })
            .from(schema.komoditasReferensi)
        : Promise.resolve([]),
    ]);

    return buildProductAnalyticsResult({
      fromDate: params.fromDate,
      toDate: params.toDate,
      limit: params.limit ?? 10,
      kategori: params.kategori,
      teregulasi: params.teregulasi,
      includeSlowMoving: params.includeSlowMoving,
      includeKomoditasBreakdown: params.includeKomoditasBreakdown,
      allActiveBarang: barangRows.map((b) => ({
        barang_id: b.id,
        kopdes_id: b.kopdesId,
        komoditas_id: b.komoditasId ?? null,
        kode_sku: b.kodeSku,
        nama: b.nama,
        kategori: b.kategori,
        satuan: b.satuan,
        harga_jual: Number(b.hargaJual),
        teregulasi: Boolean(b.teregulasi),
        aktif: Boolean(b.aktif),
        stok_saldo: Number(b.stokSaldo ?? 0),
        stok_minimum: Number(b.stokMinimum ?? 0),
      })),
      salesItems: itemRows.map((r) => ({
        kopdes_id: r.kopdesId,
        barang_id: r.barangId,
        komoditas_id: r.komoditasId ?? null,
        kode_sku: r.kodeSku,
        nama_barang: r.namaBarang,
        kategori: r.kategori,
        satuan: r.satuan,
        teregulasi: Boolean(r.teregulasi),
        qty_terjual: Number(r.qtyTerjual ?? 0),
        omzet_neto: Number(r.omzetNeto ?? 0),
        omzet_promo: Number(r.omzetPromo ?? 0),
        total_diskon: Number(r.totalDiskon ?? 0),
        jumlah_trx_item: Number(r.jumlahTrxItem ?? 0),
      })),
      komoditasDims: komRows.map((k) => ({
        komoditas_id: k.id,
        kode: k.kode,
        nama_baku: k.namaBaku,
        kategori: k.kategori,
        satuan_baku: k.satuanBaku,
        is_teregulasi: Boolean(k.isTeregulasi),
      })),
    });
  }

  async getPurchaseAnalytics(params: PurchaseAnalyticsQuery): Promise<PurchaseAnalyticsResult> {
    const { prevFrom, prevTo } = computePreviousDateRange(params.fromDate, params.toDate);
    if (params.kopdesIds.length === 0) {
      return buildPurchaseAnalyticsResult({
        fromDate: params.fromDate,
        toDate: params.toDate,
        prevFromDate: prevFrom,
        prevToDate: prevTo,
        granularity: params.granularity,
        limit: params.limit ?? 10,
        selectedBarangId: params.barangId,
        currentRows: [],
        prevRows: [],
        itemRows: [],
      });
    }

    const db = getInternalRwDb();
    const fetchPembDaily = async (from: string, to: string) => {
      const fromTs = new Date(`${from}T00:00:00.000Z`);
      const toTs = new Date(`${to}T23:59:59.999Z`);
      const [poRows, metricRows] = await Promise.all([
        db
          .select({
            tanggal: sql<string>`to_char(${schema.pembelian.waktuPembelian} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`,
            pemasokId: schema.pembelian.pemasokId,
            pemasokNama: schema.pemasok.nama,
            sumberBayar: schema.pembelian.sumberBayar,
            jumlahPo: sql<number>`COUNT(*)`,
            totalPembelian: sql<number>`COALESCE(SUM(${schema.pembelian.total}), 0)`,
            jumlahTanpaBukti: sql<number>`COUNT(*) FILTER (WHERE ${schema.pembelian.statusBukti} = 'TANPA_BUKTI')`,
          })
          .from(schema.pembelian)
          .innerJoin(schema.pemasok, eq(schema.pembelian.pemasokId, schema.pemasok.id))
          .where(
            and(
              inArray(schema.pembelian.kopdesId, params.kopdesIds),
              gte(schema.pembelian.waktuPembelian, fromTs),
              lte(schema.pembelian.waktuPembelian, toTs),
            ),
          )
          .groupBy(
            sql`to_char(${schema.pembelian.waktuPembelian} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`,
            schema.pembelian.pemasokId,
            schema.pemasok.nama,
            schema.pembelian.sumberBayar,
          ),
        db
          .select({
            tanggal: sql<string>`to_char(${schema.pembelian.waktuPembelian} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`,
            pemasokId: schema.pembelian.pemasokId,
            sumberBayar: schema.pembelian.sumberBayar,
            jumlahItem: sql<number>`COUNT(${schema.detailPembelian.id})`,
            jumlahMarginTipis: sql<number>`COUNT(*) FILTER (WHERE ${schema.detailPembelian.isMarginTipis} = true)`,
          })
          .from(schema.detailPembelian)
          .innerJoin(schema.pembelian, eq(schema.detailPembelian.pembelianId, schema.pembelian.id))
          .where(
            and(
              inArray(schema.pembelian.kopdesId, params.kopdesIds),
              gte(schema.pembelian.waktuPembelian, fromTs),
              lte(schema.pembelian.waktuPembelian, toTs),
            ),
          )
          .groupBy(
            sql`to_char(${schema.pembelian.waktuPembelian} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`,
            schema.pembelian.pemasokId,
            schema.pembelian.sumberBayar,
          ),
      ]);
      const mMap = new Map(
        metricRows.map((m) => [
          `${m.tanggal}|${m.pemasokId}|${m.sumberBayar}`,
          {
            item: Number(m.jumlahItem ?? 0),
            margin: Number(m.jumlahMarginTipis ?? 0),
          },
        ]),
      );
      return poRows.map((r) => {
        const m = mMap.get(`${r.tanggal}|${r.pemasokId}|${r.sumberBayar}`) ?? {
          item: 0,
          margin: 0,
        };
        return {
          tanggal: r.tanggal,
          pemasok_id: r.pemasokId,
          pemasok_nama: r.pemasokNama,
          sumber_bayar: r.sumberBayar,
          jumlah_po: Number(r.jumlahPo ?? 0),
          total_pembelian: Number(r.totalPembelian ?? 0),
          jumlah_item: m.item,
          jumlah_margin_tipis: m.margin,
          jumlah_tanpa_bukti: Number(r.jumlahTanpaBukti ?? 0),
        };
      });
    };

    const curFromTs = new Date(`${params.fromDate}T00:00:00.000Z`);
    const curToTs = new Date(`${params.toDate}T23:59:59.999Z`);

    const [currentRows, prevRows, itemRows] = await Promise.all([
      fetchPembDaily(params.fromDate, params.toDate),
      fetchPembDaily(prevFrom, prevTo),
      db
        .select({
          tanggal: sql<string>`to_char(${schema.pembelian.waktuPembelian} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`,
          barangId: schema.detailPembelian.barangId,
          namaBarang: schema.barang.nama,
          kategori: schema.barang.kategori,
          satuan: schema.barang.satuan,
          qtyDibeli: sql<number>`COALESCE(SUM(${schema.detailPembelian.jumlah}), 0)`,
          totalPembelian: sql<number>`COALESCE(SUM(${schema.detailPembelian.subtotal}), 0)`,
          hargaBeliMin: sql<number>`MIN(${schema.detailPembelian.hargaBeliSatuan})`,
          hargaBeliMax: sql<number>`MAX(${schema.detailPembelian.hargaBeliSatuan})`,
          hargaBeliAvg: sql<number>`ROUND(AVG(${schema.detailPembelian.hargaBeliSatuan}))`,
          hargaJualAkhir: sql<number>`MAX(${schema.detailPembelian.hargaJualSaatItu})`,
          jumlahMarginTipis: sql<number>`COUNT(*) FILTER (WHERE ${schema.detailPembelian.isMarginTipis} = true)`,
          jumlahBaris: sql<number>`COUNT(*)`,
        })
        .from(schema.detailPembelian)
        .innerJoin(schema.pembelian, eq(schema.detailPembelian.pembelianId, schema.pembelian.id))
        .innerJoin(schema.barang, eq(schema.detailPembelian.barangId, schema.barang.id))
        .where(
          and(
            inArray(schema.pembelian.kopdesId, params.kopdesIds),
            gte(schema.pembelian.waktuPembelian, curFromTs),
            lte(schema.pembelian.waktuPembelian, curToTs),
          ),
        )
        .groupBy(
          sql`to_char(${schema.pembelian.waktuPembelian} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`,
          schema.detailPembelian.barangId,
          schema.barang.nama,
          schema.barang.kategori,
          schema.barang.satuan,
        ),
    ]);

    return buildPurchaseAnalyticsResult({
      fromDate: params.fromDate,
      toDate: params.toDate,
      prevFromDate: prevFrom,
      prevToDate: prevTo,
      granularity: params.granularity,
      limit: params.limit ?? 10,
      selectedBarangId: params.barangId,
      currentRows,
      prevRows,
      itemRows: itemRows.map((r) => ({
        tanggal: r.tanggal,
        barang_id: r.barangId,
        nama_barang: r.namaBarang,
        kategori: r.kategori,
        satuan: r.satuan,
        qty_dibeli: Number(r.qtyDibeli ?? 0),
        total_pembelian: Number(r.totalPembelian ?? 0),
        harga_beli_min: Number(r.hargaBeliMin ?? 0),
        harga_beli_max: Number(r.hargaBeliMax ?? 0),
        harga_beli_avg: Number(r.hargaBeliAvg ?? 0),
        harga_jual_akhir: Number(r.hargaJualAkhir ?? 0),
        jumlah_margin_tipis: Number(r.jumlahMarginTipis ?? 0),
        jumlah_baris: Number(r.jumlahBaris ?? 0),
      })),
    });
  }

  private async fetchFinanceMonthlyRows(
    kopdesIds: string[],
    periodes: string[],
  ): Promise<RawFinanceMonthlyRow[]> {
    if (kopdesIds.length === 0 || periodes.length === 0) return [];
    const firstStart = monthDateBounds(periodes[0] as string).startDate;
    const lastEnd = monthDateBounds(periodes[periodes.length - 1] as string).endDate;
    const db = getInternalRwDb();

    const [pemAgg, pengAgg, rabAgg, validAgg] = await Promise.all([
      db
        .select({
          periode: sql<string>`to_char(${schema.pemasukan.tanggal}::date, 'YYYY-MM')`,
          total: sql<number>`COALESCE(SUM(${schema.pemasukan.nominal}), 0)`,
          cnt: sql<number>`COUNT(*)`,
        })
        .from(schema.pemasukan)
        .where(
          and(
            inArray(schema.pemasukan.kopdesId, kopdesIds),
            gte(schema.pemasukan.tanggal, firstStart),
            lte(schema.pemasukan.tanggal, lastEnd),
          ),
        )
        .groupBy(sql`to_char(${schema.pemasukan.tanggal}::date, 'YYYY-MM')`),
      db
        .select({
          periode: sql<string>`to_char(${schema.pengeluaran.tanggal}::date, 'YYYY-MM')`,
          kategori: schema.pengeluaran.kategori,
          total: sql<number>`COALESCE(SUM(${schema.pengeluaran.nominal}), 0)`,
          cnt: sql<number>`COUNT(*)`,
          tanpaBukti: sql<number>`COUNT(*) FILTER (WHERE ${schema.pengeluaran.entriKoreksi} = false AND ${schema.pengeluaran.statusBukti} = 'TANPA_BUKTI')`,
        })
        .from(schema.pengeluaran)
        .where(
          and(
            inArray(schema.pengeluaran.kopdesId, kopdesIds),
            gte(schema.pengeluaran.tanggal, firstStart),
            lte(schema.pengeluaran.tanggal, lastEnd),
          ),
        )
        .groupBy(
          sql`to_char(${schema.pengeluaran.tanggal}::date, 'YYYY-MM')`,
          schema.pengeluaran.kategori,
        ),
      db
        .select({
          periode: schema.anggaran.periode,
          kategori: schema.anggaran.kategori,
          total: sql<number>`COALESCE(SUM(${schema.anggaran.nominal}), 0)`,
        })
        .from(schema.anggaran)
        .where(
          and(
            inArray(schema.anggaran.kopdesId, kopdesIds),
            inArray(schema.anggaran.periode, periodes),
          ),
        )
        .groupBy(schema.anggaran.periode, schema.anggaran.kategori),
      db
        .select({
          periode: sql<string>`to_char(${schema.pengeluaran.tanggal}::date, 'YYYY-MM')`,
          kategori: schema.pengeluaran.kategori,
          validCnt: sql<number>`COUNT(DISTINCT ${schema.pengeluaran.id})`,
        })
        .from(schema.pengeluaran)
        .innerJoin(
          schema.buktiTransaksi,
          and(
            eq(schema.buktiTransaksi.statusVerifikasi, "VALID"),
            or(
              eq(schema.buktiTransaksi.pengeluaranId, schema.pengeluaran.id),
              eq(schema.buktiTransaksi.pembelianId, schema.pengeluaran.pembelianId),
            ),
          ),
        )
        .where(
          and(
            eq(schema.pengeluaran.entriKoreksi, false),
            inArray(schema.pengeluaran.kopdesId, kopdesIds),
            gte(schema.pengeluaran.tanggal, firstStart),
            lte(schema.pengeluaran.tanggal, lastEnd),
          ),
        )
        .groupBy(
          sql`to_char(${schema.pengeluaran.tanggal}::date, 'YYYY-MM')`,
          schema.pengeluaran.kategori,
        ),
    ]);

    const rows: RawFinanceMonthlyRow[] = [];
    for (const p of pemAgg) {
      rows.push({
        periode: p.periode,
        kategori: "PEMASUKAN",
        rab_nominal: 0,
        pengeluaran_nominal: 0,
        pemasukan_nominal: Number(p.total ?? 0),
        jumlah_transaksi: Number(p.cnt ?? 0),
        jumlah_tanpa_bukti: 0,
        jumlah_bukti_valid: 0,
      });
    }

    const catKeys = new Set<string>();
    const pengMap = new Map(
      pengAgg.map((r) => {
        const k = `${r.periode}|${r.kategori}`;
        catKeys.add(k);
        return [
          k,
          {
            total: Number(r.total ?? 0),
            cnt: Number(r.cnt ?? 0),
            tanpa: Number(r.tanpaBukti ?? 0),
          },
        ];
      }),
    );
    const rabMap = new Map(
      rabAgg.map((r) => {
        const k = `${r.periode}|${r.kategori}`;
        catKeys.add(k);
        return [k, Number(r.total ?? 0)];
      }),
    );
    const validMap = new Map(
      validAgg.map((r) => {
        const k = `${r.periode}|${r.kategori}`;
        catKeys.add(k);
        return [k, Number(r.validCnt ?? 0)];
      }),
    );

    for (const key of catKeys) {
      const [periode, kategori] = key.split("|");
      if (!periode || !kategori) continue;
      const pe = pengMap.get(key) ?? { total: 0, cnt: 0, tanpa: 0 };
      rows.push({
        periode,
        kategori,
        rab_nominal: rabMap.get(key) ?? 0,
        pengeluaran_nominal: pe.total,
        pemasukan_nominal: 0,
        jumlah_transaksi: pe.cnt,
        jumlah_tanpa_bukti: pe.tanpa,
        jumlah_bukti_valid: validMap.get(key) ?? 0,
      });
    }

    return rows;
  }

  async getFinanceRabAnalytics(
    params: DateRangeAnalyticsQuery,
  ): Promise<FinanceRabAnalyticsResult> {
    const periodes = buildPeriodeRange(params.fromDate, params.toDate);
    const prevPeriodes = buildPreviousPeriodeRange(periodes);
    if (params.kopdesIds.length === 0) {
      return buildFinanceRabAnalyticsResult({
        periodes,
        prevPeriodes,
        currentRows: [],
        prevRows: [],
      });
    }
    const [currentRows, prevRows] = await Promise.all([
      this.fetchFinanceMonthlyRows(params.kopdesIds, periodes),
      this.fetchFinanceMonthlyRows(params.kopdesIds, prevPeriodes),
    ]);
    return buildFinanceRabAnalyticsResult({
      periodes,
      prevPeriodes,
      currentRows,
      prevRows,
    });
  }

  async getPriceComplianceAnalytics(params: PriceComplianceQuery): Promise<PriceComplianceResult> {
    if (params.kopdesIds.length === 0) {
      return buildPriceComplianceResult({
        fromDate: params.fromDate,
        toDate: params.toDate,
        selectedKomoditasId: params.komoditasId,
        kopdesDims: [],
        komoditasDims: [],
        rows: [],
      });
    }

    const db = getInternalRwDb();
    const [kopdesDims, komRows, priceRows] = await Promise.all([
      this.fetchKopdesDims(params.kopdesIds),
      db
        .select({
          id: schema.komoditasReferensi.id,
          kode: schema.komoditasReferensi.kode,
          namaBaku: schema.komoditasReferensi.namaBaku,
          kategori: schema.komoditasReferensi.kategori,
          satuanBaku: schema.komoditasReferensi.satuanBaku,
          isTeregulasi: schema.komoditasReferensi.isKomoditasTeregulasiDefault,
        })
        .from(schema.komoditasReferensi),
      db
        .select({
          kopdesId: schema.perbandinganHarga.kopdesId,
          komoditasId: schema.perbandinganHarga.komoditasId,
          tanggal: schema.perbandinganHarga.tanggal,
          hargaKopdesBaku: schema.perbandinganHarga.hargaKopdesBaku,
          hargaPasar: schema.perbandinganHarga.hargaPasar,
          hargaAcuan: schema.perbandinganHarga.hargaAcuan,
          selisihPasarPersen: schema.perbandinganHarga.selisihPasarPersen,
          selisihAcuanPersen: schema.perbandinganHarga.selisihAcuanPersen,
          statusKewajaran: schema.perbandinganHarga.statusKewajaran,
          isStale: schema.perbandinganHarga.isStale,
        })
        .from(schema.perbandinganHarga)
        .where(
          and(
            inArray(schema.perbandinganHarga.kopdesId, params.kopdesIds),
            gte(schema.perbandinganHarga.tanggal, params.fromDate),
            lte(schema.perbandinganHarga.tanggal, params.toDate),
          ),
        ),
    ]);

    return buildPriceComplianceResult({
      fromDate: params.fromDate,
      toDate: params.toDate,
      selectedKomoditasId: params.komoditasId,
      kopdesDims,
      komoditasDims: komRows.map((k) => ({
        komoditas_id: k.id,
        kode: k.kode,
        nama_baku: k.namaBaku,
        kategori: k.kategori,
        satuan_baku: k.satuanBaku,
        is_teregulasi: Boolean(k.isTeregulasi),
      })),
      rows: priceRows.map((r) => ({
        kopdes_id: r.kopdesId,
        komoditas_id: r.komoditasId ?? null,
        tanggal: r.tanggal,
        harga_kopdes_baku: Number(r.hargaKopdesBaku),
        harga_pasar: r.hargaPasar !== null ? Number(r.hargaPasar) : null,
        harga_acuan: r.hargaAcuan !== null ? Number(r.hargaAcuan) : null,
        selisih_pasar_persen: r.selisihPasarPersen !== null ? Number(r.selisihPasarPersen) : null,
        selisih_acuan_persen: r.selisihAcuanPersen !== null ? Number(r.selisihAcuanPersen) : null,
        status_kewajaran: r.statusKewajaran,
        is_stale: Boolean(r.isStale),
      })),
    });
  }

  async getAnomalyComplianceAnalytics(
    params: DateRangeAnalyticsQuery,
  ): Promise<AnomalyComplianceResult> {
    const periodes = buildPeriodeRange(params.fromDate, params.toDate);
    const prevPeriodes = buildPreviousPeriodeRange(periodes);
    if (params.kopdesIds.length === 0 || periodes.length === 0) {
      return buildAnomalyComplianceResult({
        periodes,
        prevPeriodes,
        kopdesDims: [],
        currentAnomalies: [],
        prevAnomalyTotal: 0,
        complianceRows: [],
        prevLastComplianceRows: [],
      });
    }

    const db = getInternalRwDb();
    const curStart = new Date(`${monthDateBounds(periodes[0] as string).startDate}T00:00:00.000Z`);
    const curEnd = new Date(
      `${monthDateBounds(periodes[periodes.length - 1] as string).endDate}T23:59:59.999Z`,
    );
    const prevStart = new Date(
      `${monthDateBounds(prevPeriodes[0] as string).startDate}T00:00:00.000Z`,
    );
    const prevEnd = new Date(
      `${monthDateBounds(prevPeriodes[prevPeriodes.length - 1] as string).endDate}T23:59:59.999Z`,
    );
    const periodeAkhir = periodes[periodes.length - 1] as string;
    const prevLastPeriode =
      periodes.length >= 2
        ? (periodes[periodes.length - 2] as string)
        : (prevPeriodes[prevPeriodes.length - 1] as string);

    const allCompPeriodes = [...new Set([...periodes, prevLastPeriode])];

    const [kopdesDims, anomAgg, [prevAnomRow], existingCompRows] = await Promise.all([
      this.fetchKopdesDims(params.kopdesIds),
      db
        .select({
          periode: sql<string>`to_char(${schema.anomali.waktuDeteksi} AT TIME ZONE 'UTC', 'YYYY-MM')`,
          jenis: schema.anomali.jenis,
          keparahan: schema.anomali.keparahan,
          status: schema.anomali.status,
          jumlah: sql<number>`COUNT(*)`,
        })
        .from(schema.anomali)
        .where(
          and(
            inArray(schema.anomali.kopdesId, params.kopdesIds),
            gte(schema.anomali.waktuDeteksi, curStart),
            lte(schema.anomali.waktuDeteksi, curEnd),
          ),
        )
        .groupBy(
          sql`to_char(${schema.anomali.waktuDeteksi} AT TIME ZONE 'UTC', 'YYYY-MM')`,
          schema.anomali.jenis,
          schema.anomali.keparahan,
          schema.anomali.status,
        ),
      db
        .select({ total: count() })
        .from(schema.anomali)
        .where(
          and(
            inArray(schema.anomali.kopdesId, params.kopdesIds),
            gte(schema.anomali.waktuDeteksi, prevStart),
            lte(schema.anomali.waktuDeteksi, prevEnd),
          ),
        ),
      db
        .select({
          kopdesId: schema.indikatorKepatuhan.kopdesId,
          periode: schema.indikatorKepatuhan.periode,
          skorTotal: schema.indikatorKepatuhan.skorTotal,
          kategori: schema.indikatorKepatuhan.kategori,
          skorBukti: schema.indikatorKepatuhan.skorBukti,
          skorSinkron: schema.indikatorKepatuhan.skorSinkron,
          skorAnomali: schema.indikatorKepatuhan.skorAnomali,
          skorRab: schema.indikatorKepatuhan.skorRab,
        })
        .from(schema.indikatorKepatuhan)
        .where(
          and(
            inArray(schema.indikatorKepatuhan.kopdesId, params.kopdesIds),
            inArray(schema.indikatorKepatuhan.periode, allCompPeriodes),
          ),
        ),
    ]);

    const mappedComp = existingCompRows.map((r) => ({
      kopdes_id: r.kopdesId,
      periode: r.periode,
      skor_total: Number(r.skorTotal),
      kategori: r.kategori,
      skor_bukti: Number(r.skorBukti),
      skor_sinkron: Number(r.skorSinkron),
      skor_anomali: Number(r.skorAnomali),
      skor_rab: Number(r.skorRab),
    }));

    // Pastikan periode terakhir selalu memiliki skor kepatuhan untuk semua Kopdes
    const hasAkhir = new Set(
      mappedComp.filter((r) => r.periode === periodeAkhir).map((r) => r.kopdes_id),
    );
    const missingAkhir = params.kopdesIds.filter((id) => !hasAkhir.has(id));
    if (missingAkhir.length > 0 && missingAkhir.length <= 50) {
      const computed = await Promise.all(
        missingAkhir.map((kopdesId) =>
          calculateAndPersistCompliance(db, { kopdesId, periode: periodeAkhir }),
        ),
      );
      for (const c of computed) {
        mappedComp.push({
          kopdes_id: c.kopdes_id,
          periode: c.periode,
          skor_total: c.skor_total,
          kategori: c.kategori,
          skor_bukti: c.skor_bukti,
          skor_sinkron: c.skor_sinkron,
          skor_anomali: c.skor_anomali,
          skor_rab: c.skor_rab,
        });
      }
    }

    const periodeSet = new Set(periodes);
    return buildAnomalyComplianceResult({
      periodes,
      prevPeriodes,
      kopdesDims,
      currentAnomalies: anomAgg.map((r) => ({
        periode: r.periode,
        jenis: r.jenis,
        keparahan: r.keparahan,
        status: r.status,
        jumlah: Number(r.jumlah ?? 0),
      })),
      prevAnomalyTotal: Number(prevAnomRow?.total ?? 0),
      complianceRows: mappedComp.filter((r) => periodeSet.has(r.periode)),
      prevLastComplianceRows: mappedComp.filter((r) => r.periode === prevLastPeriode),
    });
  }
}
