import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { getInternalRwDb, schema } from "@kopdes/db/internal";
import { eq } from "drizzle-orm";
import postgres from "postgres";
import { createApp } from "../index.ts";
import { trigramSimilarity } from "../modules/anomali/detector.ts";
import { createSignedDownloadToken, deleteUploadedFileSafe } from "../storage/uploads.ts";

const DEMO_PW = process.env.SEED_DEMO_PASSWORD ?? "KopdesDemo2026!";
const ADMIN_URL =
  process.env.DATABASE_MIGRATION_URL ??
  "postgresql://kopdes_admin:kopdes_admin_dev_only@127.0.0.1:5432/kopdes";

const KOPDES_SUKAMAJU_ID = "01930000-1000-7000-8000-000000000001";
const KOPDES_CIBIRU_ID = "01930000-1000-7000-8000-000000000002";
const KOPDES_ANTAPANI_ID = "01930000-1000-7000-8000-000000000003"; // Kota Bandung (3273)

const VALID_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x60, 0x60, 0x60, 0x60,
  0x00, 0x00, 0x00, 0x05, 0x00, 0x01, 0xa5, 0xf6, 0x45, 0x40, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45,
  0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);

// Minimal valid PDF bytes (%PDF-1.4...)
const VALID_PDF_BYTES = new TextEncoder().encode("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n");

const app = createApp();
const adminSql = postgres(ADMIN_URL, { max: 2, prepare: false, onnotice: () => {} });
const PERIODE = "2026-11"; // Periode terisolasi agar tidak bertabrakan dengan seed/phase3 (2026-12)
const PERIODE_EMPTY_RAB = "2026-10";

// biome-ignore lint/suspicious/noExplicitAny: Flexible JSON envelope shape in integration tests
type TestJson = Record<string, any>;

let adminToken = "";
let pmtNasionalToken = "";
let pmtJabarToken = "";
let pmtKabBandungToken = "";
let pengurusSukamajuToken = "";
let pengurusSukamajuId = "";
let pmtKabBandungId = "";

const uploadedPathsToClean: string[] = [];

async function req(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    formData?: FormData;
    token?: string;
    ip?: string;
  } = {},
) {
  const headers = new Headers({
    Accept: "application/json",
    "x-forwarded-for": options.ip ?? "10.0.4.10",
    "user-agent": "phase4-integration-test",
  });
  if (options.token) {
    headers.set("Authorization", `Bearer ${options.token}`);
  }
  let bodyInit: RequestInit["body"];
  if (options.formData) {
    bodyInit = options.formData as unknown as RequestInit["body"];
  } else if (options.body !== undefined) {
    headers.set("Content-Type", "application/json");
    bodyInit = JSON.stringify(options.body);
  }
  const response = await app.handle(
    new Request(`http://localhost${path}`, {
      method: options.method ?? "GET",
      headers,
      body: bodyInit,
    }),
  );
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    const json = (await response.json()) as TestJson;
    return { response, status: response.status, json, buffer: new Uint8Array() };
  }
  const buf = new Uint8Array(await response.arrayBuffer());
  let json: TestJson = {};
  try {
    json = JSON.parse(new TextDecoder().decode(buf)) as TestJson;
  } catch {
    // binary response (PDF/CSV/PNG)
  }
  return { response, status: response.status, json, buffer: buf };
}

async function loginAs(username: string, password: string = DEMO_PW) {
  const res = await req("/api/v1/internal/auth/login", {
    method: "POST",
    body: { username, password, client_type: "POS_MOBILE" },
    ip: `10.0.4.${Math.floor(Math.random() * 200) + 20}`,
  });
  expect(res.status, `Login ${username} gagal: ${JSON.stringify(res.json)}`).toBe(200);
  return {
    token: res.json.data.access_token as string,
    user: res.json.data.user as TestJson,
  };
}

beforeAll(async () => {
  const admin = await loginAs("admin");
  adminToken = admin.token;
  const pmtNas = await loginAs("pemerintah_pusat");
  pmtNasionalToken = pmtNas.token;
  const pmtJabar = await loginAs("dinas_jabar");
  pmtJabarToken = pmtJabar.token;
  const pmtKab = await loginAs("dinas_bandung");
  pmtKabBandungToken = pmtKab.token;
  pmtKabBandungId = pmtKab.user.id;
  const pgr = await loginAs("pengurus_sukamaju");
  pengurusSukamajuToken = pgr.token;
  pengurusSukamajuId = pgr.user.id;
});

