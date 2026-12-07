import type {
  JenisPromo,
  MetodeBayar,
  StatusBukti,
  StatusPenjualan,
  StatusSesi,
  StatusSinkron,
  StatusVerifikasi,
  SumberBayar,
  SyncEntityType,
  ZonaWaktu,
} from "@kopdes/shared/enums";
import {
  formatDateCompactKopdes,
  generateNomorPembelian,
  generateNomorTransaksi,
  generateUuidV7,
} from "@kopdes/shared/format";
import {
  type PromoRuleInput,
  cekMarginTipis,
  hitungPpn,
  hitungPromoGrosir,
} from "@kopdes/shared/rules";
import { asc, desc, eq, inArray } from "drizzle-orm";
import { POS_CONFIG } from "../config";
import type {
  CartComputedItem,
  CartRawItem,
  CartSummary,
  LocalBarang,
  LocalDetailPembelian,
  LocalDetailPenjualan,
  LocalKopdesProfile,
  LocalPemasok,
  LocalPembelian,
  LocalPenjualan,
  LocalPromoBarang,
  LocalSesiKasir,
  LocalStokOpname,
  MasterDeltaResponseDto,
  PhotoUploadQueueRow,
  PosUserSession,
  SyncOutboxRow,
} from "../types";
import type { PosDrizzleDb } from "./adapter";
import {
  localBarang,
  localCounters,
  localDetailPembelian,
  localDetailPenjualan,
  localKopdesProfile,
  localPemasok,
  localPembelian,
  localPenjualan,
  localPromoBarang,
  localSesiKasir,
  localStokOpname,
  photoUploadQueue,
  syncOutbox,
} from "./schema";

function round3(value: number): number {
  return Math.round((value + Number.EPSILON) * 1000) / 1000;
}

// =============================================================================
// Pure Cart Evaluation (BR-17 non-stackable promo/grosir + PPN + HET lock)
// =============================================================================

export function evaluateCart(params: {
  rawItems: readonly CartRawItem[];
  barangList: readonly LocalBarang[];
  promoList: readonly LocalPromoBarang[];
  now?: Date;
}): CartSummary {
  const now = params.now ?? new Date();
  const barangMap = new Map(params.barangList.map((b) => [b.id, b]));
  const promosByBarang = new Map<string, PromoRuleInput[]>();

  for (const p of params.promoList) {
    if (!p.aktif) continue;
    const arr = promosByBarang.get(p.barangId) ?? [];
    arr.push({
      id: p.id,
      namaLabel: p.namaLabel,
      jenis: p.jenis,
      minQty: p.minQty,
      nilai: p.nilai,
      berlakuMulai: new Date(p.berlakuMulai),
      berlakuSelesai: p.berlakuSelesai ? new Date(p.berlakuSelesai) : null,
      aktif: p.aktif,
    });
    promosByBarang.set(p.barangId, arr);
  }

  const items: CartComputedItem[] = [];
  let totalUnits = 0;
  let subtotalNormal = 0;
  let totalDiskon = 0;
  let totalAfterDiscount = 0;
  let totalPpn = 0;
  let hasPpnItems = false;
  let hasOverride = false;

  for (const raw of params.rawItems) {
    const barang = barangMap.get(raw.barangId);
    if (!barang || raw.jumlah <= 0) continue;

    const jumlah = round3(raw.jumlah);
    const hargaStandar = barang.hargaJual;
    // BR-03 & BR-05: Override TIDAK pernah berlaku pada barang teregulasi (HET)
    const allowOverride = !barang.teregulasi && raw.isOverride && raw.overrideHarga !== null;

    let promoId: string | null = null;
    let promoLabel: string | null = null;
    let diskonSatuan = 0;
    let hargaFinalSatuan = hargaStandar;
    let upsellHint: string | null = null;

    if (allowOverride && raw.overrideHarga !== null) {
      hargaFinalSatuan = Math.max(0, Math.round(raw.overrideHarga));
      diskonSatuan = Math.max(0, hargaStandar - hargaFinalSatuan);
      hasOverride = true;
    } else {
      const promoEval = hitungPromoGrosir({
        hargaStandar,
        jumlah,
        teregulasi: barang.teregulasi,
        satuan: barang.satuan,
        promos: promosByBarang.get(barang.id) ?? [],
        now,
      });
      hargaFinalSatuan = promoEval.hargaFinalSatuan;
      diskonSatuan = promoEval.diskonSatuan;
      promoId = promoEval.promoTerpilih?.id ?? null;
      promoLabel = promoEval.promoTerpilih?.namaLabel ?? null;
      upsellHint = promoEval.upsellHint;
    }

    const lineNormal = Math.round(hargaStandar * jumlah);
    const lineAfterDiscount = Math.round(hargaFinalSatuan * jumlah);
    const lineDiskon = Math.max(0, lineNormal - lineAfterDiscount);
    const tarifPpnPersen = barang.kenaPpn ? barang.tarifPpnPersen : 0;
    const nominalPpn = hitungPpn(lineAfterDiscount, tarifPpnPersen);

    if (tarifPpnPersen > 0) hasPpnItems = true;
    totalUnits = round3(totalUnits + jumlah);
    subtotalNormal += lineNormal;
    totalDiskon += lineDiskon;
    totalAfterDiscount += lineAfterDiscount;
    totalPpn += nominalPpn;

    items.push({
      barang,
      jumlah,
      hargaStandar,
      promoId,
      promoLabel,
      diskonSatuan,
      hargaFinalSatuan,
      tarifPpnPersen,
      nominalPpn,
      lineNormal,
      lineAfterDiscount,
      lineDiskon,
      isOverride: allowOverride,
      alasanOverride: allowOverride ? (raw.alasanOverride?.trim() ?? null) : null,
      upsellHint,
      exceedsStock: jumlah > barang.stokSaldoLokal,
    });
  }

  const negativeStockItems = items.filter((i) => i.exceedsStock);

  return {
    items,
    totalSku: items.length,
    totalUnits,
    subtotalNormal,
    totalDiskon,
    totalAfterDiscount,
    totalPpn,
    total: totalAfterDiscount + totalPpn,
    hasPpnItems,
    hasOverride,
    hasNegativeStockRisk: negativeStockItems.length > 0,
    negativeStockItems,
  };
}

// =============================================================================
// Mappers
// =============================================================================

function mapKopdes(row: typeof localKopdesProfile.$inferSelect): LocalKopdesProfile {
  return {
    id: row.id,
    kode: row.kode,
    slug: row.slug,
    nama: row.nama,
    alamat: row.alamat,
    desaKelurahan: row.desaKelurahan,
    kecamatan: row.kecamatan,
    kabKotaNama: row.kabKotaNama,
    provinsiNama: row.provinsiNama,
    telepon: row.telepon,
    zonaWaktu: row.zonaWaktu as ZonaWaktu,
    qrisLocalUri: row.qrisLocalUri,
    qrisSignedUrl: row.qrisSignedUrl,
    qrisNmid: row.qrisNmid,
    publicWebBaseUrl: row.publicWebBaseUrl,
    lastSyncAt: row.lastSyncAt,
    updatedAt: row.updatedAt,
  };
}

function mapBarang(row: typeof localBarang.$inferSelect): LocalBarang {
  return {
    id: row.id,
    kodeSku: row.kodeSku,
    barcode: row.barcode,
    nama: row.nama,
    kategori: row.kategori,
    satuan: row.satuan,
    faktorKonversiSatuan: row.faktorKonversiSatuan,
    hargaBeli: row.hargaBeli,
    hargaJual: row.hargaJual,
    teregulasi: Boolean(row.teregulasi),
    kenaPpn: Boolean(row.kenaPpn),
    tarifPpnPersen: row.tarifPpnPersen,
    stokMinimum: row.stokMinimum,
    stokSaldoLokal: round3(row.stokSaldoLokal),
    fotoUrl: row.fotoUrl,
    fotoLocalUri: row.fotoLocalUri,
    isQuickSku: Boolean(row.isQuickSku),
    aktif: Boolean(row.aktif),
    updatedAt: row.updatedAt,
  };
}

function mapPromo(row: typeof localPromoBarang.$inferSelect): LocalPromoBarang {
  return {
    id: row.id,
    barangId: row.barangId,
    namaLabel: row.namaLabel,
    jenis: row.jenis as JenisPromo,
    minQty: row.minQty,
    nilai: row.nilai,
    berlakuMulai: row.berlakuMulai,
    berlakuSelesai: row.berlakuSelesai,
    aktif: Boolean(row.aktif),
    updatedAt: row.updatedAt,
  };
}

function mapPemasok(row: typeof localPemasok.$inferSelect): LocalPemasok {
  return {
    id: row.id,
    kode: row.kode,
    nama: row.nama,
    kontak: row.kontak,
    alamat: row.alamat,
    terverifikasi: Boolean(row.terverifikasi),
    aktif: Boolean(row.aktif),
    updatedAt: row.updatedAt,
  };
}

