import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { getInternalRwDb, schema } from "@kopdes/db/internal";
import { generateUuidV7 } from "@kopdes/shared/format";
import { eq, inArray } from "drizzle-orm";
import ExcelJS from "exceljs";
import postgres from "postgres";
import { createApp } from "../index.ts";
import {
  ClickHouseHttpError,
  fetchPublicPriceTrendsFromClickHouse,
  queryPublicClickHouse,
} from "../lib/clickhouse-public.ts";
import { pingClickHouse, queryInternalClickHouse } from "../lib/clickhouse.ts";
import { clearAllLoginLocksForTest } from "../middleware/rateLimit.ts";
import { currentPeriodeWib } from "../modules/kepatuhan/service.ts";
import {
  type EmailMessage,
  type EmailNotificationAdapter,
  NoopEmailAdapter,
  ResendEmailAdapter,
  SmtpEmailAdapter,
  buildHighSeverityAnomalyEmail,
  createEmailNotificationAdapter,
  dispatchHighSeverityAnomalyEmail,
  flushPendingAnomalyEmails,
  resolveHighAnomalyEmailRecipients,
  setEmailNotificationAdapterForTest,
} from "../modules/notifikasi/email.ts";
import { notifyAnomalyCreated } from "../modules/notifikasi/service.ts";
import { syncPostgresToClickHouse } from "../modules/olap/sync.ts";
import {
  ClickHouseAnalyticsRepository,
  PostgresAnalyticsRepository,
  createAnalyticsRepository,
} from "../repositories/analytics/index.ts";

const ADMIN_URL =
  process.env.DATABASE_MIGRATION_URL ??
  "postgresql://kopdes_admin:kopdes_admin_dev_only@127.0.0.1:5432/kopdes";
const DEMO_PASSWORD = process.env.SEED_DEMO_PASSWORD ?? "KopdesDemo2026!";
const SUKAMAJU_ID = "01930000-1000-7000-8000-000000000001";
const BARANG_BERAS_ID = "01930000-6000-7000-8000-000000000001";
const KOM_BERAS_SPHP_ID = "01930000-2000-7000-8000-000000000001";
const PERIODE = currentPeriodeWib();
const TEST_PREFIX = `P6${Date.now().toString().slice(-6)}`;

const app = createApp();
const adminSql = postgres(ADMIN_URL, { max: 4 });
const db = getInternalRwDb();

const createdCsvSkus: string[] = [];
const createdPemasukanIds: string[] = [];
const createdAnomaliIds: string[] = [];

async function req(
  path: string,
  options?: {
    method?: string;
    token?: string;
    body?: unknown;
    formData?: FormData;
  },
) {
  const headers: Record<string, string> = {};
  if (options?.token) headers.Authorization = `Bearer ${options.token}`;
  let rawBody: string | FormData | undefined;
  if (options?.formData) {
    rawBody = options.formData;
  } else if (options?.body !== undefined) {
    headers["Content-Type"] = "application/json";
    rawBody = JSON.stringify(options.body);
  }

  const response = await app.handle(
    new Request(`http://localhost:3001${path}`, {
      method: options?.method ?? "GET",
      headers,
      body: rawBody,
    }),
  );

  const ab = await response.arrayBuffer();
  const buffer = new Uint8Array(ab);
  let json: Record<string, unknown> = {};
  const ct = response.headers.get("content-type") ?? "";
  if (ct.includes("application/json")) {
    try {
      json = JSON.parse(new TextDecoder().decode(buffer)) as Record<string, unknown>;
    } catch {
      json = {};
    }
  }
  return { status: response.status, response, buffer, json };
}

async function login(username: string, password = DEMO_PASSWORD): Promise<string> {
  await clearAllLoginLocksForTest(username, "127.0.0.1");
  const res = await req("/api/v1/internal/auth/login", {
    method: "POST",
    body: { username, password, client_type: "POS_MOBILE" },
  });
  expect(res.status).toBe(200);
  const data = res.json.data as { access_token: string };
  return data.access_token;
}

/**
 * Server TCP SMTP minimal berbasis `Bun.listen` untuk menguji `SmtpEmailAdapter` secara nyata
 * tanpa mengirim trafik keluar jaringan.
 */
function startMockSmtpServer() {
  const captured: Array<{ mailFrom: string; rcptTo: string[]; data: string }> = [];

  const server = Bun.listen<{
    inData: boolean;
    lineBuf: string;
    mailFrom: string;
    rcptTo: string[];
    dataBuf: string;
  }>({
    hostname: "127.0.0.1",
    port: 0,
    socket: {
      open(socket) {
        socket.data = {
          inData: false,
          lineBuf: "",
          mailFrom: "",
          rcptTo: [],
          dataBuf: "",
        };
        socket.write("220 kopdes-mock-smtp.local ESMTP ready\r\n");
      },
      data(socket, chunk) {
        socket.data.lineBuf += new TextDecoder().decode(chunk);
        while (socket.data.lineBuf.includes("\r\n")) {
          const idx = socket.data.lineBuf.indexOf("\r\n");
          const line = socket.data.lineBuf.slice(0, idx);
          socket.data.lineBuf = socket.data.lineBuf.slice(idx + 2);

          if (socket.data.inData) {
            if (line === ".") {
              socket.data.inData = false;
              captured.push({
                mailFrom: socket.data.mailFrom,
                rcptTo: [...socket.data.rcptTo],
                data: socket.data.dataBuf,
              });
              socket.data.mailFrom = "";
              socket.data.rcptTo = [];
              socket.data.dataBuf = "";
              socket.write("250 2.0.0 OK queued as mock-msg-001\r\n");
            } else {
              socket.data.dataBuf += `${line}\r\n`;
            }
            continue;
          }

          const upper = line.toUpperCase();
          if (upper.startsWith("EHLO")) {
            socket.write("250-kopdes-mock-smtp.local\r\n250 SIZE 10485760\r\n");
          } else if (upper.startsWith("HELO")) {
            socket.write("250 kopdes-mock-smtp.local\r\n");
          } else if (upper.startsWith("MAIL FROM:")) {
            socket.data.mailFrom = line.slice(10).trim();
            socket.write("250 2.1.0 OK\r\n");
          } else if (upper.startsWith("RCPT TO:")) {
            socket.data.rcptTo.push(line.slice(8).trim());
            socket.write("250 2.1.5 OK\r\n");
          } else if (upper === "DATA") {
            socket.data.inData = true;
            socket.write("354 End data with <CR><LF>.<CR><LF>\r\n");
          } else if (upper === "RSET") {
            socket.data.mailFrom = "";
            socket.data.rcptTo = [];
            socket.data.dataBuf = "";
            socket.write("250 2.0.0 OK\r\n");
          } else if (upper === "QUIT") {
            socket.write("221 2.0.0 Bye\r\n");
            socket.end();
          } else if (upper === "NOOP") {
            socket.write("250 2.0.0 OK\r\n");
          } else {
            socket.write("502 Command not implemented\r\n");
          }
        }
      },
    },
  });

  return {
    port: server.port,
    captured,
    stop: () => server.stop(true),
  };
}

