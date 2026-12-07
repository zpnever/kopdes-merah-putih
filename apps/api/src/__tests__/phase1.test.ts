import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { closeInternalRwDb, getInternalRwDb, schema } from "@kopdes/db/internal";
import { closePublicRoDb } from "@kopdes/db/public";
import { and, desc, eq } from "drizzle-orm";
import postgres from "postgres";
import { createApp } from "../index.ts";
import { closeRedis } from "../lib/redis.ts";
import { clearAllLoginLocksForTest } from "../middleware/rateLimit.ts";
import { __setAuditFailureInjectorForTest } from "../modules/audit/service.ts";

const DEMO_PW = process.env.SEED_DEMO_PASSWORD ?? "KopdesDemo2026!";
const ADMIN_URL =
  process.env.DATABASE_MIGRATION_URL ??
  "postgresql://kopdes_admin:kopdes_admin_dev_only@127.0.0.1:5432/kopdes";

const KOPDES_SUKAMAJU_ID = "01930000-1000-7000-8000-000000000001"; // 3204 Kab Bandung
const KOPDES_CIBIRU_ID = "01930000-1000-7000-8000-000000000002"; // 3204 Kab Bandung
const KOPDES_ANTAPANI_ID = "01930000-1000-7000-8000-000000000003"; // 3273 Kota Bandung
const KOPDES_SOKARAJA_ID = "01930000-1000-7000-8000-000000000005"; // 3302 Kab Banyumas (Jateng)

const app = createApp();
const adminSql = postgres(ADMIN_URL, { max: 2, prepare: false, onnotice: () => {} });

const createdUserIds: string[] = [];
const createdKopdesIds: string[] = [];
const createdDeviceIds: string[] = [];
const uniqueTag = Date.now().toString(36).slice(-5);

// biome-ignore lint/suspicious/noExplicitAny: Flexible JSON envelope shape in integration test assertions
type TestJson = Record<string, any>;

async function req(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    token?: string;
    cookie?: string;
    ip?: string;
    origin?: string;
  } = {},
) {
  const headers = new Headers({
    Accept: "application/json",
    "x-forwarded-for": options.ip ?? "10.0.0.10",
    "user-agent": "phase1-integration-test",
  });
  if (options.body !== undefined) {
    headers.set("Content-Type", "application/json");
  }
  if (options.token) {
    headers.set("Authorization", `Bearer ${options.token}`);
  }
  if (options.cookie) {
    headers.set("Cookie", options.cookie);
  }
  if (options.origin) {
    headers.set("Origin", options.origin);
  }

  const response = await app.handle(
    new Request(`http://localhost${path}`, {
      method: options.method ?? "GET",
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    }),
  );

  const json = (await response.json().catch(() => null)) as TestJson;
  return { response, json, status: response.status };
}

async function loginAs(
  username: string,
  password: string = DEMO_PW,
  clientType: "WEB" | "POS_MOBILE" = "POS_MOBILE",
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
  });
  expect(res.status, `Login gagal untuk ${username}: ${JSON.stringify(res.json)}`).toBe(200);
  return res;
}

function extractCookieHeader(response: Response): string {
  const setCookies = response.headers.getSetCookie();
  return setCookies.map((c) => c.split(";")[0]).join("; ");
}

beforeAll(async () => {
  await clearAllLoginLocksForTest("admin", "10.0.0.10");
  await clearAllLoginLocksForTest(`locktest_${uniqueTag}`, "10.0.0.99");
});