function mapSesi(row: typeof localSesiKasir.$inferSelect): LocalSesiKasir {
  return {
    id: row.id,
    kopdesId: row.kopdesId,
    kasirId: row.kasirId,
    kasirNama: row.kasirNama,
    perangkatId: row.perangkatId,
    kodePerangkat: row.kodePerangkat,
    waktuBuka: row.waktuBuka,
    waktuTutup: row.waktuTutup,
    modalAwal: row.modalAwal,
    totalTunaiPenjualan: row.totalTunaiPenjualan,
    totalQrisPenjualan: row.totalQrisPenjualan,
    totalPembelianLaci: row.totalPembelianLaci,
    kasEkspektasi: row.kasEkspektasi,
    kasAktual: row.kasAktual,
    selisihKas: row.selisihKas,
    catatan: row.catatan,
    status: row.status as StatusSesi,
    statusSinkron: row.statusSinkron as StatusSinkron,
    syncError: row.syncError,
  };
}

function mapPenjualan(row: typeof localPenjualan.$inferSelect): LocalPenjualan {
  return {
    id: row.id,
    nomorTransaksi: row.nomorTransaksi,
    kopdesId: row.kopdesId,
    kasirId: row.kasirId,
    kasirNama: row.kasirNama,
    perangkatId: row.perangkatId,
    kodePerangkat: row.kodePerangkat,
    sesiKasirId: row.sesiKasirId,
    waktuTransaksi: row.waktuTransaksi,
    subtotalNormal: row.subtotalNormal,
    totalDiskon: row.totalDiskon,
    totalPpn: row.totalPpn,
    total: row.total,
    metodeBayar: row.metodeBayar as MetodeBayar,
    uangDiterima: row.uangDiterima,
    kembalian: row.kembalian,
    referensiPembayaran: row.referensiPembayaran,
    hasOverride: Boolean(row.hasOverride),
    status: row.status as StatusPenjualan,
    voidAlasan: row.voidAlasan,
    voidOleh: row.voidOleh,
    voidWaktu: row.voidWaktu,
    allowNegativeStock: Boolean(row.allowNegativeStock),
    negativeStockReason: row.negativeStockReason,
    createdOffline: Boolean(row.createdOffline),
    statusSinkron: row.statusSinkron as StatusSinkron,
    syncError: row.syncError,
    syncedAt: row.syncedAt,
  };
}

function mapDetailPenjualan(row: typeof localDetailPenjualan.$inferSelect): LocalDetailPenjualan {
  return {
    id: row.id,
    transaksiId: row.transaksiId,
    barangId: row.barangId,
    kodeSkuSnapshot: row.kodeSkuSnapshot,
    namaBarangSnapshot: row.namaBarangSnapshot,
    satuanSnapshot: row.satuanSnapshot,
    teregulasiSnapshot: Boolean(row.teregulasiSnapshot),
    jumlah: row.jumlah,
    hargaStandar: row.hargaStandar,
    promoId: row.promoId,
    promoLabelSnapshot: row.promoLabelSnapshot,
    diskonSatuan: row.diskonSatuan,
    hargaJualSnapshot: row.hargaJualSnapshot,
    tarifPpnPersen: row.tarifPpnPersen,
    nominalPpn: row.nominalPpn,
    subtotal: row.subtotal,
    isOverride: Boolean(row.isOverride),
    alasanOverride: row.alasanOverride,
  };
}

function mapPembelian(row: typeof localPembelian.$inferSelect): LocalPembelian {
  return {
    id: row.id,
    nomorPembelian: row.nomorPembelian,
    kopdesId: row.kopdesId,
    pemasokId: row.pemasokId,
    pemasokNama: row.pemasokNama,
    pemasokTerverifikasi: Boolean(row.pemasokTerverifikasi),
    kasirId: row.kasirId,
    kasirNama: row.kasirNama,
    perangkatId: row.perangkatId,
    kodePerangkat: row.kodePerangkat,
    sesiKasirId: row.sesiKasirId,
    nomorNotaPemasok: row.nomorNotaPemasok,
    waktuPembelian: row.waktuPembelian,
    total: row.total,
    sumberBayar: row.sumberBayar as SumberBayar,
    statusBukti: row.statusBukti as StatusBukti,
    statusVerifikasiBukti: (row.statusVerifikasiBukti as StatusVerifikasi | null) ?? null,
    catatanVerifikasiBukti: row.catatanVerifikasiBukti,
    photoLocalUri: row.photoLocalUri,
    photoRemoteUrl: row.photoRemoteUrl,
    isMarginTipis: Boolean(row.isMarginTipis),
    catatan: row.catatan,
    createdOffline: Boolean(row.createdOffline),
    statusSinkron: row.statusSinkron as StatusSinkron,
    syncError: row.syncError,
    syncedAt: row.syncedAt,
  };
}

function mapDetailPembelian(row: typeof localDetailPembelian.$inferSelect): LocalDetailPembelian {
  return {
    id: row.id,
    pembelianId: row.pembelianId,
    barangId: row.barangId,
    kodeSku: row.kodeSku,
    namaBarang: row.namaBarang,
    satuan: row.satuan,
    jumlah: row.jumlah,
    hargaBeliSatuan: row.hargaBeliSatuan,
    hargaBeliSebelumnya: row.hargaBeliSebelumnya,
    hargaJualSaatItu: row.hargaJualSaatItu,
    isMarginTipis: Boolean(row.isMarginTipis),
    subtotal: row.subtotal,
  };
}

function mapOutbox(row: typeof syncOutbox.$inferSelect): SyncOutboxRow {
  return {
    seq: row.seq,
    idempotencyKey: row.idempotencyKey,
    entityType: row.entityType as SyncEntityType,
    entityId: row.entityId,
    payloadJson: row.payloadJson,
    status: row.status as StatusSinkron,
    retryCount: row.retryCount,
    nextRetryAt: row.nextRetryAt,
    lastError: row.lastError,
    createdAt: row.createdAt,
  };
}

function mapPhotoQueue(row: typeof photoUploadQueue.$inferSelect): PhotoUploadQueueRow {
  return {
    id: row.id,
    pembelianId: row.pembelianId,
    localFileUri: row.localFileUri,
    originalFilename: row.originalFilename,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    status: row.status as StatusSinkron,
    retryCount: row.retryCount,
    nextRetryAt: row.nextRetryAt,
    lastError: row.lastError,
    createdAt: row.createdAt,
  };
}

// =============================================================================
// Repository Queries & Atomic Offline Mutations
// =============================================================================

export function getKopdesProfile(db: PosDrizzleDb): LocalKopdesProfile | null {
  const row = db.select().from(localKopdesProfile).limit(1).get();
  return row ? mapKopdes(row) : null;
}

export function updateCachedQrisLocalUri(
  db: PosDrizzleDb,
  kopdesId: string,
  qrisLocalUri: string | null,
): void {
  db.update(localKopdesProfile)
    .set({ qrisLocalUri })
    .where(eq(localKopdesProfile.id, kopdesId))
    .run();
}

/**
 * Menghitung delta stok yang BELUM tersinkron di `sync_outbox` (`MENUNGGU_SINKRON` / `SEDANG_SINKRON`)
 * agar saat `master-delta` ditarik sebelum antrean kosong, saldo stok lokal tetap akurat.
 */
function computePendingStockDeltas(db: PosDrizzleDb): Map<string, number> {
  const pendingRows = db
    .select()
    .from(syncOutbox)
    .where(inArray(syncOutbox.status, ["MENUNGGU_SINKRON", "SEDANG_SINKRON"]))
    .all();

  const deltas = new Map<string, number>();
  const addDelta = (barangId: string, d: number) => {
    deltas.set(barangId, round3((deltas.get(barangId) ?? 0) + d));
  };

  for (const row of pendingRows) {
    try {
      if (row.entityType === "PENJUALAN") {
        const parsed = JSON.parse(row.payloadJson) as {
          items?: Array<{ barang_id?: string; jumlah?: number }>;
        };
        for (const it of parsed.items ?? []) {
          if (it.barang_id && typeof it.jumlah === "number") {
            addDelta(it.barang_id, -it.jumlah);
          }
        }
      } else if (row.entityType === "PEMBELIAN") {
        const parsed = JSON.parse(row.payloadJson) as {
          items?: Array<{ barang_id?: string; jumlah?: number }>;
        };
        for (const it of parsed.items ?? []) {
          if (it.barang_id && typeof it.jumlah === "number") {
            addDelta(it.barang_id, it.jumlah);
          }
        }
      } else if (row.entityType === "VOID") {
        const details = db
          .select()
          .from(localDetailPenjualan)
          .where(eq(localDetailPenjualan.transaksiId, row.entityId))
          .all();
        for (const d of details) {
          addDelta(d.barangId, d.jumlah);
        }
      }
    } catch {
      // Abaikan payload rusak saat kalkulasi delta
    }
  }
  return deltas;
}