let pengurusToken = "";
let pmtPusatToken = "";
let kasirToken = "";
let allKopdesIds: string[] = [];

beforeAll(async () => {
  pengurusToken = await login("pengurus_sukamaju");
  pmtPusatToken = await login("pemerintah_pusat");
  kasirToken = await login("kasir_siti");

  const kRows = await db
    .select({ id: schema.kopdes.id })
    .from(schema.kopdes)
    .where(eq(schema.kopdes.status, "AKTIF"));
  allKopdesIds = kRows.map((k) => k.id);
  expect(allKopdesIds.length).toBeGreaterThanOrEqual(10);
});

afterAll(async () => {
  setEmailNotificationAdapterForTest(null, null);

  // Bersihkan barang yang dibuat via uji impor CSV (hapus child dulu sesuai FK RESTRICT)
  if (createdCsvSkus.length > 0) {
    const bRows = await db
      .select({ id: schema.barang.id })
      .from(schema.barang)
      .where(inArray(schema.barang.kodeSku, createdCsvSkus));
    const bIds = bRows.map((b) => b.id);
    if (bIds.length > 0) {
      await adminSql.unsafe("ALTER TABLE mutasi_stok DISABLE TRIGGER USER");
      try {
        await adminSql`DELETE FROM perbandingan_harga WHERE barang_id = ANY(${bIds}::uuid[])`;
        await adminSql`DELETE FROM mutasi_stok WHERE barang_id = ANY(${bIds}::uuid[])`;
        await adminSql`DELETE FROM stok WHERE barang_id = ANY(${bIds}::uuid[])`;
        await adminSql`DELETE FROM barang WHERE id = ANY(${bIds}::uuid[])`;
      } finally {
        await adminSql.unsafe("ALTER TABLE mutasi_stok ENABLE TRIGGER USER");
      }
    }
  }

  // Bersihkan baris uji incremental OLAP (kembalikan state trigger segera)
  if (createdPemasukanIds.length > 0) {
    await adminSql.unsafe("ALTER TABLE pemasukan DISABLE TRIGGER USER");
    try {
      await adminSql`DELETE FROM pemasukan WHERE id = ANY(${createdPemasukanIds}::uuid[])`;
    } finally {
      await adminSql.unsafe("ALTER TABLE pemasukan ENABLE TRIGGER USER");
    }
  }

  if (createdAnomaliIds.length > 0) {
    await adminSql`DELETE FROM notifikasi WHERE anomali_id = ANY(${createdAnomaliIds}::uuid[])`;
    await adminSql.unsafe("ALTER TABLE anomali DISABLE TRIGGER USER");
    try {
      await adminSql`DELETE FROM anomali WHERE id = ANY(${createdAnomaliIds}::uuid[])`;
    } finally {
      await adminSql.unsafe("ALTER TABLE anomali ENABLE TRIGGER USER");
    }
  }

  // Pastikan ClickHouse kembali bersih sesuai state PostgreSQL setelah cleanup
  if ((await pingClickHouse(1000)) === "ok") {
    await syncPostgresToClickHouse(db, {
      mode: "full",
      triggeredBy: "MANUAL",
      recordLog: false,
      ensurePeriodes: [PERIODE],
    });
  }

  await adminSql.end();
});

// =============================================================================
// 1. P6-01, P6-02, P6-03: ClickHouse OLAP Dual-DB Isolation, ETL, Parity & Benchmark
// =============================================================================

