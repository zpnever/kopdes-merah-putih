import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PIHPS_DEFAULT_TARGET_CODES, getInternalRwDb } from "@kopdes/db/internal";
import { FORBIDDEN_PUBLIC_FIELDS } from "@kopdes/shared/constants";
import { generateUuidV7 } from "@kopdes/shared/format";
import postgres from "postgres";
import { createApp } from "../index.ts";
import { ensureRedisConnected } from "../lib/redis.ts";
import { clearAllLoginLocksForTest } from "../middleware/rateLimit.ts";
import { setPriceFetchBatchFnForTest } from "../modules/harga/jobs.ts";
import {
  PRICE_FETCH_LOCK_KEY,
  recomputeAllActiveComparisons,
} from "../modules/harga/price-engine.ts";
import { clearPublicRateLimitForTest } from "../modules/public/index.ts";

const APP_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const ADMIN_URL =
  process.env.DATABASE_MIGRATION_URL ??
  "postgresql://kopdes_admin:kopdes_admin_dev_only@127.0.0.1:5432/kopdes";
const DEMO_PASSWORD = process.env.SEED_DEMO_PASSWORD ?? "KopdesDemo2026!";

const SUKAMAJU_ID = "01930000-1000-7000-8000-000000000001";
const BARANG_BERAS_ID = "01930000-6000-7000-8000-000000000001";
const KOM_BERAS_SPHP_ID = "01930000-2000-7000-8000-000000000001";
const KOM_MINYAKITA_ID = "01930000-2000-7000-8000-000000000002";
const KOM_BERAS_MED_2_ID = "01930000-2000-7000-8000-000000000014";
const KOM_MINYAK_KEM_2_ID = "01930000-2000-7000-8000-000000000025";
const KOM_TERIGU_ID = "01930000-2000-7000-8000-000000000005";
const KOM_MINYAK_CURAH_ID = "01930000-2000-7000-8000-000000000023";

const EXTENDED_FORBIDDEN_PUBLIC_KEYS = new Set<string>([
  ...FORBIDDEN_PUBLIC_FIELDS,
  "pemasukan",
  "pengeluaran",
  "anggaran",
  "kontak",
  "ditanggapi_oleh",
  "ditanggapiOleh",
  "diubah_oleh",
  "diubahOleh",
  "qris_image_path",
  "qrisImagePath",
  "qris_nmid",
  "qrisNmid",
  "skor_total",
  "skorTotal",
  "skor_bukti",
  "skor_sinkron",
  "skor_anomali",
  "skor_rab",
  "no_surat_tugas",
  "stok",
  "stok_minimum",
  "nilai_sebelum",
  "nilai_sesudah",
  "refresh_token",
  "access_token",
]);

function collectObjectKeys(node: unknown, path = "", out: string[] = []): string[] {
  if (node === null || node === undefined || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i++) {
      collectObjectKeys(node[i], `${path}[${i}]`, out);
    }
    return out;
  }
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    const full = path ? `${path}.${k}` : k;
    out.push(`${k}@@${full}`);
    collectObjectKeys(v, full, out);
  }
  return out;
}

function assertNoForbiddenPublicKeys(payload: unknown, endpointLabel: string): void {
  const entries = collectObjectKeys(payload);
  for (const entry of entries) {
    const [key, fullPath] = entry.split("@@");
    if (key && EXTENDED_FORBIDDEN_PUBLIC_KEYS.has(key)) {
      throw new Error(
        `BR-10 VIOLATION pada ${endpointLabel}: field terlarang '${key}' ditemukan di '${fullPath}'`,
      );
    }
  }
}

const adminSql = postgres(ADMIN_URL, { max: 2, prepare: false, onnotice: () => {} });
const app = createApp();

async function req(
  path: string,
  options: {
    method?: string;
    token?: string;
    body?: unknown;
    ip?: string;
    headers?: Record<string, string>;
  } = {},
) {
  const headers: Record<string, string> = {
    "x-forwarded-for": options.ip ?? "10.55.0.1",
    ...(options.headers ?? {}),
  };
  if (options.token) {
    headers.authorization = `Bearer ${options.token}`;
  }
  let rawBody: string | FormData | undefined;
  if (options.body instanceof FormData) {
    rawBody = options.body;
  } else if (options.body !== undefined) {
    headers["content-type"] = "application/json";
    rawBody = JSON.stringify(options.body);
  }
  const response = await app.handle(
    new Request(`http://localhost${path}`, {
      method: options.method ?? "GET",
      headers,
      body: rawBody,
    }),
  );
  const text = await response.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    json = { raw: text };
  }
  return { status: response.status, headers: response.headers, json, text };
}