export function mergeMasterDelta(
  db: PosDrizzleDb,
  delta: MasterDeltaResponseDto,
  options?: { qrisLocalUri?: string | null },
): void {
  db.transaction((tx) => {
    const existingProfile = tx
      .select()
      .from(localKopdesProfile)
      .where(eq(localKopdesProfile.id, delta.kopdes.id))
      .get();

    const k = delta.kopdes;
    const resolvedQrisLocal =
      options?.qrisLocalUri !== undefined
        ? options.qrisLocalUri
        : (existingProfile?.qrisLocalUri ?? null);

    tx.insert(localKopdesProfile)
      .values({
        id: k.id,
        kode: k.kode,
        slug: k.slug,
        nama: k.nama,
        alamat: k.alamat,
        desaKelurahan: k.desa_kelurahan,
        kecamatan: k.kecamatan,
        kabKotaNama: k.kab_kota_nama,
        provinsiNama: k.provinsi_nama,
        telepon: k.telepon,
        zonaWaktu: k.zona_waktu,
        qrisLocalUri: resolvedQrisLocal,
        qrisSignedUrl: k.qris_signed_url,
        qrisNmid: k.qris_nmid,
        publicWebBaseUrl: delta.public_web_base_url ?? POS_CONFIG.defaultPublicWebBaseUrl,
        lastSyncAt: delta.server_time,
        updatedAt: k.updated_at,
      })
      .onConflictDoUpdate({
        target: localKopdesProfile.id,
        set: {
          kode: k.kode,
          slug: k.slug,
          nama: k.nama,
          alamat: k.alamat,
          desaKelurahan: k.desa_kelurahan,
          kecamatan: k.kecamatan,
          kabKotaNama: k.kab_kota_nama,
          provinsiNama: k.provinsi_nama,
          telepon: k.telepon,
          zonaWaktu: k.zona_waktu,
          qrisLocalUri: resolvedQrisLocal,
          qrisSignedUrl: k.qris_signed_url,
          qrisNmid: k.qris_nmid,
          publicWebBaseUrl: delta.public_web_base_url ?? POS_CONFIG.defaultPublicWebBaseUrl,
          lastSyncAt: delta.server_time,
          updatedAt: k.updated_at,
        },
      })
      .run();

    const pendingDeltas = computePendingStockDeltas(tx as unknown as PosDrizzleDb);

    for (const b of delta.barang) {
      const existing = tx.select().from(localBarang).where(eq(localBarang.id, b.id)).get();
      const pendingDelta = pendingDeltas.get(b.id) ?? 0;
      const adjustedSaldo = round3(b.stok_saldo + pendingDelta);

      tx.insert(localBarang)
        .values({
          id: b.id,
          kodeSku: b.kode_sku,
          barcode: b.barcode,
          nama: b.nama,
          kategori: b.kategori,
          satuan: b.satuan,
          faktorKonversiSatuan: b.faktor_konversi_satuan,
          hargaBeli: b.harga_beli,
          hargaJual: b.harga_jual,
          teregulasi: b.teregulasi,
          kenaPpn: b.kena_ppn,
          tarifPpnPersen: b.tarif_ppn_persen,
          stokMinimum: b.stok_minimum,
          stokSaldoLokal: adjustedSaldo,
          fotoUrl: b.foto_url,
          fotoLocalUri: existing?.fotoLocalUri ?? null,
          isQuickSku: b.is_quick_sku,
          aktif: b.aktif,
          updatedAt: b.updated_at,
        })
        .onConflictDoUpdate({
          target: localBarang.id,
          set: {
            kodeSku: b.kode_sku,
            barcode: b.barcode,
            nama: b.nama,
            kategori: b.kategori,
            satuan: b.satuan,
            faktorKonversiSatuan: b.faktor_konversi_satuan,
            hargaBeli: b.harga_beli,
            hargaJual: b.harga_jual,
            teregulasi: b.teregulasi,
            kenaPpn: b.kena_ppn,
            tarifPpnPersen: b.tarif_ppn_persen,
            stokMinimum: b.stok_minimum,
            stokSaldoLokal: adjustedSaldo,
            fotoUrl: b.foto_url,
            isQuickSku: b.is_quick_sku,
            aktif: b.aktif,
            updatedAt: b.updated_at,
          },
        })
        .run();
    }

    for (const p of delta.promo_barang) {
      tx.insert(localPromoBarang)
        .values({
          id: p.id,
          barangId: p.barang_id,
          namaLabel: p.nama_label,
          jenis: p.jenis,
          minQty: p.min_qty,
          nilai: p.nilai,
          berlakuMulai: p.berlaku_mulai,
          berlakuSelesai: p.berlaku_selesai,
          aktif: p.aktif,
          updatedAt: p.updated_at,
        })
        .onConflictDoUpdate({
          target: localPromoBarang.id,
          set: {
            barangId: p.barang_id,
            namaLabel: p.nama_label,
            jenis: p.jenis,
            minQty: p.min_qty,
            nilai: p.nilai,
            berlakuMulai: p.berlaku_mulai,
            berlakuSelesai: p.berlaku_selesai,
            aktif: p.aktif,
            updatedAt: p.updated_at,
          },
        })
        .run();
    }

    for (const s of delta.pemasok) {
      tx.insert(localPemasok)
        .values({
          id: s.id,
          kode: s.kode,
          nama: s.nama,
          kontak: s.kontak,
          alamat: s.alamat,
          terverifikasi: s.terverifikasi,
          aktif: s.aktif,
          updatedAt: s.updated_at,
        })
        .onConflictDoUpdate({
          target: localPemasok.id,
          set: {
            kode: s.kode,
            nama: s.nama,
            kontak: s.kontak,
            alamat: s.alamat,
            terverifikasi: s.terverifikasi,
            aktif: s.aktif,
            updatedAt: s.updated_at,
          },
        })
        .run();
    }
  });
}

export function listBarang(db: PosDrizzleDb, onlyActive = true): LocalBarang[] {
  const rows = onlyActive
    ? db
        .select()
        .from(localBarang)
        .where(eq(localBarang.aktif, true))
        .orderBy(asc(localBarang.nama))
        .all()
    : db.select().from(localBarang).orderBy(asc(localBarang.nama)).all();
  return rows.map(mapBarang);
}

export function findBarangByBarcodeOrSku(db: PosDrizzleDb, rawCode: string): LocalBarang | null {
  const trimmed = rawCode.trim();
  if (!trimmed) return null;
  const upper = trimmed.toUpperCase();
  const all = listBarang(db, true);
  return (
    all.find((b) => b.barcode !== null && b.barcode.trim() === trimmed) ??
    all.find((b) => b.kodeSku.trim().toUpperCase() === upper) ??
    null
  );
}

export function listActivePromos(db: PosDrizzleDb): LocalPromoBarang[] {
  return db
    .select()
    .from(localPromoBarang)
    .where(eq(localPromoBarang.aktif, true))
    .orderBy(asc(localPromoBarang.barangId), asc(localPromoBarang.minQty))
    .all()
    .map(mapPromo);
}

export function listPemasok(db: PosDrizzleDb, onlyActive = true): LocalPemasok[] {
  const rows = onlyActive
    ? db
        .select()
        .from(localPemasok)
        .where(eq(localPemasok.aktif, true))
        .orderBy(asc(localPemasok.nama))
        .all()
    : db.select().from(localPemasok).orderBy(asc(localPemasok.nama)).all();
  return rows.map(mapPemasok);
}

// Counter harian BR-16 (reset otomatis per hari zona waktu Kopdes)
function nextDailyCounterTx(
  tx: PosDrizzleDb,
  tanggalYyyymmdd: string,
  kind: "sale" | "purchase",
): number {
  const existing = tx
    .select()
    .from(localCounters)
    .where(eq(localCounters.tanggalYyyymmdd, tanggalYyyymmdd))
    .get();

  if (!existing) {
    const saleSeq = kind === "sale" ? 1 : 0;
    const purchaseSeq = kind === "purchase" ? 1 : 0;
    tx.insert(localCounters).values({ tanggalYyyymmdd, saleSeq, purchaseSeq }).run();
    return 1;
  }

  if (kind === "sale") {
    const next = existing.saleSeq + 1;
    tx.update(localCounters)
      .set({ saleSeq: next })
      .where(eq(localCounters.tanggalYyyymmdd, tanggalYyyymmdd))
      .run();
    return next;
  }

  const next = existing.purchaseSeq + 1;
  tx.update(localCounters)
    .set({ purchaseSeq: next })
    .where(eq(localCounters.tanggalYyyymmdd, tanggalYyyymmdd))
    .run();
  return next;
}

