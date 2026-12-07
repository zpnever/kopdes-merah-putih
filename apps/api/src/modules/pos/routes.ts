import { getInternalRwDb, schema } from "@kopdes/db/internal";
import { generateUuidV7 } from "@kopdes/shared/format";
import { uuidSchema } from "@kopdes/shared/schemas";
import { and, asc, count, desc, eq, gt, gte, ilike, inArray, lte, or, sql } from "drizzle-orm";
import { Elysia } from "elysia";
import { env } from "../../lib/env.ts";
import { AppError } from "../../lib/errors.ts";
import { buildPaginationMeta, extractRequestMeta, ok, parseZod } from "../../lib/http.ts";
import { assertKopdesScope, assertRole, requireAuth } from "../../middleware/auth.ts";
import { createSignedDownloadToken } from "../../storage/uploads.ts";
import { writeAuditTrail } from "../audit/service.ts";
import {
  computeStokStatus,
  getOwnKopdesOrThrow,
  resolveScopedKopdesReadCondition,
} from "../barang/helpers.ts";
import {
  closeSesiBodySchema,
  listPembelianQuerySchema,
  listPenjualanQuerySchema,
  listSesiKasirQuerySchema,
  masterDeltaQuerySchema,
  openSesiBodySchema,
  syncBatchRequestSchema,
  voidPenjualanBodySchema,
} from "./schemas.ts";
import {
  executePosSyncBatch,
  formatSesiKasirDto,
  performVoidPenjualanTx,
  resolveActivePerangkatPos,
} from "./service.ts";

function parseDateBound(raw: string, bound: "start" | "end"): Date {
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return new Date(bound === "start" ? `${raw}T00:00:00.000Z` : `${raw}T23:59:59.999Z`);
  }
  return new Date(raw);
}

/**
 * Modul POS (`API_CONTRACTS.md` §3.4):
 * - `GET /pos/master-delta?since=` (P2-06)
 * - `POST /pos/sync/batch` (P3-01, FIFO per-item transaksi independen & idempoten)
 * - `GET /pos/penjualan`, `GET /pos/penjualan/:id`, `POST /pos/penjualan/:id/void`
 * - `GET /pos/pembelian`, `GET /pos/pembelian/:id`
 * - `GET /pos/sesi-kasir`, `POST /pos/sesi-kasir/buka`, `POST /pos/sesi-kasir/:id/tutup`
 */