async function loginAs(username: string): Promise<string> {
  await clearAllLoginLocksForTest(username, "10.55.0.1");
  const r = await req("/api/v1/internal/auth/login", {
    method: "POST",
    body: { username, password: DEMO_PASSWORD, client_type: "WEB" },
  });
  expect(r.status).toBe(200);
  const data = r.json.data as { access_token: string };
  return data.access_token;
}

const createdJobLogIds: string[] = [];
const createdKritikCodes: string[] = [];
const testSumberPrefix = "TEST-P5-";
const testStartedAt = new Date();
const TEST_IPS = ["10.55.0.1", "10.55.0.20", "10.55.0.21", "10.55.0.99"];

let adminToken = "";
let pmtNasToken = "";
let pmtKabToken = "";
let pengurusToken = "";

beforeAll(async () => {
  for (const ip of TEST_IPS) {
    await clearPublicRateLimitForTest("default", ip);
    await clearPublicRateLimitForTest("kritik:submit", ip);
    await clearPublicRateLimitForTest("kritik:track", ip);
  }
  const redis = await ensureRedisConnected();
  await redis.del(PRICE_FETCH_LOCK_KEY);

  [adminToken, pmtNasToken, pmtKabToken, pengurusToken] = await Promise.all([
    loginAs("admin"),
    loginAs("pemerintah_pusat"),
    loginAs("dinas_bandung"),
    loginAs("pengurus_sukamaju"),
  ]);
});

afterAll(async () => {
  setPriceFetchBatchFnForTest(null);
  const redis = await ensureRedisConnected();
  await redis.del(PRICE_FETCH_LOCK_KEY);

  for (const ip of TEST_IPS) {
    await clearPublicRateLimitForTest("default", ip);
    await clearPublicRateLimitForTest("kritik:submit", ip);
    await clearPublicRateLimitForTest("kritik:track", ip);
  }

  // Kembalikan perbandingan_harga agar tidak mereferensikan harga_referensi uji
  await adminSql`
    DELETE FROM perbandingan_harga
    WHERE harga_pasar_id IN (SELECT id FROM harga_referensi WHERE sumber LIKE ${`${testSumberPrefix}%`})
       OR harga_acuan_id IN (SELECT id FROM harga_referensi WHERE sumber LIKE ${`${testSumberPrefix}%`})
  `;
  await adminSql`DELETE FROM harga_referensi WHERE sumber LIKE ${`${testSumberPrefix}%`}`;

  if (createdJobLogIds.length > 0) {
    await adminSql`DELETE FROM job_execution_log WHERE id = ANY(${createdJobLogIds}::uuid[])`;
  }
  if (createdKritikCodes.length > 0) {
    await adminSql`DELETE FROM kritik_saran WHERE tracking_code = ANY(${createdKritikCodes}::varchar[])`;
  }
  await adminSql`
    DELETE FROM notifikasi
    WHERE tipe = 'JOB_GAGAL' AND waktu >= ${testStartedAt.toISOString()}::timestamptz
  `;

  // Pulihkan snapshot perbandingan_harga seed Sukamaju
  await recomputeAllActiveComparisons(getInternalRwDb(), { kopdesId: SUKAMAJU_ID });
  await adminSql.end({ timeout: 2 });
});