// =============================================================================
// Shift / Sesi Kasir (FR-POS-12)
// =============================================================================

export function getActiveShift(db: PosDrizzleDb): LocalSesiKasir | null {
  const row = db
    .select()
    .from(localSesiKasir)
    .where(eq(localSesiKasir.status, "TERBUKA"))
    .orderBy(desc(localSesiKasir.waktuBuka))
    .limit(1)
    .get();
  return row ? mapSesi(row) : null;
}

export function listShifts(db: PosDrizzleDb): LocalSesiKasir[] {
  return db
    .select()
    .from(localSesiKasir)
    .orderBy(desc(localSesiKasir.waktuBuka))
    .limit(50)
    .all()
    .map(mapSesi);
}

export function openShiftOffline(
  db: PosDrizzleDb,
  params: {
    session: PosUserSession;
    modalAwal: number;
    catatan?: string | null;
    now?: Date;
  },
): LocalSesiKasir {
  const now = params.now ?? new Date();
  const modalAwal = Math.max(0, Math.round(params.modalAwal));
  const id = generateUuidV7(now.getTime());
  const waktuBuka = now.toISOString();

  return db.transaction((tx) => {
    const existingOpen = tx
      .select()
      .from(localSesiKasir)
      .where(eq(localSesiKasir.status, "TERBUKA"))
      .limit(1)
      .get();

    if (existingOpen) {
      return mapSesi(existingOpen);
    }

    const row: typeof localSesiKasir.$inferInsert = {
      id,
      kopdesId: params.session.kopdesId,
      kasirId: params.session.userId,
      kasirNama: params.session.nama,
      perangkatId: params.session.perangkatId,
      kodePerangkat: params.session.kodePerangkat,
      waktuBuka,
      waktuTutup: null,
      modalAwal,
      totalTunaiPenjualan: 0,
      totalQrisPenjualan: 0,
      totalPembelianLaci: 0,
      kasEkspektasi: modalAwal,
      kasAktual: null,
      selisihKas: null,
      catatan: params.catatan?.trim() || null,
      status: "TERBUKA",
      statusSinkron: "MENUNGGU_SINKRON",
      syncError: null,
    };

    tx.insert(localSesiKasir).values(row).run();
    tx.insert(syncOutbox)
      .values({
        idempotencyKey: `SESI_BUKA:${id}`,
        entityType: "SESI_BUKA",
        entityId: id,
        payloadJson: JSON.stringify({
          modal_awal: modalAwal,
          waktu_buka: waktuBuka,
          catatan: row.catatan,
        }),
        status: "MENUNGGU_SINKRON",
        retryCount: 0,
        nextRetryAt: null,
        lastError: null,
        createdAt: now.getTime(),
      })
      .run();

    const created = tx.select().from(localSesiKasir).where(eq(localSesiKasir.id, id)).get();
    if (!created) throw new Error("Gagal membuka shift kasir lokal.");
    return mapSesi(created);
  });
}

export function closeShiftOffline(
  db: PosDrizzleDb,
  params: {
    sesiId: string;
    kasAktual: number;
    catatan?: string | null;
    now?: Date;
  },
): LocalSesiKasir {
  const now = params.now ?? new Date();
  const kasAktual = Math.max(0, Math.round(params.kasAktual));
  const waktuTutup = now.toISOString();

  return db.transaction((tx) => {
    const existing = tx
      .select()
      .from(localSesiKasir)
      .where(eq(localSesiKasir.id, params.sesiId))
      .get();

    if (!existing) throw new Error("Sesi kasir tidak ditemukan.");
    if (existing.status === "DITUTUP") throw new Error("Sesi kasir sudah ditutup sebelumnya.");

    const selisihKas = kasAktual - existing.kasEkspektasi;
    const catatan = params.catatan?.trim() || existing.catatan;

    tx.update(localSesiKasir)
      .set({
        waktuTutup,
        kasAktual,
        selisihKas,
        catatan,
        status: "DITUTUP",
        statusSinkron: "MENUNGGU_SINKRON",
        syncError: null,
      })
      .where(eq(localSesiKasir.id, existing.id))
      .run();

    tx.insert(syncOutbox)
      .values({
        idempotencyKey: `SESI_TUTUP:${existing.id}`,
        entityType: "SESI_TUTUP",
        entityId: existing.id,
        payloadJson: JSON.stringify({
          sesi_kasir_id: existing.id,
          kas_aktual: kasAktual,
          waktu_tutup: waktuTutup,
          catatan,
        }),
        status: "MENUNGGU_SINKRON",
        retryCount: 0,
        nextRetryAt: null,
        lastError: null,
        createdAt: now.getTime(),
      })
      .onConflictDoNothing()
      .run();

    const updated = tx
      .select()
      .from(localSesiKasir)
      .where(eq(localSesiKasir.id, existing.id))
      .get();
    if (!updated) throw new Error("Gagal memperbarui shift kasir.");
    return mapSesi(updated);
  });
}

// =============================================================================
// Penjualan Offline-First (ACID <= 1 dtk — NFR-PRF-03, BR-02, BR-03, BR-16, BR-17)
// =============================================================================

