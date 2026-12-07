import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { existsSync } from "node:fs";
import { getInternalRwDb, schema } from "@kopdes/db/internal";
import { and, desc, eq } from "drizzle-orm";
import postgres from "postgres";
import { createApp } from "../index.ts";
import { __setAuditFailureInjectorForTest } from "../modules/audit/service.ts";
import {
  createSignedDownloadToken,
  deleteUploadedFileSafe,
  detectFileMimeFromMagicBytes,
  resolveSafeUploadPath,
  verifySignedDownloadToken,
} from "../storage/uploads.ts";

const DEMO_PW = process.env.SEED_DEMO_PASSWORD ?? "KopdesDemo2026!";
const ADMIN_URL =
  process.env.DATABASE_MIGRATION_URL ??
  "postgresql://kopdes_admin:kopdes_admin_dev_only@127.0.0.1:5432/kopdes";

const KOPDES_SUKAMAJU_ID = "01930000-1000-7000-8000-000000000001"; // 3204 Kab Bandung
const KOPDES_CIBIRU_ID = "01930000-1000-7000-8000-000000000002"; // 3204 Kab Bandung
const KOPDES_ANTAPANI_ID = "01930000-1000-7000-8000-000000000003"; // 3273 Kota Bandung
const KOMODITAS_BERAS_ID = "01930000-2000-7000-8000-000000000001";
const BARANG_BERAS_HET_ID = "01930000-6000-7000-8000-000000000001"; // BRS-001 teregulasi = true

// Minimal valid 1x1 PNG bytes (magic bytes: 89 50 4E 47 0D 0A 1A 0A)
const VALID_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x60, 0x60, 0x60, 0x60,
  0x00, 0x00, 0x00, 0x05, 0x00, 0x01, 0xa5, 0xf6, 0x45, 0x40, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45,
  0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);

// Minimal JPEG header bytes (FF D8 FF E0)
const VALID_JPEG_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46,
]);

// Minimal WebP header (RIFF....WEBP)
const VALID_WEBP_BYTES = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
]);

// Minimal PDF header (%PDF-1.4)
const VALID_PDF_BYTES = new TextEncoder().encode("%PDF-1.4\n%fake-pdf\n%%EOF\n");

// Windows PE executable (.exe) disguised with .jpg extension (magic bytes: MZ)
const FAKE_EXE_AS_JPG_BYTES = new Uint8Array([
  0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00, 0x04, 0x00, 0x00, 0x00, 0xff, 0xff, 0x00, 0x00,
]);

const app = createApp();
const adminSql = postgres(ADMIN_URL, { max: 2, prepare: false, onnotice: () => {} });
const tag = Date.now().toString(36).slice(-5).toUpperCase();

// biome-ignore lint/suspicious/noExplicitAny: Flexible JSON envelope shape in integration test assertions
type TestJson = Record<string, any>;

const createdBarangIds: string[] = [];
const createdPromoIds: string[] = [];
const createdPemasokIds: string[] = [];
const createdKomoditasIds: string[] = [];
const createdHargaRefIds: string[] = [];
const createdUserIds: string[] = [];
const uploadedStoragePaths: string[] = [];

let originalSukamajuQris: { path: string | null; nmid: string | null; alamat: string } | null =
  null;

let adminToken = "";
let pmtNasionalToken = "";
let pmtKabBandungToken = "";
let pengurusSukamajuToken = "";
let pengurusSukamajuId = "";
let pengurusCibiruToken = "";
let kasirSukamajuToken = "";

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
    "x-forwarded-for": options.ip ?? "10.0.2.10",
    "user-agent": "phase2-integration-test",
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

  const ct = response.headers.get("content-type") ?? "";
  const json = (
    ct.includes("application/json") ? await response.json().catch(() => null) : null
  ) as TestJson;
  return { response, json, status: response.status };
}

async function loginAs(username: string, password: string = DEMO_PW) {
  const res = await req("/api/v1/internal/auth/login", {
    method: "POST",
    body: { username, password, client_type: "POS_MOBILE" },
  });
  expect(res.status, `Login gagal untuk ${username}: ${JSON.stringify(res.json)}`).toBe(200);
  return {
    token: res.json.data.access_token as string,
    userId: res.json.data.user.id as string,
  };
}

beforeAll(async () => {
  // Simpan state awal QRIS Sukamaju agar bisa dipulihkan di afterAll
  const [skm] = await adminSql<
    { qris_image_path: string | null; qris_nmid: string | null; alamat: string }[]
  >`SELECT qris_image_path, qris_nmid, alamat FROM kopdes WHERE id = ${KOPDES_SUKAMAJU_ID}`;
  if (skm) {
    originalSukamajuQris = {
      path: skm.qris_image_path,
      nmid: skm.qris_nmid,
      alamat: skm.alamat,
    };
  }

  const admin = await loginAs("admin");
  adminToken = admin.token;

  const pmtNas = await loginAs("pemerintah_pusat");
  pmtNasionalToken = pmtNas.token;

  const pmtKab = await loginAs("dinas_bandung");
  pmtKabBandungToken = pmtKab.token;

  const pgrSkm = await loginAs("pengurus_sukamaju");
  pengurusSukamajuToken = pgrSkm.token;
  pengurusSukamajuId = pgrSkm.userId;

  const ksr = await loginAs("kasir_siti");
  kasirSukamajuToken = ksr.token;

  // Buat 1 akun PENGURUS sementara di Kopdes Cibiru Wetan untuk uji lintas Kopdes (SKU sama -> 201)
  const cbrUsername = `pgr_cbr_${tag.toLowerCase()}`;
  const createdCbr = await req("/api/v1/internal/users", {
    method: "POST",
    token: adminToken,
    body: {
      nama: "Pengurus Uji Cibiru",
      username: cbrUsername,
      peran: "PENGURUS",
      kopdes_id: KOPDES_CIBIRU_ID,
      password: DEMO_PW,
    },
  });
  expect(createdCbr.status).toBe(201);
  createdUserIds.push(createdCbr.json.data.user.id);
  const pgrCbr = await loginAs(cbrUsername);
  pengurusCibiruToken = pgrCbr.token;
});

