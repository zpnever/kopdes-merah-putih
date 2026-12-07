import { getInternalRwDb, schema } from "@kopdes/db/internal";
import type { StatusAnomali, TingkatKeparahan } from "@kopdes/shared/enums";
import { hitungRealisasiAnggaran } from "@kopdes/shared/rules";
import { and, asc, count, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { monthDateBounds } from "../../modules/anomali/detector.ts";
import { calculateAndPersistCompliance } from "../../modules/kepatuhan/service.ts";
import type {
  AnalyticsRepository,
  AnomalySummaryQuery,
  AnomalySummaryStats,
  FinanceTrendPoint,
  FinanceTrendQuery,
  KopdesComparisonRow,
  NationalCompareQuery,
  PaginatedAnalyticsResult,
  PriceTrendPoint,
  PublicTrendQuery,
} from "./interface.ts";

function buildMonthSequence(endPeriode: string, months: number): string[] {
  const [yStr, mStr] = endPeriode.split("-");
  const baseYear = Number(yStr);
  const baseMonth = Number(mStr); // 1..12
  const out: string[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const dt = new Date(Date.UTC(baseYear, baseMonth - 1 - i, 1));
    const yy = dt.getUTCFullYear();
    const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
    out.push(`${yy}-${mm}`);
  }
  return out;
}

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
}