export function savePenjualanOffline(
  db: PosDrizzleDb,
  params: {
    session: PosUserSession;
    sesiKasirId: string | null;
    cart: CartSummary;
    metodeBayar: MetodeBayar;
    uangDiterima: number;
    referensiPembayaran?: string | null;
    allowNegativeStock?: boolean;
    negativeStockReason?: string | null;
    createdOffline: boolean;
    clientTransactionId?: string; // Untuk anti-double-submit QRIS debounce
    now?: Date;
  },
): { penjualan: LocalPenjualan; durationMs: number; wasDuplicate: boolean } {
  const start = Date.now();
  const now = params.now ?? new Date();

  if (params.cart.items.length === 0) {
    throw new Error("Keranjang belanja masih kosong.");
  }

  for (const item of params.cart.items) {
    if (item.barang.teregulasi && item.isOverride) {
      throw new Error(
        `Harga barang teregulasi (HET) ${item.barang.kodeSku} terkunci dan tidak dapat diubah.`,
      );
    }
    if (item.isOverride && (!item.alasanOverride || item.alasanOverride.trim().length < 5)) {
      throw new Error(`Alasan override harga untuk ${item.barang.nama} wajib minimal 5 karakter.`);
    }
  }

  const total = params.cart.total;
  const uangDiterima =
    params.metodeBayar === "QRIS_STATIS" ? total : Math.round(params.uangDiterima);
  if (uangDiterima < total) {
    throw new Error("Uang tunai yang diterima kurang dari total pembayaran.");
  }
  const kembalian = params.metodeBayar === "QRIS_STATIS" ? 0 : uangDiterima - total;

  if (params.cart.hasNegativeStockRisk && !params.allowNegativeStock) {
    throw new Error("Stok tidak mencukupi. Konfirmasi penyesuaian stok darurat dengan alasan.");
  }
  if (
    params.cart.hasNegativeStockRisk &&
    params.allowNegativeStock &&
    (!params.negativeStockReason || params.negativeStockReason.trim().length < 5)
  ) {
    throw new Error("Alasan penjualan melebihi stok wajib diisi minimal 5 karakter.");
  }

  const trxId = params.clientTransactionId ?? generateUuidV7(now.getTime());

  const result = db.transaction((tx) => {
    // Anti-dobel jika tombol Konfirmasi QRIS diketuk berulang dengan clientTransactionId sama
    const existing = tx.select().from(localPenjualan).where(eq(localPenjualan.id, trxId)).get();
    if (existing) {
      const existingItems = tx
        .select()
        .from(localDetailPenjualan)
        .where(eq(localDetailPenjualan.transaksiId, trxId))
        .all()
        .map(mapDetailPenjualan);
      return {
        penjualan: { ...mapPenjualan(existing), items: existingItems },
        wasDuplicate: true,
      };
    }

    const compactDate = formatDateCompactKopdes(now, params.session.zonaWaktu);
    const seqNum = nextDailyCounterTx(tx as unknown as PosDrizzleDb, compactDate, "sale");
    const nomorTransaksi = generateNomorTransaksi({
      kodeKopdes: params.session.kopdesKode,
      tanggal: now,
      kodePerangkat: params.session.kodePerangkat,
      nomorUrut: seqNum,
      zonaWaktu: params.session.zonaWaktu,
    });
    const waktuTransaksi = now.toISOString();
    const refBayar = params.referensiPembayaran?.trim() || null;
    const negReason = params.negativeStockReason?.trim() || null;

    tx.insert(localPenjualan)
      .values({
        id: trxId,
        nomorTransaksi,
        kopdesId: params.session.kopdesId,
        kasirId: params.session.userId,
        kasirNama: params.session.nama,
        perangkatId: params.session.perangkatId,
        kodePerangkat: params.session.kodePerangkat,
        sesiKasirId: params.sesiKasirId,
        waktuTransaksi,
        subtotalNormal: params.cart.subtotalNormal,
        totalDiskon: params.cart.totalDiskon,
        totalPpn: params.cart.totalPpn,
        total,
        metodeBayar: params.metodeBayar,
        uangDiterima,
        kembalian,
        referensiPembayaran: refBayar,
        hasOverride: params.cart.hasOverride,
        status: "NORMAL",
        voidAlasan: null,
        voidOleh: null,
        voidWaktu: null,
        allowNegativeStock: Boolean(params.allowNegativeStock),
        negativeStockReason: negReason,
        createdOffline: params.createdOffline,
        statusSinkron: "MENUNGGU_SINKRON",
        syncError: null,
        syncedAt: null,
      })
      .run();

    const detailRows: LocalDetailPenjualan[] = [];
    const syncItemsPayload: Array<Record<string, unknown>> = [];

    for (const item of params.cart.items) {
      const detailId = generateUuidV7(now.getTime());
      tx.insert(localDetailPenjualan)
        .values({
          id: detailId,
          transaksiId: trxId,
          barangId: item.barang.id,
          kodeSkuSnapshot: item.barang.kodeSku,
          namaBarangSnapshot: item.barang.nama,
          satuanSnapshot: item.barang.satuan,
          teregulasiSnapshot: item.barang.teregulasi,
          jumlah: item.jumlah,
          hargaStandar: item.hargaStandar,
          promoId: item.promoId,
          promoLabelSnapshot: item.promoLabel,
          diskonSatuan: item.diskonSatuan,
          hargaJualSnapshot: item.hargaFinalSatuan,
          tarifPpnPersen: item.tarifPpnPersen,
          nominalPpn: item.nominalPpn,
          subtotal: item.lineAfterDiscount,
          isOverride: item.isOverride,
          alasanOverride: item.alasanOverride,
        })
        .run();

      // Kurangi stok lokal secara delta
      const curBarang = tx
        .select({ saldo: localBarang.stokSaldoLokal })
        .from(localBarang)
        .where(eq(localBarang.id, item.barang.id))
        .get();
      const nextSaldo = round3((curBarang?.saldo ?? 0) - item.jumlah);
      tx.update(localBarang)
        .set({ stokSaldoLokal: nextSaldo })
        .where(eq(localBarang.id, item.barang.id))
        .run();

      detailRows.push({
        id: detailId,
        transaksiId: trxId,
        barangId: item.barang.id,
        kodeSkuSnapshot: item.barang.kodeSku,
        namaBarangSnapshot: item.barang.nama,
        satuanSnapshot: item.barang.satuan,
        teregulasiSnapshot: item.barang.teregulasi,
        jumlah: item.jumlah,
        hargaStandar: item.hargaStandar,
        promoId: item.promoId,
        promoLabelSnapshot: item.promoLabel,
        diskonSatuan: item.diskonSatuan,
        hargaJualSnapshot: item.hargaFinalSatuan,
        tarifPpnPersen: item.tarifPpnPersen,
        nominalPpn: item.nominalPpn,
        subtotal: item.lineAfterDiscount,
        isOverride: item.isOverride,
        alasanOverride: item.alasanOverride,
      });

      syncItemsPayload.push({
        id: detailId,
        barang_id: item.barang.id,
        jumlah: item.jumlah,
        harga_standar: item.hargaStandar,
        promo_id: item.promoId,
        promo_label_snapshot: item.promoLabel,
        diskon_satuan: item.diskonSatuan,
        harga_jual_snapshot: item.hargaFinalSatuan,
        tarif_ppn_persen: item.tarifPpnPersen,
        is_override: item.isOverride,
        alasan_override: item.alasanOverride,
        kode_sku_snapshot: item.barang.kodeSku,
        nama_barang_snapshot: item.barang.nama,
        satuan_snapshot: item.barang.satuan,
      });
    }

    // Update ringkasan shift kasir lokal
    if (params.sesiKasirId && total > 0) {
      const sesi = tx
        .select()
        .from(localSesiKasir)
        .where(eq(localSesiKasir.id, params.sesiKasirId))
        .get();
      if (sesi) {
        if (params.metodeBayar === "TUNAI") {
          tx.update(localSesiKasir)
            .set({
              totalTunaiPenjualan: sesi.totalTunaiPenjualan + total,
              kasEkspektasi: sesi.kasEkspektasi + total,
            })
            .where(eq(localSesiKasir.id, sesi.id))
            .run();
        } else {
          tx.update(localSesiKasir)
            .set({
              totalQrisPenjualan: sesi.totalQrisPenjualan + total,
            })
            .where(eq(localSesiKasir.id, sesi.id))
            .run();
        }
      }
    }

    // Masukkan ke sync_outbox (FIFO)
    tx.insert(syncOutbox)
      .values({
        idempotencyKey: `PENJUALAN:${nomorTransaksi}`,
        entityType: "PENJUALAN",
        entityId: trxId,
        payloadJson: JSON.stringify({
          nomor_transaksi: nomorTransaksi,
          sesi_kasir_id: params.sesiKasirId,
          waktu_transaksi: waktuTransaksi,
          metode_bayar: params.metodeBayar,
          uang_diterima: uangDiterima,
          referensi_pembayaran: refBayar,
          allow_negative_stock: Boolean(params.allowNegativeStock),
          negative_stock_reason: negReason,
          created_offline: params.createdOffline,
          items: syncItemsPayload,
        }),
        status: "MENUNGGU_SINKRON",
        retryCount: 0,
        nextRetryAt: null,
        lastError: null,
        createdAt: now.getTime(),
      })
      .run();

    const saved = tx.select().from(localPenjualan).where(eq(localPenjualan.id, trxId)).get();
    if (!saved) throw new Error("Gagal menyimpan transaksi penjualan lokal.");

    return {
      penjualan: { ...mapPenjualan(saved), items: detailRows },
      wasDuplicate: false,
    };
  });

  return {
    ...result,
    durationMs: Date.now() - start,
  };
}

export function voidPenjualanOffline(
  db: PosDrizzleDb,
  params: {
    transaksiId: string;
    alasan: string;
    userId: string;
    now?: Date;
  },
): LocalPenjualan {
  const alasan = params.alasan.trim();
  if (alasan.length < 5) {
    throw new Error("Alasan void transaksi wajib diisi minimal 5 karakter.");
  }
  const now = params.now ?? new Date();
  const voidWaktu = now.toISOString();

  return db.transaction((tx) => {
    const trx = tx
      .select()
      .from(localPenjualan)
      .where(eq(localPenjualan.id, params.transaksiId))
      .get();

    if (!trx) throw new Error("Transaksi penjualan tidak ditemukan.");
    if (trx.status === "VOID") {
      throw new Error(`Transaksi ${trx.nomorTransaksi} sudah dibatalkan (VOID) sebelumnya.`);
    }

    tx.update(localPenjualan)
      .set({
        status: "VOID",
        voidAlasan: alasan,
        voidOleh: params.userId,
        voidWaktu,
        statusSinkron: "MENUNGGU_SINKRON",
        syncError: null,
      })
      .where(eq(localPenjualan.id, trx.id))
      .run();

    const details = tx
      .select()
      .from(localDetailPenjualan)
      .where(eq(localDetailPenjualan.transaksiId, trx.id))
      .all();

    for (const d of details) {
      const cur = tx
        .select({ saldo: localBarang.stokSaldoLokal })
        .from(localBarang)
        .where(eq(localBarang.id, d.barangId))
        .get();
      if (cur) {
        tx.update(localBarang)
          .set({ stokSaldoLokal: round3(cur.saldo + d.jumlah) })
          .where(eq(localBarang.id, d.barangId))
          .run();
      }
    }

    if (trx.sesiKasirId && trx.total > 0) {
      const sesi = tx
        .select()
        .from(localSesiKasir)
        .where(eq(localSesiKasir.id, trx.sesiKasirId))
        .get();
      if (sesi) {
        if (trx.metodeBayar === "TUNAI") {
          tx.update(localSesiKasir)
            .set({
              totalTunaiPenjualan: sesi.totalTunaiPenjualan - trx.total,
              kasEkspektasi: sesi.kasEkspektasi - trx.total,
            })
            .where(eq(localSesiKasir.id, sesi.id))
            .run();
        } else {
          tx.update(localSesiKasir)
            .set({
              totalQrisPenjualan: sesi.totalQrisPenjualan - trx.total,
            })
            .where(eq(localSesiKasir.id, sesi.id))
            .run();
        }
      }
    }

    tx.insert(syncOutbox)
      .values({
        idempotencyKey: `VOID:${trx.id}`,
        entityType: "VOID",
        entityId: trx.id,
        payloadJson: JSON.stringify({
          transaksi_id: trx.id,
          alasan,
          waktu_void: voidWaktu,
        }),
        status: "MENUNGGU_SINKRON",
        retryCount: 0,
        nextRetryAt: null,
        lastError: null,
        createdAt: now.getTime(),
      })
      .onConflictDoNothing()
      .run();

    const updated = tx.select().from(localPenjualan).where(eq(localPenjualan.id, trx.id)).get();
    if (!updated) throw new Error("Gagal menyimpan pembatalan transaksi.");
    return { ...mapPenjualan(updated), items: details.map(mapDetailPenjualan) };
  });
}