describe("Phase 5 — Parity Mapping PIHPS (Python JSON <-> PostgreSQL Seed)", () => {
  it("memastikan 140 wilayah (38 prov + 98 kab/kota BI + 3 pilot + 00) & 26 komoditas cocok 100%", async () => {
    const wilJson = JSON.parse(
      readFileSync(join(APP_ROOT, "apps/price-engine/app/mappings/wilayah_pihps.json"), "utf8"),
    ) as {
      national: { kode: string };
      provinces: Array<{ kode: string; proxy_of: string | null }>;
      regencies: Array<{ kode: string }>;
    };
    const komJson = JSON.parse(
      readFileSync(join(APP_ROOT, "apps/price-engine/app/mappings/commodities_pihps.json"), "utf8"),
    ) as {
      commodities: Array<{ kode: string; kode_pihps: string; unit_baku: string }>;
    };

    expect(wilJson.provinces.length).toBe(38);
    expect(wilJson.regencies.length).toBe(98);
    expect(komJson.commodities.length).toBe(21);
    expect(PIHPS_DEFAULT_TARGET_CODES.length).toBe(133);
    expect(new Set(PIHPS_DEFAULT_TARGET_CODES).size).toBe(133);

    const dbWil = await adminSql<{ kode: string }[]>`SELECT kode FROM wilayah`;
    const dbWilSet = new Set(dbWil.map((r) => r.kode));
    expect(dbWil.length).toBe(140);
    expect(dbWilSet.has("00")).toBe(true);
    for (const p of wilJson.provinces) expect(dbWilSet.has(p.kode)).toBe(true);
    for (const r of wilJson.regencies) expect(dbWilSet.has(r.kode)).toBe(true);
    // 3 pilot fallback
    for (const pilot of ["3204", "3507", "3578"]) expect(dbWilSet.has(pilot)).toBe(true);

    const dbKom = await adminSql<
      { id: string; kode: string; kode_pihps: string | null; satuan_baku: string }[]
    >`SELECT id, kode, kode_pihps, satuan_baku FROM komoditas_referensi WHERE id::text LIKE '01930000-2000-%'`;
    expect(dbKom.length).toBe(26);
    const byKode = new Map(dbKom.map((k) => [k.kode, k]));

    // Verifikasi migrasi kode_pihps eksisting + UUID lama tetap
    expect(byKode.get("BERAS_SPHP")?.id).toBe(KOM_BERAS_SPHP_ID);
    expect(byKode.get("BERAS_SPHP")?.kode_pihps).toBe("PIHPS_BERAS_MED_2");
    expect(byKode.get("MINYAKITA")?.id).toBe(KOM_MINYAKITA_ID);
    expect(byKode.get("MINYAKITA")?.kode_pihps).toBe("PIHPS_MG_KEMASAN_2");
    expect(byKode.get("TEPUNG_TERIGU")?.id).toBe(KOM_TERIGU_ID);
    expect(byKode.get("TEPUNG_TERIGU")?.kode_pihps).toBeNull();
    expect(byKode.get("PUPUK_UREA")?.kode_pihps).toBeNull();
    expect(byKode.get("LPG_3KG")?.kode_pihps).toBeNull();

    // Semua 21 komoditas BI ada di DB
    for (const c of komJson.commodities) {
      const row = byKode.get(c.kode);
      expect(row).toBeDefined();
      expect(row?.kode_pihps).toBe(c.kode_pihps);
      expect(row?.satuan_baku).toBe(c.unit_baku);
    }
  });
});

