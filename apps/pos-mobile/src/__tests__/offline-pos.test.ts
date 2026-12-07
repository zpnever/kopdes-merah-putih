import { Database } from "bun:sqlite";
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { generateUuidV7 } from "@kopdes/shared/format";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { createApp } from "../../../api/src/index";
import { type FetchLike, loginOnline } from "../auth/apiAuth";
import { PosAuthStorage, createMemorySecureStore } from "../auth/offlineAuth";
import { POS_CONFIG, resolvePublicWebBaseUrl } from "../config";
import { type PosDrizzleDb, runLocalSqliteMigrations } from "../db/adapter";
import {
  closeShiftOffline,
  evaluateCart,
  getActiveShift,
  getKopdesProfile,
  getPembelianDetail,
  getPenjualanDetail,
  getQueueCounts,
  listActivePromos,
  listBarang,
  listOutbox,
  listPemasok,
  listPhotoQueue,
  mergeMasterDelta,
  openShiftOffline,
  saveOpnameOffline,
  savePembelianOffline,
  savePenjualanOffline,
  voidPenjualanOffline,
} from "../db/repository";
import { localSchema } from "../db/schema";
import {
  ThermalPrinterManager,
  buildSaleReceiptHtml,
  encodeSaleReceiptEscPos,
  encodeShiftRecapEscPos,
} from "../printer/index";
import { evaluateDiskStatus } from "../sync/storageGuard";
import { SyncWorker } from "../sync/worker";
import type { MasterDeltaResponseDto } from "../types";

const DEMO_PW = process.env.SEED_DEMO_PASSWORD ?? "KopdesDemo2026!";

const VALID_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x60, 0x60, 0x60, 0x60,
  0x00, 0x00, 0x00, 0x05, 0x00, 0x01, 0xa5, 0xf6, 0x45, 0x40, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45,
  0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);

const app = createApp();
const tag = Date.now().toString(36).slice(-5).toUpperCase();

const createdBarangIds: string[] = [];
const createdPromoIds: string[] = [];
const createdPerangkatIds: string[] = [];

const apiFetch: FetchLike = (input, init) => {
  const url =
    typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
  const headers = new Headers(init?.headers);
  if (!headers.has("x-forwarded-for")) {
    headers.set("x-forwarded-for", "10.0.4.55");
  }
  return app.handle(new Request(url, { ...init, headers }));
};

let rawSqlite: Database;
let localDb: PosDrizzleDb;
let storage: PosAuthStorage;
let worker: SyncWorker;
let pgrToken = "";

let testKodePerangkat = "";
let brgHetId = "";
let brgGulaId = "";
let brgTelurId = "";