afterAll(async () => {
  __setAuditFailureInjectorForTest(null);

  // Hapus file test yang tertulis di /uploads
  for (const p of uploadedStoragePaths) {
    await deleteUploadedFileSafe(p);
  }

  // Pulihkan profil Kopdes Sukamaju
  if (originalSukamajuQris) {
    await adminSql`
      UPDATE kopdes
      SET qris_image_path = ${originalSukamajuQris.path},
          qris_nmid = ${originalSukamajuQris.nmid},
          alamat = ${originalSukamajuQris.alamat}
      WHERE id = ${KOPDES_SUKAMAJU_ID}
    `;
  }

  // Bersihkan data uji (mutasi_stok & anomali punya trigger append-only/no-delete sehingga hanya hapus jika diizinkan, selain itu nonaktifkan)
  for (const id of createdPromoIds) {
    await adminSql`DELETE FROM promo_barang WHERE id = ${id}`.catch(() => {});
  }
  for (const id of createdBarangIds) {
    await adminSql`DELETE FROM perbandingan_harga WHERE barang_id = ${id}`.catch(() => {});
    await adminSql`DELETE FROM riwayat_harga_barang WHERE barang_id = ${id}`.catch(() => {});
    await adminSql`DELETE FROM stok_opname WHERE barang_id = ${id}`.catch(() => {});
    await adminSql`DELETE FROM stok WHERE barang_id = ${id}`.catch(() => {});
    await adminSql`DELETE FROM barang WHERE id = ${id}`.catch(async () => {
      await adminSql`UPDATE barang SET aktif = false WHERE id = ${id}`;
    });
  }
  for (const id of createdPemasokIds) {
    await adminSql`DELETE FROM pemasok WHERE id = ${id}`.catch(async () => {
      await adminSql`UPDATE pemasok SET aktif = false WHERE id = ${id}`;
    });
  }
  for (const id of createdHargaRefIds) {
    await adminSql`DELETE FROM harga_referensi WHERE id = ${id}`.catch(() => {});
  }
  for (const id of createdKomoditasIds) {
    await adminSql`DELETE FROM komoditas_referensi WHERE id = ${id}`.catch(async () => {
      await adminSql`UPDATE komoditas_referensi SET aktif = false WHERE id = ${id}`;
    });
  }
  for (const id of createdUserIds) {
    await adminSql`DELETE FROM refresh_tokens WHERE pengguna_id = ${id}`.catch(() => {});
    await adminSql`DELETE FROM pengguna WHERE id = ${id}`.catch(async () => {
      await adminSql`UPDATE pengguna SET status = 'NONAKTIF' WHERE id = ${id}`;
    });
  }

  await adminSql.end({ timeout: 3 });
});

describe("Phase 2 — P2-01: Safe Upload Storage & HMAC Signed URLs", () => {
  it("mendeteksi magic bytes JPEG, PNG, WebP, PDF dan menolak file .exe/SVG/kosong", () => {
    expect(detectFileMimeFromMagicBytes(VALID_JPEG_BYTES)).toEqual({
      mime: "image/jpeg",
      ext: "jpg",
    });
    expect(detectFileMimeFromMagicBytes(VALID_PNG_BYTES)).toEqual({
      mime: "image/png",
      ext: "png",
    });
    expect(detectFileMimeFromMagicBytes(VALID_WEBP_BYTES)).toEqual({
      mime: "image/webp",
      ext: "webp",
    });
    expect(detectFileMimeFromMagicBytes(VALID_PDF_BYTES)).toEqual({
      mime: "application/pdf",
      ext: "pdf",
    });
    expect(detectFileMimeFromMagicBytes(FAKE_EXE_AS_JPG_BYTES)).toBeNull();
    expect(detectFileMimeFromMagicBytes(new TextEncoder().encode("<svg></svg>"))).toBeNull();
    expect(detectFileMimeFromMagicBytes(new Uint8Array([]))).toBeNull();
  });

  it("menolak path traversal pada resolveSafeUploadPath", () => {
    expect(() => resolveSafeUploadPath("../.env")).toThrow();
    expect(() => resolveSafeUploadPath("public-assets/../../secret.txt")).toThrow();
    expect(() => resolveSafeUploadPath("/etc/passwd")).toThrow();
    expect(() => resolveSafeUploadPath("qris\\evil.png")).toThrow();
    expect(() => resolveSafeUploadPath("qris/test.png\0.jpg")).toThrow();
    expect(() =>
      resolveSafeUploadPath("qris/2026/12/a/b.png", { requirePrefix: "public-assets/" }),
    ).toThrow();
  });

  it("memverifikasi signature HMAC, expiry 5 menit, dan single-user binding", () => {
    const now = Date.now();
    const signed = createSignedDownloadToken({
      storagePath: "qris/2026/12/test/abc.png",
      userId: "user-a",
      mimeType: "image/png",
      ttlSeconds: 300,
      nowMs: now,
    });

    const verified = verifySignedDownloadToken(signed.token, {
      expectedUserId: "user-a",
      nowMs: now + 60_000,
    });
    expect(verified.p).toBe("qris/2026/12/test/abc.png");

    // Wrong user binding -> 403
    expect(() =>
      verifySignedDownloadToken(signed.token, { expectedUserId: "user-b", nowMs: now }),
    ).toThrow();

    // Tampered token -> 403
    const tampered = `${signed.token.slice(0, -3)}XXX`;
    expect(() => verifySignedDownloadToken(tampered, { nowMs: now })).toThrow();

    // Expired token -> 401 TOKEN_EXPIRED
    try {
      verifySignedDownloadToken(signed.token, { nowMs: now + 305_000 });
      expect.unreachable("Seharusnya melempar TOKEN_EXPIRED");
    } catch (err: unknown) {
      expect((err as { status?: number; code?: string }).status).toBe(401);
      expect((err as { code?: string }).code).toBe("TOKEN_EXPIRED");
    }
  });
});