describe("Phase 5 — Price Engine Worker, Re-fetch Idempoten, Partial/Total Failure & Stale (BR-06)", () => {
  it("re-fetch rolling window idempoten (0 duplikat, update revisi) & many-to-one BERAS_SPHP/MINYAKITA", async () => {
    const sumberBeras = `${testSumberPrefix}PIHPS Prov`;
    const sumberOil = `${testSumberPrefix}PIHPS Prov (konv. 0,90 kg/L)`;
    let currentBerasPrice = 14900;
    let currentOilPriceLiter = 17100; // 19.000 × 0.90

    setPriceFetchBatchFnForTest(async ({ adapter, start_date, end_date }) => ({
      adapter,
      start_date,
      end_date,
      fetched_count: 2,
      normalized_count: 2,
      skipped_count: 1,
      failed_count: 0,
      failed_regions: [],
      errors: [],
      records: [
        {
          external_commodity_code: "PIHPS_BERAS_MED_2",
          commodity_kode: "BERAS_MEDIUM_2",
          external_commodity_name: "Beras Kualitas Medium II",
          unit_raw: "kg",
          unit_baku: "kg",
          conversion_factor: 1,
          region_code: "32",
          region_name: "Jawa Barat",
          price_raw_idr: currentBerasPrice,
          price_idr: currentBerasPrice,
          price_date: "2026-12-07",
          jenis: "PASAR_PIHPS",
          source_name: sumberBeras,
          source_url: "https://bi.go.id/test",
          fetched_at: new Date().toISOString(),
        },
        {
          external_commodity_code: "PIHPS_MG_KEMASAN_2",
          commodity_kode: "MINYAK_KEMASAN_2",
          external_commodity_name: "Minyak Goreng Kemasan Bermerk 2",
          unit_raw: "kg",
          unit_baku: "liter",
          conversion_factor: 0.9,
          region_code: "32",
          region_name: "Jawa Barat",
          price_raw_idr: 19000,
          price_idr: currentOilPriceLiter,
          price_date: "2026-12-07",
          jenis: "PASAR_PIHPS",
          source_name: sumberOil,
          source_url: "https://bi.go.id/test",
          fetched_at: new Date().toISOString(),
        },
      ],
    }));

    // Run 1
    const r1 = await req("/api/v1/internal/jobs/price-fetch/trigger", {
      method: "POST",
      token: adminToken,
      body: {
        adapter: "mock",
        start_date: "2026-11-30",
        end_date: "2026-12-07",
        region_codes: ["32"],
        sync: true,
      },
    });
    expect(r1.status).toBe(200);
    const log1 = (r1.json.data as { log: { id: string; status: string; records_saved: number } })
      .log;
    createdJobLogIds.push(log1.id);
    expect(log1.status).toBe("SUCCESS");
    // 2 record input -> 4 baris DB karena many-to-one (BERAS_MEDIUM_2 + BERAS_SPHP, MINYAK_KEMASAN_2 + MINYAKITA)!
    expect(log1.records_saved).toBe(4);

    // Run 2 dengan revisi harga -> tetap 4 baris (0 duplikat), harga ter-update!
    currentBerasPrice = 15250;
    currentOilPriceLiter = 17550;
    const r2 = await req("/api/v1/internal/jobs/price-fetch/trigger", {
      method: "POST",
      token: adminToken,
      body: {
        adapter: "mock",
        start_date: "2026-11-30",
        end_date: "2026-12-07",
        region_codes: ["32"],
        sync: true,
      },
    });
    expect(r2.status).toBe(200);
    const log2 = (r2.json.data as { log: { id: string; status: string } }).log;
    createdJobLogIds.push(log2.id);

    const savedRows = await adminSql<{ komoditas_id: string; harga: number }[]>`
      SELECT komoditas_id, harga::int AS harga
      FROM harga_referensi
      WHERE sumber IN (${sumberBeras}, ${sumberOil}) AND tanggal = '2026-12-07'
    `;
    expect(savedRows.length).toBe(4);
    const mapHarga = new Map(savedRows.map((x) => [x.komoditas_id, Number(x.harga)]));
    expect(mapHarga.get(KOM_BERAS_SPHP_ID)).toBe(15250);
    expect(mapHarga.get(KOM_BERAS_MED_2_ID)).toBe(15250);
    expect(mapHarga.get(KOM_MINYAKITA_ID)).toBe(17550);
    expect(mapHarga.get(KOM_MINYAK_KEM_2_ID)).toBe(17550);

    // Validasi RBAC & rentang > 90 hari & Redis lock 409
    const pgrDeny = await req("/api/v1/internal/jobs/price-fetch/trigger", {
      method: "POST",
      token: pengurusToken,
      body: { adapter: "mock" },
    });
    expect(pgrDeny.status).toBe(403);

    const kabLogsDeny = await req("/api/v1/internal/jobs/logs", { token: pmtKabToken });
    expect(kabLogsDeny.status).toBe(403);

    const nasLogsOk = await req("/api/v1/internal/jobs/logs?limit=5", { token: pmtNasToken });
    expect(nasLogsOk.status).toBe(200);

    const tooLong = await req("/api/v1/internal/jobs/price-fetch/trigger", {
      method: "POST",
      token: adminToken,
      body: { start_date: "2026-01-01", end_date: "2026-06-01" },
    });
    expect(tooLong.status).toBe(422);

    const redis = await ensureRedisConnected();
    await redis.set(PRICE_FETCH_LOCK_KEY, "busy-test-lock", "EX", 120);
    const lockedRes = await req("/api/v1/internal/jobs/price-fetch/trigger", {
      method: "POST",
      token: adminToken,
      body: { adapter: "mock", region_codes: ["32"] },
    });
    await redis.del(PRICE_FETCH_LOCK_KEY);
    expect(lockedRes.status).toBe(409);
    expect((lockedRes.json.error as { code: string }).code).toBe("JOB_ALREADY_RUNNING");
  });

  it("menangani kegagalan PARSIAL & TOTAL PIHPS, kirim notif ADMIN, dan data >3 hari bertanda is_stale tanpa 500", async () => {
    const sumberPartial = `${testSumberPrefix}PIHPS Partial`;

    // 1. Kegagalan parsial: 32 sukses, 3275 gagal HTTP 503
    setPriceFetchBatchFnForTest(async ({ adapter, start_date, end_date }) => ({
      adapter,
      start_date,
      end_date,
      fetched_count: 1,
      normalized_count: 1,
      skipped_count: 0,
      failed_count: 1,
      failed_regions: [
        {
          region_code: "3275",
          province_id: 12,
          regency_id: 30,
          status_code: 503,
          reason: "HTTP_503",
        },
      ],
      errors: [{ raw: "Komoditas Asing", reason: "UNKNOWN_COMMODITY" }],
      records: [
        {
          external_commodity_code: "PIHPS_GULA_LOKAL",
          commodity_kode: "GULA_PASIR",
          external_commodity_name: "Gula Pasir Lokal",
          unit_raw: "kg",
          unit_baku: "kg",
          conversion_factor: 1,
          region_code: "32",
          region_name: "Jawa Barat",
          price_raw_idr: 17900,
          price_idr: 17900,
          price_date: "2026-12-04", // Jumat -> Senin (3 hari) = tetap segar!
          jenis: "PASAR_PIHPS",
          source_name: sumberPartial,
          source_url: "https://bi.go.id/test",
          fetched_at: new Date().toISOString(),
        },
      ],
    }));

    const rPartial = await req("/api/v1/internal/jobs/price-fetch/trigger", {
      method: "POST",
      token: adminToken,
      body: {
        adapter: "pihps",
        start_date: "2026-12-01",
        end_date: "2026-12-07",
        region_codes: ["32", "3275"],
        sync: true,
      },
    });
    expect(rPartial.status).toBe(200);
    const pLog = (
      rPartial.json.data as {
        log: {
          id: string;
          status: string;
          records_saved: number;
          metadata: { failed_regions: Array<{ region_code: string }> };
        };
      }
    ).log;
    createdJobLogIds.push(pLog.id);
    expect(pLog.status).toBe("PARTIAL");
    expect(pLog.records_saved).toBe(1);
    expect(pLog.metadata.failed_regions[0]?.region_code).toBe("3275");

    // 2. Kegagalan total: semua chunk melempar network error
    setPriceFetchBatchFnForTest(async () => {
      throw new Error("ECONNREFUSED price-engine offline");
    });

    const rFailed = await req("/api/v1/internal/jobs/price-fetch/trigger", {
      method: "POST",
      token: adminToken,
      body: {
        adapter: "pihps",
        start_date: "2026-12-01",
        end_date: "2026-12-07",
        region_codes: ["3273"],
        sync: true,
      },
    });
    expect(rFailed.status).toBe(200);
    const fLog = (rFailed.json.data as { log: { id: string; status: string } }).log;
    createdJobLogIds.push(fLog.id);
    expect(fLog.status).toBe("FAILED");

    // Pastikan ADMIN menerima notifikasi JOB_GAGAL
    const adminNotifs = await adminSql<{ id: string; tipe: string; judul: string }[]>`
      SELECT id, tipe, judul FROM notifikasi
      WHERE pengguna_id = '01930000-3000-7000-8000-000000000001'
        AND tipe = 'JOB_GAGAL'
        AND waktu >= ${testStartedAt.toISOString()}::timestamptz
    `;
    expect(adminNotifs.length).toBeGreaterThanOrEqual(2);

    // 3. Uji is_stale: data observasi 2026-12-01 (5 hari sebelum 2026-12-07) walau waktu_ambil = sekarang!
    const staleRefId = generateUuidV7();
    const sumberStale = `${testSumberPrefix}Stale Old`;
    await adminSql`
      INSERT INTO harga_referensi (id, komoditas_id, jenis, wilayah_kode, tanggal, harga, sumber, waktu_ambil)
      VALUES (${staleRefId}::uuid, ${KOM_TERIGU_ID}::uuid, 'PASAR_PIHPS', '3204', '2026-12-01', 13000, ${sumberStale}, now())
    `;
    // Evaluasi pada Senin 2026-12-07 -> 3204 (2026-12-01) menang atas 32 (2026-12-06) -> diff 6 hari -> is_stale = true!
    await recomputeAllActiveComparisons(getInternalRwDb(), {
      kopdesId: SUKAMAJU_ID,
      komoditasIds: [KOM_TERIGU_ID],
      now: new Date("2026-12-07T08:00:00.000Z"),
    });

    const pubHarga = await req("/api/v1/public/kopdes/sukamaju");
    expect(pubHarga.status).toBe(200);
    const items = (pubHarga.json.data as { items: Array<{ kode_sku: string; is_stale: boolean }> })
      .items;
    const terigu = items.find((i) => i.kode_sku === "TPG-005");
    expect(terigu?.is_stale).toBe(true);

    // Pastikan akhir pekan normal (Jumat 2026-12-04 -> Senin 2026-12-07 = 3 hari) tetap segar!
    const friRefId = generateUuidV7();
    await adminSql`
      INSERT INTO harga_referensi (id, komoditas_id, jenis, wilayah_kode, tanggal, harga, sumber, waktu_ambil)
      VALUES (${friRefId}::uuid, ${KOM_TERIGU_ID}::uuid, 'PASAR_PIHPS', '3204', '2026-12-04', 13100, ${`${testSumberPrefix}Friday`}, now())
    `;
    await recomputeAllActiveComparisons(getInternalRwDb(), {
      kopdesId: SUKAMAJU_ID,
      komoditasIds: [KOM_TERIGU_ID],
      now: new Date("2026-12-07T08:00:00.000Z"),
    });
    const pubHargaFri = await req("/api/v1/public/kopdes/sukamaju");
    expect(pubHargaFri.status).toBe(200);
    const teriguFri = (
      pubHargaFri.json.data as { items: Array<{ kode_sku: string; is_stale: boolean }> }
    ).items.find((i) => i.kode_sku === "TPG-005");
    expect(teriguFri?.is_stale).toBe(false);

    // Pastikan /api/v1/internal/harga-referensi juga menghitung is_stale dari `tanggal`
    const intRefRes = await req(
      `/api/v1/internal/harga-referensi?komoditas_id=${KOM_TERIGU_ID}&wilayah_kode=3204`,
      { token: adminToken },
    );
    expect(intRefRes.status).toBe(200);
    const intRows = intRefRes.json.data as Array<{ tanggal: string; is_stale: boolean }>;
    expect(intRows.find((r) => r.tanggal === "2026-12-01")?.is_stale).toBe(true);
    expect(intRows.find((r) => r.tanggal === "2026-12-04")?.is_stale).toBe(false);

    setPriceFetchBatchFnForTest(null);
  });

  it("impor CSV harga referensi: validasi file biner 415, konversi minyak ×0,90, & partial report", async () => {
    const csvText = [
      "komoditas_kode,wilayah_kode,tanggal,harga,satuan",
      "TEPUNG_TERIGU,32,2026-12-05,13400,kg",
      "MINYAK_CURAH,32,05/12/2026,20.000,kg",
      "TEPUNG_TERIGU,32,2026-12-05,-100,kg",
      "KOMODITAS_PALSU,32,2026-12-05,15000,kg",
    ].join("\n");

    const fd = new FormData();
    fd.append("file", new File([csvText], "pasar.csv", { type: "text/csv" }));
    fd.append("jenis", "PASAR_PIHPS");
    fd.append("sumber", `${testSumberPrefix}CSV Dinas`);

    const res = await req("/api/v1/internal/harga-referensi/import-csv", {
      method: "POST",
      token: pmtNasToken,
      body: fd,
    });
    expect(res.status).toBe(200);
    const data = res.json.data as {
      imported: number;
      skipped: number;
      errors: Array<{ raw: string; reason: string }>;
    };
    expect(data.imported).toBe(2);
    expect(data.skipped).toBe(2);
    expect(data.errors.length).toBe(2);

    // Pastikan MINYAK_CURAH terkonversi 20.000 × 0,90 = 18.000 Rp/liter
    const [oilRow] = await adminSql<{ harga: number; sumber: string }[]>`
      SELECT harga::int AS harga, sumber FROM harga_referensi
      WHERE komoditas_id = ${KOM_MINYAK_CURAH_ID}::uuid
        AND tanggal = '2026-12-05'
        AND sumber LIKE ${`${testSumberPrefix}CSV Dinas%`}
      LIMIT 1
    `;
    expect(oilRow?.harga).toBe(18000);
    expect(oilRow?.sumber).toContain("0,90 kg/L");

    // File EXE tersamar .csv -> 415 UNSUPPORTED_FILE_TYPE
    const badFd = new FormData();
    badFd.append(
      "file",
      new File([new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03])], "fake.csv", { type: "text/csv" }),
    );
    badFd.append("jenis", "HARGA_ACUAN_HET");
    badFd.append("sumber", "Uji Biner");
    const badRes = await req("/api/v1/internal/harga-referensi/import-csv", {
      method: "POST",
      token: adminToken,
      body: badFd,
    });
    expect(badRes.status).toBe(415);

    // PEMERINTAH KAB_KOTA -> 403 FORBIDDEN_SCOPE
    const kabFd = new FormData();
    kabFd.append("file", new File([csvText], "pasar.csv", { type: "text/csv" }));
    kabFd.append("jenis", "HARGA_ACUAN_HET");
    kabFd.append("sumber", "Uji Scope");
    const kabRes = await req("/api/v1/internal/harga-referensi/import-csv", {
      method: "POST",
      token: pmtKabToken,
      body: kabFd,
    });
    expect(kabRes.status).toBe(403);
  });
});

