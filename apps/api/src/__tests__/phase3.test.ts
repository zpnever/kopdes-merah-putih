import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { getInternalRwDb, schema } from "@kopdes/db/internal";
import { generateUuidV7 } from "@kopdes/shared/format";
import { and, desc, eq } from "drizzle-orm";
import postgres from "postgres";
import { createApp } from "../index.ts";
import { __setAuditFailureInjectorForTest } from "../modules/audit/service.ts";
import { deleteUploadedFileSafe } from "../storage/uploads.ts";

const DEMO_PW = process.env.SEED_DEMO_PASSWORD ?? "KopdesDemo2026!";
const ADMIN_URL =
  process.env.DATABASE_MIGRATION_URL ??
  "postgresql://kopdes_admin:kopdes_admin_dev_only@127.0.0.1:5432/kopdes";

const KOPDES_SUKAMAJU_ID = "01930000-1000-7000-8000-000000000001";
const KOPDES_CIBIRU_ID = "01930000-1000-7000-8000-000000000002";
const PERANGKAT_TAB01_ID = "01930000-4100-7000-8000-000000000001";
const PERANGKAT_TAB02_ID = "01930000-4100-7000-8000-000000000002";
const PEMASOK_BULOG_ID = "01930000-4200-7000-8000-000000000001";
const PENGURUS_SUKAMAJU_ID = "01930000-3000-7000-8000-000000000005";

// Minimal valid 1x1 PNG bytes (magic bytes: 89 50 4E 47 0D 0A 1A 0A)
const VALID_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x60, 0x60, 0x60, 0x60,
  0x00, 0x00, 0x00, 0x05, 0x00, 0x01, 0xa5, 0xf6, 0x45, 0x40, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45,
  0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);

const FAKE_EXE_AS_JPG_BYTES = new Uint8Array([
  0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00, 0x04, 0x00, 0x00, 0x00,
]);

const app = createApp();
const adminSql = postgres(ADMIN_URL, { max: 2, prepare: false, onnotice: () => {} });
const tag = Date.now().toString(36).slice(-5).toUpperCase();

// biome-ignore lint/suspicious/noExplicitAny: Flexible JSON envelope shape in integration tests
type TestJson = Record<string, any>;

const createdBarangIds: string[] = [];
const createdPromoIds: string[] = [];
const createdUserIds: string[] = [];
const uploadedStoragePaths: string[] = [];

let adminToken = "";
let pmtKabBandungToken = "";
let pengurusSukamajuToken = "";
let pengurusCibiruToken = "";
let kasirToken = "";
let kasir2Token = "";
let kasirUserId = "";

let barangHetId = "";
let barangNonHetId = "";
let barangParallelId = "";
let barangPpnId = "";
let barangMarginId = "";
let promoGrosirId = "";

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
    "x-forwarded-for": options.ip ?? "10.0.3.10",
    "user-agent": "phase3-integration-test",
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
  const text = await response.text();
  let json: TestJson = {};
  try {
    json = JSON.parse(text) as TestJson;
  } catch {
    json = { raw: text };
  }
  return { response, status: response.status, json };
}

async function loginAs(
  username: string,
  password: string = DEMO_PW,
  clientType: "WEB" | "POS_MOBILE" = "WEB",
  kodePerangkat?: string,
) {
  const res = await req("/api/v1/internal/auth/login", {
    method: "POST",
    body: {
      username,
      password,
      client_type: clientType,
      ...(kodePerangkat ? { kode_perangkat: kodePerangkat } : {}),
    },
    ip: `10.0.3.${Math.floor(Math.random() * 200) + 20}`,
  });
  expect(res.status, `Login ${username} gagal: ${JSON.stringify(res.json)}`).toBe(200);
  return {
    token: res.json.data.access_token as string,
    refreshToken: res.json.data.refresh_token as string | undefined,
    user: res.json.data.user as TestJson,
    perangkat: res.json.data.perangkat as TestJson | undefined,
  };
}

async function createTestBarang(payload: Record<string, unknown>): Promise<string> {
  const res = await req("/api/v1/internal/barang", {
    method: "POST",
    token: pengurusSukamajuToken,
    body: payload,
  });
  expect(res.status, `Create barang gagal: ${JSON.stringify(res.json)}`).toBe(201);
  const id = res.json.data.id as string;
  createdBarangIds.push(id);
  return id;
}