export function listPenjualan(db: PosDrizzleDb, limit = 200): LocalPenjualan[] {
  return db
    .select()
    .from(localPenjualan)
    .orderBy(desc(localPenjualan.waktuTransaksi))
    .limit(limit)
    .all()
    .map(mapPenjualan);
}

export function getPenjualanDetail(db: PosDrizzleDb, id: string): LocalPenjualan | null {
  const row = db.select().from(localPenjualan).where(eq(localPenjualan.id, id)).get();
  if (!row) return null;
  const items = db
    .select()
    .from(localDetailPenjualan)
    .where(eq(localDetailPenjualan.transaksiId, id))
    .orderBy(asc(localDetailPenjualan.id))
    .all()
    .map(mapDetailPenjualan);
  return { ...mapPenjualan(row), items };
}

// =============================================================================
// Pembelian / Barang Masuk Offline-First (UC-07, BR-18, BR-20, FR-POS-06, 17, 18)
// =============================================================================

export interface SavePembelianLineInput {
  barangId: string;
  jumlah: number;
  hargaBeliSatuan: number;
}

export interface AttachedPhotoInput {
  localFileUri: string;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
}

export function savePembelianOffline(
  db: PosDrizzleDb,
  params: {
    session: PosUserSession;
    sesiKasirId: string | null;
    pemasokId: string;
    nomorNotaPemasok?: string | null;
    sumberBayar: SumberBayar;
    catatan?: string | null;
    items: readonly SavePembelianLineInput[];
    photo?: AttachedPhotoInput | null;
    createdOffline: boolean;
    now?: Date;
  },
): { pembelian: LocalPembelian; durationMs: number; marginAlertCount: number } {
  const start = Date.now();
  const now = params.now ?? new Date();

  if (params.items.length === 0) {
    throw new Error("Tambahkan minimal 1 barang yang diterima.");
  }

  const res = db.transaction((tx) => {
    const pemasok = tx
      .select()
      .from(localPemasok)
      .where(eq(localPemasok.id, params.pemasokId))
      .get();
    if (!pemasok) {
      throw new Error("Pemasok terdaftar tidak ditemukan. Pilih dari daftar pemasok mitra.");
    }

    const pembelianId = generateUuidV7(now.getTime());
    const compactDate = formatDateCompactKopdes(now, params.session.zonaWaktu);
    const seqNum = nextDailyCounterTx(tx as unknown as PosDrizzleDb, compactDate, "purchase");
    const nomorPembelian = generateNomorPembelian({
      kodeKopdes: params.session.kopdesKode,
      tanggal: now,
      kodePerangkat: params.session.kodePerangkat,
      nomorUrut: seqNum,
      zonaWaktu: params.session.zonaWaktu,
    });
    const waktuPembelian = now.toISOString();

    let total = 0;
    let marginAlertCount = 0;
    const preparedLines: LocalDetailPembelian[] = [];
    const syncLines: Array<Record<string, unknown>> = [];

    for (const line of params.items) {
      const brg = tx.select().from(localBarang).where(eq(localBarang.id, line.barangId)).get();
      if (!brg) {
        throw new Error("Salah satu barang tidak ditemukan di master lokal.");
      }
      const jumlah = round3(line.jumlah);
      if (jumlah <= 0) throw new Error(`Jumlah masuk untuk ${brg.nama} harus > 0.`);
      const hargaBeliSatuan = Math.max(0, Math.round(line.hargaBeliSatuan));
      const subtotal = Math.round(jumlah * hargaBeliSatuan);
      total += subtotal;

      const marginEval = cekMarginTipis({
        hargaBeliBaru: hargaBeliSatuan,
        hargaJualSaatIni: brg.hargaJual,
      });
      if (marginEval.isMarginTipis) marginAlertCount += 1;

      const detailId = generateUuidV7(now.getTime());
      preparedLines.push({
        id: detailId,
        pembelianId,
        barangId: brg.id,
        kodeSku: brg.kodeSku,
        namaBarang: brg.nama,
        satuan: brg.satuan,
        jumlah,
        hargaBeliSatuan,
        hargaBeliSebelumnya: brg.hargaBeli,
        hargaJualSaatItu: brg.hargaJual,
        isMarginTipis: marginEval.isMarginTipis,
        subtotal,
      });

      syncLines.push({
        id: detailId,
        barang_id: brg.id,
        jumlah,
        harga_beli_satuan: hargaBeliSatuan,
      });
    }

    if (total <= 0) {
      throw new Error("Total nilai pembelian harus lebih dari Rp0.");
    }

    const hasPhoto = Boolean(params.photo?.localFileUri);
    const statusBukti: StatusBukti = hasPhoto ? "MENUNGGU_UNGGAH" : "TANPA_BUKTI";
    const notaNo = params.nomorNotaPemasok?.trim() || null;
    const catatan = params.catatan?.trim() || null;

    tx.insert(localPembelian)
      .values({
        id: pembelianId,
        nomorPembelian,
        kopdesId: params.session.kopdesId,
        pemasokId: pemasok.id,
        pemasokNama: pemasok.nama,
        pemasokTerverifikasi: Boolean(pemasok.terverifikasi),
        kasirId: params.session.userId,
        kasirNama: params.session.nama,
        perangkatId: params.session.perangkatId,
        kodePerangkat: params.session.kodePerangkat,
        sesiKasirId: params.sesiKasirId,
        nomorNotaPemasok: notaNo,
        waktuPembelian,
        total,
        sumberBayar: params.sumberBayar,
        statusBukti,
        statusVerifikasiBukti: hasPhoto ? "BELUM_DIVERIFIKASI" : null,
        catatanVerifikasiBukti: null,
        photoLocalUri: params.photo?.localFileUri ?? null,
        photoRemoteUrl: null,
        isMarginTipis: marginAlertCount > 0,
        catatan,
        createdOffline: params.createdOffline,
        statusSinkron: "MENUNGGU_SINKRON",
        syncError: null,
        syncedAt: null,
      })
      .run();

    for (const d of preparedLines) {
      tx.insert(localDetailPembelian).values(d).run();
      const cur = tx
        .select({ saldo: localBarang.stokSaldoLokal })
        .from(localBarang)
        .where(eq(localBarang.id, d.barangId))
        .get();
      // Tambah stok & perbarui harga_beli lokal (JANGAN ubah harga_jual! — BR-20)
      tx.update(localBarang)
        .set({
          stokSaldoLokal: round3((cur?.saldo ?? 0) + d.jumlah),
          hargaBeli: d.hargaBeliSatuan,
        })
        .where(eq(localBarang.id, d.barangId))
        .run();
    }

    // BR-18 & FR-POS-17: Jika LACI_KASIR, kurangi kas ekspektasi shift aktif
    if (params.sumberBayar === "LACI_KASIR" && params.sesiKasirId) {
      const sesi = tx
        .select()
        .from(localSesiKasir)
        .where(eq(localSesiKasir.id, params.sesiKasirId))
        .get();
      if (sesi) {
        tx.update(localSesiKasir)
          .set({
            totalPembelianLaci: sesi.totalPembelianLaci + total,
            kasEkspektasi: sesi.kasEkspektasi - total,
          })
          .where(eq(localSesiKasir.id, sesi.id))
          .run();
      }
    }

    // Antrean data pembelian FIFO
    tx.insert(syncOutbox)
      .values({
        idempotencyKey: `PEMBELIAN:${nomorPembelian}`,
        entityType: "PEMBELIAN",
        entityId: pembelianId,
        payloadJson: JSON.stringify({
          nomor_pembelian: nomorPembelian,
          pemasok_id: pemasok.id,
          sesi_kasir_id: params.sesiKasirId,
          nomor_nota_pemasok: notaNo,
          waktu_pembelian: waktuPembelian,
          sumber_bayar: params.sumberBayar,
          has_photo: hasPhoto,
          catatan,
          created_offline: params.createdOffline,
          items: syncLines,
        }),
        status: "MENUNGGU_SINKRON",
        retryCount: 0,
        nextRetryAt: null,
        lastError: null,
        createdAt: now.getTime(),
      })
      .run();

    // Antrean foto nota terpisah (FR-POS-11)
    if (params.photo?.localFileUri) {
      tx.insert(photoUploadQueue)
        .values({
          id: generateUuidV7(now.getTime()),
          pembelianId,
          localFileUri: params.photo.localFileUri,
          originalFilename: params.photo.originalFilename,
          mimeType: params.photo.mimeType,
          sizeBytes: params.photo.sizeBytes,
          status: "MENUNGGU_SINKRON",
          retryCount: 0,
          nextRetryAt: null,
          lastError: null,
          createdAt: now.getTime(),
        })
        .run();
    }

    const saved = tx.select().from(localPembelian).where(eq(localPembelian.id, pembelianId)).get();
    if (!saved) throw new Error("Gagal menyimpan data penerimaan barang lokal.");
    return {
      pembelian: { ...mapPembelian(saved), items: preparedLines },
      marginAlertCount,
    };
  });

  return { ...res, durationMs: Date.now() - start };
}