afterAll(async () => {
  for (const p of uploadedPathsToClean) {
    await deleteUploadedFileSafe(p);
  }
  await adminSql.begin(async (tx) => {
    await tx.unsafe("SET LOCAL session_replication_role = 'replica'");
    await tx`DELETE FROM konfigurasi_ambang WHERE scope_level <> 'NASIONAL'`;
    await tx`DELETE FROM notifikasi WHERE kopdes_id IN (${KOPDES_SUKAMAJU_ID}, ${KOPDES_CIBIRU_ID})`;
    await tx`DELETE FROM tindak_lanjut WHERE anomali_id IN (SELECT id FROM anomali WHERE kopdes_id = ${KOPDES_SUKAMAJU_ID} AND (dedup_key LIKE '%2026-1%' OR dedup_key LIKE 'TANPA_BUKTI:%' OR dedup_key LIKE 'TRANSAKSI_BESAR:%' OR dedup_key LIKE 'BUKTI_TIDAK_VALID:%' OR dedup_key LIKE 'PENGELUARAN_BERULANG:%'))`;
    await tx`DELETE FROM anomali WHERE kopdes_id = ${KOPDES_SUKAMAJU_ID} AND (dedup_key LIKE '%2026-1%' OR dedup_key LIKE 'TANPA_BUKTI:%' OR dedup_key LIKE 'TRANSAKSI_BESAR:%' OR dedup_key LIKE 'BUKTI_TIDAK_VALID:%' OR dedup_key LIKE 'PENGELUARAN_BERULANG:%')`;
    await tx`DELETE FROM bukti_transaksi WHERE kopdes_id = ${KOPDES_SUKAMAJU_ID} AND pengeluaran_id IN (SELECT id FROM pengeluaran WHERE kopdes_id = ${KOPDES_SUKAMAJU_ID} AND tanggal >= '2026-10-01' AND tanggal <= '2026-11-30')`;
    await tx`DELETE FROM pengeluaran WHERE kopdes_id = ${KOPDES_SUKAMAJU_ID} AND tanggal >= '2026-10-01' AND tanggal <= '2026-11-30'`;
    await tx`DELETE FROM pemasukan WHERE kopdes_id = ${KOPDES_SUKAMAJU_ID} AND tanggal >= '2026-10-01' AND tanggal <= '2026-11-30'`;
    await tx`DELETE FROM anggaran WHERE kopdes_id = ${KOPDES_SUKAMAJU_ID} AND periode IN (${PERIODE}, ${PERIODE_EMPTY_RAB})`;
    await tx`DELETE FROM rekap_keuangan WHERE kopdes_id = ${KOPDES_SUKAMAJU_ID} AND periode IN (${PERIODE}, ${PERIODE_EMPTY_RAB})`;
    await tx`DELETE FROM indikator_kepatuhan WHERE kopdes_id = ${KOPDES_SUKAMAJU_ID} AND periode IN (${PERIODE}, ${PERIODE_EMPTY_RAB})`;
  });
  await adminSql.end();
});