describe("Phase 5 — E2E Kritik & Saran (UC-04 & UC-28) + Anti-Spam 5/IP/jam", () => {
  const CANARY_NAMA = "Pelapor Rahasia BR10";
  const CANARY_KONTAK = "089912340000";

  it("kirim -> dapat KRS-YYYYMMDD-XXXX -> PENGURUS balas -> lacak tanpa PII -> honeypot -> kiriman ke-6 = 429", async () => {
    const ipFlow = "10.55.0.20";

    // Honeypot terisi -> 422
    const botRes = await req("/api/v1/public/kritik-saran", {
      method: "POST",
      ip: "10.55.0.21",
      body: {
        kopdes_id: SUKAMAJU_ID,
        kategori: "HARGA",
        pesan: "Spam otomatis yang mengisi honeypot tersembunyi.",
        website_hp: "https://spam.example.com",
      },
    });
    expect(botRes.status).toBe(422);

    // 1. Kirim masukan publik valid dengan nama & kontak rahasia
    const submitRes = await req("/api/v1/public/kritik-saran", {
      method: "POST",
      ip: ipFlow,
      body: {
        kopdes_id: SUKAMAJU_ID,
        kategori: "STOK",
        pesan: "Stok Minyakita 1L di gerai Sukamaju cepat habis menjelang sore hari.",
        nama: CANARY_NAMA,
        kontak: CANARY_KONTAK,
      },
    });
    expect(submitRes.status).toBe(201);
    const created = submitRes.json.data as {
      tracking_code: string;
      kopdes_nama: string;
      status: string;
    };
    expect(created.tracking_code).toMatch(/^KRS-\d{8}-[A-Z0-9]{4}$/);
    expect(created.status).toBe("BARU");
    expect(submitRes.text).not.toContain(CANARY_NAMA);
    expect(submitRes.text).not.toContain(CANARY_KONTAK);
    assertNoForbiddenPublicKeys(submitRes.json, "POST /public/kritik-saran");
    createdKritikCodes.push(created.tracking_code);

    // 2. PEMERINTAH baca read-only (PII diminimalkan) & ditolak balas 403
    const pmtList = await req(`/api/v1/internal/kritik-saran?q=${created.tracking_code}`, {
      token: pmtKabToken,
    });
    expect(pmtList.status).toBe(200);
    const pmtItems = pmtList.json.data as Array<{
      id: string;
      nama_pelapor: string | null;
      kontak_pelapor: string | null;
    }>;
    expect(pmtItems.length).toBe(1);
    const kritikId = pmtItems[0]?.id as string;
    expect(pmtItems[0]?.nama_pelapor).toBeNull();
    expect(pmtItems[0]?.kontak_pelapor).toBeNull();

    const pmtReplyDeny = await req(`/api/v1/internal/kritik-saran/${kritikId}/tanggapi`, {
      method: "PATCH",
      token: pmtKabToken,
      body: { status: "DITINJAU", tanggapan: "Pemerintah tidak boleh membalas" },
    });
    expect(pmtReplyDeny.status).toBe(403);

    // 3. PENGURUS Sukamaju balas DITINJAU -> SELESAI
    const pgrList = await req(`/api/v1/internal/kritik-saran?q=${created.tracking_code}`, {
      token: pengurusToken,
    });
    expect(pgrList.status).toBe(200);
    expect((pgrList.json.data as Array<{ nama_pelapor: string }>)[0]?.nama_pelapor).toBe(
      CANARY_NAMA,
    );

    const rReply1 = await req(`/api/v1/internal/kritik-saran/${kritikId}/tanggapi`, {
      method: "PATCH",
      token: pengurusToken,
      body: {
        status: "DITINJAU",
        tanggapan: "Terima kasih, kami sedang mengajukan penambahan pasokan ke distributor.",
      },
    });
    expect(rReply1.status).toBe(200);

    const rReply2 = await req(`/api/v1/internal/kritik-saran/${kritikId}/tanggapi`, {
      method: "PATCH",
      token: pengurusToken,
      body: {
        status: "SELESAI",
        tanggapan:
          "Pasokan tambahan 60 pouch Minyakita 1L sudah tersedia di gerai mulai besok pagi.",
      },
    });
    expect(rReply2.status).toBe(200);

    // Transisi mundur SELESAI -> DITINJAU ditolak 409
    const rRevert = await req(`/api/v1/internal/kritik-saran/${kritikId}/tanggapi`, {
      method: "PATCH",
      token: pengurusToken,
      body: { status: "DITINJAU", tanggapan: "Coba kembalikan status" },
    });
    expect(rRevert.status).toBe(409);

    // 4. Lacak tiket publik -> tampil status SELESAI & balasan TANPA PII!
    const trackRes = await req(`/api/v1/public/kritik-saran/track/${created.tracking_code}`, {
      ip: ipFlow,
    });
    expect(trackRes.status).toBe(200);
    const tracked = trackRes.json.data as {
      tracking_code: string;
      status: string;
      tanggapan: string;
      waktu_tanggapan: string;
    };
    expect(tracked.status).toBe("SELESAI");
    expect(tracked.tanggapan).toContain("60 pouch Minyakita");
    expect(tracked.waktu_tanggapan).toBeTruthy();
    expect(trackRes.text).not.toContain(CANARY_NAMA);
    expect(trackRes.text).not.toContain(CANARY_KONTAK);
    assertNoForbiddenPublicKeys(trackRes.json, "GET /public/kritik-saran/track/:code");

    // 5. Kiriman ke-2..5 sukses, kiriman ke-6 dalam 1 jam -> 429 RATE_LIMITED!
    for (let i = 2; i <= 5; i++) {
      const r = await req("/api/v1/public/kritik-saran", {
        method: "POST",
        ip: ipFlow,
        body: {
          kopdes_id: SUKAMAJU_ID,
          kategori: "PELAYANAN",
          pesan: `Uji batas rate limit masukan warga nomor ${i} di gerai Sukamaju.`,
        },
      });
      expect(r.status).toBe(201);
      createdKritikCodes.push((r.json.data as { tracking_code: string }).tracking_code);
    }

    const rSixth = await req("/api/v1/public/kritik-saran", {
      method: "POST",
      ip: ipFlow,
      body: {
        kopdes_id: SUKAMAJU_ID,
        kategori: "PELAYANAN",
        pesan: "Kiriman keenam dalam satu jam harus ditolak HTTP 429.",
      },
    });
    expect(rSixth.status).toBe(429);
    expect((rSixth.json.error as { code: string }).code).toBe("RATE_LIMITED");
    expect(Number(rSixth.headers.get("retry-after") ?? "0")).toBeGreaterThan(0);
  });
});