beforeAll(async () => {
  const [adm, pmtBdg, pgrSkm, ksr] = await Promise.all([
    loginAs("admin"),
    loginAs("dinas_bandung"),
    loginAs("pengurus_sukamaju"),
    loginAs("kasir_siti", DEMO_PW, "POS_MOBILE", "TAB01"),
  ]);
  adminToken = adm.token;
  pmtKabBandungToken = pmtBdg.token;
  pengurusSukamajuToken = pgrSkm.token;
  kasirToken = ksr.token;
  kasirUserId = ksr.user.id as string;
  expect(ksr.refreshToken).toBeTruthy();
  expect(ksr.perangkat?.kode_perangkat).toBe("TAB01");

  // Buat 1 user kasir tambahan untuk pengujian override berulang yang bersih (tanpa polusi run sebelumnya)
  const kasir2Username = `ksr_p3_${tag.toLowerCase()}`;
  const createdKsr2 = await req("/api/v1/internal/users", {
    method: "POST",
    token: pengurusSukamajuToken,
    body: {
      nama: `Kasir Uji P3 ${tag}`,
      username: kasir2Username,
      password: DEMO_PW,
      peran: "KASIR",
    },
  });
  expect(createdKsr2.status).toBe(201);
  createdUserIds.push(createdKsr2.json.data.user.id as string);
  const ksr2Login = await loginAs(kasir2Username, DEMO_PW, "POS_MOBILE", "TAB02");
  kasir2Token = ksr2Login.token;

  // Buat 1 user pengurus Cibiru untuk uji isolasi cross-kopdes
  const cbrUsername = `pgr_cbr_p3_${tag.toLowerCase()}`;
  const createdCbr = await req("/api/v1/internal/users", {
    method: "POST",
    token: adminToken,
    body: {
      nama: `Pengurus Cibiru P3 ${tag}`,
      username: cbrUsername,
      password: DEMO_PW,
      peran: "PENGURUS",
      kopdes_id: KOPDES_CIBIRU_ID,
    },
  });
  expect(createdCbr.status).toBe(201);
  createdUserIds.push(createdCbr.json.data.user.id as string);
  const cbrLogin = await loginAs(cbrUsername);
  pengurusCibiruToken = cbrLogin.token;

  // Buat barang uji terisolasi untuk Sukamaju agar seed barang tidak terganggu
  barangHetId = await createTestBarang({
    kode_sku: `P3-HET-${tag}`,
    nama: `Beras Uji HET ${tag}`,
    kategori: "Beras & Pangan",
    satuan: "sak",
    harga_beli: 57500,
    harga_jual: 62500,
    teregulasi: true,
    kena_ppn: false,
    stok_awal: 20,
    stok_minimum: 5,
  });

  barangNonHetId = await createTestBarang({
    kode_sku: `P3-GLA-${tag}`,
    nama: `Gula Uji Non-HET ${tag}`,
    kategori: "Minyak & Gula",
    satuan: "bks",
    harga_beli: 14500,
    harga_jual: 17500,
    teregulasi: false,
    kena_ppn: false,
    stok_awal: 30,
    stok_minimum: 5,
  });

  barangParallelId = await createTestBarang({
    kode_sku: `P3-PAR-${tag}`,
    nama: `Telur Uji Paralel ${tag}`,
    kategori: "Telur & Segar",
    satuan: "kg",
    harga_beli: 25000,
    harga_jual: 28000,
    teregulasi: false,
    kena_ppn: false,
    stok_awal: 10,
    stok_minimum: 3,
  });

  barangPpnId = await createTestBarang({
    kode_sku: `P3-PPN-${tag}`,
    nama: `Kecap Uji PPN ${tag}`,
    kategori: "Bumbu Desa",
    satuan: "btl",
    harga_beli: 12000,
    harga_jual: 20000,
    teregulasi: false,
    kena_ppn: true,
    stok_awal: 15,
    stok_minimum: 3,
  });

  barangMarginId = await createTestBarang({
    kode_sku: `P3-MRG-${tag}`,
    nama: `Telur Margin Uji ${tag}`,
    kategori: "Telur & Segar",
    satuan: "kg",
    harga_beli: 24000,
    harga_jual: 27000,
    teregulasi: false,
    kena_ppn: false,
    stok_awal: 5,
    stok_minimum: 2,
  });

  const promoRes = await req("/api/v1/internal/promo", {
    method: "POST",
    token: pengurusSukamajuToken,
    body: {
      barang_id: barangNonHetId,
      nama_label: "GROSIR x3",
      jenis: "GROSIR_BERTINGKAT",
      min_qty: 3,
      nilai: 16000,
      berlaku_mulai: "2026-01-01T00:00:00.000Z",
      berlaku_selesai: "2027-12-31T23:59:59.000Z",
    },
  });
  expect(promoRes.status).toBe(201);
  promoGrosirId = promoRes.json.data.id as string;
  createdPromoIds.push(promoGrosirId);
});

afterAll(async () => {
  __setAuditFailureInjectorForTest(null);

  for (const p of uploadedStoragePaths) {
    await deleteUploadedFileSafe(p);
  }
  for (const id of createdPromoIds) {
    await adminSql`UPDATE promo_barang SET aktif = false WHERE id = ${id}`.catch(() => {});
  }
  for (const id of createdBarangIds) {
    await adminSql`UPDATE barang SET aktif = false WHERE id = ${id}`.catch(() => {});
  }
  for (const id of createdUserIds) {
    await adminSql`DELETE FROM refresh_tokens WHERE pengguna_id = ${id}`.catch(() => {});
    await adminSql`UPDATE pengguna SET status = 'NONAKTIF' WHERE id = ${id}`.catch(() => {});
  }
  await adminSql.end({ timeout: 3 });
});