describe("Phase 4 — Verification Gate: Keuangan, RAB, Anomali, Kepatuhan, Ambang, Audit & Laporan", () => {
  let pengeluaranIdWithBukti = "";
  let buktiValidId = "";
  let buktiInvalidId = "";
  let anomaliBuktiId = "";

  it("Unit check trigramSimilarity untuk BR-20 pengeluaran berulang", () => {
    expect(trigramSimilarity("CV Maju Jaya", "cv maju jaya")).toBe(1);
    expect(trigramSimilarity("CV Maju Jaya Mandiri", "CV Maju Jaya")).toBeGreaterThanOrEqual(0.6);
    expect(trigramSimilarity("PLN Listrik", "Toko Beras Makmur")).toBeLessThan(0.3);
  });

  it("BR-13: Rekap periode tanpa RAB mengembalikan realisasi_persen=null + 'RAB belum ditetapkan', pengeluaran memicu PENGELUARAN_LUAR_RAB", async () => {
    // Cek rekap kosong sebelum ada RAB
    const rekapEmpty = await req(`/api/v1/internal/keuangan/rekap?periode=${PERIODE_EMPTY_RAB}`, {
      token: pengurusSukamajuToken,
    });
    expect(rekapEmpty.status).toBe(200);
    expect(rekapEmpty.json.data.realisasi_persen).toBeNull();
    expect(rekapEmpty.json.data.penanda_rab).toBe("RAB belum ditetapkan");
    expect(rekapEmpty.json.data.data_lengkap).toBe(false);

    // Catat pemasukan manual + koreksi BR-01
    const pemRes = await req("/api/v1/internal/keuangan/pemasukan", {
      method: "POST",
      token: pengurusSukamajuToken,
      body: {
        sumber: "MODAL_HIBAH",
        nominal: 10_000_000,
        tanggal: `${PERIODE_EMPTY_RAB}-05`,
        keterangan: "Dana hibah operasional Oktober",
      },
    });
    expect(pemRes.status).toBe(201);
    const pemId = pemRes.json.data.id as string;

    const korPem = await req(`/api/v1/internal/keuangan/pemasukan/${pemId}/koreksi`, {
      method: "POST",
      token: pengurusSukamajuToken,
      body: {
        nominal_koreksi: -500_000,
        alasan: "Koreksi selisih transfer administrasi bank",
      },
    });
    expect(korPem.status).toBe(201);
    expect(korPem.json.data.entri_koreksi).toBe(true);

    // Catat pengeluaran tanpa RAB -> memicu TANPA_BUKTI & PENGELUARAN_LUAR_RAB
    const pengRes = await req("/api/v1/internal/keuangan/pengeluaran", {
      method: "POST",
      token: pengurusSukamajuToken,
      body: {
        kategori: "TRANSPORTASI",
        nominal: 450_000,
        tanggal: `${PERIODE_EMPTY_RAB}-10`,
        penerima: "Bengkel Desa",
        keterangan: "Servis motor angkut desa",
      },
    });
    expect(pengRes.status).toBe(201);
    expect(pengRes.json.data.status_bukti).toBe("TANPA_BUKTI");

    const rekapAfter = await req(`/api/v1/internal/keuangan/rekap?periode=${PERIODE_EMPTY_RAB}`, {
      token: pengurusSukamajuToken,
    });
    expect(rekapAfter.status).toBe(200);
    expect(rekapAfter.json.data.total_pemasukan).toBe(9_500_000);
    expect(rekapAfter.json.data.total_pengeluaran).toBe(450_000);
    expect(rekapAfter.json.data.saldo_periode).toBe(9_050_000);
    expect(rekapAfter.json.data.realisasi_persen).toBeNull();

    // Verifikasi anomali PENGELUARAN_LUAR_RAB & TANPA_BUKTI terbuat
    const anomRes = await req(`/api/v1/internal/anomali?kopdes_id=${KOPDES_SUKAMAJU_ID}&limit=50`, {
      token: pmtKabBandungToken,
    });
    expect(anomRes.status).toBe(200);
    const jenisList = (anomRes.json.data as Array<{ jenis: string }>).map((a) => a.jenis);
    expect(jenisList).toContain("PENGELUARAN_LUAR_RAB");
    expect(jenisList).toContain("TANPA_BUKTI");
  });

  it("TBD-01 & BR-13: RAB draft -> PEMERINTAH lock -> PENGURUS edit ditolak 409 RAB_LOCKED -> PEMERINTAH unlock dengan alasan", async () => {
    const draftRes = await req("/api/v1/internal/keuangan/rab", {
      method: "PUT",
      token: pengurusSukamajuToken,
      body: {
        periode: PERIODE,
        items: [
          { kategori: "PEMBELIAN_BARANG", nominal: 20_000_000, catatan: "Belanja stok sembako" },
          { kategori: "OPERASIONAL", nominal: 2_000_000, catatan: "Listrik & ATK" },
          { kategori: "TRANSPORTASI", nominal: 1_500_000 },
          { kategori: "GAJI", nominal: 4_000_000 },
          { kategori: "LAIN_LAIN", nominal: 500_000 },
        ],
      },
    });
    expect(draftRes.status).toBe(200);
    expect(draftRes.json.data.total_anggaran).toBe(28_000_000);
    expect(draftRes.json.data.terkunci).toBe(false);

    // PEMERINTAH Kab. Bandung mengunci RAB
    const lockRes = await req(
      `/api/v1/internal/keuangan/rab/${KOPDES_SUKAMAJU_ID}/${PERIODE}/lock`,
      { method: "POST", token: pmtKabBandungToken },
    );
    expect(lockRes.status).toBe(200);
    expect(lockRes.json.data.terkunci).toBe(true);

    // PENGURUS mencoba mengedit RAB terkunci -> 409 RAB_LOCKED
    const editLocked = await req("/api/v1/internal/keuangan/rab", {
      method: "PUT",
      token: pengurusSukamajuToken,
      body: {
        periode: PERIODE,
        items: [{ kategori: "OPERASIONAL", nominal: 5_000_000 }],
      },
    });
    expect(editLocked.status).toBe(409);
    expect(editLocked.json.error.code).toBe("RAB_LOCKED");

    // Unlock tanpa alasan memadai -> 422
    const unlockBad = await req(
      `/api/v1/internal/keuangan/rab/${KOPDES_SUKAMAJU_ID}/${PERIODE}/unlock`,
      { method: "POST", token: pmtKabBandungToken, body: { alasan: "pendek" } },
    );
    expect(unlockBad.status).toBe(422);

    // Unlock dengan alasan >= 10 char -> 200 lalu kunci kembali
    const unlockOk = await req(
      `/api/v1/internal/keuangan/rab/${KOPDES_SUKAMAJU_ID}/${PERIODE}/unlock`,
      {
        method: "POST",
        token: pmtKabBandungToken,
        body: { alasan: "Revisi alokasi operasional sesuai rapat pengurus bulan November" },
      },
    );
    expect(unlockOk.status).toBe(200);
    expect(unlockOk.json.data.terkunci).toBe(false);

    const reLock = await req(
      `/api/v1/internal/keuangan/rab/${KOPDES_SUKAMAJU_ID}/${PERIODE}/lock`,
      { method: "POST", token: pmtKabBandungToken },
    );
    expect(reLock.status).toBe(200);
  });

  it("BR-12, BR-13 & BR-20: Transaksi besar, Over-Budget (>115% -> TINGGI), dan Pengeluaran Berulang (3× dalam 7 hari, idempoten)", async () => {
    // 1. Transaksi besar pada OPERASIONAL (RAB 2.000.000 -> batas 20% = 400.000; nominal 2.400.000 -> >2x batas = TINGGI & >115% OVER_BUDGET TINGGI!)
    const bigExp = await req("/api/v1/internal/keuangan/pengeluaran", {
      method: "POST",
      token: pengurusSukamajuToken,
      body: {
        kategori: "OPERASIONAL",
        nominal: 2_400_000,
        tanggal: `${PERIODE}-08`,
        penerima: "CV Listrik Mandiri",
        keterangan: "Perbaikan instalasi listrik gudang utama",
      },
    });
    expect(bigExp.status).toBe(201);
    pengeluaranIdWithBukti = bigExp.json.data.id;

    // 2. Pengeluaran berulang: 3× transaksi mirip dalam 7 hari pada TRANSPORTASI
    for (const day of ["11", "13", "15"]) {
      const r = await req("/api/v1/internal/keuangan/pengeluaran", {
        method: "POST",
        token: pengurusSukamajuToken,
        body: {
          kategori: "TRANSPORTASI",
          nominal: 200_000,
          tanggal: `${PERIODE}-${day}`,
          penerima: "Ekspedisi Kilat Desa",
          keterangan: "Ongkos angkut distribusi beras harian",
        },
      });
      expect(r.status).toBe(201);
    }

    // Kirim transaksi ke-4 dalam klaster sama -> pastikan tidak membuat duplikat anomali klaster sama
    const fourth = await req("/api/v1/internal/keuangan/pengeluaran", {
      method: "POST",
      token: pengurusSukamajuToken,
      body: {
        kategori: "TRANSPORTASI",
        nominal: 202_000,
        tanggal: `${PERIODE}-16`,
        penerima: "Ekspedisi Kilat Desa",
        keterangan: "Ongkos angkut distribusi beras harian",
      },
    });
    expect(fourth.status).toBe(201);

    const anomList = await req(
      `/api/v1/internal/anomali?kopdes_id=${KOPDES_SUKAMAJU_ID}&tab=ANGGARAN&limit=50`,
      { token: pmtKabBandungToken },
    );
    expect(anomList.status).toBe(200);
    const items = anomList.json.data as Array<{
      jenis: string;
      keparahan: string;
      metadata: Record<string, unknown>;
    }>;

    const overBudget = items.find(
      (a) => a.jenis === "OVER_BUDGET" && a.metadata.kategori === "OPERASIONAL",
    );
    expect(overBudget).toBeDefined();
    expect(overBudget?.keparahan).toBe("TINGGI"); // 120% > 115%

    const trxBesar = items.find((a) => a.jenis === "TRANSAKSI_BESAR");
    expect(trxBesar).toBeDefined();
    expect(trxBesar?.keparahan).toBe("TINGGI"); // 2.4jt > 2x 400rb

    const berulang = items.filter((a) => a.jenis === "PENGELUARAN_BERULANG");
    expect(berulang.length).toBe(1); // Idempoten untuk klaster yang sama!
    expect(berulang[0]?.keparahan).toBe("SEDANG");
  });

  it("FR-PMT-03, BR-19 & Signed Token: Upload bukti, signed download token (valid/expired/tampered + DOWNLOAD_EVIDENCE), verifikasi TIDAK_VALID -> anomali TINGGI + notif PGR & PMT + turun skor", async () => {
    // Upload 2 bukti untuk pengeluaran yang sama (1 akan di-VALID-kan, 1 di-TIDAK_VALID-kan)
    const fd1 = new FormData();
    fd1.append("file", new File([VALID_PNG_BYTES], "nota-listrik.png", { type: "image/png" }));
    fd1.append("jenis", "NOTA");
    fd1.append("pengeluaran_id", pengeluaranIdWithBukti);
    const up1 = await req("/api/v1/internal/keuangan/bukti/upload", {
      method: "POST",
      token: pengurusSukamajuToken,
      formData: fd1,
    });
    expect(up1.status).toBe(201);
    buktiValidId = up1.json.data.id;

    const fd2 = new FormData();
    fd2.append(
      "file",
      new File([VALID_PDF_BYTES], "invoice-palsu.pdf", { type: "application/pdf" }),
    );
    fd2.append("jenis", "INVOICE");
    fd2.append("pengeluaran_id", pengeluaranIdWithBukti);
    const up2 = await req("/api/v1/internal/keuangan/bukti/upload", {
      method: "POST",
      token: pengurusSukamajuToken,
      formData: fd2,
    });
    expect(up2.status).toBe(201);
    buktiInvalidId = up2.json.data.id;

    // Simpan storage paths untuk dibersihkan di afterAll
    const db = getInternalRwDb();
    const bRows = await db
      .select({ storagePath: schema.buktiTransaksi.storagePath })
      .from(schema.buktiTransaksi)
      .where(eq(schema.buktiTransaksi.pengeluaranId, pengeluaranIdWithBukti));
    for (const r of bRows) uploadedPathsToClean.push(r.storagePath);

    // 1. Test download-token valid -> 200 + audit DOWNLOAD_EVIDENCE
    const dlTokenRes = await req(`/api/v1/internal/keuangan/bukti/${buktiValidId}/download-token`, {
      method: "POST",
      token: pmtKabBandungToken,
      body: { disposition: "inline" },
    });
    expect(dlTokenRes.status).toBe(200);
    const signedUrl = dlTokenRes.json.data.url as string;
    expect(signedUrl).toContain("/api/v1/internal/files/download?token=");

    const dlOk = await req(signedUrl, { token: pmtKabBandungToken });
    expect(dlOk.status).toBe(200);
    expect(dlOk.response.headers.get("x-content-type-options")).toBe("nosniff");

    // 2. Test token tampered -> 401/403
    const tamperedUrl = `${signedUrl.slice(0, -4)}XXXX`;
    const dlTampered = await req(tamperedUrl, { token: pmtKabBandungToken });
    expect([401, 403]).toContain(dlTampered.status);

    // 3. Test token expired -> 401/403
    const expiredToken = createSignedDownloadToken({
      storagePath: bRows[0]?.storagePath ?? "x.png",
      userId: pmtKabBandungId,
      ttlSeconds: -10,
    });
    const dlExpired = await req(expiredToken.url, { token: pmtKabBandungToken });
    expect([401, 403]).toContain(dlExpired.status);

    // Pastikan DOWNLOAD_EVIDENCE tercatat di audit_trail
    const auditDl = await req(
      `/api/v1/internal/audit-trail?aksi=DOWNLOAD_EVIDENCE&objek_id=${buktiValidId}`,
      { token: pmtKabBandungToken },
    );
    expect(auditDl.status).toBe(200);
    expect((auditDl.json.data as unknown[]).length).toBeGreaterThanOrEqual(1);

    // 4. Skor sebelum verifikasi TIDAK_VALID
    const beforeScore = await req(`/api/v1/internal/kepatuhan/${KOPDES_SUKAMAJU_ID}/${PERIODE}`, {
      token: pmtKabBandungToken,
    });
    expect(beforeScore.status).toBe(200);
    const anomaliScoreBefore = beforeScore.json.data.skor_anomali as number;

    // Verifikasi TIDAK_VALID tanpa catatan -> 422
    const verNoNote = await req(`/api/v1/internal/keuangan/bukti/${buktiInvalidId}/verifikasi`, {
      method: "PATCH",
      token: pmtKabBandungToken,
      body: { status_verifikasi: "TIDAK_VALID" },
    });
    expect(verNoNote.status).toBe(422);

    // Verifikasi TIDAK_VALID dengan catatan -> buat anomali BUKTI_TIDAK_VALID (TINGGI) + notif PGR & PMT + turunkan skor_anomali
    const verInvalid = await req(`/api/v1/internal/keuangan/bukti/${buktiInvalidId}/verifikasi`, {
      method: "PATCH",
      token: pmtKabBandungToken,
      body: {
        status_verifikasi: "TIDAK_VALID",
        catatan: "Nominal pada invoice PDF tidak sesuai dengan catatan pengeluaran",
      },
    });
    expect(verInvalid.status).toBe(200);
    expect(verInvalid.json.data.status_verifikasi).toBe("TIDAK_VALID");
    expect(verInvalid.json.data.anomali_id).toBeTruthy();
    anomaliBuktiId = verInvalid.json.data.anomali_id;
    expect(verInvalid.json.data.kepatuhan_terbaru.skor_anomali).toBeLessThan(anomaliScoreBefore);
    expect(verInvalid.json.data.kepatuhan_terbaru.skor_bukti).toBe(0);

    // Cek notifikasi masuk ke PENGURUS & PEMERINTAH
    const notifPgr = await req("/api/v1/internal/notifikasi?unread_only=true", {
      token: pengurusSukamajuToken,
    });
    expect(notifPgr.status).toBe(200);
    expect(notifPgr.json.meta.unread_count).toBeGreaterThanOrEqual(1);
    expect(
      (notifPgr.json.data as Array<{ anomali_id: string | null }>).some(
        (n) => n.anomali_id === anomaliBuktiId,
      ),
    ).toBe(true);

    const notifPmt = await req("/api/v1/internal/notifikasi?unread_only=true", {
      token: pmtKabBandungToken,
    });
    expect(notifPmt.status).toBe(200);
    expect(
      (notifPmt.json.data as Array<{ anomali_id: string | null }>).some(
        (n) => n.anomali_id === anomaliBuktiId,
      ),
    ).toBe(true);

    // Verifikasi bukti pertama menjadi VALID -> skor_bukti naik!
    const verValid = await req(`/api/v1/internal/keuangan/bukti/${buktiValidId}/verifikasi`, {
      method: "PATCH",
      token: pmtKabBandungToken,
      body: { status_verifikasi: "VALID" },
    });
    expect(verValid.status).toBe(200);
    expect(verValid.json.data.kepatuhan_terbaru.skor_bukti).toBeGreaterThan(0);

    // Tandai 1 notifikasi dibaca & tandai semua dibaca
    const firstNotifId = notifPgr.json.data[0].id as string;
    const markOne = await req(`/api/v1/internal/notifikasi/${firstNotifId}/baca`, {
      method: "PATCH",
      token: pengurusSukamajuToken,
    });
    expect(markOne.status).toBe(200);
    expect(markOne.json.data.dibaca).toBe(true);

    const markAll = await req("/api/v1/internal/notifikasi/baca-semua", {
      method: "POST",
      token: pengurusSukamajuToken,
    });
    expect(markAll.status).toBe(200);
  });

  it("UC-19 & BR-09: Investigasi anomali — tutup tanpa kesimpulan -> 422 CONCLUSION_REQUIRED, transisi valid + lampiran -> 201, ubah pasca tutup -> 409 INVALID_STATE_TRANSITION", async () => {
    // PENGURUS dilarang menindaklanjuti anomali -> 403
    const pgrAttempt = await req(`/api/v1/internal/anomali/${anomaliBuktiId}/tindak-lanjut`, {
      method: "POST",
      token: pengurusSukamajuToken,
      body: { status_baru: "DITINJAU", catatan: "Mencoba mengubah status sendiri" },
    });
    expect(pgrAttempt.status).toBe(403);

    // Tutup tanpa kesimpulan -> 422 CONCLUSION_REQUIRED
    const closeNoConclusion = await req(
      `/api/v1/internal/anomali/${anomaliBuktiId}/tindak-lanjut`,
      {
        method: "POST",
        token: pmtKabBandungToken,
        body: {
          status_baru: "SELESAI_DIBENARKAN",
          catatan: "Sudah diperiksa secara langsung di lokasi",
          kesimpulan_akhir: "pendek",
        },
      },
    );
    expect(closeNoConclusion.status).toBe(422);
    expect(closeNoConclusion.json.error.code).toBe("CONCLUSION_REQUIRED");

    // Transisi ke DALAM_PEMERIKSAAN dengan lampiran multipart
    const fd = new FormData();
    fd.append("status_baru", "DALAM_PEMERIKSAAN");
    fd.append("catatan", "Berita acara pemeriksaan awal telah diunggah untuk verifikasi lapangan.");
    fd.append(
      "lampiran",
      new File([VALID_PDF_BYTES], "berita-acara.pdf", { type: "application/pdf" }),
    );
    const step1 = await req(`/api/v1/internal/anomali/${anomaliBuktiId}/tindak-lanjut`, {
      method: "POST",
      token: pmtKabBandungToken,
      formData: fd,
    });
    expect(step1.status).toBe(201);
    expect(step1.json.data.status_sesudah).toBe("DALAM_PEMERIKSAAN");
    expect(step1.json.data.lampiran_url).toContain("/api/v1/internal/files/download?token=");

    // Tutup valid sebagai SELESAI_DIBENARKAN (harus menaikkan skor_anomali!)
    const scoreBeforeClose = step1.json.data.kepatuhan_terbaru.skor_anomali as number;
    const closeOk = await req(`/api/v1/internal/anomali/${anomaliBuktiId}/tindak-lanjut`, {
      method: "POST",
      token: pmtKabBandungToken,
      body: {
        status_baru: "SELESAI_DIBENARKAN",
        catatan: "Nota asli telah ditunjukkan saat pemeriksaan lapangan dan cocok.",
        kesimpulan_akhir:
          "Pengurus mengunggah nota yang keliru file, nota asli telah diverifikasi valid di lokasi.",
      },
    });
    expect(closeOk.status).toBe(201);
    expect(closeOk.json.data.status_sesudah).toBe("SELESAI_DIBENARKAN");
    expect(closeOk.json.data.kepatuhan_terbaru.skor_anomali).toBeGreaterThan(scoreBeforeClose);

    // Transisi ulang pasca tutup -> 409 INVALID_STATE_TRANSITION
    const illegalAfterClose = await req(
      `/api/v1/internal/anomali/${anomaliBuktiId}/tindak-lanjut`,
      {
        method: "POST",
        token: pmtKabBandungToken,
        body: {
          status_baru: "DITINJAU",
          catatan: "Mencoba membuka ulang temuan tertutup",
        },
      },
    );
    expect(illegalAfterClose.status).toBe(409);
    expect(illegalAfterClose.json.error.code).toBe("INVALID_STATE_TRANSITION");

    // Detail anomali menampilkan timeline tindak_lanjut
    const detail = await req(`/api/v1/internal/anomali/${anomaliBuktiId}`, {
      token: pmtKabBandungToken,
    });
    expect(detail.status).toBe(200);
    expect(detail.json.data.tindak_lanjut.length).toBe(2);
    expect(detail.json.data.kesimpulan_akhir).toContain("nota asli");
  });

  it("UC-30: Konfigurasi ambang — PENGURUS->403, KAB_KOTA ubah HET->403, override KAB_KOTA menang atas PROVINSI & NASIONAL", async () => {
    // PENGURUS -> 403 (GET & PUT)
    const pgrGet = await req("/api/v1/internal/konfigurasi-ambang", {
      token: pengurusSukamajuToken,
    });
    expect(pgrGet.status).toBe(403);

    const pgrPut = await req("/api/v1/internal/konfigurasi-ambang", {
      method: "PUT",
      token: pengurusSukamajuToken,
      body: {
        scope_level: "KAB_KOTA",
        wilayah_kode: "3204",
        alasan_perubahan: "Mencoba ubah sendiri",
      },
    });
    expect(pgrPut.status).toBe(403);

    // PEMERINTAH KAB_KOTA mencoba ubah toleransi HET -> 403
    const kabHet = await req("/api/v1/internal/konfigurasi-ambang", {
      method: "PUT",
      token: pmtKabBandungToken,
      body: {
        scope_level: "KAB_KOTA",
        wilayah_kode: "3204",
        toleransi_harga_acuan_persen: 5,
        alasan_perubahan: "Mencoba ubah HET di tingkat kabupaten",
      },
    });
    expect(kabHet.status).toBe(403);

    // PEMERINTAH KAB_KOTA mencoba ubah wilayah lain (3273) -> 403
    const kabOtherRegion = await req("/api/v1/internal/konfigurasi-ambang", {
      method: "PUT",
      token: pmtKabBandungToken,
      body: {
        scope_level: "KAB_KOTA",
        wilayah_kode: "3273",
        ambang_harga_perhatian_persen: 8,
        ambang_harga_anomali_persen: 15,
        ambang_harga_tinggi_persen: 25,
        alasan_perubahan: "Mencoba ubah wilayah Kota Bandung",
      },
    });
    expect(kabOtherRegion.status).toBe(403);

    // PROVINSI Jawa Barat (32) set override: perhatian 9%, anomali 18%, tinggi 30%
    const provOverride = await req("/api/v1/internal/konfigurasi-ambang", {
      method: "PUT",
      token: pmtJabarToken,
      body: {
        scope_level: "PROVINSI",
        wilayah_kode: "32",
        kategori_komoditas: "*",
        ambang_harga_perhatian_persen: 9,
        ambang_harga_anomali_persen: 18,
        ambang_harga_tinggi_persen: 30,
        alasan_perubahan: "Penyesuaian ambang harga Provinsi Jawa Barat",
      },
    });
    expect(provOverride.status).toBe(200);

    // KAB_KOTA Bandung (3204) set override lebih ketat: perhatian 7%, anomali 14%, tinggi 25%
    const kabOverride = await req("/api/v1/internal/konfigurasi-ambang", {
      method: "PUT",
      token: pmtKabBandungToken,
      body: {
        scope_level: "KAB_KOTA",
        wilayah_kode: "3204",
        kategori_komoditas: "*",
        ambang_harga_perhatian_persen: 7,
        ambang_harga_anomali_persen: 14,
        ambang_harga_tinggi_persen: 25,
        alasan_perubahan: "Penyesuaian ambang ketat untuk Kab. Bandung",
      },
    });
    expect(kabOverride.status).toBe(200);

    // Resolusi untuk Sukamaju (Kab. Bandung 3204) -> harus menang KAB_KOTA (14%), HET tetap NASIONAL (0%)
    const resolvedKab = await req(
      `/api/v1/internal/konfigurasi-ambang?resolve_kopdes_id=${KOPDES_SUKAMAJU_ID}`,
      { token: pmtNasionalToken },
    );
    expect(resolvedKab.status).toBe(200);
    expect(resolvedKab.json.data.effective.ambang_harga_anomali_persen).toBe(14);
    expect(resolvedKab.json.data.effective.toleransi_harga_acuan_persen).toBe(0);
    expect(resolvedKab.json.data.resolved_from.scope_level).toBe("KAB_KOTA");
    expect(resolvedKab.json.data.resolved_from.het_source).toBe("NASIONAL");

    // Resolusi untuk Antapani (Kota Bandung 3273, belum ada override kab) -> fallback ke PROVINSI (18%)
    const resolvedProv = await req(
      `/api/v1/internal/konfigurasi-ambang?resolve_kopdes_id=${KOPDES_ANTAPANI_ID}`,
      { token: pmtNasionalToken },
    );
    expect(resolvedProv.status).toBe(200);
    expect(resolvedProv.json.data.effective.ambang_harga_anomali_persen).toBe(18);
    expect(resolvedProv.json.data.resolved_from.scope_level).toBe("PROVINSI");
  });

  it("AnalyticsRepository, Dashboard, Audit Trail & Ekspor PDF/CSV (UC-18, UC-21..24)", async () => {
    const dashPmt = await req(`/api/v1/internal/dashboard/ringkasan?periode=${PERIODE}`, {
      token: pmtKabBandungToken,
    });
    expect(dashPmt.status).toBe(200);
    expect(dashPmt.json.data.peran).toBe("PEMERINTAH");
    expect(dashPmt.json.data.total_kopdes).toBeGreaterThanOrEqual(2);

    const tren = await req(`/api/v1/internal/dashboard/keuangan-tren?months=6&periode=${PERIODE}`, {
      token: pmtKabBandungToken,
    });
    expect(tren.status).toBe(200);
    expect(tren.json.data.series.length).toBe(6);

    const nasional = await req(
      `/api/v1/internal/dashboard/nasional?periode=${PERIODE}&sort=skor_desc`,
      {
        token: pmtNasionalToken,
      },
    );
    expect(nasional.status).toBe(200);
    expect((nasional.json.data as unknown[]).length).toBeGreaterThanOrEqual(10);

    // Ekspor CSV oleh PENGURUS untuk keuangan sendiri -> 200
    const csvPgr = await req(
      `/api/v1/internal/laporan/export?jenis=keuangan&format=csv&periode=${PERIODE}`,
      { token: pengurusSukamajuToken },
    );
    expect(csvPgr.status).toBe(200);
    expect(csvPgr.response.headers.get("content-type")).toContain("text/csv");
    const csvText = new TextDecoder().decode(csvPgr.buffer);
    expect(csvText).toContain("KMPSKM");

    // PENGURUS mencoba ekspor jenis 'audit_trail' -> 403
    const pgrAuditExport = await req(
      `/api/v1/internal/laporan/export?jenis=audit_trail&format=csv&periode=${PERIODE}`,
      { token: pengurusSukamajuToken },
    );
    expect(pgrAuditExport.status).toBe(403);

    // Ekspor PDF oleh PEMERINTAH -> 200 dengan header %PDF-
    const pdfPmt = await req(
      `/api/v1/internal/laporan/export?jenis=audit&format=pdf&periode=${PERIODE}`,
      { token: pmtKabBandungToken },
    );
    expect(pdfPmt.status).toBe(200);
    expect(pdfPmt.response.headers.get("content-type")).toContain("application/pdf");
    const pdfHeader = new TextDecoder().decode(pdfPmt.buffer.slice(0, 5));
    expect(pdfHeader).toBe("%PDF-");

    // Format xlsx aktif sejak Phase 6 (P6-05) -> 200 dengan magic bytes OOXML ZIP (PK\x03\x04)
    const xlsxRes = await req(
      `/api/v1/internal/laporan/export?jenis=keuangan&format=xlsx&periode=${PERIODE}`,
      { token: pmtKabBandungToken },
    );
    expect(xlsxRes.status).toBe(200);
    expect(xlsxRes.response.headers.get("content-type")).toContain(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    expect(xlsxRes.buffer[0]).toBe(0x50);
    expect(xlsxRes.buffer[1]).toBe(0x4b);

    // Verifikasi aksi EXPORT tercatat di audit_trail
    const auditExport = await req("/api/v1/internal/audit-trail?aksi=EXPORT&limit=10", {
      token: pmtKabBandungToken,
    });
    expect(auditExport.status).toBe(200);
    expect((auditExport.json.data as unknown[]).length).toBeGreaterThanOrEqual(1);

    // ADMINISTRATOR hanya melihat log sistem/akun, bukan READ_FINANCIAL
    const adminAudit = await req("/api/v1/internal/audit-trail?limit=20", {
      token: adminToken,
    });
    expect(adminAudit.status).toBe(200);
    const adminObjTypes = (adminAudit.json.data as Array<{ objek_tipe: string }>).map(
      (a) => a.objek_tipe,
    );
    expect(adminObjTypes).not.toContain("PEMASUKAN");
    expect(adminObjTypes).not.toContain("PENGELUARAN");
  });
});
