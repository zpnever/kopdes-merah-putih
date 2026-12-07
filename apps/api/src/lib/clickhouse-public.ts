// ClickHouse HTTP read-only client KHUSUS database `analytics_public` (BR-10).
// Menggunakan user `kopdes_ch_public_ro` yang HANYA memiliki hak SELECT pada `analytics_public.*`
// dan NOL akses ke `analytics_internal.*`. Aman diimpor oleh modul publik.

import { env } from "./env.ts";

export type ClickHouseParamValue = string | number | boolean | readonly string[];

function encodeClickHouseParam(value: ClickHouseParamValue): string {
  if (typeof value === "boolean") return value ? "1" : "0";
  if (typeof value === "number") return String(value);
  if (typeof value === "string") return value;
  // Array literal untuk tipe ClickHouse `Array(String)` / `Array(UUID)`
  const escaped = value.map((item) => `'${item.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`);
  return `[${escaped.join(",")}]`;
}

export class ClickHouseHttpError extends Error {
  readonly status: number;
  readonly body: string;

  constructor(status: number, body: string) {
    super(`ClickHouse HTTP ${status}: ${body.slice(0, 300)}`);
    this.name = "ClickHouseHttpError";
    this.status = status;
    this.body = body;
  }
}

export interface ClickHousePublicOptions {
  baseUrl?: string;
  user?: string;
  password?: string;
  timeoutMs?: number;
}

/**
 * Menjalankan kueri SELECT berparameter pada database `analytics_public`
 * memakai role read-only `kopdes_ch_public_ro` (`BR-10`).
 */
export async function queryPublicClickHouse<T extends Record<string, unknown>>(
  sqlText: string,
  params: Record<string, ClickHouseParamValue> = {},
  options?: ClickHousePublicOptions,
): Promise<T[]> {
  const baseUrl = (options?.baseUrl ?? env.clickhouseUrl).replace(/\/+$/, "");
  const user = options?.user ?? env.clickhousePublicUser;
  const password = options?.password ?? env.clickhousePublicPassword;
  const timeoutMs = options?.timeoutMs ?? env.clickhouseTimeoutMs;

  const url = new URL(`${baseUrl}/`);
  url.searchParams.set("database", "analytics_public");
  url.searchParams.set("default_format", "JSONEachRow");
  url.searchParams.set("readonly", "1");

  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(`param_${key}`, encodeClickHouseParam(value));
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url.toString(), {
      method: "POST",
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "X-ClickHouse-User": user,
        "X-ClickHouse-Key": password,
      },
      body: sqlText,
      signal: controller.signal,
    });

    const text = await res.text();
    if (!res.ok) {
      throw new ClickHouseHttpError(res.status, text);
    }

    const trimmed = text.trim();
    if (!trimmed) return [];

    return trimmed
      .split("\n")
      .filter((line) => line.length > 0)
      .map((line) => JSON.parse(line) as T);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Pembulatan half-away-from-zero identik dengan PostgreSQL `ROUND(AVG(x))` untuk integer >= 0,
 * menghindari perbedaan banker's rounding pada fungsi `round()` ClickHouse.
 */
export function roundAvgHalfUp(sum: number, count: number): number | null {
  if (!Number.isFinite(count) || count <= 0) return null;
  if (sum >= 0) {
    return Math.floor((sum * 2 + count) / (2 * count));
  }
  return -Math.floor((Math.abs(sum) * 2 + count) / (2 * count));
}

export interface PublicClickHouseTrendResult {
  series: Array<{
    tanggal: string;
    harga_kopdes_baku: number;
    harga_pasar: number | null;
    harga_acuan: number | null;
    status_kewajaran: string;
    is_stale: boolean;
  }>;
  sumber: string[];
  terakhir_diperbarui: string | null;
}

/**
 * Mengambil seri tren harga publik dari `analytics_public.fact_harga_harian`
 * memakai kredensial read-only `kopdes_ch_public_ro`.
 */