describe("Phase 6 — ClickHouse OLAP (P6-01, P6-02, P6-03)", () => {
  it("dual database analytics_public & analytics_internal terpisah dan kopdes_ch_public_ro diblokir dari data internal (BR-10)", async () => {
    expect(await pingClickHouse(3000)).toBe("ok");

    const pubTables = await queryInternalClickHouse<{ name: string }>(
      "SELECT name FROM system.tables WHERE database = 'analytics_public' ORDER BY name",
    );
    expect(pubTables.map((t) => t.name)).toEqual(["fact_harga_harian"]);

    // Pastikan kolom sensitif tidak pernah ada di analytics_public.fact_harga_harian
    const pubCols = await queryInternalClickHouse<{ name: string }>(
      "SELECT name FROM system.columns WHERE database = 'analytics_public' AND table = 'fact_harga_harian'",
    );
    const colNames = new Set(pubCols.map((c) => c.name));
    for (const forbidden of [
      "harga_beli",
      "pemasukan_nominal",
      "pengeluaran_nominal",
      "rab_nominal",
      "skor_total",
      "nama_pelapor",
      "kontak_pelapor",
      "password_hash",
    ]) {
      expect(colNames.has(forbidden)).toBe(false);
    }

    const intTables = await queryInternalClickHouse<{ name: string }>(
      "SELECT name FROM system.tables WHERE database = 'analytics_internal' ORDER BY name",
    );
    expect(intTables.map((t) => t.name)).toEqual([
      "dim_barang",
      "dim_komoditas",
      "dim_kopdes",
      "etl_watermarks",
      "fact_anomali_events",
      "fact_anomali_ringkas",
      "fact_kepatuhan_bulanan",
      "fact_keuangan_bulanan",
      "fact_pembelian_harian",
      "fact_pembelian_item_harian",
      "fact_penjualan_harian",
      "fact_penjualan_item_harian",
      "fact_penjualan_jam",
    ]);

    // kopdes_ch_public_ro BOLEH baca analytics_public
    const pubCount = await queryPublicClickHouse<{ c: string | number }>(
      "SELECT count() AS c FROM analytics_public.fact_harga_harian",
    );
    expect(pubCount.length).toBe(1);

    // kopdes_ch_public_ro WAJIB DITOLAK membaca analytics_internal.*
    for (const table of [
      "analytics_internal.fact_keuangan_bulanan",
      "analytics_internal.fact_penjualan_harian",
      "analytics_internal.fact_penjualan_item_harian",
      "analytics_internal.fact_penjualan_jam",
      "analytics_internal.fact_pembelian_harian",
      "analytics_internal.fact_pembelian_item_harian",
      "analytics_internal.fact_anomali_ringkas",
      "analytics_internal.fact_anomali_events",
      "analytics_internal.fact_kepatuhan_bulanan",
      "analytics_internal.dim_kopdes",
      "analytics_internal.dim_komoditas",
      "analytics_internal.dim_barang",
      "analytics_internal.etl_watermarks",
    ]) {
      let denied = false;
      try {
        await queryPublicClickHouse(`SELECT count() AS c FROM ${table}`);
      } catch (err) {
        denied = err instanceof ClickHouseHttpError && err.status >= 400;
      }
      expect(denied, `kopdes_ch_public_ro seharusnya ditolak akses ${table}`).toBe(true);
    }
  });

  it("factory createAnalyticsRepository memilih driver postgres vs clickhouse dengan tepat", () => {
    expect(createAnalyticsRepository("postgres")).toBeInstanceOf(PostgresAnalyticsRepository);
    expect(createAnalyticsRepository("clickhouse")).toBeInstanceOf(ClickHouseAnalyticsRepository);
  });

  it("backfill penuh olap:sync-clickhouse berhasil, menulis watermark & job_execution_log", async () => {
    const res = await syncPostgresToClickHouse(db, {
      mode: "full",
      triggeredBy: "MANUAL",
      ensurePeriodes: [PERIODE],
    });

    expect(res.status).toBe("SUCCESS");
    expect(res.mode).toBe("full");
    expect(res.counts.kopdes).toBeGreaterThanOrEqual(10);
    expect(res.counts.kepatuhan_bulanan).toBeGreaterThanOrEqual(10);
    expect(res.logId).toBeTruthy();

    const [logRow] = await db
      .select()
      .from(schema.jobExecutionLog)
      .where(eq(schema.jobExecutionLog.id, res.logId as string))
      .limit(1);
    expect(logRow?.jobName).toBe("olap:sync-clickhouse");
    expect(logRow?.adapterName).toBe("clickhouse");
    expect(logRow?.status).toBe("SUCCESS");
    expect(logRow?.recordsSaved).toBe(res.totalRows);

    const wms = await queryInternalClickHouse<{ stream_name: string }>(
      "SELECT DISTINCT stream_name FROM analytics_internal.etl_watermarks ORDER BY stream_name",
    );
    expect(wms.length).toBe(12);
  });

  it("PARITY TEST: output PostgresAnalyticsRepository vs ClickHouseAnalyticsRepository 100% identik pada 10+ Kopdes", async () => {
    const pgRepo = new PostgresAnalyticsRepository();
    const chRepo = new ClickHouseAnalyticsRepository();

    const toDate = new Date().toISOString().slice(0, 10);
    const fromDate = new Date(Date.now() - 365 * 86400 * 1000).toISOString().slice(0, 10);

    // 1. Public Price Trends (barang, komoditas, kopdes, wilayah provinsi & kab/kota)
    const trendQueries = [
      { barangId: BARANG_BERAS_ID, fromDate, toDate },
      { komoditasId: KOM_BERAS_SPHP_ID, fromDate, toDate },
      { komoditasId: KOM_BERAS_SPHP_ID, wilayahKode: "32", fromDate, toDate },
      { komoditasId: KOM_BERAS_SPHP_ID, wilayahKode: "3204", fromDate, toDate },
      { kopdesId: SUKAMAJU_ID, fromDate, toDate },
      { fromDate, toDate },
    ];
    for (const tq of trendQueries) {
      const [pgTrend, chTrend] = await Promise.all([
        pgRepo.getPublicPriceTrends(tq),
        chRepo.getPublicPriceTrends(tq),
      ]);
      expect(chTrend).toEqual(pgTrend);
    }

    // Juga cek parity endpoint /api/v1/public/harga/tren vs fetchPublicPriceTrendsFromClickHouse
    const pubBarangTrend = await req(
      `/api/v1/public/harga/tren?barang_id=${BARANG_BERAS_ID}&from=${fromDate}&to=${toDate}`,
    );
    expect(pubBarangTrend.status).toBe(200);
    const chDirectBarang = await fetchPublicPriceTrendsFromClickHouse({
      barangId: BARANG_BERAS_ID,
      fromDate,
      toDate,
    });
    expect(chDirectBarang.series).toEqual(
      (pubBarangTrend.json.data as { series: typeof chDirectBarang.series }).series,
    );

    const pubKomTrend = await req(
      `/api/v1/public/harga/tren?komoditas_id=${KOM_BERAS_SPHP_ID}&wilayah_kode=32&from=${fromDate}&to=${toDate}`,
    );
    expect(pubKomTrend.status).toBe(200);
    const chDirectKom = await fetchPublicPriceTrendsFromClickHouse({
      komoditasId: KOM_BERAS_SPHP_ID,
      wilayahKode: "32",
      fromDate,
      toDate,
    });
    expect(chDirectKom.series).toEqual(
      (pubKomTrend.json.data as { series: typeof chDirectKom.series }).series,
    );

    // 2. Finance Monthly Trends (6 & 12 bulan, 1 Kopdes & semua 10+ Kopdes)
    for (const months of [6, 12] as const) {
      const [pgAll, chAll] = await Promise.all([
        pgRepo.getFinanceMonthlyTrends({ kopdesIds: allKopdesIds, months, endPeriode: PERIODE }),
        chRepo.getFinanceMonthlyTrends({ kopdesIds: allKopdesIds, months, endPeriode: PERIODE }),
      ]);
      expect(chAll).toEqual(pgAll);

      const [pgOne, chOne] = await Promise.all([
        pgRepo.getFinanceMonthlyTrends({ kopdesIds: [SUKAMAJU_ID], months, endPeriode: PERIODE }),
        chRepo.getFinanceMonthlyTrends({ kopdesIds: [SUKAMAJU_ID], months, endPeriode: PERIODE }),
      ]);
      expect(chOne).toEqual(pgOne);
    }

    // 3. National Kopdes Comparison (seluruh mode sort + paginasi + filter kategori)
    const sorts = [
      "skor_desc",
      "skor_asc",
      "realisasi_desc",
      "realisasi_asc",
      "anomali_desc",
      "pemasukan_desc",
      "pengeluaran_desc",
      "nama_asc",
    ] as const;
    for (const sort of sorts) {
      const [pgCmp, chCmp] = await Promise.all([
        pgRepo.getNationalKopdesComparison({
          kopdesIds: allKopdesIds,
          periode: PERIODE,
          sort,
          page: 1,
          limit: 50,
        }),
        chRepo.getNationalKopdesComparison({
          kopdesIds: allKopdesIds,
          periode: PERIODE,
          sort,
          page: 1,
          limit: 50,
        }),
      ]);
      expect(chCmp.total).toBe(pgCmp.total);
      expect(chCmp.items.length).toBeGreaterThanOrEqual(10);
      // Untuk sort dengan potensi tie (mis. realisasi/pemasukan sama = 0), cocokkan per kopdes_id & urutan nilai kunci
      const pgById = new Map(pgCmp.items.map((r) => [r.kopdes_id, r]));
      for (const chRow of chCmp.items) {
        const expected = pgById.get(chRow.kopdes_id);
        expect(expected).toBeDefined();
        if (expected) expect(chRow).toEqual(expected);
      }
      if (sort === "skor_desc" || sort === "skor_asc" || sort === "nama_asc") {
        expect(chCmp.items).toEqual(pgCmp.items);
      }
    }

    // Paginasi halaman 1 & 2 (skor_desc deterministik dengan tie-breaker nama ASC)
    for (const page of [1, 2]) {
      const [pgPage, chPage] = await Promise.all([
        pgRepo.getNationalKopdesComparison({
          kopdesIds: allKopdesIds,
          periode: PERIODE,
          sort: "skor_desc",
          page,
          limit: 5,
        }),
        chRepo.getNationalKopdesComparison({
          kopdesIds: allKopdesIds,
          periode: PERIODE,
          sort: "skor_desc",
          page,
          limit: 5,
        }),
      ]);
      expect(chPage).toEqual(pgPage);
    }

    // 4. Anomaly Summary (unfiltered -> fact_anomali_ringkas & filtered -> fact_anomali_events)
    const [pgAnomAll, chAnomAll] = await Promise.all([
      pgRepo.getAnomalySummary({ kopdesIds: allKopdesIds }),
      chRepo.getAnomalySummary({ kopdesIds: allKopdesIds }),
    ]);
    expect(chAnomAll).toEqual(pgAnomAll);

    const fromTs = new Date(Date.now() - 30 * 86400 * 1000);
    const toTs = new Date();
    const [pgAnomWin, chAnomWin] = await Promise.all([
      pgRepo.getAnomalySummary({ kopdesIds: allKopdesIds, from: fromTs, to: toTs }),
      chRepo.getAnomalySummary({ kopdesIds: allKopdesIds, from: fromTs, to: toTs }),
    ]);
    expect(chAnomWin).toEqual(pgAnomWin);
  });

  it("incremental sync berbasis watermark menangkap pemasukan baru & transisi status anomali dengan parity 100%", async () => {
    const pgRepo = new PostgresAnalyticsRepository();
    const chRepo = new ClickHouseAnalyticsRepository();

    const [pengurusUser] = await db
      .select({ id: schema.pengguna.id })
      .from(schema.pengguna)
      .where(eq(schema.pengguna.username, "pengurus_sukamaju"))
      .limit(1);
    expect(pengurusUser).toBeTruthy();
    const pengurusUserId = pengurusUser?.id ?? "";
    expect(pengurusUserId).not.toBe("");

    // Tambah pemasukan & anomali baru di PostgreSQL
    const now = new Date();
    const pemId = generateUuidV7(now.getTime());
    const anomId = generateUuidV7(now.getTime());
    createdPemasukanIds.push(pemId);
    createdAnomaliIds.push(anomId);

    const todayStr = `${PERIODE}-07`;
    await db.insert(schema.pemasukan).values({
      id: pemId,
      kopdesId: SUKAMAJU_ID,
      sumber: "LAINNYA",
      nominal: 123_456,
      tanggal: todayStr,
      keterangan: `Uji incremental OLAP ${TEST_PREFIX}`,
      entriKoreksi: false,
      dibuatOleh: pengurusUserId,
      createdAt: now,
    });

    await db.insert(schema.anomali).values({
      id: anomId,
      dedupKey: `TEST_P6_INC:${TEST_PREFIX}`,
      kopdesId: SUKAMAJU_ID,
      jenis: "TRANSAKSI_BESAR",
      keparahan: "SEDANG",
      referensiTipe: "PENGELUARAN",
      referensiId: pemId,
      judul: `Uji Anomali Incremental ${TEST_PREFIX}`,
      status: "BARU",
      waktuDeteksi: now,
      updatedAt: now,
    });

    // Incremental sync #1
    const inc1 = await syncPostgresToClickHouse(db, {
      mode: "incremental",
      triggeredBy: "SCHEDULE",
      recordLog: false,
    });
    expect(inc1.counts.keuangan_bulanan).toBeGreaterThan(0);
    expect(inc1.counts.anomali_events).toBeGreaterThan(0);
    expect(inc1.counts.anomali_ringkas).toBeGreaterThan(0);

    const [pgTrend1, chTrend1] = await Promise.all([
      pgRepo.getFinanceMonthlyTrends({ kopdesIds: [SUKAMAJU_ID], months: 6, endPeriode: PERIODE }),
      chRepo.getFinanceMonthlyTrends({ kopdesIds: [SUKAMAJU_ID], months: 6, endPeriode: PERIODE }),
    ]);
    expect(chTrend1).toEqual(pgTrend1);

    const [pgAnom1, chAnom1] = await Promise.all([
      pgRepo.getAnomalySummary({ kopdesIds: [SUKAMAJU_ID] }),
      chRepo.getAnomalySummary({ kopdesIds: [SUKAMAJU_ID] }),
    ]);
    expect(chAnom1).toEqual(pgAnom1);

    // Transisi status anomali BARU -> SELESAI_DIBENARKAN (mengubah skor kepatuhan & bucket ringkas!)
    const later = new Date(Date.now() + 200);
    await db
      .update(schema.anomali)
      .set({
        status: "SELESAI_DIBENARKAN",
        kesimpulanAkhir: "Diverifikasi sebagai data uji incremental Phase 6.",
        ditutupOleh: pengurusUserId,
        ditutupPada: later,
        updatedAt: later,
      })
      .where(eq(schema.anomali.id, anomId));

    // Incremental sync #2
    await syncPostgresToClickHouse(db, {
      mode: "incremental",
      triggeredBy: "SCHEDULE",
      recordLog: false,
    });

    const [pgAnom2, chAnom2] = await Promise.all([
      pgRepo.getAnomalySummary({ kopdesIds: allKopdesIds }),
      chRepo.getAnomalySummary({ kopdesIds: allKopdesIds }),
    ]);
    expect(chAnom2).toEqual(pgAnom2);

    const [pgCmp2, chCmp2] = await Promise.all([
      pgRepo.getNationalKopdesComparison({
        kopdesIds: [SUKAMAJU_ID],
        periode: PERIODE,
        page: 1,
        limit: 10,
      }),
      chRepo.getNationalKopdesComparison({
        kopdesIds: [SUKAMAJU_ID],
        periode: PERIODE,
        page: 1,
        limit: 10,
      }),
    ]);
    expect(chCmp2).toEqual(pgCmp2);
  });

  it("BENCHMARK (NFR-PRF-05): query agregat dashboard nasional & tren harga ClickHouse < 2 detik", async () => {
    const chRepo = new ClickHouseAnalyticsRepository();
    const toDate = new Date().toISOString().slice(0, 10);
    const fromDate = new Date(Date.now() - 365 * 86400 * 1000).toISOString().slice(0, 10);

    const t0 = performance.now();
    await chRepo.getNationalKopdesComparison({
      kopdesIds: allKopdesIds,
      periode: PERIODE,
      sort: "skor_desc",
      page: 1,
      limit: 50,
    });
    const natMs = performance.now() - t0;

    const t1 = performance.now();
    await chRepo.getFinanceMonthlyTrends({
      kopdesIds: allKopdesIds,
      months: 12,
      endPeriode: PERIODE,
    });
    const finMs = performance.now() - t1;

    const t2 = performance.now();
    await chRepo.getPublicPriceTrends({ fromDate, toDate });
    const trendMs = performance.now() - t2;

    const t3 = performance.now();
    await chRepo.getAnomalySummary({ kopdesIds: allKopdesIds });
    const anomMs = performance.now() - t3;

    console.info(
      `[P6 Benchmark ClickHouse] nasional=${natMs.toFixed(1)}ms | keuangan_12m=${finMs.toFixed(1)}ms | tren_harga_365d=${trendMs.toFixed(1)}ms | anomali=${anomMs.toFixed(1)}ms`,
    );

    expect(natMs).toBeLessThan(2000);
    expect(finMs).toBeLessThan(2000);
    expect(trendMs).toBeLessThan(2000);
    expect(anomMs).toBeLessThan(2000);
  });
});