beforeAll(async () => {
  const pgrLoginResp = await apiFetch("http://localhost/api/v1/internal/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "pengurus_sukamaju", password: DEMO_PW, client_type: "WEB" }),
  });
  expect(pgrLoginResp.status).toBe(200);
  const pgrLoginJson = (await pgrLoginResp.json()) as { data: { access_token: string } };
  pgrToken = pgrLoginJson.data.access_token;

  testKodePerangkat = `TB${tag.slice(-4)}`;
  const createDev = await apiFetch("http://localhost/api/v1/internal/perangkat-pos", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${pgrToken}` },
    body: JSON.stringify({
      kode_perangkat: testKodePerangkat,
      nama: `Tablet Simulasi Offline ${tag}`,
    }),
  });
  expect(createDev.status).toBe(201);
  const devJson = (await createDev.json()) as { data: { id: string } };
  createdPerangkatIds.push(devJson.data.id);

  const mkBarang = async (body: Record<string, unknown>) => {
    const r = await apiFetch("http://localhost/api/v1/internal/barang", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${pgrToken}` },
      body: JSON.stringify(body),
    });
    expect(r.status).toBe(201);
    const j = (await r.json()) as { data: { id: string } };
    createdBarangIds.push(j.data.id);
    return j.data.id;
  };

  brgHetId = await mkBarang({
    kode_sku: `MOB-HET-${tag}`,
    barcode: `8999901${tag}`,
    nama: `Beras Mobile HET ${tag}`,
    kategori: "Beras & Pangan",
    satuan: "sak",
    harga_beli: 57500,
    harga_jual: 62500,
    teregulasi: true,
    stok_awal: 15,
    stok_minimum: 5,
    is_quick_sku: true,
  });

  brgGulaId = await mkBarang({
    kode_sku: `MOB-GLA-${tag}`,
    barcode: `8999902${tag}`,
    nama: `Gula Mobile Non-HET ${tag}`,
    kategori: "Minyak & Gula",
    satuan: "bks",
    harga_beli: 14500,
    harga_jual: 17500,
    teregulasi: false,
    stok_awal: 20,
    stok_minimum: 5,
  });

  brgTelurId = await mkBarang({
    kode_sku: `MOB-TLR-${tag}`,
    nama: `Telur Mobile Margin ${tag}`,
    kategori: "Telur & Segar",
    satuan: "kg",
    harga_beli: 24000,
    harga_jual: 27000,
    teregulasi: false,
    stok_awal: 8,
    stok_minimum: 3,
  });

  const promoResp = await apiFetch("http://localhost/api/v1/internal/promo", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${pgrToken}` },
    body: JSON.stringify({
      barang_id: brgGulaId,
      nama_label: "GROSIR x3",
      jenis: "GROSIR_BERTINGKAT",
      min_qty: 3,
      nilai: 16000,
      berlaku_mulai: "2026-01-01T00:00:00.000Z",
      berlaku_selesai: "2027-12-31T23:59:59.000Z",
    }),
  });
  expect(promoResp.status).toBe(201);
  const promoJson = (await promoResp.json()) as { data: { id: string } };
  createdPromoIds.push(promoJson.data.id);

  // Inisialisasi SQLite in-memory lokal (identik dengan 13 tabel expo-sqlite!)
  rawSqlite = new Database(":memory:");
  runLocalSqliteMigrations({ execSync: (sql) => rawSqlite.exec(sql) });
  localDb = drizzle(rawSqlite, { schema: localSchema }) as unknown as PosDrizzleDb;
  storage = new PosAuthStorage(createMemorySecureStore());
  await storage.setApiBaseUrl("http://localhost");
});

afterAll(async () => {
  worker?.stop();
  rawSqlite?.close();
  for (const id of createdPromoIds) {
    await apiFetch(`http://localhost/api/v1/internal/promo/${id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${pgrToken}` },
    }).catch(() => {});
  }
  for (const id of createdBarangIds) {
    await apiFetch(`http://localhost/api/v1/internal/barang/${id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${pgrToken}` },
    }).catch(() => {});
  }
  for (const id of createdPerangkatIds) {
    await apiFetch(`http://localhost/api/v1/internal/perangkat-pos/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${pgrToken}` },
      body: JSON.stringify({ status: "NONAKTIF" }),
    }).catch(() => {});
  }
});