export async function fetchPublicPriceTrendsFromClickHouse(params: {
  barangId?: string;
  komoditasId?: string;
  kopdesId?: string;
  wilayahKode?: string;
  fromDate: string;
  toDate: string;
}): Promise<PublicClickHouseTrendResult> {
  if (params.barangId) {
    const rows = await queryPublicClickHouse<{
      tanggal_str: string;
      harga_kopdes_baku: string | number;
      harga_pasar: string | number | null;
      sumber_pasar: string | null;
      harga_acuan: string | number | null;
      sumber_acuan: string | null;
      status_kewajaran: string;
      is_stale: number;
      latest_waktu_pembaruan: string;
    }>(
      `
      SELECT
        toString(tanggal) AS tanggal_str,
        argMax(harga_kopdes_baku, waktu_pembaruan) AS harga_kopdes_baku,
        argMax(harga_pasar, waktu_pembaruan) AS harga_pasar,
        argMax(sumber_pasar, waktu_pembaruan) AS sumber_pasar,
        argMax(harga_acuan, waktu_pembaruan) AS harga_acuan,
        argMax(sumber_acuan, waktu_pembaruan) AS sumber_acuan,
        argMax(status_kewajaran, waktu_pembaruan) AS status_kewajaran,
        argMax(is_stale, waktu_pembaruan) AS is_stale,
        formatDateTime(max(waktu_pembaruan), '%Y-%m-%dT%H:%i:%S.000Z', 'UTC') AS latest_waktu_pembaruan
      FROM analytics_public.fact_harga_harian
      WHERE barang_id = {barangId:UUID}
        AND tanggal >= {fromDate:Date}
        AND tanggal <= {toDate:Date}
      GROUP BY tanggal
      ORDER BY tanggal ASC
      `,
      {
        barangId: params.barangId,
        fromDate: params.fromDate,
        toDate: params.toDate,
      },
    );

    const sumberSet = new Set<string>();
    let latestUpdate: string | null = null;
    const series = rows.map((r) => {
      if (r.sumber_pasar) sumberSet.add(r.sumber_pasar);
      if (r.sumber_acuan) sumberSet.add(r.sumber_acuan);
      if (r.latest_waktu_pembaruan && (!latestUpdate || r.latest_waktu_pembaruan > latestUpdate)) {
        latestUpdate = r.latest_waktu_pembaruan;
      }
      return {
        tanggal: r.tanggal_str,
        harga_kopdes_baku: Number(r.harga_kopdes_baku),
        harga_pasar: r.harga_pasar !== null ? Number(r.harga_pasar) : null,
        harga_acuan: r.harga_acuan !== null ? Number(r.harga_acuan) : null,
        status_kewajaran: r.status_kewajaran,
        is_stale: Boolean(Number(r.is_stale)),
      };
    });

    return { series, sumber: [...sumberSet], terakhir_diperbarui: latestUpdate };
  }

  const queryParams: Record<string, ClickHouseParamValue> = {
    komoditasId: params.komoditasId ?? "",
    fromDate: params.fromDate,
    toDate: params.toDate,
  };
  const innerWhere = ["tanggal >= {fromDate:Date}", "tanggal <= {toDate:Date}"];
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

  const rows = await queryPublicClickHouse<{
    tanggal_str: string;
    sum_kopdes: string | number;
    cnt_kopdes: string | number;
    sum_pasar: string | number;
    cnt_pasar: string | number;
    sum_acuan: string | number;
    cnt_acuan: string | number;
    is_stale: number;
    sumber_pasar_list: string[];
    sumber_acuan_list: string[];
    latest_waktu_str: string;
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
      max(latest_stale) AS is_stale,
      groupUniqArrayIf(assumeNotNull(latest_sumber_pasar), isNotNull(latest_sumber_pasar)) AS sumber_pasar_list,
      groupUniqArrayIf(assumeNotNull(latest_sumber_acuan), isNotNull(latest_sumber_acuan)) AS sumber_acuan_list,
      formatDateTime(max(latest_waktu), '%Y-%m-%dT%H:%i:%S.000Z', 'UTC') AS latest_waktu_str
    FROM (
      SELECT
        barang_id,
        tanggal,
        argMax(komoditas_id, waktu_pembaruan) AS latest_komoditas_id,
        argMax(harga_kopdes_baku, waktu_pembaruan) AS latest_kopdes,
        argMax(harga_pasar, waktu_pembaruan) AS latest_pasar,
        argMax(harga_acuan, waktu_pembaruan) AS latest_acuan,
        argMax(is_stale, waktu_pembaruan) AS latest_stale,
        argMax(sumber_pasar, waktu_pembaruan) AS latest_sumber_pasar,
        argMax(sumber_acuan, waktu_pembaruan) AS latest_sumber_acuan,
        max(waktu_pembaruan) AS latest_waktu
      FROM analytics_public.fact_harga_harian
      WHERE ${innerWhere.join(" AND ")}
      GROUP BY barang_id, tanggal
    )
    WHERE latest_komoditas_id = {komoditasId:UUID}
    GROUP BY tanggal
    ORDER BY tanggal ASC
    `,
    queryParams,
  );

  const sumberSet = new Set<string>();
  let latestUpdate: string | null = null;
  const series = rows.map((r) => {
    for (const s of r.sumber_pasar_list ?? []) if (s) sumberSet.add(s);
    for (const s of r.sumber_acuan_list ?? []) if (s) sumberSet.add(s);
    if (r.latest_waktu_str && (!latestUpdate || r.latest_waktu_str > latestUpdate)) {
      latestUpdate = r.latest_waktu_str;
    }
    const kopdesAvg = roundAvgHalfUp(Number(r.sum_kopdes), Number(r.cnt_kopdes)) ?? 0;
    const pasarAvg = roundAvgHalfUp(Number(r.sum_pasar), Number(r.cnt_pasar));
    const acuanAvg = roundAvgHalfUp(Number(r.sum_acuan), Number(r.cnt_acuan));
    let status = "BELUM_ADA_PEMBANDING";
    if (pasarAvg && pasarAvg > 0) {
      const pct = ((kopdesAvg - pasarAvg) / pasarAvg) * 100;
      status = pct > 20 ? "ANOMALI" : pct > 10 ? "PERLU_PERHATIAN" : "NORMAL";
    } else if (acuanAvg && acuanAvg > 0) {
      status = kopdesAvg > acuanAvg ? "ANOMALI" : "NORMAL";
    }
    return {
      tanggal: r.tanggal_str,
      harga_kopdes_baku: kopdesAvg,
      harga_pasar: pasarAvg,
      harga_acuan: acuanAvg,
      status_kewajaran: status,
      is_stale: Boolean(Number(r.is_stale)),
    };
  });

  return { series, sumber: [...sumberSet], terakhir_diperbarui: latestUpdate };
}
