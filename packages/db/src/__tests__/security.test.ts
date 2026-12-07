import { afterAll, describe, expect, it } from "bun:test";
import { FORBIDDEN_PUBLIC_FIELDS } from "@kopdes/shared/constants";
import { generateTrackingCode, generateUuidV7 } from "@kopdes/shared/format";
import postgres from "postgres";

const ADMIN_URL =
  process.env.DATABASE_MIGRATION_URL ??
  "postgresql://kopdes_admin:kopdes_admin_dev_only@127.0.0.1:5432/kopdes";
const APP_RW_URL =
  process.env.DATABASE_URL ??
  "postgresql://kopdes_app_rw:kopdes_app_rw_dev_only@127.0.0.1:5432/kopdes";
const PUBLIC_RO_URL =
  process.env.DATABASE_PUBLIC_URL ??
  "postgresql://kopdes_public_ro:kopdes_public_ro_dev_only@127.0.0.1:5432/kopdes";

const adminSql = postgres(ADMIN_URL, {
  max: 2,
  prepare: false,
  connect_timeout: 5,
  onnotice: () => {},
});
const appSql = postgres(APP_RW_URL, {
  max: 2,
  prepare: false,
  connect_timeout: 5,
  onnotice: () => {},
});
const publicSql = postgres(PUBLIC_RO_URL, {
  max: 2,
  prepare: false,
  connect_timeout: 5,
  onnotice: () => {},
});

afterAll(async () => {
  await Promise.all([
    adminSql.end({ timeout: 2 }),
    appSql.end({ timeout: 2 }),
    publicSql.end({ timeout: 2 }),
  ]);
});

async function assertRejects(fn: () => Promise<unknown>, pattern?: RegExp): Promise<void> {
  let caught: unknown;
  try {
    await fn();
  } catch (err) {
    caught = err;
  }
  expect(caught).toBeDefined();
  if (pattern) {
    const msg = caught instanceof Error ? caught.message : String(caught);
    expect(msg).toMatch(pattern);
  }
}