export function enqueuePembelianPhoto(
  db: PosDrizzleDb,
  pembelianId: string,
  photo: AttachedPhotoInput,
  now: Date = new Date(),
): PhotoUploadQueueRow {
  const id = generateUuidV7(now.getTime());
  return db.transaction((tx) => {
    tx.update(localPembelian)
      .set({
        photoLocalUri: photo.localFileUri,
        statusBukti: "MENUNGGU_UNGGAH",
      })
      .where(eq(localPembelian.id, pembelianId))
      .run();

    tx.insert(photoUploadQueue)
      .values({
        id,
        pembelianId,
        localFileUri: photo.localFileUri,
        originalFilename: photo.originalFilename,
        mimeType: photo.mimeType,
        sizeBytes: photo.sizeBytes,
        status: "MENUNGGU_SINKRON",
        retryCount: 0,
        nextRetryAt: null,
        lastError: null,
        createdAt: now.getTime(),
      })
      .run();

    const row = tx.select().from(photoUploadQueue).where(eq(photoUploadQueue.id, id)).get();
    if (!row) throw new Error("Gagal menambahkan foto nota ke antrean unggah.");
    return mapPhotoQueue(row);
  });
}

export function listPembelian(db: PosDrizzleDb, limit = 150): LocalPembelian[] {
  return db
    .select()
    .from(localPembelian)
    .orderBy(desc(localPembelian.waktuPembelian))
    .limit(limit)
    .all()
    .map(mapPembelian);
}

export function getPembelianDetail(db: PosDrizzleDb, id: string): LocalPembelian | null {
  const row = db.select().from(localPembelian).where(eq(localPembelian.id, id)).get();
  if (!row) return null;
  const items = db
    .select()
    .from(localDetailPembelian)
    .where(eq(localDetailPembelian.pembelianId, id))
    .orderBy(asc(localDetailPembelian.id))
    .all()
    .map(mapDetailPembelian);
  return { ...mapPembelian(row), items };
}

export function mergeRemotePembelianStatuses(
  db: PosDrizzleDb,
  remoteRows: ReadonlyArray<{
    id: string;
    status_bukti: StatusBukti;
    status_verifikasi_bukti: StatusVerifikasi | null;
    catatan_verifikasi_bukti: string | null;
  }>,
): void {
  if (remoteRows.length === 0) return;
  db.transaction((tx) => {
    for (const r of remoteRows) {
      tx.update(localPembelian)
        .set({
          statusBukti: r.status_bukti,
          statusVerifikasiBukti: r.status_verifikasi_bukti,
          catatanVerifikasiBukti: r.catatan_verifikasi_bukti,
        })
        .where(eq(localPembelian.id, r.id))
        .run();
    }
  });
}

// =============================================================================
// Stok Opname Offline-First (FR-POS-13)
// =============================================================================

export function saveOpnameOffline(
  db: PosDrizzleDb,
  params: {
    session: PosUserSession;
    barangId: string;
    stokFisik: number;
    alasan: string;
    now?: Date;
  },
): LocalStokOpname {
  const alasan = params.alasan.trim();
  if (alasan.length < 5) {
    throw new Error("Alasan stok opname wajib diisi minimal 5 karakter.");
  }
  if (!Number.isFinite(params.stokFisik) || params.stokFisik < 0) {
    throw new Error("Stok fisik harus berupa angka >= 0.");
  }
  const now = params.now ?? new Date();
  const id = generateUuidV7(now.getTime());
  const waktu = now.toISOString();

  return db.transaction((tx) => {
    const brg = tx.select().from(localBarang).where(eq(localBarang.id, params.barangId)).get();
    if (!brg) throw new Error("Barang tidak ditemukan.");

    const stokSistem = round3(brg.stokSaldoLokal);
    const stokFisik = round3(params.stokFisik);
    const selisih = round3(stokFisik - stokSistem);

    tx.insert(localStokOpname)
      .values({
        id,
        kopdesId: params.session.kopdesId,
        barangId: brg.id,
        kodeSku: brg.kodeSku,
        namaBarang: brg.nama,
        satuan: brg.satuan,
        stokSistem,
        stokFisik,
        selisih,
        alasan,
        dibuatOleh: params.session.userId,
        waktu,
        statusSinkron: "MENUNGGU_SINKRON",
        syncError: null,
      })
      .run();

    tx.update(localBarang)
      .set({ stokSaldoLokal: stokFisik })
      .where(eq(localBarang.id, brg.id))
      .run();

    tx.insert(syncOutbox)
      .values({
        idempotencyKey: `OPNAME:${id}`,
        entityType: "OPNAME",
        entityId: id,
        payloadJson: JSON.stringify({
          barang_id: brg.id,
          stok_fisik: stokFisik,
          alasan,
          waktu,
        }),
        status: "MENUNGGU_SINKRON",
        retryCount: 0,
        nextRetryAt: null,
        lastError: null,
        createdAt: now.getTime(),
      })
      .run();

    return {
      id,
      kopdesId: params.session.kopdesId,
      barangId: brg.id,
      kodeSku: brg.kodeSku,
      namaBarang: brg.nama,
      satuan: brg.satuan,
      stokSistem,
      stokFisik,
      selisih,
      alasan,
      dibuatOleh: params.session.userId,
      waktu,
      statusSinkron: "MENUNGGU_SINKRON",
      syncError: null,
    };
  });
}

export function listOpnameHistory(db: PosDrizzleDb, limit = 80): LocalStokOpname[] {
  return db
    .select()
    .from(localStokOpname)
    .orderBy(desc(localStokOpname.waktu))
    .limit(limit)
    .all()
    .map((r) => ({
      ...r,
      statusSinkron: r.statusSinkron as StatusSinkron,
    }));
}

// =============================================================================
// Outbox & Photo Upload Queue Helpers (FIFO)
// =============================================================================

export function getPendingOutboxBatch(
  db: PosDrizzleDb,
  maxBatch: number = POS_CONFIG.maxBatchSize,
  nowMs: number = Date.now(),
): SyncOutboxRow[] {
  const rows = db
    .select()
    .from(syncOutbox)
    .where(eq(syncOutbox.status, "MENUNGGU_SINKRON"))
    .orderBy(asc(syncOutbox.seq))
    .all();

  return rows
    .filter((r) => r.nextRetryAt === null || r.nextRetryAt <= nowMs)
    .slice(0, maxBatch)
    .map(mapOutbox);
}

export function resetStuckSendingItems(db: PosDrizzleDb): void {
  db.update(syncOutbox)
    .set({ status: "MENUNGGU_SINKRON" })
    .where(eq(syncOutbox.status, "SEDANG_SINKRON"))
    .run();
  db.update(photoUploadQueue)
    .set({ status: "MENUNGGU_SINKRON" })
    .where(eq(photoUploadQueue.status, "SEDANG_SINKRON"))
    .run();
}

export function markOutboxSending(db: PosDrizzleDb, seqs: readonly number[]): void {
  if (seqs.length === 0) return;
  db.update(syncOutbox)
    .set({ status: "SEDANG_SINKRON" })
    .where(inArray(syncOutbox.seq, [...seqs]))
    .run();
}

export function revertOutboxToPending(
  db: PosDrizzleDb,
  seqs: readonly number[],
  errorMessage: string | null,
  incrementRetry = false,
): void {
  if (seqs.length === 0) return;
  db.transaction((tx) => {
    for (const seq of seqs) {
      const row = tx.select().from(syncOutbox).where(eq(syncOutbox.seq, seq)).get();
      if (!row) continue;
      const nextRetryCount = incrementRetry ? row.retryCount + 1 : row.retryCount;
      const backoffMs = incrementRetry
        ? Math.min(5 * 60_000, 10_000 * 2 ** Math.min(nextRetryCount - 1, 5))
        : 0;
      tx.update(syncOutbox)
        .set({
          status: "MENUNGGU_SINKRON",
          retryCount: nextRetryCount,
          nextRetryAt: incrementRetry ? Date.now() + backoffMs : null,
          lastError: errorMessage,
        })
        .where(eq(syncOutbox.seq, seq))
        .run();
    }
  });
}