export const posRoutes = new Elysia({ prefix: "/pos", detail: { tags: ["POS"] } })
  .get("/master-delta", async ({ request, query }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["KASIR", "PENGURUS"], meta, "POS_MASTER_DELTA");

    if (!user.kopdesId) {
      throw new AppError(403, "FORBIDDEN_SCOPE", "Akun tidak terikat pada Kopdes.");
    }

    const params = parseZod(masterDeltaQuerySchema, query);
    const sinceDate = params.since ? new Date(params.since) : null;
    const serverTime = new Date();
    const db = getInternalRwDb();

    const [kopdesRow] = await db
      .select()
      .from(schema.kopdes)
      .where(eq(schema.kopdes.id, user.kopdesId))
      .limit(1);

    if (!kopdesRow) {
      throw new AppError(404, "NOT_FOUND", "Data Kopdes tidak ditemukan.");
    }

    const signedQris = kopdesRow.qrisImagePath
      ? createSignedDownloadToken({
          storagePath: kopdesRow.qrisImagePath,
          userId: user.id,
          disposition: "inline",
          filename: `qris-${kopdesRow.kode.toLowerCase()}.${kopdesRow.qrisImagePath.split(".").pop() ?? "png"}`,
        })
      : null;

    const barangWhere = sinceDate
      ? and(
          eq(schema.barang.kopdesId, kopdesRow.id),
          or(gt(schema.barang.updatedAt, sinceDate), gt(schema.stok.updatedAt, sinceDate)),
        )
      : eq(schema.barang.kopdesId, kopdesRow.id);

    const promoWhere = sinceDate
      ? and(
          eq(schema.promoBarang.kopdesId, kopdesRow.id),
          gt(schema.promoBarang.updatedAt, sinceDate),
        )
      : eq(schema.promoBarang.kopdesId, kopdesRow.id);

    const pemasokWhere = sinceDate
      ? and(eq(schema.pemasok.kopdesId, kopdesRow.id), gt(schema.pemasok.updatedAt, sinceDate))
      : eq(schema.pemasok.kopdesId, kopdesRow.id);

    const [barangRows, promoRows, pemasokRows] = await Promise.all([
      db
        .select({
          barang: schema.barang,
          saldo: schema.stok.saldo,
          stokUpdatedAt: schema.stok.updatedAt,
          satuanBaku: schema.komoditasReferensi.satuanBaku,
        })
        .from(schema.barang)
        .leftJoin(schema.stok, eq(schema.barang.id, schema.stok.barangId))
        .leftJoin(
          schema.komoditasReferensi,
          eq(schema.barang.komoditasReferensiId, schema.komoditasReferensi.id),
        )
        .where(barangWhere)
        .orderBy(asc(schema.barang.kodeSku)),
      db
        .select()
        .from(schema.promoBarang)
        .where(promoWhere)
        .orderBy(asc(schema.promoBarang.barangId), asc(schema.promoBarang.minQty)),
      db.select().from(schema.pemasok).where(pemasokWhere).orderBy(asc(schema.pemasok.kode)),
    ]);

    return ok(
      {
        server_time: serverTime.toISOString(),
        since: sinceDate?.toISOString() ?? null,
        is_full_sync: sinceDate === null,
        public_web_base_url: env.publicWebBaseUrl,
        kopdes: {
          id: kopdesRow.id,
          kode: kopdesRow.kode,
          slug: kopdesRow.slug,
          nama: kopdesRow.nama,
          alamat: kopdesRow.alamat,
          desa_kelurahan: kopdesRow.desaKelurahan,
          kecamatan: kopdesRow.kecamatan,
          kab_kota_kode: kopdesRow.kabKotaKode,
          kab_kota_nama: kopdesRow.kabKotaNama,
          provinsi_kode: kopdesRow.provinsiKode,
          provinsi_nama: kopdesRow.provinsiNama,
          telepon: kopdesRow.telepon,
          zona_waktu: kopdesRow.zonaWaktu,
          qris_nmid: kopdesRow.qrisNmid,
          qris_has_image: Boolean(kopdesRow.qrisImagePath),
          qris_signed_url: signedQris?.url ?? null,
          qris_signed_url_expires_at: signedQris?.expires_at ?? null,
          status: kopdesRow.status,
          updated_at: kopdesRow.updatedAt.toISOString(),
        },
        barang: barangRows.map((r) => {
          const saldoNum = Number(r.saldo ?? 0);
          const minNum = Number(r.barang.stokMinimum);
          return {
            id: r.barang.id,
            kopdes_id: r.barang.kopdesId,
            kode_sku: r.barang.kodeSku,
            barcode: r.barang.barcode,
            nama: r.barang.nama,
            kategori: r.barang.kategori,
            satuan: r.barang.satuan,
            satuan_baku: r.satuanBaku ?? null,
            faktor_konversi_satuan: Number(r.barang.faktorKonversiSatuan),
            harga_beli: r.barang.hargaBeli,
            harga_jual: r.barang.hargaJual,
            teregulasi: r.barang.teregulasi,
            kena_ppn: r.barang.kenaPpn,
            tarif_ppn_persen: Number(r.barang.tarifPpnPersen),
            stok_minimum: minNum,
            stok_saldo: saldoNum,
            stok_status: computeStokStatus(saldoNum, minNum),
            komoditas_referensi_id: r.barang.komoditasReferensiId,
            foto_url: r.barang.fotoUrl,
            is_quick_sku: r.barang.isQuickSku,
            aktif: r.barang.aktif,
            updated_at: r.barang.updatedAt.toISOString(),
            stok_updated_at: r.stokUpdatedAt?.toISOString() ?? r.barang.updatedAt.toISOString(),
          };
        }),
        promo_barang: promoRows.map((p) => ({
          id: p.id,
          kopdes_id: p.kopdesId,
          barang_id: p.barangId,
          nama_label: p.namaLabel,
          jenis: p.jenis,
          min_qty: Number(p.minQty),
          nilai: p.nilai,
          berlaku_mulai: p.berlakuMulai.toISOString(),
          berlaku_selesai: p.berlakuSelesai?.toISOString() ?? null,
          aktif: p.aktif,
          updated_at: p.updatedAt.toISOString(),
        })),
        pemasok: pemasokRows.map((s) => ({
          id: s.id,
          kopdes_id: s.kopdesId,
          kode: s.kode,
          nama: s.nama,
          kontak: s.kontak,
          alamat: s.alamat,
          terverifikasi: s.terverifikasi,
          aktif: s.aktif,
          updated_at: s.updatedAt.toISOString(),
        })),
      },
      requestId,
    );
  })
  .post("/sync/batch", async ({ request, body }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["KASIR"], meta, "POS_SYNC_BATCH");

    const input = parseZod(syncBatchRequestSchema, body);
    const kopdesRow = await getOwnKopdesOrThrow(user);
    const db = getInternalRwDb();
    const perangkatRow = await resolveActivePerangkatPos(db, kopdesRow.id, {
      perangkatId: input.perangkat_id,
      kodePerangkat: input.kode_perangkat,
    });

    const data = await executePosSyncBatch({
      user,
      kopdesRow,
      perangkatRow,
      items: input.items,
      meta,
    });

    return ok(data, requestId);
  })
  .get("/penjualan", async ({ request, query }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["KASIR", "PENGURUS", "PEMERINTAH"], meta, "TRANSAKSI_PENJUALAN");

    const params = parseZod(listPenjualanQuerySchema, query);
    const scopeCond = await resolveScopedKopdesReadCondition(
      user,
      params.kopdes_id,
      meta,
      "TRANSAKSI_PENJUALAN",
    );

    const conditions = [scopeCond];
    if (params.kasir_id) {
      conditions.push(eq(schema.transaksiPenjualan.kasirId, params.kasir_id));
    }
    if (params.sesi_kasir_id) {
      conditions.push(eq(schema.transaksiPenjualan.sesiKasirId, params.sesi_kasir_id));
    }
    if (params.metode_bayar) {
      conditions.push(eq(schema.transaksiPenjualan.metodeBayar, params.metode_bayar));
    }
    if (params.status) {
      conditions.push(eq(schema.transaksiPenjualan.status, params.status));
    }
    if (params.has_override !== undefined) {
      conditions.push(eq(schema.transaksiPenjualan.hasOverride, params.has_override));
    }
    if (params.from) {
      conditions.push(
        gte(schema.transaksiPenjualan.waktuTransaksi, parseDateBound(params.from, "start")),
      );
    }
    if (params.to) {
      conditions.push(
        lte(schema.transaksiPenjualan.waktuTransaksi, parseDateBound(params.to, "end")),
      );
    }
    if (params.q) {
      const like = `%${params.q}%`;
      const cond = or(
        ilike(schema.transaksiPenjualan.nomorTransaksi, like),
        ilike(schema.transaksiPenjualan.referensiPembayaran, like),
        ilike(schema.pengguna.nama, like),
      );
      if (cond) conditions.push(cond);
    }

    const db = getInternalRwDb();
    const whereClause = and(...conditions);
    const offset = (params.page - 1) * params.limit;

    const [totalRow] = await db
      .select({ total: count() })
      .from(schema.transaksiPenjualan)
      .innerJoin(schema.kopdes, eq(schema.transaksiPenjualan.kopdesId, schema.kopdes.id))
      .innerJoin(schema.pengguna, eq(schema.transaksiPenjualan.kasirId, schema.pengguna.id))
      .where(whereClause);

    const rows = await db
      .select({
        trx: schema.transaksiPenjualan,
        kopdesKode: schema.kopdes.kode,
        kopdesNama: schema.kopdes.nama,
        kopdesSlug: schema.kopdes.slug,
        zonaWaktu: schema.kopdes.zonaWaktu,
        kasirNama: schema.pengguna.nama,
        kodePerangkat: schema.perangkatPos.kodePerangkat,
        itemCount: sql<number>`(SELECT COUNT(*) FROM detail_penjualan dp WHERE dp.transaksi_id = ${schema.transaksiPenjualan.id})`,
      })
      .from(schema.transaksiPenjualan)
      .innerJoin(schema.kopdes, eq(schema.transaksiPenjualan.kopdesId, schema.kopdes.id))
      .innerJoin(schema.pengguna, eq(schema.transaksiPenjualan.kasirId, schema.pengguna.id))
      .innerJoin(
        schema.perangkatPos,
        eq(schema.transaksiPenjualan.perangkatId, schema.perangkatPos.id),
      )
      .where(whereClause)
      .orderBy(desc(schema.transaksiPenjualan.waktuTransaksi), desc(schema.transaksiPenjualan.id))
      .limit(params.limit)
      .offset(offset);

    return ok(
      rows.map((r) => ({
        id: r.trx.id,
        nomor_transaksi: r.trx.nomorTransaksi,
        kopdes_id: r.trx.kopdesId,
        kopdes_kode: r.kopdesKode,
        kopdes_nama: r.kopdesNama,
        kopdes_slug: r.kopdesSlug,
        zona_waktu: r.zonaWaktu,
        kasir_id: r.trx.kasirId,
        kasir_nama: r.kasirNama,
        perangkat_id: r.trx.perangkatId,
        kode_perangkat: r.kodePerangkat,
        sesi_kasir_id: r.trx.sesiKasirId,
        waktu_transaksi: r.trx.waktuTransaksi.toISOString(),
        subtotal_normal: r.trx.subtotalNormal,
        total_diskon: r.trx.totalDiskon,
        total_ppn: r.trx.totalPpn,
        total: r.trx.total,
        metode_bayar: r.trx.metodeBayar,
        uang_diterima: r.trx.uangDiterima,
        kembalian: r.trx.kembalian,
        referensi_pembayaran: r.trx.referensiPembayaran,
        has_override: r.trx.hasOverride,
        status: r.trx.status,
        void_alasan: r.trx.voidAlasan,
        void_oleh: r.trx.voidOleh,
        void_waktu: r.trx.voidWaktu ? r.trx.voidWaktu.toISOString() : null,
        created_offline: r.trx.createdOffline,
        synced_at: r.trx.syncedAt.toISOString(),
        item_count: Number(r.itemCount ?? 0),
      })),
      requestId,
      buildPaginationMeta(params.page, params.limit, Number(totalRow?.total ?? 0)),
    );
  })
  .get("/penjualan/:id", async ({ request, params }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(
      user,
      ["KASIR", "PENGURUS", "PEMERINTAH"],
      meta,
      "TRANSAKSI_PENJUALAN",
      params.id,
    );

    const trxId = parseZod(uuidSchema, params.id);
    const db = getInternalRwDb();

    const [found] = await db
      .select({
        trx: schema.transaksiPenjualan,
        kopdes: {
          id: schema.kopdes.id,
          kode: schema.kopdes.kode,
          slug: schema.kopdes.slug,
          nama: schema.kopdes.nama,
          alamat: schema.kopdes.alamat,
          zonaWaktu: schema.kopdes.zonaWaktu,
          provinsiKode: schema.kopdes.provinsiKode,
          kabKotaKode: schema.kopdes.kabKotaKode,
        },
        kasirNama: schema.pengguna.nama,
        kodePerangkat: schema.perangkatPos.kodePerangkat,
      })
      .from(schema.transaksiPenjualan)
      .innerJoin(schema.kopdes, eq(schema.transaksiPenjualan.kopdesId, schema.kopdes.id))
      .innerJoin(schema.pengguna, eq(schema.transaksiPenjualan.kasirId, schema.pengguna.id))
      .innerJoin(
        schema.perangkatPos,
        eq(schema.transaksiPenjualan.perangkatId, schema.perangkatPos.id),
      )
      .where(eq(schema.transaksiPenjualan.id, trxId))
      .limit(1);

    if (!found) {
      throw new AppError(404, "NOT_FOUND", "Transaksi penjualan tidak ditemukan.");
    }

    await assertKopdesScope(user, found.kopdes, meta, "TRANSAKSI_PENJUALAN", found.trx.id);

    const [items, voidByRow, pemasukanRows, auditRows] = await Promise.all([
      db
        .select()
        .from(schema.detailPenjualan)
        .where(eq(schema.detailPenjualan.transaksiId, found.trx.id))
        .orderBy(asc(schema.detailPenjualan.id)),
      found.trx.voidOleh
        ? db
            .select({ id: schema.pengguna.id, nama: schema.pengguna.nama })
            .from(schema.pengguna)
            .where(eq(schema.pengguna.id, found.trx.voidOleh))
            .limit(1)
        : Promise.resolve([]),
      user.role === "PENGURUS" || user.role === "PEMERINTAH"
        ? db
            .select({
              id: schema.pemasukan.id,
              sumber: schema.pemasukan.sumber,
              nominal: schema.pemasukan.nominal,
              tanggal: schema.pemasukan.tanggal,
              entriKoreksi: schema.pemasukan.entriKoreksi,
              alasanKoreksi: schema.pemasukan.alasanKoreksi,
              createdAt: schema.pemasukan.createdAt,
            })
            .from(schema.pemasukan)
            .where(eq(schema.pemasukan.transaksiPenjualanId, found.trx.id))
            .orderBy(asc(schema.pemasukan.createdAt))
        : Promise.resolve([]),
      user.role === "PEMERINTAH"
        ? db
            .select({
              id: schema.auditTrail.id,
              aksi: schema.auditTrail.aksi,
              peran: schema.auditTrail.peran,
              penggunaId: schema.auditTrail.penggunaId,
              nilaiSebelum: schema.auditTrail.nilaiSebelum,
              nilaiSesudah: schema.auditTrail.nilaiSesudah,
              waktu: schema.auditTrail.waktu,
            })
            .from(schema.auditTrail)
            .where(
              and(
                eq(schema.auditTrail.objekTipe, "TRANSAKSI_PENJUALAN"),
                eq(schema.auditTrail.objekId, found.trx.id),
              ),
            )
            .orderBy(desc(schema.auditTrail.waktu))
        : Promise.resolve([]),
    ]);

    return ok(
      {
        id: found.trx.id,
        nomor_transaksi: found.trx.nomorTransaksi,
        kopdes_id: found.trx.kopdesId,
        kopdes: {
          id: found.kopdes.id,
          kode: found.kopdes.kode,
          slug: found.kopdes.slug,
          nama: found.kopdes.nama,
          alamat: found.kopdes.alamat,
          zona_waktu: found.kopdes.zonaWaktu,
        },
        kasir_id: found.trx.kasirId,
        kasir_nama: found.kasirNama,
        perangkat_id: found.trx.perangkatId,
        kode_perangkat: found.kodePerangkat,
        sesi_kasir_id: found.trx.sesiKasirId,
        waktu_transaksi: found.trx.waktuTransaksi.toISOString(),
        subtotal_normal: found.trx.subtotalNormal,
        total_diskon: found.trx.totalDiskon,
        total_ppn: found.trx.totalPpn,
        total: found.trx.total,
        metode_bayar: found.trx.metodeBayar,
        uang_diterima: found.trx.uangDiterima,
        kembalian: found.trx.kembalian,
        referensi_pembayaran: found.trx.referensiPembayaran,
        has_override: found.trx.hasOverride,
        status: found.trx.status,
        void_alasan: found.trx.voidAlasan,
        void_oleh: found.trx.voidOleh,
        void_oleh_nama: voidByRow[0]?.nama ?? null,
        void_waktu: found.trx.voidWaktu ? found.trx.voidWaktu.toISOString() : null,
        created_offline: found.trx.createdOffline,
        synced_at: found.trx.syncedAt.toISOString(),
        items: items.map((d) => ({
          id: d.id,
          barang_id: d.barangId,
          kode_sku_snapshot: d.kodeSkuSnapshot,
          nama_barang_snapshot: d.namaBarangSnapshot,
          satuan_snapshot: d.satuanSnapshot,
          teregulasi_snapshot: d.teregulasiSnapshot,
          jumlah: Number(d.jumlah),
          harga_standar: d.hargaStandar,
          promo_id: d.promoId,
          promo_label_snapshot: d.promoLabelSnapshot,
          diskon_satuan: d.diskonSatuan,
          harga_jual_snapshot: d.hargaJualSnapshot,
          tarif_ppn_persen: Number(d.tarifPpnPersen),
          nominal_ppn: d.nominalPpn,
          subtotal: d.subtotal,
          is_override: d.isOverride,
          alasan_override: d.alasanOverride,
        })),
        pemasukan: pemasukanRows.map((p) => ({
          id: p.id,
          sumber: p.sumber,
          nominal: p.nominal,
          tanggal: p.tanggal,
          entri_koreksi: p.entriKoreksi,
          alasan_koreksi: p.alasanKoreksi,
          created_at: p.createdAt.toISOString(),
        })),
        audit_trail: auditRows.map((a) => ({
          id: a.id,
          aksi: a.aksi,
          peran: a.peran,
          pengguna_id: a.penggunaId,
          nilai_sebelum: a.nilaiSebelum,
          nilai_sesudah: a.nilaiSesudah,
          waktu: a.waktu.toISOString(),
        })),
      },
      requestId,
    );
  })
  .post("/penjualan/:id/void", async ({ request, params, body }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["KASIR", "PENGURUS"], meta, "TRANSAKSI_PENJUALAN", params.id);

    const trxId = parseZod(uuidSchema, params.id);
    const input = parseZod(voidPenjualanBodySchema, body);
    const db = getInternalRwDb();

    const [found] = await db
      .select({
        id: schema.transaksiPenjualan.id,
        kopdes: {
          id: schema.kopdes.id,
          zonaWaktu: schema.kopdes.zonaWaktu,
          provinsiKode: schema.kopdes.provinsiKode,
          kabKotaKode: schema.kopdes.kabKotaKode,
        },
      })
      .from(schema.transaksiPenjualan)
      .innerJoin(schema.kopdes, eq(schema.transaksiPenjualan.kopdesId, schema.kopdes.id))
      .where(eq(schema.transaksiPenjualan.id, trxId))
      .limit(1);

    if (!found) {
      throw new AppError(404, "NOT_FOUND", "Transaksi penjualan tidak ditemukan.");
    }

    await assertKopdesScope(user, found.kopdes, meta, "TRANSAKSI_PENJUALAN", found.id);

    const now = new Date();
    const result = await db.transaction((tx) =>
      performVoidPenjualanTx(tx, {
        transaksiId: trxId,
        kopdesRow: found.kopdes,
        alasan: input.alasan,
        user: { id: user.id, role: user.role },
        meta,
        waktuVoid: now,
        idempotentIfAlreadyVoid: false,
      }),
    );

    return ok(
      {
        id: result.transaksi.id,
        nomor_transaksi: result.transaksi.nomorTransaksi,
        status: result.transaksi.status,
        void_alasan: result.transaksi.voidAlasan,
        void_oleh: result.transaksi.voidOleh,
        void_waktu: result.transaksi.voidWaktu?.toISOString() ?? now.toISOString(),
        koreksi_pemasukan_id: result.koreksiPemasukanId,
        restored_items: result.restoredItems,
      },
      requestId,
    );
  })
  .get("/pembelian", async ({ request, query }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["KASIR", "PENGURUS", "PEMERINTAH"], meta, "PEMBELIAN");

    const params = parseZod(listPembelianQuerySchema, query);
    const scopeCond = await resolveScopedKopdesReadCondition(
      user,
      params.kopdes_id,
      meta,
      "PEMBELIAN",
    );

    const conditions = [scopeCond];
    if (params.pemasok_id) {
      conditions.push(eq(schema.pembelian.pemasokId, params.pemasok_id));
    }
    if (params.sesi_kasir_id) {
      conditions.push(eq(schema.pembelian.sesiKasirId, params.sesi_kasir_id));
    }
    if (params.sumber_bayar) {
      conditions.push(eq(schema.pembelian.sumberBayar, params.sumber_bayar));
    }
    if (params.status_bukti) {
      conditions.push(eq(schema.pembelian.statusBukti, params.status_bukti));
    }
    if (params.status_verifikasi) {
      conditions.push(
        sql`EXISTS (SELECT 1 FROM bukti_transaksi bt WHERE bt.pembelian_id = ${schema.pembelian.id} AND bt.status_verifikasi = ${params.status_verifikasi})`,
      );
    }
    if (params.from) {
      conditions.push(gte(schema.pembelian.waktuPembelian, parseDateBound(params.from, "start")));
    }
    if (params.to) {
      conditions.push(lte(schema.pembelian.waktuPembelian, parseDateBound(params.to, "end")));
    }
    if (params.q) {
      const like = `%${params.q}%`;
      const cond = or(
        ilike(schema.pembelian.nomorPembelian, like),
        ilike(schema.pembelian.nomorNotaPemasok, like),
        ilike(schema.pemasok.nama, like),
      );
      if (cond) conditions.push(cond);
    }

    const db = getInternalRwDb();
    const whereClause = and(...conditions);
    const offset = (params.page - 1) * params.limit;

    const [totalRow] = await db
      .select({ total: count() })
      .from(schema.pembelian)
      .innerJoin(schema.kopdes, eq(schema.pembelian.kopdesId, schema.kopdes.id))
      .innerJoin(schema.pemasok, eq(schema.pembelian.pemasokId, schema.pemasok.id))
      .where(whereClause);

    const rows = await db
      .select({
        pembelian: schema.pembelian,
        kopdesKode: schema.kopdes.kode,
        kopdesNama: schema.kopdes.nama,
        pemasokKode: schema.pemasok.kode,
        pemasokNama: schema.pemasok.nama,
        pemasokTerverifikasi: schema.pemasok.terverifikasi,
        kasirNama: schema.pengguna.nama,
        kodePerangkat: schema.perangkatPos.kodePerangkat,
        itemCount: sql<number>`(SELECT COUNT(*) FROM detail_pembelian dp WHERE dp.pembelian_id = ${schema.pembelian.id})`,
        hasMarginTipis: sql<boolean>`EXISTS (SELECT 1 FROM detail_pembelian dp WHERE dp.pembelian_id = ${schema.pembelian.id} AND dp.is_margin_tipis = true)`,
      })
      .from(schema.pembelian)
      .innerJoin(schema.kopdes, eq(schema.pembelian.kopdesId, schema.kopdes.id))
      .innerJoin(schema.pemasok, eq(schema.pembelian.pemasokId, schema.pemasok.id))
      .innerJoin(schema.pengguna, eq(schema.pembelian.kasirId, schema.pengguna.id))
      .innerJoin(schema.perangkatPos, eq(schema.pembelian.perangkatId, schema.perangkatPos.id))
      .where(whereClause)
      .orderBy(desc(schema.pembelian.waktuPembelian), desc(schema.pembelian.id))
      .limit(params.limit)
      .offset(offset);

    const pembelianIds = rows.map((r) => r.pembelian.id);
    const buktiSummaryMap = new Map<
      string,
      { count: number; statusVerifikasi: string | null; latestCatatan: string | null }
    >();

    if (pembelianIds.length > 0) {
      const buktiRows = await db
        .select({
          pembelianId: schema.buktiTransaksi.pembelianId,
          statusVerifikasi: schema.buktiTransaksi.statusVerifikasi,
          catatanVerifikasi: schema.buktiTransaksi.catatanVerifikasi,
          createdAt: schema.buktiTransaksi.createdAt,
        })
        .from(schema.buktiTransaksi)
        .where(inArray(schema.buktiTransaksi.pembelianId, pembelianIds))
        .orderBy(desc(schema.buktiTransaksi.createdAt));

      for (const b of buktiRows) {
        if (!b.pembelianId) continue;
        const curr = buktiSummaryMap.get(b.pembelianId);
        if (!curr) {
          buktiSummaryMap.set(b.pembelianId, {
            count: 1,
            statusVerifikasi: b.statusVerifikasi,
            latestCatatan: b.catatanVerifikasi,
          });
        } else {
          curr.count += 1;
        }
      }
    }

    return ok(
      rows.map((r) => {
        const bSum = buktiSummaryMap.get(r.pembelian.id);
        return {
          id: r.pembelian.id,
          nomor_pembelian: r.pembelian.nomorPembelian,
          kopdes_id: r.pembelian.kopdesId,
          kopdes_kode: r.kopdesKode,
          kopdes_nama: r.kopdesNama,
          pemasok_id: r.pembelian.pemasokId,
          pemasok_kode: r.pemasokKode,
          pemasok_nama: r.pemasokNama,
          pemasok_terverifikasi: r.pemasokTerverifikasi,
          kasir_id: r.pembelian.kasirId,
          kasir_nama: r.kasirNama,
          perangkat_id: r.pembelian.perangkatId,
          kode_perangkat: r.kodePerangkat,
          sesi_kasir_id: r.pembelian.sesiKasirId,
          nomor_nota_pemasok: r.pembelian.nomorNotaPemasok,
          waktu_pembelian: r.pembelian.waktuPembelian.toISOString(),
          total: r.pembelian.total,
          sumber_bayar: r.pembelian.sumberBayar,
          status_bukti: r.pembelian.statusBukti,
          status_verifikasi_bukti: bSum?.statusVerifikasi ?? null,
          catatan_verifikasi_bukti: bSum?.latestCatatan ?? null,
          bukti_count: bSum?.count ?? 0,
          item_count: Number(r.itemCount ?? 0),
          is_margin_tipis: Boolean(r.hasMarginTipis),
          catatan: r.pembelian.catatan,
          created_offline: r.pembelian.createdOffline,
          synced_at: r.pembelian.syncedAt.toISOString(),
        };
      }),
      requestId,
      buildPaginationMeta(params.page, params.limit, Number(totalRow?.total ?? 0)),
    );
  })
  .get("/pembelian/:id", async ({ request, params }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["KASIR", "PENGURUS", "PEMERINTAH"], meta, "PEMBELIAN", params.id);

    const pembelianId = parseZod(uuidSchema, params.id);
    const db = getInternalRwDb();

    const [found] = await db
      .select({
        pembelian: schema.pembelian,
        kopdes: {
          id: schema.kopdes.id,
          kode: schema.kopdes.kode,
          nama: schema.kopdes.nama,
          zonaWaktu: schema.kopdes.zonaWaktu,
          provinsiKode: schema.kopdes.provinsiKode,
          kabKotaKode: schema.kopdes.kabKotaKode,
        },
        pemasok: {
          id: schema.pemasok.id,
          kode: schema.pemasok.kode,
          nama: schema.pemasok.nama,
          kontak: schema.pemasok.kontak,
          terverifikasi: schema.pemasok.terverifikasi,
        },
        kasirNama: schema.pengguna.nama,
        kodePerangkat: schema.perangkatPos.kodePerangkat,
      })
      .from(schema.pembelian)
      .innerJoin(schema.kopdes, eq(schema.pembelian.kopdesId, schema.kopdes.id))
      .innerJoin(schema.pemasok, eq(schema.pembelian.pemasokId, schema.pemasok.id))
      .innerJoin(schema.pengguna, eq(schema.pembelian.kasirId, schema.pengguna.id))
      .innerJoin(schema.perangkatPos, eq(schema.pembelian.perangkatId, schema.perangkatPos.id))
      .where(eq(schema.pembelian.id, pembelianId))
      .limit(1);

    if (!found) {
      throw new AppError(404, "NOT_FOUND", "Data pembelian barang masuk tidak ditemukan.");
    }

    await assertKopdesScope(user, found.kopdes, meta, "PEMBELIAN", found.pembelian.id);

    const [detailRows, buktiRows, pengeluaranRows] = await Promise.all([
      db
        .select({
          detail: schema.detailPembelian,
          kodeSku: schema.barang.kodeSku,
          namaBarang: schema.barang.nama,
          satuan: schema.barang.satuan,
          teregulasi: schema.barang.teregulasi,
        })
        .from(schema.detailPembelian)
        .innerJoin(schema.barang, eq(schema.detailPembelian.barangId, schema.barang.id))
        .where(eq(schema.detailPembelian.pembelianId, found.pembelian.id))
        .orderBy(asc(schema.detailPembelian.id)),
      db
        .select()
        .from(schema.buktiTransaksi)
        .where(eq(schema.buktiTransaksi.pembelianId, found.pembelian.id))
        .orderBy(desc(schema.buktiTransaksi.createdAt)),
      user.role === "PENGURUS" || user.role === "PEMERINTAH"
        ? db
            .select({
              id: schema.pengeluaran.id,
              kategori: schema.pengeluaran.kategori,
              nominal: schema.pengeluaran.nominal,
              tanggal: schema.pengeluaran.tanggal,
              statusBukti: schema.pengeluaran.statusBukti,
              sumberBayar: schema.pengeluaran.sumberBayar,
            })
            .from(schema.pengeluaran)
            .where(
              and(
                eq(schema.pengeluaran.pembelianId, found.pembelian.id),
                eq(schema.pengeluaran.entriKoreksi, false),
              ),
            )
            .limit(1)
        : Promise.resolve([]),
    ]);

    const items = detailRows.map((r) => ({
      id: r.detail.id,
      barang_id: r.detail.barangId,
      kode_sku: r.kodeSku,
      nama_barang: r.namaBarang,
      satuan: r.satuan,
      teregulasi: r.teregulasi,
      jumlah: Number(r.detail.jumlah),
      harga_beli_satuan: r.detail.hargaBeliSatuan,
      harga_beli_sebelumnya: r.detail.hargaBeliSebelumnya,
      delta_harga_beli:
        r.detail.hargaBeliSebelumnya !== null
          ? r.detail.hargaBeliSatuan - r.detail.hargaBeliSebelumnya
          : null,
      harga_jual_saat_itu: r.detail.hargaJualSaatItu,
      sisa_margin: r.detail.hargaJualSaatItu - r.detail.hargaBeliSatuan,
      is_margin_tipis: r.detail.isMarginTipis,
      subtotal: r.detail.subtotal,
    }));

    const bukti = buktiRows.map((b) => {
      const signed = createSignedDownloadToken({
        storagePath: b.storagePath,
        userId: user.id,
        disposition: "inline",
        filename: b.originalFilename,
      });
      return {
        id: b.id,
        jenis: b.jenis,
        original_filename: b.originalFilename,
        mime_type: b.mimeType,
        size_bytes: b.sizeBytes,
        sha256_checksum: b.sha256Checksum,
        status_verifikasi: b.statusVerifikasi,
        catatan_verifikasi: b.catatanVerifikasi,
        waktu_verifikasi: b.waktuVerifikasi ? b.waktuVerifikasi.toISOString() : null,
        preview_url: signed.url,
        preview_expires_at: signed.expires_at,
        created_at: b.createdAt.toISOString(),
      };
    });

    return ok(
      {
        id: found.pembelian.id,
        nomor_pembelian: found.pembelian.nomorPembelian,
        kopdes_id: found.pembelian.kopdesId,
        kopdes_kode: found.kopdes.kode,
        kopdes_nama: found.kopdes.nama,
        zona_waktu: found.kopdes.zonaWaktu,
        pemasok: found.pemasok,
        kasir_id: found.pembelian.kasirId,
        kasir_nama: found.kasirNama,
        perangkat_id: found.pembelian.perangkatId,
        kode_perangkat: found.kodePerangkat,
        sesi_kasir_id: found.pembelian.sesiKasirId,
        nomor_nota_pemasok: found.pembelian.nomorNotaPemasok,
        waktu_pembelian: found.pembelian.waktuPembelian.toISOString(),
        total: found.pembelian.total,
        sumber_bayar: found.pembelian.sumberBayar,
        status_bukti: found.pembelian.statusBukti,
        status_verifikasi_bukti: bukti[0]?.status_verifikasi ?? null,
        catatan_verifikasi_bukti: bukti[0]?.catatan_verifikasi ?? null,
        is_margin_tipis: items.some((i) => i.is_margin_tipis),
        catatan: found.pembelian.catatan,
        created_offline: found.pembelian.createdOffline,
        synced_at: found.pembelian.syncedAt.toISOString(),
        pengeluaran: pengeluaranRows[0]
          ? {
              id: pengeluaranRows[0].id,
              kategori: pengeluaranRows[0].kategori,
              nominal: pengeluaranRows[0].nominal,
              tanggal: pengeluaranRows[0].tanggal,
              status_bukti: pengeluaranRows[0].statusBukti,
              sumber_bayar: pengeluaranRows[0].sumberBayar,
            }
          : null,
        items,
        bukti,
      },
      requestId,
    );
  })
  .get("/sesi-kasir", async ({ request, query }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["KASIR", "PENGURUS", "PEMERINTAH"], meta, "SESI_KASIR");

    const params = parseZod(listSesiKasirQuerySchema, query);
    const scopeCond = await resolveScopedKopdesReadCondition(
      user,
      params.kopdes_id,
      meta,
      "SESI_KASIR",
    );

    const conditions = [scopeCond];
    if (params.kasir_id) {
      conditions.push(eq(schema.sesiKasir.kasirId, params.kasir_id));
    }
    if (params.status) {
      conditions.push(eq(schema.sesiKasir.status, params.status));
    }
    if (params.from) {
      conditions.push(gte(schema.sesiKasir.waktuBuka, parseDateBound(params.from, "start")));
    }
    if (params.to) {
      conditions.push(lte(schema.sesiKasir.waktuBuka, parseDateBound(params.to, "end")));
    }

    const db = getInternalRwDb();
    const whereClause = and(...conditions);
    const offset = (params.page - 1) * params.limit;

    const [totalRow] = await db
      .select({ total: count() })
      .from(schema.sesiKasir)
      .innerJoin(schema.kopdes, eq(schema.sesiKasir.kopdesId, schema.kopdes.id))
      .where(whereClause);

    const rows = await db
      .select({
        sesi: schema.sesiKasir,
        kasirNama: schema.pengguna.nama,
        kodePerangkat: schema.perangkatPos.kodePerangkat,
        perangkatNama: schema.perangkatPos.nama,
      })
      .from(schema.sesiKasir)
      .innerJoin(schema.kopdes, eq(schema.sesiKasir.kopdesId, schema.kopdes.id))
      .innerJoin(schema.pengguna, eq(schema.sesiKasir.kasirId, schema.pengguna.id))
      .innerJoin(schema.perangkatPos, eq(schema.sesiKasir.perangkatId, schema.perangkatPos.id))
      .where(whereClause)
      .orderBy(desc(schema.sesiKasir.waktuBuka), desc(schema.sesiKasir.id))
      .limit(params.limit)
      .offset(offset);

    return ok(
      rows.map((r) =>
        formatSesiKasirDto(r.sesi, {
          kasirNama: r.kasirNama,
          kodePerangkat: r.kodePerangkat,
          perangkatNama: r.perangkatNama,
        }),
      ),
      requestId,
      buildPaginationMeta(params.page, params.limit, Number(totalRow?.total ?? 0)),
    );
  })
  .post("/sesi-kasir/buka", async ({ request, body, set }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["KASIR"], meta, "SESI_KASIR");

    const input = parseZod(openSesiBodySchema, body);
    const kopdesRow = await getOwnKopdesOrThrow(user);
    const db = getInternalRwDb();
    const perangkatRow = await resolveActivePerangkatPos(db, kopdesRow.id, {
      perangkatId: input.perangkat_id,
      kodePerangkat: input.kode_perangkat,
    });

    const now = new Date();
    const sesiId = input.id ?? generateUuidV7(now.getTime());
    const waktuBuka = input.waktu_buka ? new Date(input.waktu_buka) : now;

    const result = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(schema.sesiKasir)
        .where(eq(schema.sesiKasir.id, sesiId))
        .limit(1);

      if (existing) {
        if (existing.kopdesId !== kopdesRow.id) {
          throw new AppError(409, "DUPLICATE_RESOURCE", "ID sesi kasir sudah digunakan.");
        }
        return { row: existing, duplicate: true };
      }

      const [created] = await tx
        .insert(schema.sesiKasir)
        .values({
          id: sesiId,
          kopdesId: kopdesRow.id,
          kasirId: user.id,
          perangkatId: perangkatRow.id,
          waktuBuka,
          modalAwal: input.modal_awal,
          totalTunaiPenjualan: 0,
          totalQrisPenjualan: 0,
          totalPembelianLaci: 0,
          kasEkspektasi: input.modal_awal,
          catatan: input.catatan ?? null,
          status: "TERBUKA",
          syncedAt: now,
        })
        .returning();

      if (!created) {
        throw new AppError(500, "INTERNAL_ERROR", "Gagal membuka sesi kasir.");
      }

      await writeAuditTrail(tx, {
        penggunaId: user.id,
        peran: user.role,
        kopdesId: kopdesRow.id,
        aksi: "CREATE",
        objekTipe: "SESI_KASIR",
        objekId: created.id,
        nilaiSesudah: {
          perangkat_id: perangkatRow.id,
          kode_perangkat: perangkatRow.kodePerangkat,
          modal_awal: created.modalAwal,
          waktu_buka: created.waktuBuka.toISOString(),
        },
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      return { row: created, duplicate: false };
    });

    set.status = result.duplicate ? 200 : 201;
    return ok(
      formatSesiKasirDto(result.row, {
        kodePerangkat: perangkatRow.kodePerangkat,
        perangkatNama: perangkatRow.nama,
      }),
      requestId,
    );
  })
  .post("/sesi-kasir/:id/tutup", async ({ request, params, body }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["KASIR"], meta, "SESI_KASIR", params.id);

    const sesiId = parseZod(uuidSchema, params.id);
    const input = parseZod(closeSesiBodySchema, body);
    const db = getInternalRwDb();

    const [found] = await db
      .select({
        id: schema.sesiKasir.id,
        kasirId: schema.sesiKasir.kasirId,
        kopdes: {
          id: schema.kopdes.id,
          provinsiKode: schema.kopdes.provinsiKode,
          kabKotaKode: schema.kopdes.kabKotaKode,
        },
      })
      .from(schema.sesiKasir)
      .innerJoin(schema.kopdes, eq(schema.sesiKasir.kopdesId, schema.kopdes.id))
      .where(eq(schema.sesiKasir.id, sesiId))
      .limit(1);

    if (!found) {
      throw new AppError(404, "NOT_FOUND", "Sesi kasir tidak ditemukan.");
    }

    await assertKopdesScope(user, found.kopdes, meta, "SESI_KASIR", found.id);

    const now = new Date();
    const waktuTutup = input.waktu_tutup ? new Date(input.waktu_tutup) : now;

    const closed = await db.transaction(async (tx) => {
      const [sesi] = await tx
        .select()
        .from(schema.sesiKasir)
        .where(eq(schema.sesiKasir.id, sesiId))
        .for("update");

      if (!sesi) {
        throw new AppError(404, "NOT_FOUND", "Sesi kasir tidak ditemukan.");
      }
      if (sesi.status === "DITUTUP") {
        throw new AppError(409, "INVALID_STATE_TRANSITION", "Sesi kasir sudah ditutup sebelumnya.");
      }

      const selisihKas = input.kas_aktual - sesi.kasEkspektasi;
      const [updated] = await tx
        .update(schema.sesiKasir)
        .set({
          waktuTutup,
          kasAktual: input.kas_aktual,
          selisihKas,
          catatan: input.catatan !== undefined ? input.catatan : sesi.catatan,
          status: "DITUTUP",
          syncedAt: now,
        })
        .where(eq(schema.sesiKasir.id, sesi.id))
        .returning();

      if (!updated) {
        throw new AppError(500, "INTERNAL_ERROR", "Gagal menutup sesi kasir.");
      }

      await writeAuditTrail(tx, {
        penggunaId: user.id,
        peran: user.role,
        kopdesId: found.kopdes.id,
        aksi: "UPDATE",
        objekTipe: "SESI_KASIR",
        objekId: updated.id,
        nilaiSebelum: {
          status: sesi.status,
          kas_ekspektasi: sesi.kasEkspektasi,
        },
        nilaiSesudah: {
          status: "DITUTUP",
          waktu_tutup: waktuTutup.toISOString(),
          kas_ekspektasi: updated.kasEkspektasi,
          kas_aktual: updated.kasAktual,
          selisih_kas: updated.selisihKas,
          catatan: updated.catatan,
        },
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      return updated;
    });

    return ok(formatSesiKasirDto(closed), requestId);
  });