// =============================================================================
// 2. P6-04: Impor CSV Master Barang (`POST /api/v1/internal/barang/import-csv`)
// =============================================================================

describe("Phase 6 — Impor CSV Master Barang FR-BRG-06 (P6-04)", () => {
  it("menolak peran non-PENGURUS (403), file biner tersamar (415), header kurang (422), dan >1.000 baris (422)", async () => {
    const makeFd = (content: string | Uint8Array, name = "barang.csv") => {
      const fd = new FormData();
      if (typeof content === "string") {
        fd.append("file", new Blob([content], { type: "text/csv" }), name);
      } else {
        const ab = new ArrayBuffer(content.byteLength);
        new Uint8Array(ab).set(content);
        fd.append("file", new Blob([ab], { type: "text/csv" }), name);
      }
      return fd;
    };

    // 403 untuk PEMERINTAH & KASIR
    const pmtRes = await req("/api/v1/internal/barang/import-csv", {
      method: "POST",
      token: pmtPusatToken,
      formData: makeFd("kode_sku,nama,kategori,satuan,harga_beli,harga_jual\n"),
    });
    expect(pmtRes.status).toBe(403);

    const ksrRes = await req("/api/v1/internal/barang/import-csv", {
      method: "POST",
      token: kasirToken,
      formData: makeFd("kode_sku,nama,kategori,satuan,harga_beli,harga_jual\n"),
    });
    expect(ksrRes.status).toBe(403);

    // 415 file .exe diganti nama .csv (MZ magic bytes)
    const fakeExe = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]);
    const binRes = await req("/api/v1/internal/barang/import-csv", {
      method: "POST",
      token: pengurusToken,
      formData: makeFd(fakeExe, "malware.csv"),
    });
    expect(binRes.status).toBe(415);
    expect((binRes.json.error as { code: string }).code).toBe("UNSUPPORTED_FILE_TYPE");

    // 422 header wajib kurang
    const badHdrRes = await req("/api/v1/internal/barang/import-csv", {
      method: "POST",
      token: pengurusToken,
      formData: makeFd("kode_sku,nama\nABC-1,Barang A\n"),
    });
    expect(badHdrRes.status).toBe(422);

    // 422 melebihi 1.000 baris data (1.001 baris)
    const lines = ["kode_sku,nama,kategori,satuan,harga_beli,harga_jual"];
    for (let i = 1; i <= 1001; i++) {
      lines.push(`OVER-${i},Barang ${i},Sembako,pcs,1000,1500`);
    }
    const overRes = await req("/api/v1/internal/barang/import-csv", {
      method: "POST",
      token: pengurusToken,
      formData: makeFd(lines.join("\n")),
    });
    expect(overRes.status).toBe(422);
  });

  it("melakukan partial import akurat untuk campuran baris valid & invalid (termasuk quote, BOM, komoditas_kode & audit trail)", async () => {
    const sku1 = `${TEST_PREFIX}-01`;
    const sku2 = `${TEST_PREFIX}-02`;
    const sku3 = `${TEST_PREFIX}-03`;
    const bc1 = `899${TEST_PREFIX.slice(-6)}01`;
    createdCsvSkus.push(sku1, sku2, sku3);

    const csv = [
      "\uFEFFkode_sku,barcode,nama,kategori,satuan,faktor_konversi_satuan,harga_beli,harga_jual,teregulasi,kena_ppn,tarif_ppn_persen,stok_minimum,stok_awal,komoditas_kode,is_quick_sku",
      // Baris 2: VALID (quoted comma + stok_awal 15 + komoditas BERAS_SPHP)
      `${sku1},${bc1},"Beras Lokal, Pulen 5kg",Sembako,sak,5,58000,62500,true,false,0,5,15,BERAS_SPHP,true`,
      // Baris 3: VALID (PPN 11%, tanpa barcode)
      `${sku2},,Kecap Desa Manis 275ml,Bumbu Desa,btl,1,12000,15500,false,ya,,4,10,,false`,
      // Baris 4: INVALID — duplikat SKU dalam CSV yang sama
      `${sku1},,Duplikat Dalam CSV,Sembako,kg,1,10000,12000,false,false,0,2,0,,false`,
      // Baris 5: INVALID — duplikat SKU eksisting seed (BRS-001)
      "BRS-001,,Duplikat Seed,Sembako,sak,5,58000,62500,true,false,0,5,0,,false",
      // Baris 6: INVALID — duplikat barcode dalam CSV
      `${TEST_PREFIX}-BADBC,${bc1},Duplikat Barcode,Sembako,pcs,1,5000,7000,false,false,0,5,0,,false`,
      // Baris 7: INVALID — harga_jual desimal (bukan integer Rupiah)
      `${TEST_PREFIX}-DEC,,Harga Desimal,Sembako,kg,1,10000,12500.5,false,false,0,5,0,,false`,
      // Baris 8: INVALID — harga_jual 0
      `${TEST_PREFIX}-ZERO,,Harga Nol,Sembako,kg,1,10000,0,false,false,0,5,0,,false`,
      // Baris 9: INVALID — komoditas_kode tak dikenal
      `${TEST_PREFIX}-KOM,,Komoditas Ngawur,Sembako,kg,1,10000,12000,false,false,0,5,0,TIDAK_ADA_KODE,false`,
      // Baris 10: INVALID — boolean teregulasi tidak valid
      `${TEST_PREFIX}-BOOL,,Bool Salah,Sembako,kg,1,10000,12000,mungkin,false,0,5,0,,false`,
    ].join("\r\n");

    const fd = new FormData();
    fd.append("file", new Blob([csv], { type: "text/csv" }), "mix-barang.csv");

    const res = await req("/api/v1/internal/barang/import-csv", {
      method: "POST",
      token: pengurusToken,
      formData: fd,
    });
    expect(res.status).toBe(200);

    const data = res.json.data as {
      total_rows: number;
      imported: number;
      skipped: number;
      imported_skus: string[];
      errors: Array<{ row: number; kode_sku: string | null; field?: string; reason: string }>;
    };

    expect(data.total_rows).toBe(9);
    expect(data.imported).toBe(2);
    expect(data.skipped).toBe(7);
    expect(data.imported_skus).toEqual([sku1, sku2]);
    expect(data.errors.map((e) => e.row)).toEqual([4, 5, 6, 7, 8, 9, 10]);

    // Verifikasi barang & stok awal + mutasi_stok + PPN default 11% tersimpan benar
    const [b1] = await db
      .select()
      .from(schema.barang)
      .where(eq(schema.barang.kodeSku, sku1))
      .limit(1);
    expect(b1).toBeDefined();
    expect(b1?.nama).toBe("Beras Lokal, Pulen 5kg");
    expect(b1?.teregulasi).toBe(true);
    expect(b1?.komoditasReferensiId).toBe(KOM_BERAS_SPHP_ID);

    const [s1] = await db
      .select()
      .from(schema.stok)
      .where(eq(schema.stok.barangId, b1?.id ?? ""))
      .limit(1);
    expect(Number(s1?.saldo)).toBe(15);

    const [b2] = await db
      .select()
      .from(schema.barang)
      .where(eq(schema.barang.kodeSku, sku2))
      .limit(1);
    expect(b2?.kenaPpn).toBe(true);
    expect(Number(b2?.tarifPpnPersen)).toBe(11);

    // Uji delimiter titik koma (`;`) seperti ekspor Excel lokal Indonesia
    const semiCsv = [
      "kode_sku;nama;kategori;satuan;faktor_konversi_satuan;harga_beli;harga_jual;stok_awal",
      `${sku3};Garam Halus 500g;Bumbu Desa;bks;0,5;3000;4500;20`,
    ].join("\n");
    const fdSemi = new FormData();
    fdSemi.append("file", new Blob([semiCsv], { type: "text/csv" }), "semi.csv");
    const semiRes = await req("/api/v1/internal/barang/import-csv", {
      method: "POST",
      token: pengurusToken,
      formData: fdSemi,
    });
    expect(semiRes.status).toBe(200);
    expect((semiRes.json.data as { imported: number }).imported).toBe(1);

    // Verifikasi tercatat di audit_trail
    const auditRes = await req(
      "/api/v1/internal/audit-trail?objek_tipe=BARANG_IMPORT_CSV&aksi=CREATE&limit=5",
      { token: pmtPusatToken },
    );
    expect(auditRes.status).toBe(200);
    expect((auditRes.json.data as unknown[]).length).toBeGreaterThanOrEqual(2);
  });
});