export function applySyncItemResult(
  db: PosDrizzleDb,
  outboxRow: SyncOutboxRow,
  result: {
    status: "TERSINKRON" | "GAGAL_SINKRON";
    outcome: "CREATED" | "DUPLICATE_OK" | "REJECTED";
    error: { code: string; message: string } | null;
  },
  syncedAtIso: string,
): void {
  db.transaction((tx) => {
    const isOk = result.status === "TERSINKRON";
    const errText = result.error ? `[${result.error.code}] ${result.error.message}` : null;

    tx.update(syncOutbox)
      .set({
        status: result.status,
        retryCount: isOk ? outboxRow.retryCount : outboxRow.retryCount + 1,
        lastError: errText,
        nextRetryAt: null,
      })
      .where(eq(syncOutbox.seq, outboxRow.seq))
      .run();

    switch (outboxRow.entityType) {
      case "SESI_BUKA":
      case "SESI_TUTUP":
        tx.update(localSesiKasir)
          .set({ statusSinkron: result.status, syncError: errText })
          .where(eq(localSesiKasir.id, outboxRow.entityId))
          .run();
        break;
      case "PENJUALAN":
      case "VOID":
        tx.update(localPenjualan)
          .set({
            statusSinkron: result.status,
            syncError: errText,
            ...(isOk ? { syncedAt: syncedAtIso } : {}),
          })
          .where(eq(localPenjualan.id, outboxRow.entityId))
          .run();
        break;
      case "PEMBELIAN":
        tx.update(localPembelian)
          .set({
            statusSinkron: result.status,
            syncError: errText,
            ...(isOk ? { syncedAt: syncedAtIso } : {}),
          })
          .where(eq(localPembelian.id, outboxRow.entityId))
          .run();
        break;
      case "OPNAME":
        tx.update(localStokOpname)
          .set({ statusSinkron: result.status, syncError: errText })
          .where(eq(localStokOpname.id, outboxRow.entityId))
          .run();
        break;
    }
  });
}

export function retryOutboxItem(db: PosDrizzleDb, seq: number): void {
  db.transaction((tx) => {
    const row = tx.select().from(syncOutbox).where(eq(syncOutbox.seq, seq)).get();
    if (!row) return;
    tx.update(syncOutbox)
      .set({ status: "MENUNGGU_SINKRON", nextRetryAt: null, lastError: null })
      .where(eq(syncOutbox.seq, seq))
      .run();

    if (row.entityType === "PENJUALAN" || row.entityType === "VOID") {
      tx.update(localPenjualan)
        .set({ statusSinkron: "MENUNGGU_SINKRON", syncError: null })
        .where(eq(localPenjualan.id, row.entityId))
        .run();
    } else if (row.entityType === "PEMBELIAN") {
      tx.update(localPembelian)
        .set({ statusSinkron: "MENUNGGU_SINKRON", syncError: null })
        .where(eq(localPembelian.id, row.entityId))
        .run();
    } else if (row.entityType === "OPNAME") {
      tx.update(localStokOpname)
        .set({ statusSinkron: "MENUNGGU_SINKRON", syncError: null })
        .where(eq(localStokOpname.id, row.entityId))
        .run();
    } else {
      tx.update(localSesiKasir)
        .set({ statusSinkron: "MENUNGGU_SINKRON", syncError: null })
        .where(eq(localSesiKasir.id, row.entityId))
        .run();
    }
  });
}

export function retryAllFailedOutbox(db: PosDrizzleDb): number {
  const failed = db
    .select({ seq: syncOutbox.seq })
    .from(syncOutbox)
    .where(eq(syncOutbox.status, "GAGAL_SINKRON"))
    .all();
  for (const row of failed) {
    retryOutboxItem(db, row.seq);
  }
  return failed.length;
}

export function listOutbox(db: PosDrizzleDb, limit = 120): SyncOutboxRow[] {
  return db
    .select()
    .from(syncOutbox)
    .orderBy(desc(syncOutbox.seq))
    .limit(limit)
    .all()
    .map(mapOutbox);
}

export function getPendingPhotoBatch(
  db: PosDrizzleDb,
  nowMs: number = Date.now(),
): PhotoUploadQueueRow[] {
  const rows = db
    .select()
    .from(photoUploadQueue)
    .where(eq(photoUploadQueue.status, "MENUNGGU_SINKRON"))
    .orderBy(asc(photoUploadQueue.createdAt))
    .all();

  // Hanya unggah foto jika header `local_pembelian` sudah TERSINKRON di server!
  return rows
    .filter((r) => {
      if (r.nextRetryAt !== null && r.nextRetryAt > nowMs) return false;
      const pmb = db
        .select({ statusSinkron: localPembelian.statusSinkron })
        .from(localPembelian)
        .where(eq(localPembelian.id, r.pembelianId))
        .get();
      return pmb?.statusSinkron === "TERSINKRON";
    })
    .map(mapPhotoQueue);
}

export function markPhotoSending(db: PosDrizzleDb, id: string): void {
  db.update(photoUploadQueue)
    .set({ status: "SEDANG_SINKRON" })
    .where(eq(photoUploadQueue.id, id))
    .run();
}

export function markPhotoUploaded(
  db: PosDrizzleDb,
  id: string,
  pembelianId: string,
  remotePreviewUrl: string | null,
): void {
  db.transaction((tx) => {
    tx.update(photoUploadQueue)
      .set({ status: "TERSINKRON", lastError: null, nextRetryAt: null })
      .where(eq(photoUploadQueue.id, id))
      .run();
    tx.update(localPembelian)
      .set({
        statusBukti: "LENGKAP",
        statusVerifikasiBukti: "BELUM_DIVERIFIKASI",
        ...(remotePreviewUrl ? { photoRemoteUrl: remotePreviewUrl } : {}),
      })
      .where(eq(localPembelian.id, pembelianId))
      .run();
  });
}

export function markPhotoFailed(
  db: PosDrizzleDb,
  id: string,
  errorMessage: string,
  transient: boolean,
): void {
  const row = db.select().from(photoUploadQueue).where(eq(photoUploadQueue.id, id)).get();
  if (!row) return;
  const nextRetryCount = row.retryCount + 1;
  const shouldKeepRetrying = transient && nextRetryCount < 5;
  const backoffMs = Math.min(5 * 60_000, 10_000 * 2 ** Math.min(nextRetryCount - 1, 5));

  db.update(photoUploadQueue)
    .set({
      status: shouldKeepRetrying ? "MENUNGGU_SINKRON" : "GAGAL_SINKRON",
      retryCount: nextRetryCount,
      nextRetryAt: shouldKeepRetrying ? Date.now() + backoffMs : null,
      lastError: errorMessage,
    })
    .where(eq(photoUploadQueue.id, id))
    .run();
}

export function retryPhotoItem(db: PosDrizzleDb, id: string): void {
  db.update(photoUploadQueue)
    .set({ status: "MENUNGGU_SINKRON", nextRetryAt: null, lastError: null })
    .where(eq(photoUploadQueue.id, id))
    .run();
}

export function listPhotoQueue(db: PosDrizzleDb, limit = 100): PhotoUploadQueueRow[] {
  return db
    .select()
    .from(photoUploadQueue)
    .orderBy(desc(photoUploadQueue.createdAt))
    .limit(limit)
    .all()
    .map(mapPhotoQueue);
}

export function listSyncedPhotoLocalUris(db: PosDrizzleDb): string[] {
  return db
    .select({ uri: photoUploadQueue.localFileUri })
    .from(photoUploadQueue)
    .where(eq(photoUploadQueue.status, "TERSINKRON"))
    .all()
    .map((r) => r.uri);
}

export function getQueueCounts(db: PosDrizzleDb): {
  pendingOutboxCount: number;
  failedOutboxCount: number;
  pendingPhotoCount: number;
  failedPhotoCount: number;
} {
  const outRows = db.select({ status: syncOutbox.status }).from(syncOutbox).all();
  const photoRows = db.select({ status: photoUploadQueue.status }).from(photoUploadQueue).all();

  let pendingOutboxCount = 0;
  let failedOutboxCount = 0;
  for (const r of outRows) {
    if (r.status === "MENUNGGU_SINKRON" || r.status === "SEDANG_SINKRON") pendingOutboxCount += 1;
    else if (r.status === "GAGAL_SINKRON") failedOutboxCount += 1;
  }

  let pendingPhotoCount = 0;
  let failedPhotoCount = 0;
  for (const r of photoRows) {
    if (r.status === "MENUNGGU_SINKRON" || r.status === "SEDANG_SINKRON") pendingPhotoCount += 1;
    else if (r.status === "GAGAL_SINKRON") failedPhotoCount += 1;
  }

  return { pendingOutboxCount, failedOutboxCount, pendingPhotoCount, failedPhotoCount };
}
