import type { KategoriKepatuhan, StatusAnomali, TingkatKeparahan } from "@kopdes/shared/enums";
import { hitungRealisasiAnggaran } from "@kopdes/shared/rules";
import {
  type ClickHouseParamValue,
  type ClickHousePublicOptions,
  queryPublicClickHouse,
  roundAvgHalfUp,
} from "../../lib/clickhouse-public.ts";
import {
  type ClickHouseClientOptions,
  queryInternalClickHouse,
  toClickHouseDateTime64,
} from "../../lib/clickhouse.ts";
import { ensureClickHouseAnalyticsSchema } from "../../modules/olap/schema.ts";
import {
  type RawKomoditasDim,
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

export interface ClickHouseAnalyticsOptions {
  publicOptions?: ClickHousePublicOptions;
  internalOptions?: ClickHouseClientOptions;
}

/**
 * Implementasi OLAP `AnalyticsRepository` berbasis ClickHouse 24.8 (Phase 6 — P6-03).
 *
 * Isolasi BR-10:
 * - `getPublicPriceTrends` membaca `analytics_public.fact_harga_harian` memakai role
 *   read-only `kopdes_ch_public_ro`.
 * - Metode internal membaca `analytics_internal.*` memakai `kopdes_ch_app_rw` setelah
 *   RBAC & scope wilayah divalidasi di middleware API.
 *
 * Seluruh kueri memakai `argMax(..., version_col)` agar deterministik & 100% parity
 * dengan `PostgresAnalyticsRepository` bahkan sebelum background merge ClickHouse selesai.
 */
export class ClickHouseAnalyticsRepository implements AnalyticsRepository {
  private readonly publicOpts?: ClickHousePublicOptions;
  private readonly internalOpts?: ClickHouseClientOptions;

  constructor(options?: ClickHouseAnalyticsOptions) {
    this.publicOpts = options?.publicOptions;
    this.internalOpts = options?.internalOptions;
  }

  async getPublicPriceTrends(params: PublicTrendQuery): Promise<PriceTrendPoint[]> {
    const queryParams: Record<string, ClickHouseParamValue> = {
      fromDate: params.fromDate,
      toDate: params.toDate,
    };
    const innerWhere = ["tanggal >= {fromDate:Date}", "tanggal <= {toDate:Date}"];
    if (params.barangId) {
      innerWhere.push("barang_id = {barangId:UUID}");
      queryParams.barangId = params.barangId;
    }
    if (params.kopdesId) {
      innerWhere.push("kopdes_id = {kopdesId:UUID}");
      queryParams.kopdesId = params.kopdesId;
    }
    const wilayahCode = params.wilayahKode?.trim();
    if (wilayahCode && wilayahCode !== "00") {
      if (wilayahCode.length === 2) {
        innerWhere.push("provinsi_kode = {wilayahKode:String}");
      } else {
        innerWhere.push("kab_kota_kode = {wilayahKode:String}");
      }
      queryParams.wilayahKode = wilayahCode;
    }

    const outerWhere: string[] = [];
    if (params.komoditasId) {
      outerWhere.push("latest_komoditas_id = {komoditasId:UUID}");
      queryParams.komoditasId = params.komoditasId;
    }

    const rows = await queryPublicClickHouse<{
      tanggal_str: string;
      sum_kopdes: string | number;
      cnt_kopdes: string | number;
      sum_pasar: string | number;
      cnt_pasar: string | number;
      sum_acuan: string | number;
      cnt_acuan: string | number;
      status_kewajaran: string | null;
      is_stale: string | number;
    }>(
      `
      SELECT
        toString(tanggal) AS tanggal_str,
        sum(latest_kopdes) AS sum_kopdes,
        count() AS cnt_kopdes,
        sumIf(assumeNotNull(latest_pasar), isNotNull(latest_pasar)) AS sum_pasar,
        countIf(isNotNull(latest_pasar)) AS cnt_pasar,
        sumIf(assumeNotNull(latest_acuan), isNotNull(latest_acuan)) AS sum_acuan,
        countIf(isNotNull(latest_acuan)) AS cnt_acuan,
        max(latest_status) AS status_kewajaran,
        max(latest_stale) AS is_stale
      FROM (
        SELECT
          barang_id,
          tanggal,
          argMax(komoditas_id, waktu_pembaruan) AS latest_komoditas_id,
          argMax(harga_kopdes_baku, waktu_pembaruan) AS latest_kopdes,
          argMax(harga_pasar, waktu_pembaruan) AS latest_pasar,
          argMax(harga_acuan, waktu_pembaruan) AS latest_acuan,
          argMax(status_kewajaran, waktu_pembaruan) AS latest_status,
          argMax(is_stale, waktu_pembaruan) AS latest_stale
        FROM analytics_public.fact_harga_harian
        WHERE ${innerWhere.join(" AND ")}
        GROUP BY barang_id, tanggal
      )
      ${outerWhere.length > 0 ? `WHERE ${outerWhere.join(" AND ")}` : ""}
      GROUP BY tanggal
      ORDER BY tanggal ASC
      `,
      queryParams,
      this.publicOpts,
    );

    return rows.map((r) => ({
      tanggal: r.tanggal_str,
      harga_kopdes_baku: roundAvgHalfUp(Number(r.sum_kopdes), Number(r.cnt_kopdes)),
      harga_pasar: roundAvgHalfUp(Number(r.sum_pasar), Number(r.cnt_pasar)),
      harga_acuan: roundAvgHalfUp(Number(r.sum_acuan), Number(r.cnt_acuan)),
      status_kewajaran: r.status_kewajaran,
      is_stale: Boolean(Number(r.is_stale)),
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

    const rows = await queryInternalClickHouse<{
      periode_str: string;
      total_pemasukan: string | number;
      total_pengeluaran: string | number;
    }>(
      `
      SELECT
        periode_str,
        sum(latest_pem) AS total_pemasukan,
        sum(latest_peng) AS total_pengeluaran
      FROM (
        SELECT
          kopdes_id,
          toString(periode) AS periode_str,
          kategori,
          argMax(pemasukan_nominal, updated_at) AS latest_pem,
          argMax(pengeluaran_nominal, updated_at) AS latest_peng
        FROM analytics_internal.fact_keuangan_bulanan
        WHERE kopdes_id IN {kopdesIds:Array(UUID)}
          AND toString(periode) IN {periodes:Array(String)}
        GROUP BY kopdes_id, periode, kategori
      )
      GROUP BY periode_str
      ORDER BY periode_str ASC
      `,
      {
        kopdesIds: params.kopdesIds,
        periodes,
      },
      this.internalOpts,
    );

    const rowMap = new Map(
      rows.map((r) => [
        r.periode_str,
        {
          pem: Number(r.total_pemasukan ?? 0),
          peng: Number(r.total_pengeluaran ?? 0),
        },
      ]),
    );

    return periodes.map((p) => {
      const entry = rowMap.get(p) ?? { pem: 0, peng: 0 };
      return {
        periode: p,
        total_pemasukan: entry.pem,
        total_pengeluaran: entry.peng,
        saldo_periode: entry.pem - entry.peng,
      };
    });
  }

  async getNationalKopdesComparison(
    params: NationalCompareQuery,
  ): Promise<PaginatedAnalyticsResult<KopdesComparisonRow>> {
    if (params.kopdesIds.length === 0) {
      return { items: [], total: 0, page: params.page, limit: params.limit };
    }

    const [kopdesRows, keuRows, anomRows, kepRows] = await Promise.all([
      queryInternalClickHouse<{
        kopdes_id_str: string;
        latest_kode: string;
        latest_nama: string;
        latest_provinsi_kode: string;
        latest_provinsi_nama: string;
        latest_kab_kota_kode: string;
        latest_kab_kota_nama: string;
      }>(
        `
        SELECT
          toString(kopdes_id) AS kopdes_id_str,
          argMax(kode, updated_at) AS latest_kode,
          argMax(nama, updated_at) AS latest_nama,
          argMax(provinsi_kode, updated_at) AS latest_provinsi_kode,
          argMax(provinsi_nama, updated_at) AS latest_provinsi_nama,
          argMax(kab_kota_kode, updated_at) AS latest_kab_kota_kode,
          argMax(kab_kota_nama, updated_at) AS latest_kab_kota_nama
        FROM analytics_internal.dim_kopdes
        WHERE kopdes_id IN {kopdesIds:Array(UUID)}
        GROUP BY kopdes_id
        `,
        { kopdesIds: params.kopdesIds },
        this.internalOpts,
      ),
      queryInternalClickHouse<{
        kopdes_id_str: string;
        total_pemasukan: string | number;
        total_pengeluaran: string | number;
        total_anggaran: string | number;
      }>(
        `
        SELECT
          kopdes_id_str,
          sum(latest_pem) AS total_pemasukan,
          sum(latest_peng) AS total_pengeluaran,
          sum(latest_rab) AS total_anggaran
        FROM (
          SELECT
            toString(kopdes_id) AS kopdes_id_str,
            kategori,
            argMax(pemasukan_nominal, updated_at) AS latest_pem,
            argMax(pengeluaran_nominal, updated_at) AS latest_peng,
            argMax(rab_nominal, updated_at) AS latest_rab
          FROM analytics_internal.fact_keuangan_bulanan
          WHERE kopdes_id IN {kopdesIds:Array(UUID)}
            AND toString(periode) = {periode:String}
          GROUP BY kopdes_id, kategori
        )
        GROUP BY kopdes_id_str
        `,
        { kopdesIds: params.kopdesIds, periode: params.periode },
        this.internalOpts,
      ),
      queryInternalClickHouse<{
        kopdes_id_str: string;
        terbuka: string | number;
        tinggi: string | number;
      }>(
        `
        SELECT
          kopdes_id_str,
          sumIf(latest_jumlah, status IN ('BARU', 'DITINJAU', 'DALAM_PEMERIKSAAN')) AS terbuka,
          sumIf(latest_jumlah, status IN ('BARU', 'DITINJAU', 'DALAM_PEMERIKSAAN') AND keparahan = 'TINGGI') AS tinggi
        FROM (
          SELECT
            toString(kopdes_id) AS kopdes_id_str,
            periode,
            jenis,
            keparahan,
            status,
            argMax(jumlah, updated_at) AS latest_jumlah
          FROM analytics_internal.fact_anomali_ringkas
          WHERE kopdes_id IN {kopdesIds:Array(UUID)}
          GROUP BY kopdes_id, periode, jenis, keparahan, status
        )
        GROUP BY kopdes_id_str
        `,
        { kopdesIds: params.kopdesIds },
        this.internalOpts,
      ),
      queryInternalClickHouse<{
        kopdes_id_str: string;
        latest_skor: string | number;
        latest_kategori: string;
      }>(
        `
        SELECT
          toString(kopdes_id) AS kopdes_id_str,
          argMax(skor_total, dihitung_pada) AS latest_skor,
          argMax(kategori, dihitung_pada) AS latest_kategori
        FROM analytics_internal.fact_kepatuhan_bulanan
        WHERE kopdes_id IN {kopdesIds:Array(UUID)}
          AND toString(periode) = {periode:String}
        GROUP BY kopdes_id
        `,
        { kopdesIds: params.kopdesIds, periode: params.periode },
        this.internalOpts,
      ),
    ]);

    const keuMap = new Map(
      keuRows.map((r) => [
        r.kopdes_id_str,
        {
          pem: Number(r.total_pemasukan ?? 0),
          peng: Number(r.total_pengeluaran ?? 0),
          rab: Number(r.total_anggaran ?? 0),
        },
      ]),
    );
    const anomMap = new Map(
      anomRows.map((r) => [
        r.kopdes_id_str,
        { terbuka: Number(r.terbuka ?? 0), tinggi: Number(r.tinggi ?? 0) },
      ]),
    );
    const kepMap = new Map(
      kepRows.map((r) => [
        r.kopdes_id_str,
        {
          skor_total: Math.round(Number(r.latest_skor ?? 100) * 100) / 100,
          kategori: r.latest_kategori as KategoriKepatuhan,
        },
      ]),
    );

    const rows: KopdesComparisonRow[] = kopdesRows.map((k) => {
      const keu = keuMap.get(k.kopdes_id_str) ?? { pem: 0, peng: 0, rab: 0 };
      const an = anomMap.get(k.kopdes_id_str) ?? { terbuka: 0, tinggi: 0 };
      const comp = kepMap.get(k.kopdes_id_str) ?? {
        skor_total: 100,
        kategori: "PATUH" as KategoriKepatuhan,
      };

      return {
        kopdes_id: k.kopdes_id_str,
        kode: k.latest_kode,
        nama: k.latest_nama,
        provinsi_kode: k.latest_provinsi_kode,
        provinsi_nama: k.latest_provinsi_nama,
        kab_kota_kode: k.latest_kab_kota_kode,
        kab_kota_nama: k.latest_kab_kota_nama,
        total_pemasukan: keu.pem,
        total_pengeluaran: keu.peng,
        saldo_periode: keu.pem - keu.peng,
        total_anggaran: keu.rab,
        realisasi_persen: hitungRealisasiAnggaran(keu.peng, keu.rab > 0 ? keu.rab : null),
        anomali_terbuka: an.terbuka,
        anomali_tinggi: an.tinggi,
        skor_kepatuhan: comp.skor_total,
        kategori_kepatuhan: comp.kategori,
      };
    });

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

    let rows: Array<{ status: string; keparahan: string; total: string | number }>;

    if (params.from || params.to) {
      const qParams: Record<string, ClickHouseParamValue> = {
        kopdesIds: params.kopdesIds,
      };
      const timeConds: string[] = [];
      if (params.from) {
        timeConds.push("waktu_deteksi >= parseDateTime64BestEffort({fromTs:String}, 3, 'UTC')");
        qParams.fromTs = toClickHouseDateTime64(params.from);
      }
      if (params.to) {
        timeConds.push("waktu_deteksi <= parseDateTime64BestEffort({toTs:String}, 3, 'UTC')");
        qParams.toTs = toClickHouseDateTime64(params.to);
      }

      rows = await queryInternalClickHouse<{
        status: string;
        keparahan: string;
        total: string | number;
      }>(
        `
        SELECT
          latest_status AS status,
          latest_keparahan AS keparahan,
          count() AS total
        FROM (
          SELECT
            anomali_id,
            argMax(status, updated_at) AS latest_status,
            argMax(keparahan, updated_at) AS latest_keparahan,
            argMax(waktu_deteksi, updated_at) AS latest_waktu
          FROM analytics_internal.fact_anomali_events
          WHERE kopdes_id IN {kopdesIds:Array(UUID)}
          GROUP BY anomali_id
        )
        WHERE ${timeConds.map((c) => c.replace("waktu_deteksi", "latest_waktu")).join(" AND ")}
        GROUP BY latest_status, latest_keparahan
        `,
        qParams,
        this.internalOpts,
      );
    } else {
      rows = await queryInternalClickHouse<{
        status: string;
        keparahan: string;
        total: string | number;
      }>(
        `
        SELECT
          status,
          keparahan,
          sum(latest_jumlah) AS total
        FROM (
          SELECT
            kopdes_id,
            periode,
            jenis,
            keparahan,
            status,
            argMax(jumlah, updated_at) AS latest_jumlah
          FROM analytics_internal.fact_anomali_ringkas
          WHERE kopdes_id IN {kopdesIds:Array(UUID)}
          GROUP BY kopdes_id, periode, jenis, keparahan, status
        )
        WHERE latest_jumlah > 0
        GROUP BY status, keparahan
        `,
        { kopdesIds: params.kopdesIds },
        this.internalOpts,
      );
    }

    let total = 0;
    let terbuka = 0;
    let terbukaTinggi = 0;
    for (const r of rows) {
      const n = Number(r.total);
      const st = r.status as StatusAnomali;
      const kp = r.keparahan as TingkatKeparahan;
      total += n;
      if (st in byStatus) byStatus[st] += n;
      if (kp in byKeparahan) byKeparahan[kp] += n;
      if (st === "BARU" || st === "DITINJAU" || st === "DALAM_PEMERIKSAAN") {
        terbuka += n;
        if (kp === "TINGGI") terbukaTinggi += n;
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
    const rows = await queryInternalClickHouse<{
      kopdes_id_str: string;
      latest_kode: string;
      latest_nama: string;
      latest_provinsi_kode: string;
      latest_provinsi_nama: string;
      latest_kab_kota_kode: string;
      latest_kab_kota_nama: string;
    }>(
      `
      SELECT
        toString(kopdes_id) AS kopdes_id_str,
        argMax(kode, updated_at) AS latest_kode,
        argMax(nama, updated_at) AS latest_nama,
        argMax(provinsi_kode, updated_at) AS latest_provinsi_kode,
        argMax(provinsi_nama, updated_at) AS latest_provinsi_nama,
        argMax(kab_kota_kode, updated_at) AS latest_kab_kota_kode,
        argMax(kab_kota_nama, updated_at) AS latest_kab_kota_nama
      FROM analytics_internal.dim_kopdes
      WHERE kopdes_id IN {kopdesIds:Array(UUID)}
      GROUP BY kopdes_id
      `,
      { kopdesIds },
      this.internalOpts,
    );
    return rows.map((k) => ({
      kopdes_id: k.kopdes_id_str,
      kode: k.latest_kode,
      nama: k.latest_nama,
      provinsi_kode: k.latest_provinsi_kode,
      provinsi_nama: k.latest_provinsi_nama,
      kab_kota_kode: k.latest_kab_kota_kode,
      kab_kota_nama: k.latest_kab_kota_nama,
    }));
  }

  private async fetchKomoditasDims(): Promise<RawKomoditasDim[]> {
    const rows = await queryInternalClickHouse<{
      komoditas_id_str: string;
      kode: string;
      nama_baku: string;
      kategori: string;
      satuan_baku: string;
      is_teregulasi: string | number;
    }>(
      `
      SELECT
        toString(komoditas_id) AS komoditas_id_str,
        argMax(kode, updated_at) AS kode,
        argMax(nama_baku, updated_at) AS nama_baku,
        argMax(kategori, updated_at) AS kategori,
        argMax(satuan_baku, updated_at) AS satuan_baku,
        argMax(is_teregulasi, updated_at) AS is_teregulasi
      FROM analytics_internal.dim_komoditas
      GROUP BY komoditas_id
      `,
      {},
      this.internalOpts,
    );
    return rows.map((k) => ({
      komoditas_id: k.komoditas_id_str,
      kode: k.kode,
      nama_baku: k.nama_baku,
      kategori: k.kategori,
      satuan_baku: k.satuan_baku,
      is_teregulasi: Boolean(Number(k.is_teregulasi)),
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

    await ensureClickHouseAnalyticsSchema(this.internalOpts);

    const fetchSalesRange = (fromDate: string, toDate: string) =>
      queryInternalClickHouse<{
        kopdes_id_str: string;
        tanggal_str: string;
        metode_bayar: string;
        jumlah_trx: string | number;
        jumlah_void: string | number;
        jumlah_override: string | number;
        omzet_neto: string | number;
        total_diskon: string | number;
        total_ppn: string | number;
      }>(
        `
        SELECT
          toString(kopdes_id) AS kopdes_id_str,
          toString(tanggal) AS tanggal_str,
          metode_bayar,
          argMax(jumlah_trx, updated_at) AS jumlah_trx,
          argMax(jumlah_void, updated_at) AS jumlah_void,
          argMax(jumlah_override, updated_at) AS jumlah_override,
          argMax(omzet_neto, updated_at) AS omzet_neto,
          argMax(total_diskon, updated_at) AS total_diskon,
          argMax(total_ppn, updated_at) AS total_ppn
        FROM analytics_internal.fact_penjualan_harian
        WHERE kopdes_id IN {kopdesIds:Array(UUID)}
          AND tanggal >= {fromDate:Date}
          AND tanggal <= {toDate:Date}
        GROUP BY kopdes_id, tanggal, metode_bayar
        `,
        { kopdesIds: params.kopdesIds, fromDate, toDate },
        this.internalOpts,
      );

    const [kopdesDims, curSales, prevSales, curPemb, prevPembRows] = await Promise.all([
      params.includeRegionalBreakdown
        ? this.fetchKopdesDims(params.kopdesIds)
        : Promise.resolve([]),
      fetchSalesRange(params.fromDate, params.toDate),
      fetchSalesRange(prevFrom, prevTo),
      queryInternalClickHouse<{
        kopdes_id_str: string;
        tanggal_str: string;
        total_pembelian: string | number;
      }>(
        `
        SELECT
          kopdes_id_str,
          tanggal_str,
          sum(latest_total) AS total_pembelian
        FROM (
          SELECT
            toString(kopdes_id) AS kopdes_id_str,
            toString(tanggal) AS tanggal_str,
            pemasok_id,
            sumber_bayar,
            argMax(total_pembelian, updated_at) AS latest_total
          FROM analytics_internal.fact_pembelian_harian
          WHERE kopdes_id IN {kopdesIds:Array(UUID)}
            AND tanggal >= {fromDate:Date}
            AND tanggal <= {toDate:Date}
          GROUP BY kopdes_id, tanggal, pemasok_id, sumber_bayar
        )
        GROUP BY kopdes_id_str, tanggal_str
        `,
        { kopdesIds: params.kopdesIds, fromDate: params.fromDate, toDate: params.toDate },
        this.internalOpts,
      ),
      queryInternalClickHouse<{ total: string | number }>(
        `
        SELECT sum(latest_total) AS total
        FROM (
          SELECT
            kopdes_id,
            tanggal,
            pemasok_id,
            sumber_bayar,
            argMax(total_pembelian, updated_at) AS latest_total
          FROM analytics_internal.fact_pembelian_harian
          WHERE kopdes_id IN {kopdesIds:Array(UUID)}
            AND tanggal >= {fromDate:Date}
            AND tanggal <= {toDate:Date}
          GROUP BY kopdes_id, tanggal, pemasok_id, sumber_bayar
        )
        `,
        { kopdesIds: params.kopdesIds, fromDate: prevFrom, toDate: prevTo },
        this.internalOpts,
      ),
    ]);

    const mapSales = (rows: typeof curSales) =>
      rows.map((r) => ({
        kopdes_id: r.kopdes_id_str,
        tanggal: r.tanggal_str,
        metode_bayar: r.metode_bayar,
        jumlah_trx: Number(r.jumlah_trx ?? 0),
        jumlah_void: Number(r.jumlah_void ?? 0),
        jumlah_override: Number(r.jumlah_override ?? 0),
        omzet_neto: Number(r.omzet_neto ?? 0),
        total_diskon: Number(r.total_diskon ?? 0),
        total_ppn: Number(r.total_ppn ?? 0),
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
        kopdes_id: p.kopdes_id_str,
        tanggal: p.tanggal_str,
        total_pembelian: Number(p.total_pembelian ?? 0),
      })),
      prevPurchaseTotal: Number(prevPembRows[0]?.total ?? 0),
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

    await ensureClickHouseAnalyticsSchema(this.internalOpts);

    const rows = await queryInternalClickHouse<{
      hari_minggu: string | number;
      jam_lokal: string | number;
      jumlah_trx: string | number;
      omzet_neto: string | number;
    }>(
      `
      SELECT
        latest_hari AS hari_minggu,
        jam_lokal,
        sum(latest_trx) AS jumlah_trx,
        sum(latest_omzet) AS omzet_neto
      FROM (
        SELECT
          kopdes_id,
          tanggal,
          jam_lokal,
          argMax(hari_minggu, updated_at) AS latest_hari,
          argMax(jumlah_trx, updated_at) AS latest_trx,
          argMax(omzet_neto, updated_at) AS latest_omzet
        FROM analytics_internal.fact_penjualan_jam
        WHERE kopdes_id IN {kopdesIds:Array(UUID)}
          AND tanggal >= {fromDate:Date}
          AND tanggal <= {toDate:Date}
        GROUP BY kopdes_id, tanggal, jam_lokal
      )
      WHERE latest_trx > 0
      GROUP BY latest_hari, jam_lokal
      `,
      { kopdesIds: params.kopdesIds, fromDate: params.fromDate, toDate: params.toDate },
      this.internalOpts,
    );

    return buildTimePatternAnalyticsResult({
      fromDate: params.fromDate,
      toDate: params.toDate,
      rows: rows.map((r) => ({
        hari_minggu: Number(r.hari_minggu),
        jam_lokal: Number(r.jam_lokal),
        jumlah_trx: Number(r.jumlah_trx ?? 0),
        omzet_neto: Number(r.omzet_neto ?? 0),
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

    await ensureClickHouseAnalyticsSchema(this.internalOpts);

    const [barangRows, itemRows, komoditasDims] = await Promise.all([
      queryInternalClickHouse<{
        barang_id_str: string;
        kopdes_id_str: string;
        komoditas_id_str: string | null;
        kode_sku: string;
        nama: string;
        kategori: string;
        satuan: string;
        harga_jual: string | number;
        teregulasi: string | number;
        aktif: string | number;
        stok_saldo: string | number;
        stok_minimum: string | number;
      }>(
        `
        SELECT
          barang_id_str,
          kopdes_id_str,
          komoditas_id_str,
          kode_sku,
          nama,
          kategori,
          satuan,
          harga_jual,
          teregulasi,
          aktif,
          stok_saldo,
          stok_minimum
        FROM (
          SELECT
            toString(barang_id) AS barang_id_str,
            toString(kopdes_id) AS kopdes_id_str,
            if(isNull(argMax(komoditas_id, updated_at)), NULL, toString(assumeNotNull(argMax(komoditas_id, updated_at)))) AS komoditas_id_str,
            argMax(kode_sku, updated_at) AS kode_sku,
            argMax(nama, updated_at) AS nama,
            argMax(kategori, updated_at) AS kategori,
            argMax(satuan, updated_at) AS satuan,
            argMax(harga_jual, updated_at) AS harga_jual,
            argMax(teregulasi, updated_at) AS teregulasi,
            argMax(aktif, updated_at) AS aktif,
            argMax(stok_saldo, updated_at) AS stok_saldo,
            argMax(stok_minimum, updated_at) AS stok_minimum
          FROM analytics_internal.dim_barang
          WHERE kopdes_id IN {kopdesIds:Array(UUID)}
          GROUP BY kopdes_id, barang_id
        )
        WHERE aktif = 1
        `,
        { kopdesIds: params.kopdesIds },
        this.internalOpts,
      ),
      queryInternalClickHouse<{
        kopdes_id_str: string;
        barang_id_str: string;
        komoditas_id_str: string | null;
        kode_sku: string;
        nama_barang: string;
        kategori: string;
        satuan: string;
        teregulasi: string | number;
        qty_terjual: string | number;
        omzet_neto: string | number;
        omzet_promo: string | number;
        total_diskon: string | number;
        jumlah_trx_item: string | number;
      }>(
        `
        SELECT
          kopdes_id_str,
          barang_id_str,
          any(latest_komoditas) AS komoditas_id_str,
          max(latest_sku) AS kode_sku,
          max(latest_nama) AS nama_barang,
          any(latest_kategori) AS kategori,
          max(latest_satuan) AS satuan,
          max(latest_teregulasi) AS teregulasi,
          sum(latest_qty) AS qty_terjual,
          sum(latest_omzet) AS omzet_neto,
          sum(latest_omzet_promo) AS omzet_promo,
          sum(latest_diskon) AS total_diskon,
          sum(latest_trx_item) AS jumlah_trx_item
        FROM (
          SELECT
            toString(kopdes_id) AS kopdes_id_str,
            toString(barang_id) AS barang_id_str,
            tanggal,
            if(isNull(argMax(komoditas_id, updated_at)), NULL, toString(assumeNotNull(argMax(komoditas_id, updated_at)))) AS latest_komoditas,
            argMax(kode_sku, updated_at) AS latest_sku,
            argMax(nama_barang, updated_at) AS latest_nama,
            argMax(kategori, updated_at) AS latest_kategori,
            argMax(satuan, updated_at) AS latest_satuan,
            argMax(teregulasi, updated_at) AS latest_teregulasi,
            argMax(qty_terjual, updated_at) AS latest_qty,
            argMax(omzet_neto, updated_at) AS latest_omzet,
            argMax(omzet_promo, updated_at) AS latest_omzet_promo,
            argMax(total_diskon, updated_at) AS latest_diskon,
            argMax(jumlah_trx_item, updated_at) AS latest_trx_item
          FROM analytics_internal.fact_penjualan_item_harian
          WHERE kopdes_id IN {kopdesIds:Array(UUID)}
            AND tanggal >= {fromDate:Date}
            AND tanggal <= {toDate:Date}
          GROUP BY kopdes_id, tanggal, barang_id
        )
        WHERE latest_qty > 0
        GROUP BY kopdes_id_str, barang_id_str
        `,
        { kopdesIds: params.kopdesIds, fromDate: params.fromDate, toDate: params.toDate },
        this.internalOpts,
      ),
      params.includeKomoditasBreakdown ? this.fetchKomoditasDims() : Promise.resolve([]),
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
        barang_id: b.barang_id_str,
        kopdes_id: b.kopdes_id_str,
        komoditas_id: b.komoditas_id_str ?? null,
        kode_sku: b.kode_sku,
        nama: b.nama,
        kategori: b.kategori,
        satuan: b.satuan,
        harga_jual: Number(b.harga_jual ?? 0),
        teregulasi: Boolean(Number(b.teregulasi)),
        aktif: Boolean(Number(b.aktif)),
        stok_saldo: Number(b.stok_saldo ?? 0),
        stok_minimum: Number(b.stok_minimum ?? 0),
      })),
      salesItems: itemRows.map((r) => ({
        kopdes_id: r.kopdes_id_str,
        barang_id: r.barang_id_str,
        komoditas_id: r.komoditas_id_str ?? null,
        kode_sku: r.kode_sku,
        nama_barang: r.nama_barang,
        kategori: r.kategori,
        satuan: r.satuan,
        teregulasi: Boolean(Number(r.teregulasi)),
        qty_terjual: Number(r.qty_terjual ?? 0),
        omzet_neto: Number(r.omzet_neto ?? 0),
        omzet_promo: Number(r.omzet_promo ?? 0),
        total_diskon: Number(r.total_diskon ?? 0),
        jumlah_trx_item: Number(r.jumlah_trx_item ?? 0),
      })),
      komoditasDims,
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

    await ensureClickHouseAnalyticsSchema(this.internalOpts);

    const fetchPembRange = (fromDate: string, toDate: string) =>
      queryInternalClickHouse<{
        tanggal_str: string;
        pemasok_id_str: string;
        pemasok_nama: string;
        sumber_bayar: string;
        jumlah_po: string | number;
        total_pembelian: string | number;
        jumlah_item: string | number;
        jumlah_margin_tipis: string | number;
        jumlah_tanpa_bukti: string | number;
      }>(
        `
        SELECT
          toString(tanggal) AS tanggal_str,
          toString(pemasok_id) AS pemasok_id_str,
          argMax(pemasok_nama, updated_at) AS pemasok_nama,
          sumber_bayar,
          argMax(jumlah_po, updated_at) AS jumlah_po,
          argMax(total_pembelian, updated_at) AS total_pembelian,
          argMax(jumlah_item, updated_at) AS jumlah_item,
          argMax(jumlah_margin_tipis, updated_at) AS jumlah_margin_tipis,
          argMax(jumlah_tanpa_bukti, updated_at) AS jumlah_tanpa_bukti
        FROM analytics_internal.fact_pembelian_harian
        WHERE kopdes_id IN {kopdesIds:Array(UUID)}
          AND tanggal >= {fromDate:Date}
          AND tanggal <= {toDate:Date}
        GROUP BY kopdes_id, tanggal, pemasok_id, sumber_bayar
        `,
        { kopdesIds: params.kopdesIds, fromDate, toDate },
        this.internalOpts,
      );

    const [curRows, prevRows, itemRows] = await Promise.all([
      fetchPembRange(params.fromDate, params.toDate),
      fetchPembRange(prevFrom, prevTo),
      queryInternalClickHouse<{
        tanggal_str: string;
        barang_id_str: string;
        nama_barang: string;
        kategori: string;
        satuan: string;
        qty_dibeli: string | number;
        total_pembelian: string | number;
        harga_beli_min: string | number;
        harga_beli_max: string | number;
        harga_beli_avg: string | number;
        harga_jual_akhir: string | number;
        jumlah_margin_tipis: string | number;
        jumlah_baris: string | number;
      }>(
        `
        SELECT
          toString(tanggal) AS tanggal_str,
          toString(barang_id) AS barang_id_str,
          argMax(nama_barang, updated_at) AS nama_barang,
          argMax(kategori, updated_at) AS kategori,
          argMax(satuan, updated_at) AS satuan,
          argMax(qty_dibeli, updated_at) AS qty_dibeli,
          argMax(total_pembelian, updated_at) AS total_pembelian,
          argMax(harga_beli_min, updated_at) AS harga_beli_min,
          argMax(harga_beli_max, updated_at) AS harga_beli_max,
          argMax(harga_beli_avg, updated_at) AS harga_beli_avg,
          argMax(harga_jual_akhir, updated_at) AS harga_jual_akhir,
          argMax(jumlah_margin_tipis, updated_at) AS jumlah_margin_tipis,
          argMax(jumlah_baris, updated_at) AS jumlah_baris
        FROM analytics_internal.fact_pembelian_item_harian
        WHERE kopdes_id IN {kopdesIds:Array(UUID)}
          AND tanggal >= {fromDate:Date}
          AND tanggal <= {toDate:Date}
        GROUP BY kopdes_id, tanggal, barang_id
        `,
        { kopdesIds: params.kopdesIds, fromDate: params.fromDate, toDate: params.toDate },
        this.internalOpts,
      ),
    ]);

    const mapPemb = (rows: typeof curRows) =>
      rows.map((r) => ({
        tanggal: r.tanggal_str,
        pemasok_id: r.pemasok_id_str,
        pemasok_nama: r.pemasok_nama,
        sumber_bayar: r.sumber_bayar,
        jumlah_po: Number(r.jumlah_po ?? 0),
        total_pembelian: Number(r.total_pembelian ?? 0),
        jumlah_item: Number(r.jumlah_item ?? 0),
        jumlah_margin_tipis: Number(r.jumlah_margin_tipis ?? 0),
        jumlah_tanpa_bukti: Number(r.jumlah_tanpa_bukti ?? 0),
      }));

    return buildPurchaseAnalyticsResult({
      fromDate: params.fromDate,
      toDate: params.toDate,
      prevFromDate: prevFrom,
      prevToDate: prevTo,
      granularity: params.granularity,
      limit: params.limit ?? 10,
      selectedBarangId: params.barangId,
      currentRows: mapPemb(curRows),
      prevRows: mapPemb(prevRows),
      itemRows: itemRows.map((r) => ({
        tanggal: r.tanggal_str,
        barang_id: r.barang_id_str,
        nama_barang: r.nama_barang,
        kategori: r.kategori,
        satuan: r.satuan,
        qty_dibeli: Number(r.qty_dibeli ?? 0),
        total_pembelian: Number(r.total_pembelian ?? 0),
        harga_beli_min: Number(r.harga_beli_min ?? 0),
        harga_beli_max: Number(r.harga_beli_max ?? 0),
        harga_beli_avg: Number(r.harga_beli_avg ?? 0),
        harga_jual_akhir: Number(r.harga_jual_akhir ?? 0),
        jumlah_margin_tipis: Number(r.jumlah_margin_tipis ?? 0),
        jumlah_baris: Number(r.jumlah_baris ?? 0),
      })),
    });
  }

  async getFinanceRabAnalytics(
    params: DateRangeAnalyticsQuery,
  ): Promise<FinanceRabAnalyticsResult> {
    const periodes = buildPeriodeRange(params.fromDate, params.toDate);
    const prevPeriodes = buildPreviousPeriodeRange(periodes);
    if (params.kopdesIds.length === 0 || periodes.length === 0) {
      return buildFinanceRabAnalyticsResult({
        periodes,
        prevPeriodes,
        currentRows: [],
        prevRows: [],
      });
    }

    const fetchKeu = (targetPeriodes: string[]) =>
      queryInternalClickHouse<{
        periode_str: string;
        kategori: string;
        rab_nominal: string | number;
        pengeluaran_nominal: string | number;
        pemasukan_nominal: string | number;
        jumlah_transaksi: string | number;
        jumlah_tanpa_bukti: string | number;
        jumlah_bukti_valid: string | number;
      }>(
        `
        SELECT
          periode_str,
          kategori,
          sum(latest_rab) AS rab_nominal,
          sum(latest_peng) AS pengeluaran_nominal,
          sum(latest_pem) AS pemasukan_nominal,
          sum(latest_trx) AS jumlah_transaksi,
          sum(latest_tanpa) AS jumlah_tanpa_bukti,
          sum(latest_valid) AS jumlah_bukti_valid
        FROM (
          SELECT
            kopdes_id,
            toString(periode) AS periode_str,
            kategori,
            argMax(rab_nominal, updated_at) AS latest_rab,
            argMax(pengeluaran_nominal, updated_at) AS latest_peng,
            argMax(pemasukan_nominal, updated_at) AS latest_pem,
            argMax(jumlah_transaksi, updated_at) AS latest_trx,
            argMax(jumlah_tanpa_bukti, updated_at) AS latest_tanpa,
            argMax(jumlah_bukti_valid, updated_at) AS latest_valid
          FROM analytics_internal.fact_keuangan_bulanan
          WHERE kopdes_id IN {kopdesIds:Array(UUID)}
            AND toString(periode) IN {periodes:Array(String)}
          GROUP BY kopdes_id, periode, kategori
        )
        GROUP BY periode_str, kategori
        `,
        { kopdesIds: params.kopdesIds, periodes: targetPeriodes },
        this.internalOpts,
      );

    const [cur, prev] = await Promise.all([fetchKeu(periodes), fetchKeu(prevPeriodes)]);
    const mapKeu = (rows: typeof cur) =>
      rows.map((r) => ({
        periode: r.periode_str,
        kategori: r.kategori,
        rab_nominal: Number(r.rab_nominal ?? 0),
        pengeluaran_nominal: Number(r.pengeluaran_nominal ?? 0),
        pemasukan_nominal: Number(r.pemasukan_nominal ?? 0),
        jumlah_transaksi: Number(r.jumlah_transaksi ?? 0),
        jumlah_tanpa_bukti: Number(r.jumlah_tanpa_bukti ?? 0),
        jumlah_bukti_valid: Number(r.jumlah_bukti_valid ?? 0),
      }));

    return buildFinanceRabAnalyticsResult({
      periodes,
      prevPeriodes,
      currentRows: mapKeu(cur),
      prevRows: mapKeu(prev),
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

    await ensureClickHouseAnalyticsSchema(this.internalOpts);

    const [kopdesDims, komoditasDims, priceRows] = await Promise.all([
      this.fetchKopdesDims(params.kopdesIds),
      this.fetchKomoditasDims(),
      queryInternalClickHouse<{
        kopdes_id_str: string;
        komoditas_id_str: string | null;
        tanggal_str: string;
        harga_kopdes_baku: string | number;
        harga_pasar: string | number | null;
        harga_acuan: string | number | null;
        selisih_pasar_persen: string | number | null;
        selisih_acuan_persen: string | number | null;
        status_kewajaran: string;
        is_stale: string | number;
      }>(
        `
        SELECT
          toString(kopdes_id) AS kopdes_id_str,
          if(isNull(argMax(komoditas_id, waktu_pembaruan)), NULL, toString(assumeNotNull(argMax(komoditas_id, waktu_pembaruan)))) AS komoditas_id_str,
          toString(tanggal) AS tanggal_str,
          argMax(harga_kopdes_baku, waktu_pembaruan) AS harga_kopdes_baku,
          argMax(harga_pasar, waktu_pembaruan) AS harga_pasar,
          argMax(harga_acuan, waktu_pembaruan) AS harga_acuan,
          argMax(selisih_pasar_persen, waktu_pembaruan) AS selisih_pasar_persen,
          argMax(selisih_acuan_persen, waktu_pembaruan) AS selisih_acuan_persen,
          argMax(status_kewajaran, waktu_pembaruan) AS status_kewajaran,
          argMax(is_stale, waktu_pembaruan) AS is_stale
        FROM analytics_public.fact_harga_harian
        WHERE kopdes_id IN {kopdesIds:Array(UUID)}
          AND tanggal >= {fromDate:Date}
          AND tanggal <= {toDate:Date}
        GROUP BY kopdes_id, barang_id, tanggal
        `,
        { kopdesIds: params.kopdesIds, fromDate: params.fromDate, toDate: params.toDate },
        this.internalOpts,
      ),
    ]);

    return buildPriceComplianceResult({
      fromDate: params.fromDate,
      toDate: params.toDate,
      selectedKomoditasId: params.komoditasId,
      kopdesDims,
      komoditasDims,
      rows: priceRows.map((r) => ({
        kopdes_id: r.kopdes_id_str,
        komoditas_id: r.komoditas_id_str ?? null,
        tanggal: r.tanggal_str,
        harga_kopdes_baku: Number(r.harga_kopdes_baku),
        harga_pasar: r.harga_pasar !== null ? Number(r.harga_pasar) : null,
        harga_acuan: r.harga_acuan !== null ? Number(r.harga_acuan) : null,
        selisih_pasar_persen:
          r.selisih_pasar_persen !== null ? Number(r.selisih_pasar_persen) : null,
        selisih_acuan_persen:
          r.selisih_acuan_persen !== null ? Number(r.selisih_acuan_persen) : null,
        status_kewajaran: r.status_kewajaran,
        is_stale: Boolean(Number(r.is_stale)),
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

    const prevLastPeriode =
      periodes.length >= 2
        ? (periodes[periodes.length - 2] as string)
        : (prevPeriodes[prevPeriodes.length - 1] as string);
    const allCompPeriodes = [...new Set([...periodes, prevLastPeriode])];

    const [kopdesDims, curAnom, prevAnomRows, compRows] = await Promise.all([
      this.fetchKopdesDims(params.kopdesIds),
      queryInternalClickHouse<{
        periode_str: string;
        jenis: string;
        keparahan: string;
        status: string;
        jumlah: string | number;
      }>(
        `
        SELECT
          periode_str,
          jenis,
          keparahan,
          status,
          sum(latest_jumlah) AS jumlah
        FROM (
          SELECT
            kopdes_id,
            toString(periode) AS periode_str,
            jenis,
            keparahan,
            status,
            argMax(jumlah, updated_at) AS latest_jumlah
          FROM analytics_internal.fact_anomali_ringkas
          WHERE kopdes_id IN {kopdesIds:Array(UUID)}
            AND toString(periode) IN {periodes:Array(String)}
          GROUP BY kopdes_id, periode, jenis, keparahan, status
        )
        WHERE latest_jumlah > 0
        GROUP BY periode_str, jenis, keparahan, status
        `,
        { kopdesIds: params.kopdesIds, periodes },
        this.internalOpts,
      ),
      queryInternalClickHouse<{ total: string | number }>(
        `
        SELECT sum(latest_jumlah) AS total
        FROM (
          SELECT
            kopdes_id,
            periode,
            jenis,
            keparahan,
            status,
            argMax(jumlah, updated_at) AS latest_jumlah
          FROM analytics_internal.fact_anomali_ringkas
          WHERE kopdes_id IN {kopdesIds:Array(UUID)}
            AND toString(periode) IN {periodes:Array(String)}
          GROUP BY kopdes_id, periode, jenis, keparahan, status
        )
        WHERE latest_jumlah > 0
        `,
        { kopdesIds: params.kopdesIds, periodes: prevPeriodes },
        this.internalOpts,
      ),
      queryInternalClickHouse<{
        kopdes_id_str: string;
        periode_str: string;
        skor_total: string | number;
        kategori: string;
        skor_bukti: string | number;
        skor_sinkron: string | number;
        skor_anomali: string | number;
        skor_rab: string | number;
      }>(
        `
        SELECT
          toString(kopdes_id) AS kopdes_id_str,
          toString(periode) AS periode_str,
          argMax(skor_total, dihitung_pada) AS skor_total,
          argMax(kategori, dihitung_pada) AS kategori,
          argMax(skor_bukti, dihitung_pada) AS skor_bukti,
          argMax(skor_sinkron, dihitung_pada) AS skor_sinkron,
          argMax(skor_anomali, dihitung_pada) AS skor_anomali,
          argMax(skor_rab, dihitung_pada) AS skor_rab
        FROM analytics_internal.fact_kepatuhan_bulanan
        WHERE kopdes_id IN {kopdesIds:Array(UUID)}
          AND toString(periode) IN {periodes:Array(String)}
        GROUP BY kopdes_id, periode
        `,
        { kopdesIds: params.kopdesIds, periodes: allCompPeriodes },
        this.internalOpts,
      ),
    ]);

    const mappedComp = compRows.map((r) => ({
      kopdes_id: r.kopdes_id_str,
      periode: r.periode_str,
      skor_total: Number(r.skor_total),
      kategori: r.kategori,
      skor_bukti: Number(r.skor_bukti),
      skor_sinkron: Number(r.skor_sinkron),
      skor_anomali: Number(r.skor_anomali),
      skor_rab: Number(r.skor_rab),
    }));
    const periodeSet = new Set(periodes);

    return buildAnomalyComplianceResult({
      periodes,
      prevPeriodes,
      kopdesDims,
      currentAnomalies: curAnom.map((r) => ({
        periode: r.periode_str,
        jenis: r.jenis,
        keparahan: r.keparahan,
        status: r.status,
        jumlah: Number(r.jumlah ?? 0),
      })),
      prevAnomalyTotal: Number(prevAnomRows[0]?.total ?? 0),
      complianceRows: mappedComp.filter((r) => periodeSet.has(r.periode)),
      prevLastComplianceRows: mappedComp.filter((r) => r.periode === prevLastPeriode),
    });
  }
}