afterAll(async () => {
  __setAuditFailureInjectorForTest(null);
  await clearAllLoginLocksForTest(`locktest_${uniqueTag}`, "10.0.0.99");

  // Bersihkan refresh_tokens & entitas non-audit buatan test
  // (audit_trail append-only dibiarkan utuh; hapus FK penggunaId hanya untuk user uji dgn disable? Tidak — user uji cukup di-nonaktifkan jika punya audit row, atau delete jika belum dirujuk.)
  for (const id of createdDeviceIds) {
    await adminSql`DELETE FROM perangkat_pos WHERE id = ${id}`.catch(() => {});
  }
  for (const id of createdUserIds) {
    await adminSql`DELETE FROM refresh_tokens WHERE pengguna_id = ${id}`.catch(() => {});
    await adminSql`DELETE FROM pengguna WHERE id = ${id}`.catch(async () => {
      await adminSql`UPDATE pengguna SET status = 'NONAKTIF' WHERE id = ${id}`;
    });
  }
  for (const id of createdKopdesIds) {
    await adminSql`DELETE FROM kopdes WHERE id = ${id}`.catch(async () => {
      await adminSql`UPDATE kopdes SET status = 'NONAKTIF' WHERE id = ${id}`;
    });
  }

  // Kembalikan telepon Sukamaju ke nilai seed
  await adminSql`
    UPDATE kopdes SET telepon = '022-5950112' WHERE id = ${KOPDES_SUKAMAJU_ID}
  `;

  await Promise.all([
    adminSql.end({ timeout: 2 }),
    closeInternalRwDb(),
    closePublicRoDb(),
    closeRedis(),
  ]);
});