describe("Phase 2 — P2-02: Upload QRIS Statis & Profil Terbatas Kopdes", () => {
  it("menolak file .exe yang diganti ekstensi .jpg dengan 415 UNSUPPORTED_FILE_TYPE", async () => {
    const fd = new FormData();
    fd.append("file", new File([FAKE_EXE_AS_JPG_BYTES], "malware.jpg", { type: "image/jpeg" }));
    const res = await req(`/api/v1/internal/kopdes/${KOPDES_SUKAMAJU_ID}/qris`, {
      method: "POST",
      token: pengurusSukamajuToken,
      formData: fd,
    });
    expect(res.status).toBe(415);
    expect(res.json.error.code).toBe("UNSUPPORTED_FILE_TYPE");
  });

  it("menolak file > 5 MB dengan 413 FILE_TOO_LARGE", async () => {
    const oversized = new Uint8Array(5 * 1024 * 1024 + 256);
    oversized.set(VALID_PNG_BYTES, 0);
    const fd = new FormData();
    fd.append("file", new File([oversized], "terlalu-besar.png", { type: "image/png" }));

    const res = await req(`/api/v1/internal/kopdes/${KOPDES_SUKAMAJU_ID}/qris`, {
      method: "POST",
      token: pengurusSukamajuToken,
      formData: fd,
    });
    expect(res.status).toBe(413);
    expect(res.json.error.code).toBe("FILE_TOO_LARGE");
  });

  it("menolak PDF pada endpoint gambar QRIS (415) dan menolak lintas Kopdes (403 + audit)", async () => {
    const fdPdf = new FormData();
    fdPdf.append("file", new File([VALID_PDF_BYTES], "qris.pdf", { type: "application/pdf" }));
    const resPdf = await req(`/api/v1/internal/kopdes/${KOPDES_SUKAMAJU_ID}/qris`, {
      method: "POST",
      token: pengurusSukamajuToken,
      formData: fdPdf,
    });
    expect(resPdf.status).toBe(415);

    const fdCross = new FormData();
    fdCross.append("file", new File([VALID_PNG_BYTES], "qris.png", { type: "image/png" }));
    const resCross = await req(`/api/v1/internal/kopdes/${KOPDES_CIBIRU_ID}/qris`, {
      method: "POST",
      token: pengurusSukamajuToken,
      formData: fdCross,
    });
    expect(resCross.status).toBe(403);
    expect(resCross.json.error.code).toBe("FORBIDDEN_SCOPE");
  });

  it("berhasil upload QRIS PNG valid, stream via signed URL, tolak tampered/wrong-user, & terisolasi dari public assets", async () => {
    const fd = new FormData();
    fd.append("file", new File([VALID_PNG_BYTES], "qris-sukamaju.png", { type: "image/png" }));
    fd.append("qris_nmid", `ID1026TEST${tag}`);

    const res = await req(`/api/v1/internal/kopdes/${KOPDES_SUKAMAJU_ID}/qris`, {
      method: "POST",
      token: pengurusSukamajuToken,
      formData: fd,
    });
    expect(res.status).toBe(200);
    expect(res.json.success).toBe(true);
    expect(res.json.data.qris_image_path).toMatch(/^qris\/\d{4}\/\d{2}\//);
    expect(res.json.data.qris_image_path).not.toContain("public-assets");
    expect(res.json.data.qris_sha256).toHaveLength(64);
    expect(res.json.data.qris_nmid).toBe(`ID1026TEST${tag}`);
    expect(typeof res.json.data.qris_signed_url).toBe("string");

    const storagePath = res.json.data.qris_image_path as string;
    uploadedStoragePaths.push(storagePath);

    // Unduh pakai signed URL milik sendiri -> 200 + nosniff + bytes identik
    const dlOk = await req(res.json.data.qris_signed_url, {
      token: pengurusSukamajuToken,
    });
    expect(dlOk.status).toBe(200);
    expect(dlOk.response.headers.get("content-type")).toBe("image/png");
    expect(dlOk.response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(dlOk.response.headers.get("cache-control")).toBe("private, no-store");
    const dlBytes = new Uint8Array(await dlOk.response.arrayBuffer());
    expect(dlBytes).toEqual(VALID_PNG_BYTES);

    // Pengguna lain mencoba membuka signed URL milik pengurus Sukamaju -> 403
    const dlWrongUser = await req(res.json.data.qris_signed_url, {
      token: pengurusCibiruToken,
    });
    expect(dlWrongUser.status).toBe(403);

    // Tampered token -> 403
    const dlTampered = await req(`${res.json.data.qris_signed_url}tamper`);
    expect(dlTampered.status).toBe(403);

    // Expired token -> 401 TOKEN_EXPIRED
    const expired = createSignedDownloadToken({
      storagePath,
      userId: pengurusSukamajuId,
      mimeType: "image/png",
      ttlSeconds: -10,
    });
    const dlExpired = await req(expired.url);
    expect(dlExpired.status).toBe(401);
    expect(dlExpired.json.error.code).toBe("TOKEN_EXPIRED");

    // Isolasi: QRIS tidak boleh bisa diakses lewat /api/v1/public/assets
    const pubTry = await req(`/api/v1/public/assets/../${storagePath}`);
    expect([403, 404]).toContain(pubTry.status);
  });

  it("membersihkan file QRIS baru dari disk bila audit_trail gagal (fail-closed)", async () => {
    const [before] = await adminSql<{ qris_image_path: string | null }[]>`
      SELECT qris_image_path FROM kopdes WHERE id = ${KOPDES_SUKAMAJU_ID}
    `;
    __setAuditFailureInjectorForTest(() => {
      throw new Error("Simulated audit failure on QRIS upload");
    });
    try {
      const fd = new FormData();
      fd.append("file", new File([VALID_PNG_BYTES], "fail-closed.png", { type: "image/png" }));
      const res = await req(`/api/v1/internal/kopdes/${KOPDES_SUKAMAJU_ID}/qris`, {
        method: "POST",
        token: pengurusSukamajuToken,
        formData: fd,
      });
      expect(res.status).toBe(500);
      expect(res.json.error.code).toBe("AUDIT_WRITE_FAILED");
    } finally {
      __setAuditFailureInjectorForTest(null);
    }

    const [after] = await adminSql<{ qris_image_path: string | null }[]>`
      SELECT qris_image_path FROM kopdes WHERE id = ${KOPDES_SUKAMAJU_ID}
    `;
    expect(after?.qris_image_path).toBe(before?.qris_image_path);
  });
});

describe("Phase 2 — P2-03: Komoditas Referensi & Harga Referensi (HET/PIHPS)", () => {
  let newKomId = "";

  it("mengizinkan baca semua peran, membatasi tulis komoditas hanya ADMIN, dan tolak kode duplikat 409", async () => {
    const readKasir = await req("/api/v1/internal/komoditas-referensi?limit=5", {
      token: kasirSukamajuToken,
    });
    expect(readKasir.status).toBe(200);
    expect(readKasir.json.data.length).toBeGreaterThan(0);

    const pgrCreate = await req("/api/v1/internal/komoditas-referensi", {
      method: "POST",
      token: pengurusSukamajuToken,
      body: {
        kode: `UJI_${tag}`,
        nama_baku: "Komoditas Ilegal",
        kategori: "Sembako",
        satuan_baku: "kg",
      },
    });
    expect(pgrCreate.status).toBe(403);

    const admCreate = await req("/api/v1/internal/komoditas-referensi", {
      method: "POST",
      token: adminToken,
      body: {
        kode: `UJI_${tag}`,
        nama_baku: "Kedelai Lokal Uji",
        kategori: "Beras & Pangan",
        satuan_baku: "kg",
        kode_pihps: `PIHPS_KDL_${tag}`,
        is_komoditas_teregulasi_default: false,
      },
    });
    expect(admCreate.status).toBe(201);
    newKomId = admCreate.json.data.id;
    createdKomoditasIds.push(newKomId);

    const dupCreate = await req("/api/v1/internal/komoditas-referensi", {
      method: "POST",
      token: adminToken,
      body: {
        kode: `UJI_${tag}`,
        nama_baku: "Duplikat",
        kategori: "Sembako",
        satuan_baku: "kg",
      },
    });
    expect(dupCreate.status).toBe(409);
    expect(dupCreate.json.error.code).toBe("DUPLICATE_RESOURCE");

    const patchRes = await req(`/api/v1/internal/komoditas-referensi/${newKomId}`, {
      method: "PATCH",
      token: adminToken,
      body: { nama_baku: "Kedelai Lokal Uji Revisi", is_komoditas_teregulasi_default: true },
    });
    expect(patchRes.status).toBe(200);
    expect(patchRes.json.data.is_komoditas_teregulasi_default).toBe(true);
  });

  it("membatasi input harga-referensi hanya ADMIN & PEMERINTAH NASIONAL (tolak KAB_KOTA 403)", async () => {
    const kabDeny = await req("/api/v1/internal/harga-referensi", {
      method: "POST",
      token: pmtKabBandungToken,
      body: {
        komoditas_id: newKomId,
        jenis: "HARGA_ACUAN_HET",
        wilayah_kode: "00",
        tanggal: "2026-12-07",
        harga: 11500,
        sumber: "Uji Kab Ditolak",
      },
    });
    expect(kabDeny.status).toBe(403);
    expect(kabDeny.json.error.code).toBe("FORBIDDEN_SCOPE");

    const nasCreate = await req("/api/v1/internal/harga-referensi", {
      method: "POST",
      token: pmtNasionalToken,
      body: {
        komoditas_id: newKomId,
        jenis: "HARGA_ACUAN_HET",
        wilayah_kode: "00",
        tanggal: "2026-12-07",
        berlaku_selesai: "2027-06-30",
        harga: 11800,
        sumber: `Perbadan Uji ${tag}`,
        no_regulasi: `PB-${tag}/2026`,
      },
    });
    expect(nasCreate.status).toBe(201);
    expect(nasCreate.json.data.harga).toBe(11800);
    createdHargaRefIds.push(nasCreate.json.data.id);

    // Duplikat kombinasi unik -> 409
    const dupRef = await req("/api/v1/internal/harga-referensi", {
      method: "POST",
      token: adminToken,
      body: {
        komoditas_id: newKomId,
        jenis: "HARGA_ACUAN_HET",
        wilayah_kode: "00",
        tanggal: "2026-12-07",
        harga: 12000,
        sumber: `Perbadan Uji ${tag}`,
      },
    });
    expect(dupRef.status).toBe(409);

    const listRef = await req(`/api/v1/internal/harga-referensi?komoditas_id=${newKomId}`, {
      token: pengurusSukamajuToken,
    });
    expect(listRef.status).toBe(200);
    expect(listRef.json.data.length).toBe(1);
    expect(listRef.json.data[0].no_regulasi).toBe(`PB-${tag}/2026`);
  });
});

describe("Phase 2 — P2-04: Barang, Riwayat Harga, Foto Katalog, Pemasok & Promo (BR-17)", () => {
  const sharedSku = `UJI-${tag}`;
  const sharedBarcode = `8999999${tag.replace(/[^A-Z0-9]/g, "")}`;
  let sukamajuBarangId = "";
  let promoId = "";

  it("SKU/barcode duplikat dalam 1 Kopdes -> 409; SKU & barcode sama di Kopdes berbeda -> 201", async () => {
    const create1 = await req("/api/v1/internal/barang", {
      method: "POST",
      token: pengurusSukamajuToken,
      body: {
        kode_sku: sharedSku,
        barcode: sharedBarcode,
        nama: "Kecap Manis Desa 600ml",
        kategori: "Bumbu Desa",
        satuan: "btl",
        faktor_konversi_satuan: 1,
        harga_beli: 14000,
        harga_jual: 18000,
        teregulasi: false,
        stok_awal: 15,
        stok_minimum: 5,
        komoditas_referensi_id: KOMODITAS_BERAS_ID,
      },
    });
    expect(create1.status).toBe(201);
    expect(create1.json.data.stok_saldo).toBe(15);
    expect(create1.json.data.stok_status).toBe("AMAN");
    sukamajuBarangId = create1.json.data.id;
    createdBarangIds.push(sukamajuBarangId);

    // SKU duplikat di Kopdes SAMA -> 409
    const dupSku = await req("/api/v1/internal/barang", {
      method: "POST",
      token: pengurusSukamajuToken,
      body: {
        kode_sku: sharedSku,
        barcode: `${sharedBarcode}X`,
        nama: "Duplikat SKU",
        kategori: "Bumbu Desa",
        satuan: "btl",
        harga_beli: 10000,
        harga_jual: 12000,
      },
    });
    expect(dupSku.status).toBe(409);
    expect(dupSku.json.error.code).toBe("DUPLICATE_RESOURCE");
    expect(dupSku.json.error.details[0].field).toBe("kode_sku");

    // Barcode duplikat di Kopdes SAMA -> 409
    const dupBarcode = await req("/api/v1/internal/barang", {
      method: "POST",
      token: pengurusSukamajuToken,
      body: {
        kode_sku: `${sharedSku}-B`,
        barcode: sharedBarcode,
        nama: "Duplikat Barcode",
        kategori: "Bumbu Desa",
        satuan: "btl",
        harga_beli: 10000,
        harga_jual: 12000,
      },
    });
    expect(dupBarcode.status).toBe(409);
    expect(dupBarcode.json.error.code).toBe("DUPLICATE_RESOURCE");
    expect(dupBarcode.json.error.details[0].field).toBe("barcode");

    // SKU & barcode SAMA di Kopdes BERBEDA (Cibiru Wetan) -> 201!
    const otherKopdes = await req("/api/v1/internal/barang", {
      method: "POST",
      token: pengurusCibiruToken,
      body: {
        kode_sku: sharedSku,
        barcode: sharedBarcode,
        nama: "Kecap Manis Desa 600ml (Cibiru)",
        kategori: "Bumbu Desa",
        satuan: "btl",
        harga_beli: 14200,
        harga_jual: 18500,
      },
    });
    expect(otherKopdes.status).toBe(201);
    expect(otherKopdes.json.data.kopdes_id).toBe(KOPDES_CIBIRU_ID);
    createdBarangIds.push(otherKopdes.json.data.id);
  });

  it("ubah harga_jual mencatat riwayat_harga_barang + audit_trail before/after", async () => {
    const patchPrice = await req(`/api/v1/internal/barang/${sukamajuBarangId}`, {
      method: "PATCH",
      token: pengurusSukamajuToken,
      body: {
        harga_jual: 19500,
        alasan_perubahan_harga: "Penyesuaian harga bahan baku kedelai",
      },
    });
    expect(patchPrice.status).toBe(200);
    expect(patchPrice.json.data.harga_jual).toBe(19500);
    expect(patchPrice.json.data.price_history_recorded).toBe(true);

    // Cek via GET /barang/:id
    const detail = await req(`/api/v1/internal/barang/${sukamajuBarangId}`, {
      token: pengurusSukamajuToken,
    });
    expect(detail.status).toBe(200);
    expect(detail.json.data.riwayat_harga.length).toBe(1);
    expect(detail.json.data.riwayat_harga[0].harga_lama).toBe(18000);
    expect(detail.json.data.riwayat_harga[0].harga_baru).toBe(19500);
    expect(detail.json.data.riwayat_harga[0].alasan).toBe("Penyesuaian harga bahan baku kedelai");

    // Cek audit_trail before/after di DB
    const db = getInternalRwDb();
    const [auditRow] = await db
      .select()
      .from(schema.auditTrail)
      .where(
        and(
          eq(schema.auditTrail.objekTipe, "BARANG"),
          eq(schema.auditTrail.objekId, sukamajuBarangId),
          eq(schema.auditTrail.aksi, "UPDATE"),
        ),
      )
      .orderBy(desc(schema.auditTrail.waktu))
      .limit(1);

    expect(auditRow).toBeDefined();
    expect((auditRow?.nilaiSebelum as { harga_jual: number })?.harga_jual).toBe(18000);
    expect((auditRow?.nilaiSesudah as { harga_jual: number })?.harga_jual).toBe(19500);

    // Update tanpa mengubah harga_jual -> tidak menambah riwayat_harga_barang
    const patchName = await req(`/api/v1/internal/barang/${sukamajuBarangId}`, {
      method: "PATCH",
      token: pengurusSukamajuToken,
      body: { nama: "Kecap Manis Desa Asli 600ml" },
    });
    expect(patchName.status).toBe(200);
    expect(patchName.json.data.price_history_recorded).toBe(false);
    const detail2 = await req(`/api/v1/internal/barang/${sukamajuBarangId}`, {
      token: pengurusSukamajuToken,
    });
    expect(detail2.json.data.riwayat_harga.length).toBe(1);
  });

  it("upload foto katalog produk tersimpan di /uploads/public-assets dan dapat diakses publik", async () => {
    const fdBad = new FormData();
    fdBad.append("file", new File([FAKE_EXE_AS_JPG_BYTES], "virus.png", { type: "image/png" }));
    const resBad = await req(`/api/v1/internal/barang/${sukamajuBarangId}/foto`, {
      method: "POST",
      token: pengurusSukamajuToken,
      formData: fdBad,
    });
    expect(resBad.status).toBe(415);

    const fdOk = new FormData();
    fdOk.append("file", new File([VALID_PNG_BYTES], "kecap.png", { type: "image/png" }));
    const resOk = await req(`/api/v1/internal/barang/${sukamajuBarangId}/foto`, {
      method: "POST",
      token: pengurusSukamajuToken,
      formData: fdOk,
    });
    expect(resOk.status).toBe(200);
    const fotoUrl = resOk.json.data.foto_url as string;
    expect(fotoUrl).toMatch(/^\/api\/v1\/public\/assets\/\d{4}\/\d{2}\//);
    const storagePath = `public-assets/${fotoUrl.slice("/api/v1/public/assets/".length)}`;
    uploadedStoragePaths.push(storagePath);
    expect(existsSync(resolveSafeUploadPath(storagePath))).toBe(true);

    // Akses foto katalog lewat endpoint publik tanpa auth -> 200
    const pubGet = await req(fotoUrl);
    expect(pubGet.status).toBe(200);
    expect(pubGet.response.headers.get("content-type")).toBe("image/png");
    expect(pubGet.response.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("menegakkan isolasi scope RBAC pada barang (cross-kopdes & cross-region -> 403)", async () => {
    const crossPgr = await req(`/api/v1/internal/barang/${sukamajuBarangId}`, {
      token: pengurusCibiruToken,
    });
    expect(crossPgr.status).toBe(403);

    const listInScope = await req(`/api/v1/internal/barang?kopdes_id=${KOPDES_SUKAMAJU_ID}`, {
      token: pmtKabBandungToken,
    });
    expect(listInScope.status).toBe(200);

    const listOutScope = await req(`/api/v1/internal/barang?kopdes_id=${KOPDES_ANTAPANI_ID}`, {
      token: pmtKabBandungToken,
    });
    expect(listOutScope.status).toBe(403);
    expect(listOutScope.json.error.code).toBe("FORBIDDEN_SCOPE");
  });

  it("menolak 422 HET_PROMO_FORBIDDEN saat membuat promo untuk barang teregulasi = true (BR-17)", async () => {
    const hetPromo = await req("/api/v1/internal/promo", {
      method: "POST",
      token: pengurusSukamajuToken,
      body: {
        barang_id: BARANG_BERAS_HET_ID,
        nama_label: "DISKON HET ILEGAL",
        jenis: "DISKON_NOMINAL",
        min_qty: 1,
        nilai: 2000,
        berlaku_mulai: new Date().toISOString(),
      },
    });
    expect(hetPromo.status).toBe(422);
    expect(hetPromo.json.error.code).toBe("HET_PROMO_FORBIDDEN");
  });

  it("mengizinkan promo untuk non-HET, auto-nonaktifkan saat barang diubah jadi HET, & tolak re-aktivasi", async () => {
    // Nilai grosir >= harga jual (19500) -> 422
    const invalidVal = await req("/api/v1/internal/promo", {
      method: "POST",
      token: pengurusSukamajuToken,
      body: {
        barang_id: sukamajuBarangId,
        nama_label: "GROSIR MAHAL",
        jenis: "GROSIR_BERTINGKAT",
        min_qty: 3,
        nilai: 20000,
        berlaku_mulai: new Date().toISOString(),
      },
    });
    expect(invalidVal.status).toBe(422);

    // Promo valid
    const okPromo = await req("/api/v1/internal/promo", {
      method: "POST",
      token: pengurusSukamajuToken,
      body: {
        barang_id: sukamajuBarangId,
        nama_label: "GROSIR x3",
        jenis: "GROSIR_BERTINGKAT",
        min_qty: 3,
        nilai: 17500,
        berlaku_mulai: new Date(Date.now() - 60_000).toISOString(),
      },
    });
    expect(okPromo.status).toBe(201);
    expect(okPromo.json.data.harga_efektif_satuan).toBe(17500);
    expect(okPromo.json.data.diskon_satuan).toBe(2000);
    promoId = okPromo.json.data.id;
    createdPromoIds.push(promoId);

    // Flip barang ke teregulasi = true -> promo aktif otomatis dinonaktifkan!
    const flipHet = await req(`/api/v1/internal/barang/${sukamajuBarangId}`, {
      method: "PATCH",
      token: pengurusSukamajuToken,
      body: { teregulasi: true },
    });
    expect(flipHet.status).toBe(200);
    expect(flipHet.json.data.deactivated_promo_count).toBe(1);

    // Mencoba aktifkan kembali promo saat barang teregulasi -> 422 HET_PROMO_FORBIDDEN
    const reactivate = await req(`/api/v1/internal/promo/${promoId}`, {
      method: "PATCH",
      token: pengurusSukamajuToken,
      body: { aktif: true },
    });
    expect(reactivate.status).toBe(422);
    expect(reactivate.json.error.code).toBe("HET_PROMO_FORBIDDEN");

    // Kembalikan barang ke non-HET lalu soft-delete promo via DELETE
    await req(`/api/v1/internal/barang/${sukamajuBarangId}`, {
      method: "PATCH",
      token: pengurusSukamajuToken,
      body: { teregulasi: false },
    });
    await req(`/api/v1/internal/promo/${promoId}`, {
      method: "PATCH",
      token: pengurusSukamajuToken,
      body: { aktif: true },
    });
    const delPromo = await req(`/api/v1/internal/promo/${promoId}`, {
      method: "DELETE",
      token: pengurusSukamajuToken,
    });
    expect(delPromo.status).toBe(200);
    expect(delPromo.json.data.aktif).toBe(false);
  });

  it("mengelola pemasok per Kopdes (duplikat 409, Kopdes lain 201, kasir read-only 403)", async () => {
    const pmKode = `PM${tag}`;
    const kasirDeny = await req("/api/v1/internal/pemasok", {
      method: "POST",
      token: kasirSukamajuToken,
      body: { kode: pmKode, nama: "Pemasok Liar" },
    });
    expect(kasirDeny.status).toBe(403);

    const p1 = await req("/api/v1/internal/pemasok", {
      method: "POST",
      token: pengurusSukamajuToken,
      body: {
        kode: pmKode,
        nama: "UD Sumber Pangan Uji",
        kontak: "081200001111",
        alamat: "Majalaya, Kab. Bandung",
        terverifikasi: true,
      },
    });
    expect(p1.status).toBe(201);
    createdPemasokIds.push(p1.json.data.id);

    const pDup = await req("/api/v1/internal/pemasok", {
      method: "POST",
      token: pengurusSukamajuToken,
      body: { kode: pmKode, nama: "Duplikat" },
    });
    expect(pDup.status).toBe(409);

    const pOther = await req("/api/v1/internal/pemasok", {
      method: "POST",
      token: pengurusCibiruToken,
      body: { kode: pmKode, nama: "UD Sumber Pangan (Cibiru)" },
    });
    expect(pOther.status).toBe(201);
    createdPemasokIds.push(pOther.json.data.id);

    const kasirRead = await req("/api/v1/internal/pemasok", { token: kasirSukamajuToken });
    expect(kasirRead.status).toBe(200);
  });

  it("rollback pembuatan barang & stok saat audit_trail gagal (fail-closed)", async () => {
    const rbSku = `RB-${tag}`;
    __setAuditFailureInjectorForTest(() => {
      throw new Error("Simulated audit fail on barang create");
    });
    try {
      const res = await req("/api/v1/internal/barang", {
        method: "POST",
        token: pengurusSukamajuToken,
        body: {
          kode_sku: rbSku,
          nama: "Harus Rollback",
          kategori: "Sembako",
          satuan: "pcs",
          harga_beli: 1000,
          harga_jual: 2000,
          stok_awal: 10,
        },
      });
      expect(res.status).toBe(500);
      expect(res.json.error.code).toBe("AUDIT_WRITE_FAILED");
    } finally {
      __setAuditFailureInjectorForTest(null);
    }

    const found = await adminSql`
      SELECT id FROM barang WHERE kopdes_id = ${KOPDES_SUKAMAJU_ID} AND kode_sku = ${rbSku}
    `;
    expect(found.length).toBe(0);
  });

  it("P2-05: stok real-time, opname atomik (selisih -> mutasi + anomali SELISIH_OPNAME), & riwayat mutasi", async () => {
    // Alasan terlalu pendek -> 422
    const badOp = await req("/api/v1/internal/stok/opname", {
      method: "POST",
      token: pengurusSukamajuToken,
      body: { barang_id: sukamajuBarangId, stok_fisik: 12, alasan: "ok" },
    });
    expect(badOp.status).toBe(422);

    // Opname keluar: 15 -> 12 (selisih -3)
    const opOut = await req("/api/v1/internal/stok/opname", {
      method: "POST",
      token: pengurusSukamajuToken,
      body: {
        barang_id: sukamajuBarangId,
        stok_fisik: 12,
        alasan: "3 botol pecah saat penataan rak",
      },
    });
    expect(opOut.status).toBe(201);
    expect(opOut.json.data.opname.stok_sistem).toBe(15);
    expect(opOut.json.data.opname.stok_fisik).toBe(12);
    expect(opOut.json.data.opname.selisih).toBe(-3);
    expect(opOut.json.data.saldo_baru).toBe(12);
    expect(opOut.json.data.mutasi_id).toBeTruthy();
    expect(opOut.json.data.anomali_id).toBeTruthy();

    // Verifikasi anomali SELISIH_OPNAME tersimpan di DB
    const [anm] = await adminSql<{ jenis: string; status: string }[]>`
      SELECT jenis, status FROM anomali WHERE id = ${opOut.json.data.anomali_id}
    `;
    expect(anm?.jenis).toBe("SELISIH_OPNAME");
    expect(anm?.status).toBe("BARU");

    // Opname cocok (selisih = 0) oleh KASIR -> tidak buat mutasi / anomali baru
    const opZero = await req("/api/v1/internal/stok/opname", {
      method: "POST",
      token: kasirSukamajuToken,
      body: {
        barang_id: sukamajuBarangId,
        stok_fisik: 12,
        alasan: "Cek fisik akhir shift cocok",
      },
    });
    expect(opZero.status).toBe(201);
    expect(opZero.json.data.opname.selisih).toBe(0);
    expect(opZero.json.data.mutasi_id).toBeNull();
    expect(opZero.json.data.anomali_id).toBeNull();

    // Riwayat mutasi: PENGURUS & PEMERINTAH -> 200; KASIR -> 403 (API_CONTRACTS §3.3)
    const mutKasir = await req(`/api/v1/internal/stok/${sukamajuBarangId}/mutasi`, {
      token: kasirSukamajuToken,
    });
    expect(mutKasir.status).toBe(403);

    const mutPgr = await req(`/api/v1/internal/stok/${sukamajuBarangId}/mutasi`, {
      token: pengurusSukamajuToken,
    });
    expect(mutPgr.status).toBe(200);
    expect(mutPgr.json.data.length).toBeGreaterThanOrEqual(2);
    expect(mutPgr.json.data[0].jenis).toBe("OPNAME_KELUAR");
    expect(mutPgr.json.data[0].jumlah_delta).toBe(-3);
    expect(mutPgr.json.data[0].saldo_sesudah).toBe(12);

    // Filter stok rendah & ringkasan
    const sumRes = await req("/api/v1/internal/stok/ringkasan", {
      token: pengurusSukamajuToken,
    });
    expect(sumRes.status).toBe(200);
    expect(sumRes.json.data.total_sku).toBeGreaterThan(0);

    const lowRes = await req("/api/v1/internal/stok?status=RENDAH", {
      token: pengurusSukamajuToken,
    });
    expect(lowRes.status).toBe(200);
    for (const row of lowRes.json.data) {
      expect(row.status_stok).toBe("RENDAH");
    }
  });

  it("P2-06: GET /pos/master-delta mendukung full sync, incremental ?since=, QRIS signed URL, dan soft-delete", async () => {
    // Pemerintah tidak berwenang -> 403
    const pmtDeny = await req("/api/v1/internal/pos/master-delta", {
      token: pmtKabBandungToken,
    });
    expect(pmtDeny.status).toBe(403);

    // Invalid since -> 422
    const badSince = await req("/api/v1/internal/pos/master-delta?since=bukan-tanggal", {
      token: kasirSukamajuToken,
    });
    expect(badSince.status).toBe(422);

    // Full sync oleh KASIR
    const full = await req("/api/v1/internal/pos/master-delta", {
      token: kasirSukamajuToken,
    });
    expect(full.status).toBe(200);
    expect(full.json.data.is_full_sync).toBe(true);
    expect(full.json.data.kopdes.kode).toBe("KMPSKM");
    expect(full.json.data.kopdes.qris_signed_url).toBeTruthy();
    expect(full.json.data.barang.length).toBeGreaterThanOrEqual(6);
    expect(full.json.data.pemasok.length).toBeGreaterThanOrEqual(3);

    const checkpoint = full.json.data.server_time as string;

    // Delta segera setelah checkpoint -> kosong
    const emptyDelta = await req(
      `/api/v1/internal/pos/master-delta?since=${encodeURIComponent(checkpoint)}`,
      { token: kasirSukamajuToken },
    );
    expect(emptyDelta.status).toBe(200);
    expect(emptyDelta.json.data.is_full_sync).toBe(false);
    expect(emptyDelta.json.data.barang.length).toBe(0);

    // Tunggu 15ms lalu soft-delete barang uji -> muncul di delta dengan aktif = false!
    await Bun.sleep(15);
    const delBarang = await req(`/api/v1/internal/barang/${sukamajuBarangId}`, {
      method: "DELETE",
      token: pengurusSukamajuToken,
    });
    expect(delBarang.status).toBe(200);
    expect(delBarang.json.data.aktif).toBe(false);

    const incDelta = await req(
      `/api/v1/internal/pos/master-delta?since=${encodeURIComponent(checkpoint)}`,
      { token: kasirSukamajuToken },
    );
    expect(incDelta.status).toBe(200);
    expect(incDelta.json.data.barang.length).toBe(1);
    expect(incDelta.json.data.barang[0].id).toBe(sukamajuBarangId);
    expect(incDelta.json.data.barang[0].aktif).toBe(false);
    expect(incDelta.json.data.barang[0].stok_saldo).toBe(12);
  });
});