// =============================================================================
// 3. P6-05: Ekspor Excel (.xlsx) via exceljs (`GET /api/v1/internal/laporan/export`)
// =============================================================================

describe("Phase 6 — Ekspor Excel .xlsx via exceljs (P6-05)", () => {
  it("menghasilkan workbook .xlsx valid untuk semua 5 jenis laporan & mencatat audit EXPORT", async () => {
    const jenisList = ["keuangan", "audit", "kepatuhan", "anomali", "audit_trail"] as const;

    for (const jenis of jenisList) {
      const res = await req(
        `/api/v1/internal/laporan/export?jenis=${jenis}&format=xlsx&periode=${PERIODE}`,
        { token: pmtPusatToken },
      );
      expect(res.status, `export ${jenis}.xlsx gagal`).toBe(200);
      expect(res.response.headers.get("content-type")).toBe(
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      );
      expect(res.response.headers.get("content-disposition")).toContain(
        `kopdes-${jenis}-${PERIODE}-`,
      );
      expect(res.response.headers.get("content-disposition")).toContain(".xlsx");
      expect(res.response.headers.get("x-content-type-options")).toBe("nosniff");
      // ZIP/OOXML magic bytes: PK\x03\x04
      expect(res.buffer[0]).toBe(0x50);
      expect(res.buffer[1]).toBe(0x4b);
      expect(res.buffer[2]).toBe(0x03);
      expect(res.buffer[3]).toBe(0x04);

      // Parse ulang workbook menggunakan ExcelJS untuk memastikan berkas 100% valid dibuka
      const wb = new ExcelJS.Workbook();
      const copyAb = res.buffer.buffer.slice(
        res.buffer.byteOffset,
        res.buffer.byteOffset + res.buffer.byteLength,
      );
      await wb.xlsx.load(copyAb);
      expect(wb.worksheets.length).toBe(2);

      const mainSheet = wb.worksheets[0];
      expect(mainSheet).toBeDefined();
      expect(String(mainSheet?.getCell("A1").value)).toContain("KOPDES MERAH PUTIH");
      expect(mainSheet?.getRow(5).cellCount).toBeGreaterThanOrEqual(8);

      if (jenis === "keuangan" || jenis === "audit" || jenis === "kepatuhan") {
        // Minimal 10 baris Kopdes (mulai baris 6)
        expect(mainSheet?.rowCount).toBeGreaterThanOrEqual(15);
      }

      const infoSheet = wb.getWorksheet("Info & Ringkasan");
      expect(infoSheet).toBeTruthy();
      expect(String(infoSheet?.getCell("A1").value)).toContain("Informasi");
    }

    // PENGURUS boleh ekspor keuangan .xlsx miliknya, tapi ditolak 403 untuk jenis audit
    const pgrOk = await req(
      `/api/v1/internal/laporan/export?jenis=keuangan&format=xlsx&periode=${PERIODE}`,
      { token: pengurusToken },
    );
    expect(pgrOk.status).toBe(200);

    const pgrWb = new ExcelJS.Workbook();
    await pgrWb.xlsx.load(
      pgrOk.buffer.buffer.slice(
        pgrOk.buffer.byteOffset,
        pgrOk.buffer.byteOffset + pgrOk.buffer.byteLength,
      ),
    );
    // Hanya 1 Kopdes (baris 6) untuk PENGURUS Sukamaju (BR-14)
    expect(pgrWb.worksheets[0]?.getCell("A6").value).toBe("KMPSKM");
    expect(pgrWb.worksheets[0]?.getCell("A7").value).toBeNull();

    const pgrDeny = await req(
      `/api/v1/internal/laporan/export?jenis=audit&format=xlsx&periode=${PERIODE}`,
      { token: pengurusToken },
    );
    expect(pgrDeny.status).toBe(403);

    // Pastikan audit_trail mencatat EXPORT dengan format xlsx
    const auditRes = await req("/api/v1/internal/audit-trail?aksi=EXPORT&limit=20", {
      token: pmtPusatToken,
    });
    expect(auditRes.status).toBe(200);
    const logs = auditRes.json.data as Array<{
      objek_id: string | null;
      nilai_sesudah: { format?: string; jenis?: string } | null;
    }>;
    const xlsxLogs = logs.filter((l) => l.nilai_sesudah?.format === "xlsx");
    expect(xlsxLogs.length).toBeGreaterThanOrEqual(5);
  });
});