describe("Phase 5 — Automated Negative Security Test Suite (BR-10 / NFR-SEC-05)", () => {
  it("memastikan SELURUH endpoint /api/v1/public/* mengembalikan 0 field finansial & PII", async () => {
    const ipSec = "10.55.0.99";
    const endpoints = [
      "/api/v1/public/ping",
      "/api/v1/public/wilayah",
      "/api/v1/public/wilayah?level=PROVINSI",
      "/api/v1/public/wilayah?level=KAB_KOTA&parent_kode=32",
      "/api/v1/public/komoditas",
      "/api/v1/public/kopdes",
      "/api/v1/public/kopdes/sukamaju", // Target QR struk thermal 58mm!
      "/api/v1/public/harga",
      "/api/v1/public/harga?provinsi_kode=32&sort=selisih_desc",
      `/api/v1/public/harga/${BARANG_BERAS_ID}`,
      `/api/v1/public/harga/tren?barang_id=${BARANG_BERAS_ID}&range=30d`,
      `/api/v1/public/harga/tren?komoditas_id=${KOM_BERAS_SPHP_ID}&wilayah_kode=32&range=7d`,
    ];

    for (const ep of endpoints) {
      const r = await req(ep, { ip: ipSec });
      expect(r.status, `Endpoint ${ep} seharusnya HTTP 200`).toBe(200);
      assertNoForbiddenPublicKeys(r.json, ep);
    }

    // Verifikasi QR struk POS -> /kopdes/sukamaju mengembalikan 6 produk + disclaimer
    const qrTarget = await req("/api/v1/public/kopdes/sukamaju", { ip: ipSec });
    const qrData = qrTarget.json.data as {
      kopdes: { slug: string; kode: string };
      items: unknown[];
      disclaimer: string;
    };
    expect(qrData.kopdes.slug).toBe("sukamaju");
    expect(qrData.kopdes.kode).toBe("KMPSKM");
    expect(qrData.items.length).toBeGreaterThanOrEqual(6);
    expect(qrData.disclaimer).toContain("bukan bukti pelanggaran");

    // Error responses publik tidak membocorkan stack trace / SQL / field sensitif
    const notFound = await req("/api/v1/public/kopdes/tidak-ada-kopdes-xyz", { ip: ipSec });
    expect(notFound.status).toBe(404);
    assertNoForbiddenPublicKeys(notFound.json, "404 /public/kopdes/:slug");
    expect(notFound.text.toLowerCase()).not.toContain("select ");
    expect(notFound.text.toLowerCase()).not.toContain("postgres");

    // Path traversal pada /public/assets/* wajib ditolak
    const traversal = await req("/api/v1/public/assets/..%2F..%2F.env", { ip: ipSec });
    expect([400, 403, 404]).toContain(traversal.status);

    // Endpoint internal wajib ditolak 401 tanpa JWT
    const internalProtected = [
      "/api/v1/internal/keuangan/pemasukan",
      "/api/v1/internal/keuangan/pengeluaran",
      "/api/v1/internal/keuangan/rab",
      "/api/v1/internal/audit-trail",
      "/api/v1/internal/kritik-saran",
      "/api/v1/internal/jobs/logs",
    ];
    for (const ep of internalProtected) {
      const r = await req(ep, { ip: ipSec });
      expect(r.status, `${ep} harus 401 tanpa autentikasi`).toBe(401);
    }
  });

  it("memastikan apps/web-public memiliki 0 tautan ke menu keuangan, admin, atau login internal (EI-UI-06)", () => {
    const webPublicSrc = join(APP_ROOT, "apps/web-public/src");
    const files: string[] = [];
    const walk = (dir: string) => {
      if (!existsSync(dir)) return;
      for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) walk(full);
        else if (/\.(ts|tsx)$/.test(entry)) files.push(full);
      }
    };
    walk(webPublicSrc);
    expect(files.length).toBeGreaterThan(5);

    const forbiddenHrefPatterns = [
      /href=["']\/admin/,
      /href=["']\/pengurus/,
      /href=["']\/pemerintah/,
      /href=["']\/login/,
      /href=["']\/keuangan/,
      /href=["']\/rab/,
      /\/api\/v1\/internal/,
      /panel\.kopdesmerahputih\.id/,
    ];

    for (const f of files) {
      const content = readFileSync(f, "utf8");
      for (const pat of forbiddenHrefPatterns) {
        expect(pat.test(content), `${f} melanggar isolasi UI web-public (${pat})`).toBe(false);
      }
    }
  });
});
