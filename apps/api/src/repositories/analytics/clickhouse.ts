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
  const baseMonth = Number(mStr);
  const out: string[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const dt = new Date(Date.UTC(baseYear, baseMonth - 1 - i, 1));
    const yy = dt.getUTCFullYear();
    const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
    out.push(`${yy}-${mm}`);
  }
  return out;
}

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
}