describe("PostgreSQL schema, seed, append-only triggers & BR-10 role isolation", () => {
  it("memiliki tepat 33 base tables dan 4 public views", async () => {
    const tables = await adminSql<{ table_name: string }[]>`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
      ORDER BY table_name
    `;
    expect(tables.length).toBe(33);

    const views = await adminSql<{ table_name: string }[]>`
      SELECT table_name
      FROM information_schema.views
      WHERE table_schema = 'public'
      ORDER BY table_name
    `;
    expect(views.map((v) => v.table_name)).toEqual([
      "v_public_harga_terkini",
      "v_public_kopdes",
      "v_public_kritik_tiket",
      "v_public_tren_harga",
    ]);
  });

  it("seed data lengkap & idempoten", async () => {
    const [counts] = await adminSql<
      {
        wilayah: string;
        kopdes: string;
        komoditas: string;
        pengguna: string;
        barang_skm: string;
        promo_skm: string;
      }[]
    >`
      SELECT
        (SELECT count(*)::text FROM wilayah) AS wilayah,
        (SELECT count(*)::text FROM kopdes WHERE id::text LIKE '01930000-1000-%') AS kopdes,
        (SELECT count(*)::text FROM komoditas_referensi WHERE id::text LIKE '01930000-2000-%') AS komoditas,
        (SELECT count(*)::text FROM pengguna WHERE id::text LIKE '01930000-3000-%') AS pengguna,
        (SELECT count(*)::text FROM barang WHERE kopdes_id = '01930000-1000-7000-8000-000000000001' AND id::text LIKE '01930000-6000-%') AS barang_skm,
        (SELECT count(*)::text FROM promo_barang WHERE kopdes_id = '01930000-1000-7000-8000-000000000001' AND id::text LIKE '01930000-6100-%') AS promo_skm
    `;
    expect(Number(counts?.wilayah)).toBe(140);
    expect(Number(counts?.kopdes)).toBe(10);
    expect(Number(counts?.komoditas)).toBe(26);
    expect(Number(counts?.pengguna)).toBe(6);
    expect(Number(counts?.barang_skm)).toBe(6);
    expect(Number(counts?.promo_skm)).toBe(4);
  });

  it("BR-08: UPDATE dan DELETE pada audit_trail ditolak baik oleh kopdes_app_rw maupun owner", async () => {
    const testId = generateUuidV7();

    // Uji via kopdes_app_rw (dalam transaksi rollback + savepoint agar tidak meninggalkan data uji)
    await appSql
      .begin(async (tx) => {
        await tx`
          INSERT INTO audit_trail (id, aksi, objek_tipe, objek_id, nilai_sesudah)
          VALUES (${testId}, 'CREATE', 'TEST_SECURITY', ${testId}, '{"ok":true}'::jsonb)
        `;
        await expect(
          tx.savepoint((sp) => sp`UPDATE audit_trail SET aksi = 'TAMPERED' WHERE id = ${testId}`),
        ).rejects.toThrow();
        await expect(
          tx.savepoint((sp) => sp`DELETE FROM audit_trail WHERE id = ${testId}`),
        ).rejects.toThrow();
        throw new Error("INTENTIONAL_TEST_ROLLBACK");
      })
      .catch((err: unknown) => {
        if (!(err instanceof Error) || err.message !== "INTENTIONAL_TEST_ROLLBACK") throw err;
      });

    // Uji via owner / superuser: tetap ditolak oleh trigger prevent_mutation()!
    await adminSql
      .begin(async (tx) => {
        await tx`
          INSERT INTO audit_trail (id, aksi, objek_tipe, objek_id, nilai_sesudah)
          VALUES (${testId}, 'CREATE', 'TEST_SECURITY', ${testId}, '{"ok":true}'::jsonb)
        `;
        await expect(
          tx.savepoint((sp) => sp`UPDATE audit_trail SET aksi = 'TAMPERED' WHERE id = ${testId}`),
        ).rejects.toThrow(/BR-08\/BR-01 violation/);
        await expect(
          tx.savepoint((sp) => sp`DELETE FROM audit_trail WHERE id = ${testId}`),
        ).rejects.toThrow(/BR-08\/BR-01 violation/);
        throw new Error("INTENTIONAL_TEST_ROLLBACK");
      })
      .catch((err: unknown) => {
        if (!(err instanceof Error) || err.message !== "INTENTIONAL_TEST_ROLLBACK") throw err;
      });
  });

  it("BR-10: kopdes_public_ro DITOLAK mengakses seluruh tabel internal, keuangan & PII", async () => {
    const forbiddenTables = [
      "pengeluaran",
      "pemasukan",
      "anggaran",
      "rekap_keuangan",
      "indikator_kepatuhan",
      "bukti_transaksi",
      "transaksi_penjualan",
      "detail_penjualan",
      "pembelian",
      "detail_pembelian",
      "sesi_kasir",
      "pengguna",
      "refresh_tokens",
      "audit_trail",
      "anomali",
      "tindak_lanjut",
      "notifikasi",
      "kritik_saran",
      "barang",
      "stok",
      "mutasi_stok",
      "pemasok",
      "konfigurasi_ambang",
    ];

    for (const table of forbiddenTables) {
      await assertRejects(
        () => Promise.resolve(publicSql.unsafe(`SELECT 1 FROM ${table} LIMIT 1`)),
        /permission denied/i,
      );
    }
  });

  it("BR-10: kopdes_public_ro dapat membaca 4 view publik tanpa 1 pun kolom sensitif/PII", async () => {
    const publicViews = [
      "v_public_kopdes",
      "v_public_harga_terkini",
      "v_public_tren_harga",
      "v_public_kritik_tiket",
    ];

    for (const viewName of publicViews) {
      const cols = await adminSql<{ column_name: string }[]>`
        SELECT column_name
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = ${viewName}
      `;
      const colNames = cols.map((c) => c.column_name);
      for (const forbidden of FORBIDDEN_PUBLIC_FIELDS) {
        expect(
          colNames.includes(forbidden),
          `View ${viewName} membocorkan kolom ${forbidden}`,
        ).toBe(false);
      }
    }

    const kopdesRows = await publicSql`
      SELECT id, slug, nama FROM v_public_kopdes WHERE id::text LIKE '01930000-1000-%'
    `;
    expect(kopdesRows.length).toBe(10);

    const hargaRows = await publicSql`
      SELECT kode_sku, harga_kopdes_asli, harga_kopdes_baku, status_kewajaran
      FROM v_public_harga_terkini
      WHERE kopdes_slug = 'sukamaju'
    `;
    expect(hargaRows.length).toBe(6);
  });

  it("FR-KRS-05: kopdes_public_ro bisa submit kritik via SECURITY DEFINER & lacak tanpa PII", async () => {
    const id = generateUuidV7();
    const trackingCode = generateTrackingCode();
    const sukamajuId = "01930000-1000-7000-8000-000000000001";

    const [created] = await publicSql<
      { tracking_code: string; kopdes_nama: string; status: string }[]
    >`
      SELECT * FROM fn_public_submit_kritik(
        ${id}::uuid,
        ${trackingCode},
        ${sukamajuId}::uuid,
        'HARGA'::kategori_kritik,
        'Harga beras SPHP sudah sangat sesuai HET, terima kasih.',
        'Warga Rahasia',
        '081299998888',
        ${"a".repeat(64)}
      )
    `;
    expect(created?.tracking_code).toBe(trackingCode);
    expect(created?.status).toBe("BARU");

    const [tracked] = await publicSql<Record<string, unknown>[]>`
      SELECT * FROM v_public_kritik_tiket WHERE tracking_code = ${trackingCode}
    `;
    expect(tracked?.tracking_code).toBe(trackingCode);
    expect(tracked?.nama_pelapor).toBeUndefined();
    expect(tracked?.kontak_pelapor).toBeUndefined();
    expect(tracked?.ip_hash).toBeUndefined();

    // Bersihkan row uji kritik_saran via owner (bukan tabel finansial/audit)
    await adminSql`DELETE FROM kritik_saran WHERE id = ${id}`;
  });

  it("CHECK constraint memblokir override HET & konfigurasi HET di luar NASIONAL", async () => {
    const adminUserId = "01930000-3000-7000-8000-000000000001";
    await assertRejects(
      () =>
        Promise.resolve(
          appSql`
            INSERT INTO konfigurasi_ambang (
              id, scope_level, wilayah_kode, kategori_komoditas,
              toleransi_harga_acuan_persen, alasan_perubahan, diubah_oleh
            ) VALUES (
              ${generateUuidV7()}, 'KAB_KOTA', '3204', '*',
              5.00, 'Percobaan melonggarkan HET dari level kab/kota', ${adminUserId}
            )
          `,
        ),
      /chk_ambang_het_nasional_only/,
    );
  });

  it("CHECK constraint memblokir DELETE pada pengeluaran (BR-01)", async () => {
    const expId = generateUuidV7();
    const sukamajuId = "01930000-1000-7000-8000-000000000001";
    const pengurusId = "01930000-3000-7000-8000-000000000005";

    await appSql
      .begin(async (tx) => {
        await tx`
        INSERT INTO pengeluaran (
          id, kopdes_id, kategori, nominal, tanggal, keterangan, dibuat_oleh
        ) VALUES (
          ${expId}, ${sukamajuId}, 'OPERASIONAL', 10000, '2026-12-06', 'Uji trigger no-delete', ${pengurusId}
        )
      `;
        await expect(
          tx.savepoint((sp) => sp`DELETE FROM pengeluaran WHERE id = ${expId}`),
        ).rejects.toThrow();
        // Rollback transaksi uji agar tidak mengotori tabel finansial permanen
        throw new Error("INTENTIONAL_TEST_ROLLBACK");
      })
      .catch((err: unknown) => {
        if (!(err instanceof Error) || err.message !== "INTENTIONAL_TEST_ROLLBACK") {
          throw err;
        }
      });
  });
});