describe("POS Mobile Offline-First E2E (SQLite + Outbox + SyncWorker + 401 Relogin)", () => {
  it("menjalankan siklus penuh: login -> offline (Tunai, QRIS, Barang Masuk + foto nota) -> 401 tanpa hapus data -> login ulang -> sinkron otomatis ke API", async () => {
    let reloginTriggered = 0;

    worker = new SyncWorker({
      db: localDb,
      storage,
      fetchImpl: apiFetch,
      photoLoader: async (row) => ({
        blob: new Blob([VALID_PNG_BYTES], { type: row.mimeType }),
        filename: row.originalFilename,
      }),
      qrisCacher: async () => null,
      onReloginRequired: () => {
        reloginTriggered += 1;
      },
    });

    // 1. Login online + initial pull master-delta
    const loginRes = await loginOnline({
      baseUrl: "http://localhost",
      username: "kasir_siti",
      password: DEMO_PW,
      kodePerangkat: testKodePerangkat,
      storage,
      fetchImpl: apiFetch,
    });
    expect(loginRes.session.peran).toBe("KASIR");
    expect(loginRes.session.kodePerangkat).toBe(testKodePerangkat);

    const initReport = await worker.syncNow();
    expect(initReport.masterPulled).toBe(true);
    const profile = getKopdesProfile(localDb);
    expect(profile?.kode).toBe("KMPSKM");
    expect(profile?.slug).toBe("sukamaju");

    // 2. Uji Offline Grace Period 72 jam
    const nowMs = Date.now();
    const okOffline = await storage.verifyOfflineLogin(
      "kasir_siti",
      DEMO_PW,
      nowMs + 24 * 3600_000,
    );
    expect(okOffline.ok).toBe(true);
    const badPwOffline = await storage.verifyOfflineLogin("kasir_siti", "Salah123!", nowMs + 1000);
    expect(badPwOffline.ok).toBe(false);
    if (!badPwOffline.ok) expect(badPwOffline.reason).toBe("INVALID_CREDENTIALS");

    const expiredOffline = await storage.verifyOfflineLogin(
      "kasir_siti",
      DEMO_PW,
      nowMs + POS_CONFIG.offlineGraceMs + 60_000,
    );
    expect(expiredOffline.ok).toBe(false);
    if (!expiredOffline.ok) expect(expiredOffline.reason).toBe("GRACE_EXPIRED");

    // 3. MATIKAN JARINGAN (mode offline penuh!)
    worker.setOnline(false);

    const activeShift = openShiftOffline(localDb, {
      session: loginRes.session,
      modalAwal: 150_000,
    });
    expect(activeShift.kasEkspektasi).toBe(150_000);

    // Evaluasi keranjang: upsell hint saat gula qty 2 + HET mengabaikan override!
    const allBarang = listBarang(localDb);
    const allPromos = listActivePromos(localDb);
    const previewUpsell = evaluateCart({
      rawItems: [
        {
          barangId: brgGulaId,
          jumlah: 2,
          isOverride: false,
          overrideHarga: null,
          alasanOverride: null,
        },
        {
          barangId: brgHetId,
          jumlah: 1,
          isOverride: true,
          overrideHarga: 50_000,
          alasanOverride: "Coba ubah HET",
        },
      ],
      barangList: allBarang,
      promoList: allPromos,
    });
    const gulaLine = previewUpsell.items.find((i) => i.barang.id === brgGulaId);
    const hetLine = previewUpsell.items.find((i) => i.barang.id === brgHetId);
    expect(gulaLine?.upsellHint).toContain("Tambah 1 bks");
    expect(hetLine?.isOverride).toBe(false);
    expect(hetLine?.hargaFinalSatuan).toBe(62_500);

    // 4. Transaksi TUNAI offline (3 bks Gula -> GROSIR x3 Rp16.000 = Rp48.000, hemat Rp4.500)
    const cartTunai = evaluateCart({
      rawItems: [
        {
          barangId: brgGulaId,
          jumlah: 3,
          isOverride: false,
          overrideHarga: null,
          alasanOverride: null,
        },
      ],
      barangList: listBarang(localDb),
      promoList: allPromos,
    });
    expect(cartTunai.total).toBe(48_000);
    expect(cartTunai.totalDiskon).toBe(4_500);

    const tunaiClientId = generateUuidV7();
    const saleTunai = savePenjualanOffline(localDb, {
      session: loginRes.session,
      sesiKasirId: activeShift.id,
      cart: cartTunai,
      metodeBayar: "TUNAI",
      uangDiterima: 50_000,
      createdOffline: true,
      clientTransactionId: tunaiClientId,
    });
    // Target kinerja NFR-PRF-03: simpan lokal <= 1 detik (1000 ms)!
    expect(saleTunai.durationMs).toBeLessThanOrEqual(1000);
    expect(saleTunai.penjualan.kembalian).toBe(2_000);
    expect(saleTunai.penjualan.nomorTransaksi).toContain("KMPSKM-");
    expect(saleTunai.penjualan.nomorTransaksi).toContain(`-${testKodePerangkat}-0001`);
    expect(saleTunai.penjualan.statusSinkron).toBe("MENUNGGU_SINKRON");

    // Debounce / double-tap dengan clientTransactionId sama -> TIDAK membuat transaksi ke-2!
    const dupTap = savePenjualanOffline(localDb, {
      session: loginRes.session,
      sesiKasirId: activeShift.id,
      cart: cartTunai,
      metodeBayar: "TUNAI",
      uangDiterima: 50_000,
      createdOffline: true,
      clientTransactionId: tunaiClientId,
    });
    expect(dupTap.wasDuplicate).toBe(true);
    expect(dupTap.penjualan.nomorTransaksi).toBe(saleTunai.penjualan.nomorTransaksi);

    // 5. Transaksi QRIS Statis offline (1 sak Beras HET Rp62.500)
    const cartQris = evaluateCart({
      rawItems: [
        {
          barangId: brgHetId,
          jumlah: 1,
          isOverride: false,
          overrideHarga: null,
          alasanOverride: null,
        },
      ],
      barangList: listBarang(localDb),
      promoList: allPromos,
    });
    const saleQris = savePenjualanOffline(localDb, {
      session: loginRes.session,
      sesiKasirId: activeShift.id,
      cart: cartQris,
      metodeBayar: "QRIS_STATIS",
      uangDiterima: 62_500,
      referensiPembayaran: "RRN-4829",
      createdOffline: true,
    });
    expect(saleQris.durationMs).toBeLessThanOrEqual(1000);
    expect(saleQris.penjualan.kembalian).toBe(0);
    expect(saleQris.penjualan.nomorTransaksi).toContain(`-${testKodePerangkat}-0002`);

    // 6. Barang Masuk (PEMBELIAN) + Foto Nota offline (LACI_KASIR + MARGIN_TIPIS!)
    const pemasok = listPemasok(localDb)[0];
    expect(pemasok).toBeTruthy();
    const pmb = savePembelianOffline(localDb, {
      session: loginRes.session,
      sesiKasirId: activeShift.id,
      pemasokId: pemasok?.id as string,
      nomorNotaPemasok: `NOTA-OFF-${tag}`,
      sumberBayar: "LACI_KASIR",
      items: [{ barangId: brgTelurId, jumlah: 2, hargaBeliSatuan: 26_500 }],
      photo: {
        localFileUri: "file:///mock/nota-telur.png",
        originalFilename: `nota-off-${tag}.png`,
        mimeType: "image/png",
        sizeBytes: VALID_PNG_BYTES.byteLength,
      },
      createdOffline: true,
    });
    expect(pmb.durationMs).toBeLessThanOrEqual(1000);
    expect(pmb.marginAlertCount).toBe(1);
    expect(pmb.pembelian.nomorPembelian).toContain("PO-KMPSKM-");

    // Pastikan harga_jual lokal TIDAK berubah otomatis (BR-20)
    const telurAfter = listBarang(localDb).find((b) => b.id === brgTelurId);
    expect(telurAfter?.hargaBeli).toBe(26_500);
    expect(telurAfter?.hargaJual).toBe(27_000);
    expect(telurAfter?.stokSaldoLokal).toBe(10); // 8 + 2

    // Cek shift lokal: 150.000 + 48.000 (tunai) - 53.000 (pembelian laci) = 145.000
    const shiftLocal = getActiveShift(localDb);
    expect(shiftLocal?.kasEkspektasi).toBe(145_000);
    expect(shiftLocal?.totalQrisPenjualan).toBe(62_500);

    // Cek preservasi delta stok lokal jika master-delta masuk sebelum outbox tersinkron
    const simulatedStaleDelta: MasterDeltaResponseDto = {
      server_time: profile?.lastSyncAt ?? new Date().toISOString(),
      since: null,
      is_full_sync: false,
      kopdes: {
        id: profile?.id as string,
        kode: "KMPSKM",
        slug: "sukamaju",
        nama: profile?.nama ?? "Sukamaju",
        alamat: profile?.alamat ?? "",
        desa_kelurahan: "",
        kecamatan: "",
        kab_kota_kode: "3204",
        kab_kota_nama: "Kab. Bandung",
        provinsi_kode: "32",
        provinsi_nama: "Jawa Barat",
        telepon: null,
        zona_waktu: "Asia/Jakarta",
        qris_nmid: profile?.qrisNmid ?? null,
        qris_has_image: false,
        qris_signed_url: null,
        qris_signed_url_expires_at: null,
        status: "AKTIF",
        updated_at: new Date().toISOString(),
      },
      barang: [
        {
          id: brgGulaId,
          kopdes_id: profile?.id as string,
          kode_sku: `MOB-GLA-${tag}`,
          barcode: `8999902${tag}`,
          nama: `Gula Mobile Non-HET ${tag}`,
          kategori: "Minyak & Gula",
          satuan: "bks",
          faktor_konversi_satuan: 1,
          harga_beli: 14500,
          harga_jual: 17500,
          teregulasi: false,
          kena_ppn: false,
          tarif_ppn_persen: 0,
          stok_minimum: 5,
          stok_saldo: 20, // server belum tahu 3 bks terjual offline
          foto_url: null,
          is_quick_sku: false,
          aktif: true,
          updated_at: new Date().toISOString(),
          stok_updated_at: new Date().toISOString(),
        },
      ],
      promo_barang: [],
      pemasok: [],
    };
    mergeMasterDelta(localDb, simulatedStaleDelta);
    expect(listBarang(localDb).find((b) => b.id === brgGulaId)?.stokSaldoLokal).toBe(17);

    // 7. Pastikan saat offline syncNow di-skip
    const skipped = await worker.syncNow();
    expect(skipped.skipped).toBe(true);
    expect(skipped.reason).toBe("OFFLINE");
    expect(getQueueCounts(localDb).pendingOutboxCount).toBe(4);
    expect(getQueueCounts(localDb).pendingPhotoCount).toBe(1);

    // 8. Simulasi TOKEN KEDALUWARSA (401) saat kembali online -> HARUS menjaga seluruh antrean lokal!
    await storage.saveTokens("expired.invalid.jwt", "invalid_refresh_token_value");
    worker.setOnline(true);
    const unauthReport = await worker.syncNow();
    expect(unauthReport.requiresRelogin).toBe(true);
    expect(reloginTriggered).toBeGreaterThanOrEqual(1);
    expect(getQueueCounts(localDb).pendingOutboxCount).toBe(4);
    expect(getQueueCounts(localDb).pendingPhotoCount).toBe(1);

    // 9. Login ulang online -> jalankan syncNow -> semua transaksi & foto nota TERSINKRON!
    await loginOnline({
      baseUrl: "http://localhost",
      username: "kasir_siti",
      password: DEMO_PW,
      kodePerangkat: testKodePerangkat,
      storage,
      fetchImpl: apiFetch,
    });
    worker.clearReloginFlag();

    const syncRep = await worker.syncNow();
    expect(syncRep.requiresRelogin).toBe(false);
    expect(syncRep.outboxCreated).toBe(4);
    expect(syncRep.outboxRejected).toBe(0);
    expect(syncRep.photosUploaded).toBe(1);
    expect(syncRep.photosFailed).toBe(0);
    expect(syncRep.masterPulled).toBe(true);

    expect(getQueueCounts(localDb)).toEqual({
      pendingOutboxCount: 0,
      failedOutboxCount: 0,
      pendingPhotoCount: 0,
      failedPhotoCount: 0,
    });

    // Verifikasi lokal & server via REST API
    expect(getPenjualanDetail(localDb, saleTunai.penjualan.id)?.statusSinkron).toBe("TERSINKRON");
    expect(getPembelianDetail(localDb, pmb.pembelian.id)?.statusBukti).toBe("LENGKAP");
    expect(listPhotoQueue(localDb)[0]?.status).toBe("TERSINKRON");

    const srvPmbResp = await apiFetch(
      `http://localhost/api/v1/internal/pos/pembelian/${pmb.pembelian.id}`,
      { headers: { Authorization: `Bearer ${pgrToken}` } },
    );
    expect(srvPmbResp.status).toBe(200);
    const srvPmb = (await srvPmbResp.json()) as {
      data: {
        status_bukti: string;
        is_margin_tipis: boolean;
        bukti: Array<{ id: string; status_verifikasi: string }>;
        pengeluaran: { kategori: string; nominal: number; status_bukti: string } | null;
      };
    };
    expect(srvPmb.data.status_bukti).toBe("LENGKAP");
    expect(srvPmb.data.is_margin_tipis).toBe(true);
    expect(srvPmb.data.bukti).toHaveLength(1);
    expect(srvPmb.data.pengeluaran?.kategori).toBe("PEMBELIAN_BARANG");
    expect(srvPmb.data.pengeluaran?.nominal).toBe(53_000);
    expect(srvPmb.data.pengeluaran?.status_bukti).toBe("LENGKAP");

    // 10. Void, Opname & Tutup Shift offline lalu sync
    worker.setOnline(false);
    voidPenjualanOffline(localDb, {
      transaksiId: saleQris.penjualan.id,
      alasan: "Pembeli batal transaksi QRIS",
      userId: loginRes.session.userId,
    });
    saveOpnameOffline(localDb, {
      session: loginRes.session,
      barangId: brgTelurId,
      stokFisik: 9,
      alasan: "Satu kg telur pecah saat bongkar",
    });
    const closedShift = closeShiftOffline(localDb, {
      sesiId: activeShift.id,
      kasAktual: 145_000,
      catatan: "Saldo laci pas",
    });
    expect(closedShift.selisihKas).toBe(0);
    expect(listOutbox(localDb).filter((o) => o.status === "MENUNGGU_SINKRON")).toHaveLength(3);

    worker.setOnline(true);
    const finalSync = await worker.syncNow();
    expect(finalSync.outboxCreated).toBe(3);
    expect(finalSync.outboxRejected).toBe(0);

    const srvShiftResp = await apiFetch(
      "http://localhost/api/v1/internal/pos/sesi-kasir?status=DITUTUP&limit=20",
      { headers: { Authorization: `Bearer ${pgrToken}` } },
    );
    expect(srvShiftResp.status).toBe(200);
    const srvShifts = (await srvShiftResp.json()) as {
      data: Array<{
        id: string;
        status: string;
        kas_ekspektasi: number;
        selisih_kas: number;
        total_qris_penjualan: number;
      }>;
    };
    const matchedShift = srvShifts.data.find((s) => s.id === activeShift.id);
    expect(matchedShift?.status).toBe("DITUTUP");
    expect(matchedShift?.kas_ekspektasi).toBe(145_000);
    expect(matchedShift?.selisih_kas).toBe(0);
    expect(matchedShift?.total_qris_penjualan).toBe(0);
  });

  it("mengevaluasi batas ruang penyimpanan tablet (<200MB warning, <100MB blokir)", () => {
    expect(evaluateDiskStatus(350 * 1024 * 1024).level).toBe("OK");
    expect(evaluateDiskStatus(150 * 1024 * 1024).level).toBe("WARNING");
    expect(evaluateDiskStatus(80 * 1024 * 1024).level).toBe("BLOCKED");
    expect(evaluateDiskStatus(null).level).toBe("OK");
  });

  it("menghasilkan perintah ESC/POS thermal 58mm + QR publik /kopdes/[slug] & HTML fallback PDF", async () => {
    const saleOutbox = listOutbox(localDb).find((o) => o.entityType === "PENJUALAN");
    const sampleSale = getPenjualanDetail(localDb, saleOutbox?.entityId ?? "");
    expect(sampleSale).toBeTruthy();
    const kopdesMeta = {
      nama: "Kopdeskel Merah Putih Sukamaju",
      kode: "KMPSKM",
      alamat: "Jl. Raya Desa Sukamaju No. 12",
      desaKelurahan: "Sukamaju",
      kecamatan: "Majalaya",
      kabKotaNama: "Kab. Bandung",
      telepon: "022-5950112",
      slug: "sukamaju",
      zonaWaktu: "Asia/Jakarta" as const,
      publicWebBaseUrl: "https://kopdesmerahputih.id",
    };

    const esc = encodeSaleReceiptEscPos(sampleSale as NonNullable<typeof sampleSale>, kopdesMeta);
    expect(esc.qrUrl).toBe("https://kopdesmerahputih.id/kopdes/sukamaju");
    expect(esc.bytes[0]).toBe(0x1b);
    expect(esc.bytes[1]).toBe(0x40);
    expect(esc.plainText).toContain("https://kopdesmerahputih.id/kopdes/sukamaju");
    expect(esc.plainText).toContain("KOPDESKEL MERAH PUTIH");
    expect(esc.bytes[esc.bytes.length - 4]).toBe(0x1d);
    expect(esc.bytes[esc.bytes.length - 3]).toBe(0x56);

    const html = buildSaleReceiptHtml(
      sampleSale as NonNullable<typeof sampleSale>,
      kopdesMeta,
      null,
    );
    expect(html).toContain("https://kopdesmerahputih.id/kopdes/sukamaju");
    expect(html).toContain("58mm");

    const pm = new ThermalPrinterManager();
    const disconnectedRes = await pm.printSaleReceipt(
      sampleSale as NonNullable<typeof sampleSale>,
      kopdesMeta,
    );
    expect(disconnectedRes.ok).toBe(false);
    expect(disconnectedRes.mode).toBe("FALLBACK_REQUIRED");

    const devs = await pm.scanDevices();
    expect(devs.length).toBeGreaterThanOrEqual(1);
    await pm.connect(devs[0] as (typeof devs)[number]);
    const simRes = await pm.printSaleReceipt(
      sampleSale as NonNullable<typeof sampleSale>,
      kopdesMeta,
    );
    expect(simRes.ok).toBe(true);
    expect(simRes.mode).toBe("SIMULATOR");
    expect(simRes.byteLength).toBeGreaterThan(100);

    const shiftRecap = encodeShiftRecapEscPos(
      {
        id: "shift-1",
        kopdesId: "k1",
        kasirId: "u1",
        kasirNama: "Siti Rahma",
        perangkatId: "p1",
        kodePerangkat: "TAB01",
        waktuBuka: "2026-12-07T01:00:00.000Z",
        waktuTutup: "2026-12-07T09:00:00.000Z",
        modalAwal: 150_000,
        totalTunaiPenjualan: 48_000,
        totalQrisPenjualan: 62_500,
        totalPembelianLaci: 53_000,
        kasEkspektasi: 145_000,
        kasAktual: 145_000,
        selisihKas: 0,
        catatan: "Pas",
        status: "DITUTUP",
        statusSinkron: "TERSINKRON",
        syncError: null,
      },
      kopdesMeta,
      { jumlahTransaksi: 2, jumlahVoid: 0 },
    );
    expect(shiftRecap.plainText).toContain("REKAP TUTUP KASIR");
    expect(shiftRecap.plainText).toContain("Rp145.000");
  });

  it("updateProfileSnapshot menyinkronkan nama & noHp ke sesi aktif dan offlineVerifier serta generateUuidV7 aman untuk timestamp pecahan", async () => {
    const memStorage = new PosAuthStorage(createMemorySecureStore());
    const baseSession = {
      userId: generateUuidV7(Date.now() + 0.75),
      nama: "Siti Rahma",
      username: "kasir_siti",
      noHp: null,
      peran: "KASIR" as const,
      kopdesId: "k1",
      kopdesKode: "KMPSKM",
      kopdesSlug: "sukamaju",
      kopdesNama: "Kopdeskel Merah Putih Sukamaju",
      zonaWaktu: "Asia/Jakarta" as const,
      perangkatId: "p1",
      kodePerangkat: "TAB01",
      perangkatNama: "Tablet 1",
      wajibGantiSandi: false,
      offlineGraceUntil: Date.now() + 72 * 3_600_000,
      lastAuthenticatedAt: Date.now(),
      isOfflineLogin: false,
    };
    expect(baseSession.userId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    await memStorage.saveActiveSession(baseSession);
    await memStorage.saveOfflineVerifier("kasir_siti", "SandiAman123", baseSession);

    const updated = await memStorage.updateProfileSnapshot({
      nama: "Siti Rahmawati",
      noHp: "081299990000",
    });
    expect(updated?.nama).toBe("Siti Rahmawati");
    expect(updated?.noHp).toBe("081299990000");

    const offlineCheck = await memStorage.verifyOfflineLogin("kasir_siti", "SandiAman123");
    expect(offlineCheck.ok).toBe(true);
    if (offlineCheck.ok) {
      expect(offlineCheck.session.nama).toBe("Siti Rahmawati");
      expect(offlineCheck.session.noHp).toBe("081299990000");
    }
  });

  it("resolvePublicWebBaseUrl memprioritaskan EXPO_PUBLIC_PUBLIC_WEB_BASE_URL dari env lalu fallback ke hasil sinkronisasi API", () => {
    const prev = process.env.EXPO_PUBLIC_PUBLIC_WEB_BASE_URL;
    try {
      process.env.EXPO_PUBLIC_PUBLIC_WEB_BASE_URL = "https://staging.kopdes.example.id///";
      expect(resolvePublicWebBaseUrl("https://lama.example.id")).toBe(
        "https://staging.kopdes.example.id",
      );

      Reflect.deleteProperty(process.env, "EXPO_PUBLIC_PUBLIC_WEB_BASE_URL");
      expect(resolvePublicWebBaseUrl("https://api-sync.kopdes.id/")).toBe(
        "https://api-sync.kopdes.id",
      );
      expect(resolvePublicWebBaseUrl("")).toBe(POS_CONFIG.defaultPublicWebBaseUrl);
    } finally {
      if (prev === undefined) {
        Reflect.deleteProperty(process.env, "EXPO_PUBLIC_PUBLIC_WEB_BASE_URL");
      } else {
        process.env.EXPO_PUBLIC_PUBLIC_WEB_BASE_URL = prev;
      }
    }
  });
});