describe("Phase 3 — Verification Gate: Idempotent Batch Sync, Delta Stock, HET Lock & Auto Finance", () => {
  const sesiId = generateUuidV7();
  const saleIdemId = generateUuidV7();
  const saleIdemNomor = `KMPSKM-20261207-TAB01-T${tag}1`;
  const saleQrisId = generateUuidV7();
  const saleQrisNomor = `KMPSKM-20261207-TAB01-T${tag}2`;
  const pembelianLaciId = generateUuidV7();
  const pembelianLaciNomor = `PO-KMPSKM-20261207-TAB01-T${tag}1`;
  const pembelianPusatId = generateUuidV7();
  const pembelianPusatNomor = `PO-KMPSKM-20261207-TAB01-T${tag}2`;
  let uploadedBuktiId = "";

  it("membuka shift & mengirim batch PENJUALAN sama 2× -> tepat 1 transaksi, 1 pemasukan, 1 pengurangan stok (DUPLICATE_OK)", async () => {
    const nowIso = "2026-12-07T03:00:00.000Z";
    const batchBody = {
      perangkat_id: PERANGKAT_TAB01_ID,
      kode_perangkat: "TAB01",
      items: [
        {
          idempotency_key: `SESI_BUKA:${sesiId}`,
          entity_type: "SESI_BUKA",
          entity_id: sesiId,
          client_timestamp: nowIso,
          payload: {
            modal_awal: 200000,
            waktu_buka: nowIso,
          },
        },
        {
          idempotency_key: `PENJUALAN:${saleIdemNomor}`,
          entity_type: "PENJUALAN",
          entity_id: saleIdemId,
          client_timestamp: "2026-12-07T03:05:00.000Z",
          payload: {
            nomor_transaksi: saleIdemNomor,
            sesi_kasir_id: sesiId,
            metode_bayar: "TUNAI",
            uang_diterima: 100000,
            created_offline: true,
            items: [
              {
                barang_id: barangNonHetId,
                jumlah: 3,
                harga_standar: 17500,
                promo_id: promoGrosirId,
                promo_label_snapshot: "GROSIR x3",
                diskon_satuan: 1500,
                harga_jual_snapshot: 16000,
                tarif_ppn_persen: 0,
                is_override: false,
              },
              {
                barang_id: barangPpnId,
                jumlah: 1,
                harga_standar: 20000,
                diskon_satuan: 0,
                harga_jual_snapshot: 20000,
                tarif_ppn_persen: 11,
                is_override: false,
              },
            ],
          },
        },
      ],
    };

    // Kiriman pertama -> CREATED
    const first = await req("/api/v1/internal/pos/sync/batch", {
      method: "POST",
      token: kasirToken,
      body: batchBody,
    });
    expect(first.status).toBe(200);
    expect(first.json.data.results).toHaveLength(2);
    expect(first.json.data.results[0].outcome).toBe("CREATED");
    expect(first.json.data.results[1].outcome).toBe("CREATED");
    expect(first.json.data.results[1].status).toBe("TERSINKRON");

    // Kiriman kedua IDENTIK -> DUPLICATE_OK (tetap TERSINKRON!)
    const second = await req("/api/v1/internal/pos/sync/batch", {
      method: "POST",
      token: kasirToken,
      body: batchBody,
    });
    expect(second.status).toBe(200);
    expect(second.json.data.results[0].outcome).toBe("DUPLICATE_OK");
    expect(second.json.data.results[0].status).toBe("TERSINKRON");
    expect(second.json.data.results[1].outcome).toBe("DUPLICATE_OK");
    expect(second.json.data.results[1].status).toBe("TERSINKRON");

    // Kiriman ketiga: entity_id berbeda tetapi nomor_transaksi sama -> tetap DUPLICATE_OK!
    const third = await req("/api/v1/internal/pos/sync/batch", {
      method: "POST",
      token: kasirToken,
      body: {
        kode_perangkat: "TAB01",
        items: [
          {
            ...batchBody.items[1],
            idempotency_key: `PENJUALAN_RETRY:${saleIdemNomor}`,
            entity_id: generateUuidV7(),
          },
        ],
      },
    });
    expect(third.status).toBe(200);
    expect(third.json.data.results[0].outcome).toBe("DUPLICATE_OK");

    // Verifikasi DB: tepat 1 transaksi, 1 pemasukan, kalkulasi server akurat, 1 pengurangan stok
    const db = getInternalRwDb();
    const trxRows = await db
      .select()
      .from(schema.transaksiPenjualan)
      .where(eq(schema.transaksiPenjualan.nomorTransaksi, saleIdemNomor));
    expect(trxRows).toHaveLength(1);
    const trx = trxRows[0];
    // 3*17500 + 20000 = 72500; diskon 3*1500 = 4500; afterDisc = 48000 + 20000 = 68000; PPN 11% of 20000 = 2200; total = 70200
    expect(trx?.subtotalNormal).toBe(72500);
    expect(trx?.totalDiskon).toBe(4500);
    expect(trx?.totalPpn).toBe(2200);
    expect(trx?.total).toBe(70200);
    expect(trx?.kembalian).toBe(29800);

    const pmkRows = await db
      .select()
      .from(schema.pemasukan)
      .where(
        and(
          eq(schema.pemasukan.transaksiPenjualanId, saleIdemId),
          eq(schema.pemasukan.entriKoreksi, false),
        ),
      );
    expect(pmkRows).toHaveLength(1);
    expect(pmkRows[0]?.sumber).toBe("PENJUALAN_POS");
    expect(pmkRows[0]?.nominal).toBe(70200);

    const [stokNonHet] = await db
      .select({ saldo: schema.stok.saldo })
      .from(schema.stok)
      .where(eq(schema.stok.barangId, barangNonHetId));
    expect(Number(stokNonHet?.saldo)).toBe(27); // 30 - 3 = 27 (bukan 24!)

    const [sesi] = await db.select().from(schema.sesiKasir).where(eq(schema.sesiKasir.id, sesiId));
    expect(sesi?.totalTunaiPenjualan).toBe(70200);
    expect(sesi?.kasEkspektasi).toBe(270200); // 200000 + 70200
  });

  it("sinkron paralel 2 tablet (TAB01 & TAB02): masing-masing jual 2 dari stok 10 -> saldo tepat 6; jual 7 -> saldo -1 + anomali STOK_NEGATIF", async () => {
    const trxTab1Id = generateUuidV7();
    const trxTab2Id = generateUuidV7();
    const nomor1 = `KMPSKM-20261207-TAB01-P${tag}1`;
    const nomor2 = `KMPSKM-20261207-TAB02-P${tag}2`;

    const [res1, res2] = await Promise.all([
      req("/api/v1/internal/pos/sync/batch", {
        method: "POST",
        token: kasirToken,
        body: {
          perangkat_id: PERANGKAT_TAB01_ID,
          kode_perangkat: "TAB01",
          items: [
            {
              idempotency_key: `PENJUALAN:${nomor1}`,
              entity_type: "PENJUALAN",
              entity_id: trxTab1Id,
              client_timestamp: "2026-12-07T03:10:00.000Z",
              payload: {
                nomor_transaksi: nomor1,
                metode_bayar: "TUNAI",
                uang_diterima: 60000,
                created_offline: true,
                items: [
                  {
                    barang_id: barangParallelId,
                    jumlah: 2,
                    harga_standar: 28000,
                    harga_jual_snapshot: 28000,
                    diskon_satuan: 0,
                    tarif_ppn_persen: 0,
                    is_override: false,
                  },
                ],
              },
            },
          ],
        },
      }),
      req("/api/v1/internal/pos/sync/batch", {
        method: "POST",
        token: kasir2Token,
        body: {
          perangkat_id: PERANGKAT_TAB02_ID,
          kode_perangkat: "TAB02",
          items: [
            {
              idempotency_key: `PENJUALAN:${nomor2}`,
              entity_type: "PENJUALAN",
              entity_id: trxTab2Id,
              client_timestamp: "2026-12-07T03:10:01.000Z",
              payload: {
                nomor_transaksi: nomor2,
                metode_bayar: "TUNAI",
                uang_diterima: 60000,
                created_offline: true,
                items: [
                  {
                    barang_id: barangParallelId,
                    jumlah: 2,
                    harga_standar: 28000,
                    harga_jual_snapshot: 28000,
                    diskon_satuan: 0,
                    tarif_ppn_persen: 0,
                    is_override: false,
                  },
                ],
              },
            },
          ],
        },
      }),
    ]);

    expect(res1.status).toBe(200);
    expect(res2.status).toBe(200);
    expect(res1.json.data.results[0].outcome).toBe("CREATED");
    expect(res2.json.data.results[0].outcome).toBe("CREATED");

    const db = getInternalRwDb();
    const [stokAfterParallel] = await db
      .select({ saldo: schema.stok.saldo })
      .from(schema.stok)
      .where(eq(schema.stok.barangId, barangParallelId));
    expect(Number(stokAfterParallel?.saldo)).toBe(6); // 10 - 2 - 2 = 6 (delta atomik!)

    // Sekarang jual 7 unit -> saldo menjadi -1, transaksi TETAP tersimpan + anomali STOK_NEGATIF
    const trxNegId = generateUuidV7();
    const nomorNeg = `KMPSKM-20261207-TAB01-N${tag}1`;
    const negRes = await req("/api/v1/internal/pos/sync/batch", {
      method: "POST",
      token: kasirToken,
      body: {
        kode_perangkat: "TAB01",
        items: [
          {
            idempotency_key: `PENJUALAN:${nomorNeg}`,
            entity_type: "PENJUALAN",
            entity_id: trxNegId,
            client_timestamp: "2026-12-07T03:12:00.000Z",
            payload: {
              nomor_transaksi: nomorNeg,
              metode_bayar: "QRIS_STATIS",
              uang_diterima: 196000,
              referensi_pembayaran: "RRN-9981",
              allow_negative_stock: true,
              negative_stock_reason: "Stok fisik tersedia belum sempat input barang masuk",
              created_offline: true,
              items: [
                {
                  barang_id: barangParallelId,
                  jumlah: 7,
                  harga_standar: 28000,
                  harga_jual_snapshot: 28000,
                  diskon_satuan: 0,
                  tarif_ppn_persen: 0,
                  is_override: false,
                },
              ],
            },
          },
        ],
      },
    });
    expect(negRes.status).toBe(200);
    expect(negRes.json.data.results[0].outcome).toBe("CREATED");
    expect(negRes.json.data.results[0].status).toBe("TERSINKRON");
    expect(negRes.json.data.results[0].warnings.length).toBeGreaterThan(0);

    const [stokNeg] = await db
      .select({ saldo: schema.stok.saldo })
      .from(schema.stok)
      .where(eq(schema.stok.barangId, barangParallelId));
    expect(Number(stokNeg?.saldo)).toBe(-1);

    const [anomaliRow] = await db
      .select()
      .from(schema.anomali)
      .where(eq(schema.anomali.dedupKey, `STOK_NEGATIF:${trxNegId}:${barangParallelId}`));
    expect(anomaliRow).toBeTruthy();
    expect(anomaliRow?.jenis).toBe("STOK_NEGATIF");
    expect(anomaliRow?.keparahan).toBe("SEDANG");
    expect(Number(anomaliRow?.nilaiTerukur)).toBe(-1);
  });

  it("menolak override & promo pada barang HET (HET_OVERRIDE_FORBIDDEN / HET_PROMO_FORBIDDEN) tanpa memblokir item valid lain dalam 1 batch", async () => {
    const hetOverrideId = generateUuidV7();
    const hetPromoId = generateUuidV7();
    const res = await req("/api/v1/internal/pos/sync/batch", {
      method: "POST",
      token: kasirToken,
      body: {
        kode_perangkat: "TAB01",
        items: [
          {
            idempotency_key: `PENJUALAN:HET-OVR-${tag}`,
            entity_type: "PENJUALAN",
            entity_id: hetOverrideId,
            client_timestamp: "2026-12-07T03:15:00.000Z",
            payload: {
              nomor_transaksi: `KMPSKM-20261207-TAB01-H${tag}1`,
              sesi_kasir_id: sesiId,
              metode_bayar: "TUNAI",
              uang_diterima: 60000,
              created_offline: true,
              items: [
                {
                  barang_id: barangHetId,
                  jumlah: 1,
                  harga_standar: 62500,
                  harga_jual_snapshot: 60000,
                  diskon_satuan: 0,
                  tarif_ppn_persen: 0,
                  is_override: true,
                  alasan_override: "Coba ubah harga beras HET",
                },
              ],
            },
          },
          {
            idempotency_key: `PENJUALAN:HET-PRM-${tag}`,
            entity_type: "PENJUALAN",
            entity_id: hetPromoId,
            client_timestamp: "2026-12-07T03:15:30.000Z",
            payload: {
              nomor_transaksi: `KMPSKM-20261207-TAB01-H${tag}2`,
              sesi_kasir_id: sesiId,
              metode_bayar: "TUNAI",
              uang_diterima: 62500,
              created_offline: true,
              items: [
                {
                  barang_id: barangHetId,
                  jumlah: 1,
                  harga_standar: 62500,
                  harga_jual_snapshot: 60500,
                  diskon_satuan: 2000,
                  tarif_ppn_persen: 0,
                  is_override: false,
                },
              ],
            },
          },
          {
            idempotency_key: `PENJUALAN:${saleQrisNomor}`,
            entity_type: "PENJUALAN",
            entity_id: saleQrisId,
            client_timestamp: "2026-12-07T03:16:00.000Z",
            payload: {
              nomor_transaksi: saleQrisNomor,
              sesi_kasir_id: sesiId,
              metode_bayar: "QRIS_STATIS",
              uang_diterima: 62500,
              referensi_pembayaran: "RRN-4829",
              created_offline: false,
              items: [
                {
                  barang_id: barangHetId,
                  jumlah: 1,
                  harga_standar: 62500,
                  harga_jual_snapshot: 62500,
                  diskon_satuan: 0,
                  tarif_ppn_persen: 0,
                  is_override: false,
                },
              ],
            },
          },
        ],
      },
    });

    expect(res.status).toBe(200);
    const results = res.json.data.results as TestJson[];
    expect(results).toHaveLength(3);
    expect(results[0]?.status).toBe("GAGAL_SINKRON");
    expect(results[0]?.outcome).toBe("REJECTED");
    expect(results[0]?.error?.code).toBe("HET_OVERRIDE_FORBIDDEN");

    expect(results[1]?.status).toBe("GAGAL_SINKRON");
    expect(results[1]?.outcome).toBe("REJECTED");
    expect(results[1]?.error?.code).toBe("HET_PROMO_FORBIDDEN");

    // Item valid ke-3 tetap TERSINKRON!
    expect(results[2]?.status).toBe("TERSINKRON");
    expect(results[2]?.outcome).toBe("CREATED");

    const db = getInternalRwDb();
    const [stokHet] = await db
      .select({ saldo: schema.stok.saldo })
      .from(schema.stok)
      .where(eq(schema.stok.barangId, barangHetId));
    expect(Number(stokHet?.saldo)).toBe(19); // 20 - 1 (2 item ditolak tidak mengurangi stok)
  });

  it("override non-HET wajib alasan >=5 char; 3× override dalam 1 hari memicu anomali OVERRIDE_HARGA_BERULANG", async () => {
    // 1. Tolak tanpa alasan valid
    const badRes = await req("/api/v1/internal/pos/sync/batch", {
      method: "POST",
      token: kasir2Token,
      body: {
        kode_perangkat: "TAB02",
        items: [
          {
            idempotency_key: `PENJUALAN:OVR-BAD-${tag}`,
            entity_type: "PENJUALAN",
            entity_id: generateUuidV7(),
            client_timestamp: "2026-12-07T04:00:00.000Z",
            payload: {
              nomor_transaksi: `KMPSKM-20261207-TAB02-OB${tag}`,
              metode_bayar: "TUNAI",
              uang_diterima: 20000,
              items: [
                {
                  barang_id: barangNonHetId,
                  jumlah: 1,
                  harga_standar: 17500,
                  harga_jual_snapshot: 15000,
                  is_override: true,
                  alasan_override: "abc", // < 5 char
                },
              ],
            },
          },
        ],
      },
    });
    expect(badRes.json.data.results[0].outcome).toBe("REJECTED");
    expect(badRes.json.data.results[0].error.code).toBe("VALIDATION_ERROR");

    // 2. 3× override valid pada hari sama oleh kasir2
    const items = [1, 2, 3].map((n) => ({
      idempotency_key: `PENJUALAN:OVR-OK-${tag}-${n}`,
      entity_type: "PENJUALAN",
      entity_id: generateUuidV7(),
      client_timestamp: `2026-12-07T04:0${n}:00.000Z`,
      payload: {
        nomor_transaksi: `KMPSKM-20261207-TAB02-O${tag}${n}`,
        metode_bayar: "TUNAI",
        uang_diterima: 20000,
        items: [
          {
            barang_id: barangNonHetId,
            jumlah: 1,
            harga_standar: 17500,
            harga_jual_snapshot: 16500,
            is_override: true,
            alasan_override: `Kemasan sedikit penyok #${n}`,
          },
        ],
      },
    }));

    const okRes = await req("/api/v1/internal/pos/sync/batch", {
      method: "POST",
      token: kasir2Token,
      body: { kode_perangkat: "TAB02", items },
    });
    expect(okRes.status).toBe(200);
    for (const r of okRes.json.data.results as TestJson[]) {
      expect(r.outcome).toBe("CREATED");
    }

    const db = getInternalRwDb();
    const ksr2Id = createdUserIds[0] as string;
    const [anom] = await db
      .select()
      .from(schema.anomali)
      .where(eq(schema.anomali.dedupKey, `OVERRIDE_HARGA_HARIAN:${ksr2Id}:2026-12-07`));
    expect(anom).toBeTruthy();
    expect(anom?.jenis).toBe("OVERRIDE_HARGA_BERULANG");
    expect(anom?.keparahan).toBe("SEDANG");
  });

  it("PEMBELIAN -> tepat 1 pengeluaran PEMBELIAN_BARANG (idempoten); LACI_KASIR mengurangi kas_ekspektasi; MARGIN_TIPIS membuat anomali + notif PENGURUS tanpa ubah harga_jual", async () => {
    const batch = {
      kode_perangkat: "TAB01",
      items: [
        {
          idempotency_key: `PEMBELIAN:${pembelianLaciNomor}`,
          entity_type: "PEMBELIAN",
          entity_id: pembelianLaciId,
          client_timestamp: "2026-12-07T05:00:00.000Z",
          payload: {
            nomor_pembelian: pembelianLaciNomor,
            pemasok_id: PEMASOK_BULOG_ID,
            sesi_kasir_id: sesiId,
            nomor_nota_pemasok: `KT-${tag}-01`,
            sumber_bayar: "LACI_KASIR",
            has_photo: true,
            created_offline: true,
            catatan: "Restok telur bayar tunai laci",
            items: [
              {
                barang_id: barangMarginId,
                jumlah: 4,
                harga_beli_satuan: 26500, // jual = 27000 -> margin 500 <= max(500, 1350) -> MARGIN_TIPIS!
              },
            ],
          },
        },
        {
          idempotency_key: `PEMBELIAN:${pembelianPusatNomor}`,
          entity_type: "PEMBELIAN",
          entity_id: pembelianPusatId,
          client_timestamp: "2026-12-07T05:05:00.000Z",
          payload: {
            nomor_pembelian: pembelianPusatNomor,
            pemasok_id: PEMASOK_BULOG_ID,
            sesi_kasir_id: sesiId,
            nomor_nota_pemasok: `KT-${tag}-02`,
            sumber_bayar: "TRANSFER_PUSAT",
            has_photo: false,
            created_offline: true,
            items: [
              {
                barang_id: barangHetId,
                jumlah: 2,
                harga_beli_satuan: 57500, // jual = 62500 -> margin 5000 > 3125 -> aman
              },
            ],
          },
        },
      ],
    };

    const res1 = await req("/api/v1/internal/pos/sync/batch", {
      method: "POST",
      token: kasirToken,
      body: batch,
    });
    expect(res1.status).toBe(200);
    expect(res1.json.data.results[0].outcome).toBe("CREATED");
    expect(res1.json.data.results[0].warnings.length).toBeGreaterThan(0);
    expect(res1.json.data.results[1].outcome).toBe("CREATED");

    // Kirim ulang -> DUPLICATE_OK (idempoten!)
    const res2 = await req("/api/v1/internal/pos/sync/batch", {
      method: "POST",
      token: kasirToken,
      body: batch,
    });
    expect(res2.status).toBe(200);
    expect(res2.json.data.results[0].outcome).toBe("DUPLICATE_OK");
    expect(res2.json.data.results[1].outcome).toBe("DUPLICATE_OK");

    const db = getInternalRwDb();
    // Tepat 1 pengeluaran PEMBELIAN_BARANG untuk pembelianLaciId (4 * 26500 = 106000)
    const pengRows = await db
      .select()
      .from(schema.pengeluaran)
      .where(eq(schema.pengeluaran.pembelianId, pembelianLaciId));
    expect(pengRows).toHaveLength(1);
    expect(pengRows[0]?.kategori).toBe("PEMBELIAN_BARANG");
    expect(pengRows[0]?.nominal).toBe(106000);
    expect(pengRows[0]?.sumberBayar).toBe("LACI_KASIR");
    expect(pengRows[0]?.statusBukti).toBe("MENUNGGU_UNGGAH");

    // TRANSFER_PUSAT has_photo=false -> TANPA_BUKTI
    const [pengPusat] = await db
      .select()
      .from(schema.pengeluaran)
      .where(eq(schema.pengeluaran.pembelianId, pembelianPusatId));
    expect(pengPusat?.statusBukti).toBe("TANPA_BUKTI");
    expect(pengPusat?.nominal).toBe(115000);

    // kas_ekspektasi shift: 270200 - 106000 = 164200 (TRANSFER_PUSAT 115000 TIDAK memotong laci!)
    const [sesi] = await db.select().from(schema.sesiKasir).where(eq(schema.sesiKasir.id, sesiId));
    expect(sesi?.totalPembelianLaci).toBe(106000);
    expect(sesi?.kasEkspektasi).toBe(164200);
    expect(sesi?.totalQrisPenjualan).toBe(62500);

    // harga_beli terupdate, harga_jual TIDAK berubah otomatis (BR-20)
    const [brgMargin] = await db
      .select()
      .from(schema.barang)
      .where(eq(schema.barang.id, barangMarginId));
    expect(brgMargin?.hargaBeli).toBe(26500);
    expect(brgMargin?.hargaJual).toBe(27000);

    // Stok bertambah 5 + 4 = 9 (bukan 13!)
    const [stokMargin] = await db
      .select({ saldo: schema.stok.saldo })
      .from(schema.stok)
      .where(eq(schema.stok.barangId, barangMarginId));
    expect(Number(stokMargin?.saldo)).toBe(9);

    // Anomali MARGIN_TIPIS + notifikasi ke PENGURUS Sukamaju
    const [anomMargin] = await db
      .select()
      .from(schema.anomali)
      .where(eq(schema.anomali.dedupKey, `MARGIN_TIPIS:${pembelianLaciId}:${barangMarginId}`));
    expect(anomMargin).toBeTruthy();
    expect(anomMargin?.jenis).toBe("MARGIN_TIPIS");
    expect(anomMargin?.keparahan).toBe("RENDAH");

    const notifs = await db
      .select()
      .from(schema.notifikasi)
      .where(
        and(
          eq(schema.notifikasi.penggunaId, PENGURUS_SUKAMAJU_ID),
          eq(schema.notifikasi.anomaliId, anomMargin?.id as string),
        ),
      );
    expect(notifs.length).toBe(1);
    expect(notifs[0]?.tipe).toBe("MARGIN_TIPIS");
  });

  it("unggah foto nota pembelian idempoten (memperbarui status_bukti = LENGKAP) + tolak .exe palsu + signed download token", async () => {
    // 1. Tolak .exe menyamar .jpg (415)
    const badForm = new FormData();
    badForm.append("file", new File([FAKE_EXE_AS_JPG_BYTES], "nota.jpg", { type: "image/jpeg" }));
    badForm.append("pembelian_id", pembelianLaciId);
    badForm.append("jenis", "NOTA");
    const badRes = await req("/api/v1/internal/keuangan/bukti/upload", {
      method: "POST",
      token: kasirToken,
      formData: badForm,
    });
    expect(badRes.status).toBe(415);
    expect(badRes.json.error.code).toBe("UNSUPPORTED_FILE_TYPE");

    // 2. Upload PNG valid -> 201
    const goodForm = new FormData();
    goodForm.append("file", new File([VALID_PNG_BYTES], "nota-telur.png", { type: "image/png" }));
    goodForm.append("pembelian_id", pembelianLaciId);
    goodForm.append("jenis", "NOTA");
    const upRes = await req("/api/v1/internal/keuangan/bukti/upload", {
      method: "POST",
      token: kasirToken,
      formData: goodForm,
    });
    expect(upRes.status).toBe(201);
    expect(upRes.json.data.status_bukti).toBe("LENGKAP");
    expect(upRes.json.data.pengeluaran_id).toBeTruthy();
    uploadedBuktiId = upRes.json.data.id as string;

    const db = getInternalRwDb();
    const [buktiRow] = await db
      .select()
      .from(schema.buktiTransaksi)
      .where(eq(schema.buktiTransaksi.id, uploadedBuktiId));
    if (buktiRow?.storagePath) uploadedStoragePaths.push(buktiRow.storagePath);

    // 3. Retry upload byte sama -> 200 idempoten (duplicate: true)
    const retryForm = new FormData();
    retryForm.append("file", new File([VALID_PNG_BYTES], "nota-telur.png", { type: "image/png" }));
    retryForm.append("pembelian_id", pembelianLaciId);
    const retryRes = await req("/api/v1/internal/keuangan/bukti/upload", {
      method: "POST",
      token: kasirToken,
      formData: retryForm,
    });
    expect(retryRes.status).toBe(200);
    expect(retryRes.json.data.duplicate).toBe(true);
    expect(retryRes.json.data.id).toBe(uploadedBuktiId);

    // Cek kedua tabel pembelian & pengeluaran berstatus LENGKAP
    const [pmb] = await db
      .select({ statusBukti: schema.pembelian.statusBukti })
      .from(schema.pembelian)
      .where(eq(schema.pembelian.id, pembelianLaciId));
    const [png] = await db
      .select({ statusBukti: schema.pengeluaran.statusBukti })
      .from(schema.pengeluaran)
      .where(eq(schema.pengeluaran.pembelianId, pembelianLaciId));
    expect(pmb?.statusBukti).toBe("LENGKAP");
    expect(png?.statusBukti).toBe("LENGKAP");

    // 4. Signed download token + stream 200 + audit DOWNLOAD_EVIDENCE
    const tokRes = await req(`/api/v1/internal/keuangan/bukti/${uploadedBuktiId}/download-token`, {
      method: "POST",
      token: kasirToken,
    });
    expect(tokRes.status).toBe(200);
    const dlUrl = tokRes.json.data.url as string;

    const dlResp = await app.handle(
      new Request(`http://localhost${dlUrl}`, {
        headers: { Authorization: `Bearer ${kasirToken}` },
      }),
    );
    expect(dlResp.status).toBe(200);
    expect(dlResp.headers.get("x-content-type-options")).toBe("nosniff");
    expect(dlResp.headers.get("content-type")).toBe("image/png");

    // Pastikan kasir lain/user lain dengan token orang lain ditolak 403
    const dlOther = await app.handle(
      new Request(`http://localhost${dlUrl}`, {
        headers: { Authorization: `Bearer ${pengurusCibiruToken}` },
      }),
    );
    expect(dlOther.status).toBe(403);
  });

  it("VOID penjualan membuat koreksi pemasukan negatif, kembalikan stok, & kurangi kas shift; double-void -> 409; fail-closed rollback saat audit gagal", async () => {
    // 1. Uji fail-closed rollback saat audit gagal
    __setAuditFailureInjectorForTest(() => {
      throw new Error("Simulated audit disk error");
    });
    const failedVoid = await req(`/api/v1/internal/pos/penjualan/${saleIdemId}/void`, {
      method: "POST",
      token: kasirToken,
      body: { alasan: "Pelanggan batal membeli barang" },
    });
    __setAuditFailureInjectorForTest(null);
    expect(failedVoid.status).toBe(500);
    expect(failedVoid.json.error.code).toBe("AUDIT_WRITE_FAILED");

    const db = getInternalRwDb();
    const [stillNormal] = await db
      .select({ status: schema.transaksiPenjualan.status })
      .from(schema.transaksiPenjualan)
      .where(eq(schema.transaksiPenjualan.id, saleIdemId));
    expect(stillNormal?.status).toBe("NORMAL");

    // 2. Void valid -> 200
    const voidRes = await req(`/api/v1/internal/pos/penjualan/${saleIdemId}/void`, {
      method: "POST",
      token: kasirToken,
      body: { alasan: "Pelanggan batal membeli barang" },
    });
    expect(voidRes.status).toBe(200);
    expect(voidRes.json.data.status).toBe("VOID");
    expect(voidRes.json.data.koreksi_pemasukan_id).toBeTruthy();

    // 3. Double-void via REST -> 409 INVALID_STATE_TRANSITION
    const dblVoid = await req(`/api/v1/internal/pos/penjualan/${saleIdemId}/void`, {
      method: "POST",
      token: kasirToken,
      body: { alasan: "Coba batalkan dua kali" },
    });
    expect(dblVoid.status).toBe(409);
    expect(dblVoid.json.error.code).toBe("INVALID_STATE_TRANSITION");

    // 4. Void ulang via sync/batch -> idempoten DUPLICATE_OK
    const batchVoidDup = await req("/api/v1/internal/pos/sync/batch", {
      method: "POST",
      token: kasirToken,
      body: {
        kode_perangkat: "TAB01",
        items: [
          {
            idempotency_key: `VOID:${saleIdemId}`,
            entity_type: "VOID",
            entity_id: saleIdemId,
            client_timestamp: "2026-12-07T06:00:00.000Z",
            payload: { alasan: "Pelanggan batal membeli barang" },
          },
        ],
      },
    });
    expect(batchVoidDup.status).toBe(200);
    expect(batchVoidDup.json.data.results[0].outcome).toBe("DUPLICATE_OK");

    // Cek koreksi pemasukan negatif (-70200), stok kembali (+3 -> 27), kas_ekspektasi berkurang (164200 - 70200 = 94000)
    const pmkAll = await db
      .select()
      .from(schema.pemasukan)
      .where(eq(schema.pemasukan.transaksiPenjualanId, saleIdemId));
    expect(pmkAll).toHaveLength(2);
    const koreksi = pmkAll.find((p) => p.entriKoreksi);
    expect(koreksi?.nominal).toBe(-70200);

    const [stokAfterVoid] = await db
      .select({ saldo: schema.stok.saldo })
      .from(schema.stok)
      .where(eq(schema.stok.barangId, barangNonHetId));
    expect(Number(stokAfterVoid?.saldo)).toBe(27); // 30 - 3(idem) - 3(override) + 3(void) = 27

    const [sesi] = await db.select().from(schema.sesiKasir).where(eq(schema.sesiKasir.id, sesiId));
    expect(sesi?.totalTunaiPenjualan).toBe(0);
    expect(sesi?.kasEkspektasi).toBe(94000); // 200000 - 106000
  });

  it("OPNAME & SESI_TUTUP via sync/batch serta endpoint GET penjualan/pembelian/sesi-kasir", async () => {
    const opnameId = generateUuidV7();
    const res = await req("/api/v1/internal/pos/sync/batch", {
      method: "POST",
      token: kasirToken,
      body: {
        kode_perangkat: "TAB01",
        items: [
          {
            idempotency_key: `OPNAME:${opnameId}`,
            entity_type: "OPNAME",
            entity_id: opnameId,
            client_timestamp: "2026-12-07T07:00:00.000Z",
            payload: {
              barang_id: barangPpnId,
              stok_fisik: 13, // saldo saat ini 15 (karena saleIdemId sudah divoid) -> selisih -2
              alasan: "Dua botol pecah saat penataan rak",
            },
          },
          {
            idempotency_key: `SESI_TUTUP:${sesiId}`,
            entity_type: "SESI_TUTUP",
            entity_id: sesiId,
            client_timestamp: "2026-12-07T08:00:00.000Z",
            payload: {
              kas_aktual: 95000, // ekspektasi 94000 -> selisih +1000
              catatan: "Lebih Rp1.000 uang receh",
            },
          },
        ],
      },
    });
    expect(res.status).toBe(200);
    expect(res.json.data.results[0].outcome).toBe("CREATED");
    expect(res.json.data.results[1].outcome).toBe("CREATED");

    // GET list & detail
    const listPenj = await req(
      `/api/v1/internal/pos/penjualan?q=${encodeURIComponent(saleQrisNomor)}`,
      {
        token: kasirToken,
      },
    );
    expect(listPenj.status).toBe(200);
    expect(listPenj.json.data).toHaveLength(1);
    expect(listPenj.json.data[0].metode_bayar).toBe("QRIS_STATIS");

    const detPenjPmt = await req(`/api/v1/internal/pos/penjualan/${saleIdemId}`, {
      token: pmtKabBandungToken,
    });
    expect(detPenjPmt.status).toBe(200);
    expect(detPenjPmt.json.data.items).toHaveLength(2);
    expect(detPenjPmt.json.data.pemasukan).toHaveLength(2);
    expect(detPenjPmt.json.data.audit_trail.length).toBeGreaterThanOrEqual(2);

    const detPmb = await req(`/api/v1/internal/pos/pembelian/${pembelianLaciId}`, {
      token: pengurusSukamajuToken,
    });
    expect(detPmb.status).toBe(200);
    expect(detPmb.json.data.is_margin_tipis).toBe(true);
    expect(detPmb.json.data.bukti).toHaveLength(1);
    expect(detPmb.json.data.pengeluaran?.nominal).toBe(106000);

    const listSesi = await req(
      `/api/v1/internal/pos/sesi-kasir?kasir_id=${kasirUserId}&status=DITUTUP`,
      {
        token: kasirToken,
      },
    );
    expect(listSesi.status).toBe(200);
    const closedShift = (listSesi.json.data as TestJson[]).find((s) => s.id === sesiId);
    expect(closedShift?.kas_ekspektasi).toBe(94000);
    expect(closedShift?.kas_aktual).toBe(95000);
    expect(closedShift?.selisih_kas).toBe(1000);

    // Online shortcut buka & tutup shift + double-close -> 409
    const openRes = await req("/api/v1/internal/pos/sesi-kasir/buka", {
      method: "POST",
      token: kasirToken,
      body: { kode_perangkat: "TAB01", modal_awal: 50000 },
    });
    expect(openRes.status).toBe(201);
    const onlineShiftId = openRes.json.data.id as string;

    const closeRes = await req(`/api/v1/internal/pos/sesi-kasir/${onlineShiftId}/tutup`, {
      method: "POST",
      token: kasirToken,
      body: { kas_aktual: 50000 },
    });
    expect(closeRes.status).toBe(200);
    expect(closeRes.json.data.selisih_kas).toBe(0);

    const closeAgain = await req(`/api/v1/internal/pos/sesi-kasir/${onlineShiftId}/tutup`, {
      method: "POST",
      token: kasirToken,
      body: { kas_aktual: 50000 },
    });
    expect(closeAgain.status).toBe(409);
  });

  it("menegakkan RBAC & isolasi lintas Kopdes (403 + ACCESS_DENIED audit trail)", async () => {
    // PENGURUS ditolak POST /pos/sync/batch
    const pgrSync = await req("/api/v1/internal/pos/sync/batch", {
      method: "POST",
      token: pengurusSukamajuToken,
      body: { kode_perangkat: "TAB01", items: [] },
    });
    expect(pgrSync.status).toBe(403);
    expect(pgrSync.json.error.code).toBe("FORBIDDEN_ROLE");

    // PENGURUS Cibiru ditolak membaca transaksi Sukamaju
    const crossRead = await req(`/api/v1/internal/pos/penjualan/${saleQrisId}`, {
      token: pengurusCibiruToken,
    });
    expect(crossRead.status).toBe(403);
    expect(crossRead.json.error.code).toBe("FORBIDDEN_SCOPE");

    // PENGURUS Cibiru ditolak void transaksi Sukamaju
    const crossVoid = await req(`/api/v1/internal/pos/penjualan/${saleQrisId}/void`, {
      method: "POST",
      token: pengurusCibiruToken,
      body: { alasan: "Percobaan lintas kopdes" },
    });
    expect(crossVoid.status).toBe(403);

    // PENGURUS Cibiru ditolak membaca pembelian & bukti Sukamaju
    const crossPmb = await req(`/api/v1/internal/pos/pembelian/${pembelianLaciId}`, {
      token: pengurusCibiruToken,
    });
    expect(crossPmb.status).toBe(403);

    const crossBukti = await req(
      `/api/v1/internal/keuangan/bukti/${uploadedBuktiId}/download-token`,
      {
        method: "POST",
        token: pengurusCibiruToken,
      },
    );
    expect(crossBukti.status).toBe(403);

    // KASIR ditolak kirim query kopdes_id milik Kopdes lain
    const crossList = await req(`/api/v1/internal/pos/penjualan?kopdes_id=${KOPDES_CIBIRU_ID}`, {
      token: kasirToken,
    });
    expect(crossList.status).toBe(403);

    // Verifikasi ACCESS_DENIED tercatat di audit_trail
    const db = getInternalRwDb();
    const deniedLogs = await db
      .select()
      .from(schema.auditTrail)
      .where(
        and(eq(schema.auditTrail.aksi, "ACCESS_DENIED"), eq(schema.auditTrail.objekId, saleQrisId)),
      )
      .orderBy(desc(schema.auditTrail.waktu))
      .limit(5);
    expect(deniedLogs.length).toBeGreaterThanOrEqual(2);
  });

  it("PATCH /auth/me memperbarui nama & no_hp kasir sendiri, menolak payload invalid, dan mencatat audit_trail", async () => {
    const ksr2Id = createdUserIds[0] as string;

    // 1. Tolak payload kosong
    const emptyRes = await req("/api/v1/internal/auth/me", {
      method: "PATCH",
      token: kasir2Token,
      body: {},
    });
    expect(emptyRes.status).toBe(422);

    // 2. Tolak format no_hp tidak valid
    const badHp = await req("/api/v1/internal/auth/me", {
      method: "PATCH",
      token: kasir2Token,
      body: { no_hp: "abc!@#invalid" },
    });
    expect(badHp.status).toBe(422);

    // 3. Sukses ubah nama & no_hp (username/peran tetap tidak bisa diubah)
    const okRes = await req("/api/v1/internal/auth/me", {
      method: "PATCH",
      token: kasir2Token,
      body: {
        nama: `Kasir Dua Edit ${tag}`,
        no_hp: "0812-3456-7890",
        peran: "ADMINISTRATOR", // harus diabaikan oleh Zod/service!
      },
    });
    expect(okRes.status).toBe(200);
    expect(okRes.json.data.nama).toBe(`Kasir Dua Edit ${tag}`);
    expect(okRes.json.data.no_hp).toBe("0812-3456-7890");
    expect(okRes.json.data.peran).toBe("KASIR");

    // 4. Verifikasi audit_trail mencatat PENGGUNA_PROFIL
    const db = getInternalRwDb();
    const [auditRow] = await db
      .select()
      .from(schema.auditTrail)
      .where(
        and(
          eq(schema.auditTrail.objekTipe, "PENGGUNA_PROFIL"),
          eq(schema.auditTrail.objekId, ksr2Id),
        ),
      )
      .orderBy(desc(schema.auditTrail.waktu))
      .limit(1);
    expect(auditRow).toBeTruthy();
    expect(auditRow?.aksi).toBe("UPDATE");
    expect((auditRow?.nilaiSesudah as { nama?: string; no_hp?: string } | null)?.nama).toBe(
      `Kasir Dua Edit ${tag}`,
    );
  });
});