describe("Phase 1 — Auth, JWT Rotation, Reuse Detection & Lockout", () => {
  it("login WEB menyetel cookie HttpOnly & menyembunyikan refresh_token dari JSON", async () => {
    const res = await loginAs("admin", DEMO_PW, "WEB");
    expect(res.json.success).toBe(true);
    expect(res.json.data.access_token).toBeString();
    expect(res.json.data.refresh_token).toBeUndefined();
    expect(res.json.data.user.password_hash).toBeUndefined();
    expect(res.json.data.user.peran).toBe("ADMINISTRATOR");

    const cookies = res.response.headers.getSetCookie();
    expect(cookies.some((c) => c.startsWith("kopdes_access=") && c.includes("HttpOnly"))).toBe(
      true,
    );
    expect(cookies.some((c) => c.startsWith("kopdes_refresh=") && c.includes("HttpOnly"))).toBe(
      true,
    );

    const cookieHeader = extractCookieHeader(res.response);
    const me = await req("/api/v1/internal/auth/me", { cookie: cookieHeader });
    expect(me.status).toBe(200);
    expect(me.json.data.username).toBe("admin");

    const logout = await req("/api/v1/internal/auth/logout", {
      method: "POST",
      cookie: cookieHeader,
    });
    expect(logout.status).toBe(200);
  });

  it("login POS_MOBILE memvalidasi kode_perangkat aktif & mengembalikan refresh_token", async () => {
    const okLogin = await loginAs("kasir_siti", DEMO_PW, "POS_MOBILE", "TAB01");
    expect(okLogin.json.data.refresh_token).toBeString();
    expect(okLogin.json.data.perangkat.kode_perangkat).toBe("TAB01");

    const badDevice = await req("/api/v1/internal/auth/login", {
      method: "POST",
      body: {
        username: "kasir_siti",
        password: DEMO_PW,
        client_type: "POS_MOBILE",
        kode_perangkat: "NOPE99",
      },
    });
    expect(badDevice.status).toBe(422);
    expect(badDevice.json.error.code).toBe("VALIDATION_ERROR");
  });

  it("kredensial salah memberi pesan generik & 5x gagal mengunci akun (429 ACCOUNT_LOCKED)", async () => {
    const uname = `locktest_${uniqueTag}`;
    const testIp = "10.0.0.99";

    const wrongUnknown = await req("/api/v1/internal/auth/login", {
      method: "POST",
      ip: testIp,
      body: { username: uname, password: "SalahPassword1", client_type: "WEB" },
    });
    expect(wrongUnknown.status).toBe(401);
    const genericMsg = wrongUnknown.json.error.message;

    // Gagal ke-2, ke-3, ke-4
    for (let i = 2; i <= 4; i++) {
      const r = await req("/api/v1/internal/auth/login", {
        method: "POST",
        ip: testIp,
        body: { username: uname, password: "SalahPassword1", client_type: "WEB" },
      });
      expect(r.status).toBe(401);
      expect(r.json.error.message).toBe(genericMsg);
    }

    // Gagal ke-5 -> langsung terkunci 429
    const fifth = await req("/api/v1/internal/auth/login", {
      method: "POST",
      ip: testIp,
      body: { username: uname, password: "SalahPassword1", client_type: "WEB" },
    });
    expect(fifth.status).toBe(429);
    expect(fifth.json.error.code).toBe("ACCOUNT_LOCKED");
    expect(Number(fifth.response.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(fifth.json.error.details.retry_after_seconds).toBeGreaterThan(0);

    // Percobaan ke-6 tetap ditolak 429
    const sixth = await req("/api/v1/internal/auth/login", {
      method: "POST",
      ip: testIp,
      body: { username: uname, password: "SalahPassword1", client_type: "WEB" },
    });
    expect(sixth.status).toBe(429);
  });

  it("rotasi refresh token bekerja & reuse token lama mencabut seluruh family sesi", async () => {
    const first = await loginAs("admin", DEMO_PW, "POS_MOBILE");
    const token1: string = first.json.data.refresh_token;

    // Rotasi normal: token1 -> token2
    const rotated = await req("/api/v1/internal/auth/refresh", {
      method: "POST",
      body: { refresh_token: token1 },
    });
    expect(rotated.status).toBe(200);
    const token2: string = rotated.json.data.refresh_token;
    expect(token2).not.toBe(token1);

    // REUSE token1 (serangan pencurian token!) -> 401 + cabut token2!
    const reused = await req("/api/v1/internal/auth/refresh", {
      method: "POST",
      body: { refresh_token: token1 },
    });
    expect(reused.status).toBe(401);
    expect(reused.json.error.code).toBe("UNAUTHORIZED");

    // token2 kini ikut dicabut!
    const afterReuse = await req("/api/v1/internal/auth/refresh", {
      method: "POST",
      body: { refresh_token: token2 },
    });
    expect(afterReuse.status).toBe(401);
  });

  it("ganti kata sandi sendiri mencabut refresh token sesi lain & menjaga audit teredaksi", async () => {
    const adminLogin = await loginAs("admin");
    const adminToken: string = adminLogin.json.data.access_token;

    const uname = `pwuser_${uniqueTag}`;
    const initPw = "SandiAwal123";
    const newPw = "SandiBaru456";

    const created = await req("/api/v1/internal/users", {
      method: "POST",
      token: adminToken,
      body: {
        nama: "Uji Ganti Sandi",
        username: uname,
        password: initPw,
        peran: "ADMINISTRATOR",
      },
    });
    expect(created.status).toBe(201);
    createdUserIds.push(created.json.data.user.id);

    // 2 sesi paralel
    const s1 = await loginAs(uname, initPw, "POS_MOBILE");
    const s2 = await loginAs(uname, initPw, "POS_MOBILE");

    // Sandi lama salah -> 422
    const badOld = await req("/api/v1/internal/auth/password", {
      method: "PATCH",
      token: s1.json.data.access_token,
      body: { password_lama: "Ngawur999", password_baru: newPw },
    });
    expect(badOld.status).toBe(422);

    // Ganti sandi dari sesi 1 (sertakan current_refresh_token)
    const changed = await req("/api/v1/internal/auth/password", {
      method: "PATCH",
      token: s1.json.data.access_token,
      body: {
        password_lama: initPw,
        password_baru: newPw,
        current_refresh_token: s1.json.data.refresh_token,
      },
    });
    expect(changed.status).toBe(200);
    expect(changed.json.data.revoked_other_sessions).toBe(1);

    // Refresh sesi 2 ditolak (sudah dicabut), sesi 1 masih bisa refresh!
    const r2 = await req("/api/v1/internal/auth/refresh", {
      method: "POST",
      body: { refresh_token: s2.json.data.refresh_token },
    });
    expect(r2.status).toBe(401);

    const r1 = await req("/api/v1/internal/auth/refresh", {
      method: "POST",
      body: { refresh_token: s1.json.data.refresh_token },
    });
    expect(r1.status).toBe(200);

    // Audit tidak pernah menyimpan plain password
    const db = getInternalRwDb();
    const [auditRow] = await db
      .select()
      .from(schema.auditTrail)
      .where(
        and(
          eq(schema.auditTrail.objekTipe, "PENGGUNA_PASSWORD"),
          eq(schema.auditTrail.objekId, created.json.data.user.id),
        ),
      )
      .orderBy(desc(schema.auditTrail.waktu))
      .limit(1);
    expect(auditRow).toBeDefined();
    expect(JSON.stringify(auditRow)).not.toContain(newPw);
    expect(JSON.stringify(auditRow)).not.toContain(initPw);
  });
});

describe("Phase 1 — RBAC, Pembatasan Wilayah (BR-14) & Audit ACCESS_DENIED", () => {
  it("PENGURUS ditolak 403 lintas Kopdes & tidak boleh buat peran non-KASIR (tercatat di audit_trail)", async () => {
    const pengurusLogin = await loginAs("pengurus_sukamaju");
    const token: string = pengurusLogin.json.data.access_token;
    const pengurusId: string = pengurusLogin.json.data.user.id;

    // Akses detail Kopdes lain -> 403 FORBIDDEN_SCOPE
    const otherKopdes = await req(`/api/v1/internal/kopdes/${KOPDES_CIBIRU_ID}`, { token });
    expect(otherKopdes.status).toBe(403);
    expect(otherKopdes.json.error.code).toBe("FORBIDDEN_SCOPE");

    // Akses Kopdes sendiri -> 200
    const ownKopdes = await req(`/api/v1/internal/kopdes/${KOPDES_SUKAMAJU_ID}`, { token });
    expect(ownKopdes.status).toBe(200);

    // Patch field terlarang (status) pada Kopdes sendiri -> 403 FORBIDDEN_ROLE
    const badPatch = await req(`/api/v1/internal/kopdes/${KOPDES_SUKAMAJU_ID}`, {
      method: "PATCH",
      token,
      body: { status: "NONAKTIF" },
    });
    expect(badPatch.status).toBe(403);
    expect(badPatch.json.error.code).toBe("FORBIDDEN_ROLE");

    // Patch field terbatas (telepon) pada Kopdes sendiri -> 200
    const goodPatch = await req(`/api/v1/internal/kopdes/${KOPDES_SUKAMAJU_ID}`, {
      method: "PATCH",
      token,
      body: { telepon: "022-5950999" },
    });
    expect(goodPatch.status).toBe(200);
    expect(goodPatch.json.data.telepon).toBe("022-5950999");

    // Coba buat akun PEMERINTAH -> 403 FORBIDDEN_ROLE
    const createGov = await req("/api/v1/internal/users", {
      method: "POST",
      token,
      body: {
        nama: "Ilegal Gov",
        username: `ilegal_${uniqueTag}`,
        peran: "PEMERINTAH",
        scope_level: "NASIONAL",
      },
    });
    expect(createGov.status).toBe(403);
    expect(createGov.json.error.code).toBe("FORBIDDEN_ROLE");

    // Coba list user Kopdes lain -> 403 FORBIDDEN_SCOPE
    const otherUsers = await req(`/api/v1/internal/users?kopdes_id=${KOPDES_CIBIRU_ID}`, { token });
    expect(otherUsers.status).toBe(403);
    expect(otherUsers.json.error.code).toBe("FORBIDDEN_SCOPE");

    // Verifikasi semua penolakan masuk audit_trail sebagai ACCESS_DENIED
    const deniedLogs = await adminSql<{ count: string }[]>`
      SELECT count(*)::text AS count
      FROM audit_trail
      WHERE pengguna_id = ${pengurusId} AND aksi = 'ACCESS_DENIED'
    `;
    expect(Number(deniedLogs[0]?.count ?? 0)).toBeGreaterThanOrEqual(4);
  });

  it("PEMERINTAH dibatasi sesuai hierarki KAB_KOTA / PROVINSI / NASIONAL", async () => {
    const kab = await loginAs("dinas_bandung"); // 3204
    const kabToken: string = kab.json.data.access_token;

    const kabList = await req("/api/v1/internal/kopdes", { token: kabToken });
    expect(kabList.status).toBe(200);
    expect(kabList.json.data.length).toBe(2); // Sukamaju & Cibiru Wetan

    // Coba akses Kopdes Kota Bandung (3273) -> 403
    const crossKabDetail = await req(`/api/v1/internal/kopdes/${KOPDES_ANTAPANI_ID}`, {
      token: kabToken,
    });
    expect(crossKabDetail.status).toBe(403);
    expect(crossKabDetail.json.error.code).toBe("FORBIDDEN_SCOPE");

    // Coba filter kab_kota_kode di luar wilayah -> 403
    const crossKabFilter = await req("/api/v1/internal/kopdes?kab_kota_kode=3273", {
      token: kabToken,
    });
    expect(crossKabFilter.status).toBe(403);

    // PROVINSI 32 (Jabar) -> 4 Kopdes, tolak Jateng (33)
    const prov = await loginAs("dinas_jabar");
    const provToken: string = prov.json.data.access_token;
    const provList = await req("/api/v1/internal/kopdes", { token: provToken });
    expect(provList.status).toBe(200);
    expect(provList.json.data.length).toBe(4);

    const crossProv = await req(`/api/v1/internal/kopdes/${KOPDES_SOKARAJA_ID}`, {
      token: provToken,
    });
    expect(crossProv.status).toBe(403);

    // NASIONAL -> semua 10 Kopdes
    const nas = await loginAs("pemerintah_pusat");
    const nasList = await req("/api/v1/internal/kopdes?limit=50", {
      token: nas.json.data.access_token,
    });
    expect(nasList.status).toBe(200);
    expect(nasList.json.data.length).toBeGreaterThanOrEqual(10);
  });

  it("KASIR ditolak 403 pada endpoint manajemen kopdes, users, & perangkat-pos", async () => {
    const kasir = await loginAs("kasir_siti");
    const token: string = kasir.json.data.access_token;

    expect((await req("/api/v1/internal/kopdes", { token })).status).toBe(403);
    expect((await req("/api/v1/internal/users", { token })).status).toBe(403);
    expect((await req("/api/v1/internal/perangkat-pos", { token })).status).toBe(403);
  });
});

describe("Phase 1 — CRUD Kopdes, Kasir + Reset Password Instan, Perangkat POS & Fail-Closed Audit", () => {
  it("PENGURUS membuat KASIR (temp password) & reset password langsung mencabut token lama", async () => {
    const pengurus = await loginAs("pengurus_sukamaju");
    const pToken: string = pengurus.json.data.access_token;
    const uname = `ksr_${uniqueTag}`;

    const created = await req("/api/v1/internal/users", {
      method: "POST",
      token: pToken,
      body: {
        nama: "Kasir Uji Coba",
        username: uname,
        peran: "KASIR",
        no_hp: "081200001111",
      },
    });
    expect(created.status).toBe(201);
    const kasirId: string = created.json.data.user.id;
    const tempPw1: string = created.json.data.temporary_password;
    createdUserIds.push(kasirId);
    expect(tempPw1.length).toBe(12);
    expect(created.json.data.user.wajib_ganti_sandi).toBe(true);

    // Kasir login pakai sandi sementara
    const kSession = await loginAs(uname, tempPw1, "POS_MOBILE");
    const oldAccess: string = kSession.json.data.access_token;
    const oldRefresh: string = kSession.json.data.refresh_token;

    await Bun.sleep(5);

    // Pengurus reset sandi kasir
    const resetRes = await req(`/api/v1/internal/users/${kasirId}/reset-password`, {
      method: "POST",
      token: pToken,
    });
    expect(resetRes.status).toBe(200);
    const tempPw2: string = resetRes.json.data.temporary_password;
    expect(tempPw2).not.toBe(tempPw1);

    // Access token & refresh token lama langsung mati!
    const oldMe = await req("/api/v1/internal/auth/me", { token: oldAccess });
    expect(oldMe.status).toBe(401);
    const oldRef = await req("/api/v1/internal/auth/refresh", {
      method: "POST",
      body: { refresh_token: oldRefresh },
    });
    expect(oldRef.status).toBe(401);

    await Bun.sleep(5);

    // Login pakai sandi sementara baru berhasil
    const newSession = await loginAs(uname, tempPw2, "POS_MOBILE");
    expect(newSession.status).toBe(200);
    const newMe = await req("/api/v1/internal/auth/me", {
      token: newSession.json.data.access_token,
    });
    expect(newMe.status).toBe(200);
  });

  it("ADMINISTRATOR CRUD Kopdes & PENGURUS CRUD perangkat POS (+ deteksi duplikat 409)", async () => {
    const admin = await loginAs("admin");
    const aToken: string = admin.json.data.access_token;
    const kode = `T${uniqueTag.toUpperCase()}`;
    const slug = `uji-${uniqueTag}`;

    const createdK = await req("/api/v1/internal/kopdes", {
      method: "POST",
      token: aToken,
      body: {
        kode,
        slug,
        nama: "Kopdeskel Uji Integrasi",
        alamat: "Jl. Pengujian No. 1",
        desa_kelurahan: "Bojongsoang",
        kecamatan: "Bojongsoang",
        provinsi_kode: "32",
        kab_kota_kode: "3204",
        zona_waktu: "Asia/Jakarta",
      },
    });
    expect(createdK.status).toBe(201);
    createdKopdesIds.push(createdK.json.data.id);

    // Duplikat kode -> 409
    const dupK = await req("/api/v1/internal/kopdes", {
      method: "POST",
      token: aToken,
      body: {
        kode,
        slug: `${slug}-2`,
        nama: "Duplikat",
        alamat: "Jl. Pengujian No. 2",
        desa_kelurahan: "Bojongsoang",
        kecamatan: "Bojongsoang",
        provinsi_kode: "32",
        kab_kota_kode: "3204",
      },
    });
    expect(dupK.status).toBe(409);
    expect(dupK.json.error.code).toBe("DUPLICATE_RESOURCE");

    // Perangkat POS oleh Pengurus Sukamaju
    const pengurus = await loginAs("pengurus_sukamaju");
    const pToken: string = pengurus.json.data.access_token;
    const devCode = `T${uniqueTag.slice(0, 4).toUpperCase()}`;

    const createdD = await req("/api/v1/internal/perangkat-pos", {
      method: "POST",
      token: pToken,
      body: { kode_perangkat: devCode, nama: "Tablet Uji" },
    });
    expect(createdD.status).toBe(201);
    createdDeviceIds.push(createdD.json.data.id);

    const dupD = await req("/api/v1/internal/perangkat-pos", {
      method: "POST",
      token: pToken,
      body: { kode_perangkat: devCode, nama: "Tablet Duplikat" },
    });
    expect(dupD.status).toBe(409);
  });

  it("FR-AUD-03 fail-closed: kegagalan writeAuditTrail membatalkan (ROLLBACK) pembuatan user", async () => {
    const admin = await loginAs("admin");
    const aToken: string = admin.json.data.access_token;
    const rollbackUsername = `rb_${uniqueTag}`;

    __setAuditFailureInjectorForTest(() => {
      throw new Error("Simulated audit storage failure");
    });

    try {
      const res = await req("/api/v1/internal/users", {
        method: "POST",
        token: aToken,
        body: {
          nama: "Harus Rollback",
          username: rollbackUsername,
          password: "PasswordAman123",
          peran: "ADMINISTRATOR",
        },
      });
      expect(res.status).toBe(500);
      expect(res.json.error.code).toBe("AUDIT_WRITE_FAILED");
    } finally {
      __setAuditFailureInjectorForTest(null);
    }

    // Pastikan baris user TIDAK ada di PostgreSQL!
    const rows = await adminSql`SELECT id FROM pengguna WHERE username = ${rollbackUsername}`;
    expect(rows.length).toBe(0);
  });

  it("OpenAPI Swagger /docs tersedia di non-production", async () => {
    const res = await app.handle(new Request("http://localhost/docs/json"));
    expect(res.status).toBe(200);
    const spec = (await res.json()) as { openapi?: string; info?: { title?: string } };
    expect(spec.info?.title).toBe("Kopdes Merah Putih API");
  });
});