// =============================================================================
// 4. P6-06: Optional Email Notification Adapter (SMTP / Resend) Anomali TINGGI
// =============================================================================

describe("Phase 6 — Optional Email Notification Adapter TBD-08 (P6-06)", () => {
  it("memilih Noop / SMTP / Resend adapter secara otomatis sesuai konfigurasi env", () => {
    const noop = createEmailNotificationAdapter({
      provider: "auto",
      smtpHost: "",
      resendApiKey: "",
    });
    expect(noop).toBeInstanceOf(NoopEmailAdapter);
    expect(noop.isConfigured()).toBe(false);

    const smtp = createEmailNotificationAdapter({
      provider: "auto",
      smtpHost: "smtp.example.test",
      smtpPort: 587,
      from: "no-reply@kopdesmerahputih.id",
      resendApiKey: "",
    });
    expect(smtp).toBeInstanceOf(SmtpEmailAdapter);
    expect(smtp.isConfigured()).toBe(true);

    const resend = createEmailNotificationAdapter({
      provider: "auto",
      smtpHost: "",
      resendApiKey: "re_test_key_123",
      from: "no-reply@kopdesmerahputih.id",
    });
    expect(resend).toBeInstanceOf(ResendEmailAdapter);
    expect(resend.isConfigured()).toBe(true);
  });

  it("meresolusi & mendeduplikasi penerima email global, per-wilayah, dan username email", () => {
    const list = resolveHighAnomalyEmailRecipients({
      kopdesId: SUKAMAJU_ID,
      provinsiKode: "32",
      kabKotaKode: "3204",
      alertEmailTo: "Admin@Kopdes.id; invalid-email, pengawas.nasional@kemenkop.go.id",
      regionMapRaw: JSON.stringify({
        "00": ["admin@kopdes.id"],
        "32": ["dinas.jabar@jabarprov.go.id"],
        "3204": ["dinas.bandung@bandungkab.go.id"],
        "33": ["dinas.jateng@jatengprov.go.id"], // wilayah lain — tidak boleh masuk!
      }),
      candidateUsernames: ["dinas_bandung", "auditor@inspektorat.go.id"],
    });
    expect(list.sort()).toEqual([
      "admin@kopdes.id",
      "auditor@inspektorat.go.id",
      "dinas.bandung@bandungkab.go.id",
      "dinas.jabar@jabarprov.go.id",
      "pengawas.nasional@kemenkop.go.id",
    ]);
  });

  it("SmtpEmailAdapter mengirim email anomali TINGGI secara nyata ke mock SMTP server lokal + escape HTML", async () => {
    const mockSmtp = startMockSmtpServer();
    try {
      const adapter = new SmtpEmailAdapter({
        host: "127.0.0.1",
        port: mockSmtp.port,
        secure: false,
        from: "no-reply@kopdesmerahputih.id",
      });

      const res = await dispatchHighSeverityAnomalyEmail({
        anomaliId: "01930000-9999-7000-8000-000000000001",
        kopdesId: SUKAMAJU_ID,
        kopdesNama: "Kopdes <Sukamaju>",
        provinsiKode: "32",
        kabKotaKode: "3204",
        jenis: "HARGA_HET",
        keparahan: "TINGGI",
        judul: "Beras SPHP melebihi HET <script>alert(1)</script>",
        pesan: "Harga jual Rp14.000/kg melampaui HET Rp12.500/kg (+12%).",
        waktu: new Date("2026-12-07T10:00:00.000Z"),
        adapter,
        alertEmailTo: "dinas@bandungkab.go.id",
      });

      expect(res.sent).toBe(true);
      expect(res.provider).toBe("smtp");
      expect(res.recipients).toEqual(["dinas@bandungkab.go.id"]);
      expect(mockSmtp.captured.length).toBe(1);

      const raw = mockSmtp.captured[0];
      expect(raw).toBeDefined();
      expect(raw?.mailFrom).toContain("no-reply@kopdesmerahputih.id");
      expect(raw?.rcptTo[0]).toContain("dinas@bandungkab.go.id");
      expect(raw?.data).toContain("HARGA_HET");
      // Pastikan bagian text/html benar-benar meng-escape tag <script> (anti XSS/HTML injection)
      const htmlPart = (raw?.data ?? "").split("Content-Type: text/html")[1] ?? "";
      const unfoldedHtml = htmlPart.replace(/=\r\n/g, "");
      expect(unfoldedHtml).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
      expect(unfoldedHtml).not.toContain("<script>alert(1)</script>");
    } finally {
      mockSmtp.stop();
    }
  });

  it("ResendEmailAdapter mengirim payload JSON & header Bearer dengan benar", async () => {
    let capturedUrl = "";
    let capturedAuth = "";
    let capturedBody: Record<string, unknown> = {};

    const adapter = new ResendEmailAdapter({
      apiKey: "re_dummy_token_abc",
      from: "no-reply@kopdesmerahputih.id",
      fetchImpl: (async (input: string | URL | Request, init?: RequestInit) => {
        capturedUrl = String(input);
        const hdrs = init?.headers as Record<string, string>;
        capturedAuth = hdrs.Authorization ?? "";
        capturedBody = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        return new Response(JSON.stringify({ id: "email_resend_123" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }) as typeof fetch,
    });

    const msg = buildHighSeverityAnomalyEmail(
      {
        anomaliId: "01930000-9999-7000-8000-000000000002",
        kopdesId: SUKAMAJU_ID,
        kopdesNama: "Kopdes Sukamaju",
        provinsiKode: "32",
        kabKotaKode: "3204",
        jenis: "BUKTI_TIDAK_VALID",
        keparahan: "TINGGI",
        judul: "Bukti pengeluaran ditolak",
        pesan: "Nota tidak sesuai nominal.",
        waktu: new Date("2026-12-07T11:00:00.000Z"),
      },
      ["pusat@kemenkop.go.id"],
    );

    const res = await adapter.send(msg);
    expect(res.sent).toBe(true);
    expect(res.provider).toBe("resend");
    expect(res.messageId).toBe("email_resend_123");
    expect(capturedUrl).toBe("https://api.resend.com/emails");
    expect(capturedAuth).toBe("Bearer re_dummy_token_abc");
    expect(capturedBody.to).toEqual(["pusat@kemenkop.go.id"]);
    expect(String(capturedBody.subject)).toContain("[Kopdes Alert TINGGI]");
  });

  it("notifyAnomalyCreated HANYA mengirim email untuk keparahan TINGGI (skip SEDANG/RENDAH) & fail-safe saat error", async () => {
    const sentMessages: EmailMessage[] = [];
    const spyAdapter: EmailNotificationAdapter = {
      provider: "smtp",
      isConfigured: () => true,
      send: async (msg) => {
        sentMessages.push(msg);
        return { sent: true, provider: "smtp", messageId: "spy-1", recipients: msg.to };
      },
    };
    setEmailNotificationAdapterForTest(spyAdapter, "alert@kopdes.id");

    const now = new Date();
    const idLow = generateUuidV7(now.getTime());
    const idMed = generateUuidV7(now.getTime() + 1);
    const idHigh = generateUuidV7(now.getTime() + 2);
    createdAnomaliIds.push(idLow, idMed, idHigh);

    for (const [id, keparahan, jenis] of [
      [idLow, "RENDAH", "MARGIN_TIPIS"],
      [idMed, "SEDANG", "STOK_NEGATIF"],
      [idHigh, "TINGGI", "HARGA_HET"],
    ] as const) {
      await db.insert(schema.anomali).values({
        id,
        dedupKey: `TEST_EMAIL_${keparahan}_${TEST_PREFIX}`,
        kopdesId: SUKAMAJU_ID,
        jenis,
        keparahan,
        referensiTipe: "BARANG",
        referensiId: BARANG_BERAS_ID,
        judul: `Uji Email ${keparahan}`,
        status: "BARU",
        waktuDeteksi: now,
        updatedAt: now,
      });

      await notifyAnomalyCreated(db, {
        kopdes: {
          id: SUKAMAJU_ID,
          nama: "Kopdeskel Merah Putih Sukamaju",
          provinsiKode: "32",
          kabKotaKode: "3204",
        },
        anomaliId: id,
        jenis,
        keparahan,
        judul: `Uji Email ${keparahan}`,
        pesan: `Pesan uji keparahan ${keparahan}`,
        now,
      });
    }

    await flushPendingAnomalyEmails();
    expect(sentMessages.length).toBe(1);
    expect(sentMessages[0]?.subject).toContain("HARGA_HET");
    expect(sentMessages[0]?.to).toEqual(["alert@kopdes.id"]);

    // Fail-safe: adapter melempar error tidak boleh menggagalkan dispatch
    const failingAdapter: EmailNotificationAdapter = {
      provider: "smtp",
      isConfigured: () => true,
      send: async () => {
        throw new Error("SMTP connection refused");
      },
    };
    const failRes = await dispatchHighSeverityAnomalyEmail({
      anomaliId: idHigh,
      kopdesId: SUKAMAJU_ID,
      provinsiKode: "32",
      kabKotaKode: "3204",
      jenis: "HARGA_HET",
      keparahan: "TINGGI",
      judul: "Uji Gagal SMTP",
      pesan: "Tidak boleh melempar exception.",
      waktu: now,
      adapter: failingAdapter,
      alertEmailTo: "alert@kopdes.id",
    });
    expect(failRes.sent).toBe(false);
    expect(failRes.error).toContain("SMTP connection refused");

    setEmailNotificationAdapterForTest(null, null);
  });
});
