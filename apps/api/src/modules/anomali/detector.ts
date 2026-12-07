import { createHash } from "node:crypto";
import { type getInternalRwDb, schema } from "@kopdes/db/internal";
import { DEFAULT_THRESHOLDS } from "@kopdes/shared/constants";
import type {
  JenisAnomali,
  KategoriPengeluaran,
  TingkatKeparahan,
  ZonaWaktu,
} from "@kopdes/shared/enums";
import { formatDateCompactKopdes, formatRupiah, generateUuidV7 } from "@kopdes/shared/format";
import {
  type KlasifikasiHargaResult,
  cekTransaksiBesar,
  hitungRealisasiAnggaran,
} from "@kopdes/shared/rules";
import { and, eq, gte, lt, lte, sql } from "drizzle-orm";
import { resolveEffectiveThresholds } from "../konfigurasi/service.ts";
import { type TargetKopdesInfo, notifyAnomalyCreated } from "../notifikasi/service.ts";

type InternalDb = ReturnType<typeof getInternalRwDb>;
type DbExecutor = Pick<InternalDb, "select" | "insert" | "update">;

export interface AnomalyCreationInput {
  dedupKey: string;
  kopdes: TargetKopdesInfo;
  jenis: JenisAnomali;
  keparahan: TingkatKeparahan;
  referensiTipe: string;
  referensiId: string;
  judul: string;
  nilaiTerukur: number | null;
  nilaiPembanding: number | null;
  keandalanRendah?: boolean;
  metadata?: Record<string, unknown>;
  pesanNotifikasi?: string;
  now?: Date;
}

export interface UpsertAnomalyResult {
  id: string | null;
  created: boolean;
}

// =============================================================================
// Helper teks & tanggal untuk BR-20 (Trigram similarity >= 0.6)
// =============================================================================

export function normalizeTextForSimilarity(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function buildTrigrams(normalized: string): Set<string> {
  if (!normalized) return new Set();
  const padded = `  ${normalized} `;
  const set = new Set<string>();
  for (let i = 0; i <= padded.length - 3; i++) {
    set.add(padded.slice(i, i + 3));
  }
  return set;
}

/**
 * Menghitung kemiripan trigram (Jaccard-style seperti pg_trgm) antara 2 string.
 */
export function trigramSimilarity(a: string, b: string): number {
  const na = normalizeTextForSimilarity(a);
  const nb = normalizeTextForSimilarity(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const ta = buildTrigrams(na);
  const tb = buildTrigrams(nb);
  if (ta.size === 0 || tb.size === 0) return 0;
  let intersection = 0;
  for (const gram of ta) {
    if (tb.has(gram)) intersection++;
  }
  const union = ta.size + tb.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function isSimilarRecipientOrNote(
  a: { penerima: string | null; keterangan: string },
  b: { penerima: string | null; keterangan: string },
): boolean {
  const pa = normalizeTextForSimilarity(a.penerima ?? "");
  const pb = normalizeTextForSimilarity(b.penerima ?? "");
  if (pa && pb) {
    if (pa === pb || trigramSimilarity(pa, pb) >= 0.6) return true;
  }
  const ka = normalizeTextForSimilarity(a.keterangan);
  const kb = normalizeTextForSimilarity(b.keterangan);
  if (ka && kb) {
    if (ka === kb || trigramSimilarity(ka, kb) >= 0.6) return true;
  }
  return false;
}

function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y ?? 2026, (m ?? 1) - 1, (d ?? 1) + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

export function monthDateBounds(periode: string): { startDate: string; endDate: string } {
  const [yStr, mStr] = periode.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    startDate: `${periode}-01`,
    endDate: `${periode}-${String(lastDay).padStart(2, "0")}`,
  };
}

function toIsoDateInZone(now: Date, zonaWaktu: ZonaWaktu): string {
  const c = formatDateCompactKopdes(now, zonaWaktu);
  return `${c.slice(0, 4)}-${c.slice(4, 6)}-${c.slice(6, 8)}`;
}

// =============================================================================
// Core idempotent anomaly writer + notification dispatcher
// =============================================================================

export async function createAnomalyIdempotent(
  db: DbExecutor,
  input: AnomalyCreationInput,
): Promise<UpsertAnomalyResult> {
  const now = input.now ?? new Date();
  const candidateId = generateUuidV7(now.getTime());

  const [inserted] = await db
    .insert(schema.anomali)
    .values({
      id: candidateId,
      dedupKey: input.dedupKey.slice(0, 160),
      kopdesId: input.kopdes.id,
      jenis: input.jenis,
      keparahan: input.keparahan,
      referensiTipe: input.referensiTipe,
      referensiId: input.referensiId,
      judul: input.judul.slice(0, 200),
      nilaiTerukur: input.nilaiTerukur !== null ? input.nilaiTerukur.toFixed(2) : null,
      nilaiPembanding: input.nilaiPembanding !== null ? input.nilaiPembanding.toFixed(2) : null,
      keandalanRendah: input.keandalanRendah ?? false,
      metadata: input.metadata ?? {},
      status: "BARU",
      waktuDeteksi: now,
      updatedAt: now,
    })
    .onConflictDoNothing({ target: schema.anomali.dedupKey })
    .returning({ id: schema.anomali.id });

  if (!inserted) {
    // Jika anomali OVER_BUDGET masih berstatus BARU dan naik keparahan SEDANG -> TINGGI, perbarui angkanya
    if (input.jenis === "OVER_BUDGET" || input.jenis === "HARGA_PASAR") {
      await db
        .update(schema.anomali)
        .set({
          keparahan: input.keparahan,
          nilaiTerukur: input.nilaiTerukur !== null ? input.nilaiTerukur.toFixed(2) : null,
          nilaiPembanding: input.nilaiPembanding !== null ? input.nilaiPembanding.toFixed(2) : null,
          metadata: input.metadata ?? {},
          updatedAt: now,
        })
        .where(and(eq(schema.anomali.dedupKey, input.dedupKey), eq(schema.anomali.status, "BARU")));
    }

    const [existing] = await db
      .select({ id: schema.anomali.id })
      .from(schema.anomali)
      .where(eq(schema.anomali.dedupKey, input.dedupKey))
      .limit(1);

    return { id: existing?.id ?? null, created: false };
  }

  await notifyAnomalyCreated(db, {
    kopdes: input.kopdes,
    anomaliId: inserted.id,
    jenis: input.jenis,
    keparahan: input.keparahan,
    judul: input.judul,
    pesan:
      input.pesanNotifikasi ??
      `${input.judul} pada ${input.kopdes.nama ?? "Kopdes"} memerlukan perhatian dan verifikasi.`,
    now,
  });

  return { id: inserted.id, created: true };
}

// =============================================================================
// 1. Evaluasi Anomali Pengeluaran (TANPA_BUKTI, LUAR_RAB, OVER_BUDGET, BESAR, BERULANG)
// =============================================================================

export async function evaluatePengeluaranAnomalies(
  db: DbExecutor,
  params: {
    kopdes: TargetKopdesInfo;
    pengeluaranRow: typeof schema.pengeluaran.$inferSelect;
    now?: Date;
  },
): Promise<string[]> {
  const { kopdes, pengeluaranRow } = params;
  const now = params.now ?? new Date();
  const createdIds: string[] = [];

  const thresholds = await resolveEffectiveThresholds(db, {
    kabKotaKode: kopdes.kabKotaKode,
    provinsiKode: kopdes.provinsiKode,
  });

  const periode = pengeluaranRow.tanggal.slice(0, 7);
  const { startDate, endDate } = monthDateBounds(periode);

  // A. TANPA_BUKTI (BR-11, FR-ANM-06) — hanya untuk entri normal tanpa bukti
  if (!pengeluaranRow.entriKoreksi && pengeluaranRow.statusBukti === "TANPA_BUKTI") {
    const res = await createAnomalyIdempotent(db, {
      dedupKey: `TANPA_BUKTI:${pengeluaranRow.id}`,
      kopdes,
      jenis: "TANPA_BUKTI",
      keparahan: "SEDANG",
      referensiTipe: "PENGELUARAN",
      referensiId: pengeluaranRow.id,
      judul: `Pengeluaran tanpa bukti (${pengeluaranRow.kategori}): ${formatRupiah(pengeluaranRow.nominal)}`,
      nilaiTerukur: pengeluaranRow.nominal,
      nilaiPembanding: null,
      metadata: {
        periode,
        pengeluaran_id: pengeluaranRow.id,
        kategori: pengeluaranRow.kategori,
        tanggal: pengeluaranRow.tanggal,
        nominal: pengeluaranRow.nominal,
        penerima: pengeluaranRow.penerima,
        keterangan: pengeluaranRow.keterangan,
      },
      pesanNotifikasi: `Pengeluaran ${pengeluaranRow.kategori} senilai ${formatRupiah(pengeluaranRow.nominal)} dicatat tanpa berkas bukti transaksi.`,
      now,
    });
    if (res.created && res.id) createdIds.push(res.id);
  }

  // B. Realisasi RAB per kategori (PENGELUARAN_LUAR_RAB & OVER_BUDGET — BR-13, FR-ANM-03)
  const [rabRow] = await db
    .select()
    .from(schema.anggaran)
    .where(
      and(
        eq(schema.anggaran.kopdesId, kopdes.id),
        eq(schema.anggaran.periode, periode),
        eq(schema.anggaran.kategori, pengeluaranRow.kategori),
      ),
    )
    .limit(1);

  const [sumRow] = await db
    .select({
      neto: sql<number>`COALESCE(SUM(${schema.pengeluaran.nominal}), 0)`,
    })
    .from(schema.pengeluaran)
    .where(
      and(
        eq(schema.pengeluaran.kopdesId, kopdes.id),
        eq(schema.pengeluaran.kategori, pengeluaranRow.kategori),
        gte(schema.pengeluaran.tanggal, startDate),
        lte(schema.pengeluaran.tanggal, endDate),
      ),
    );

  const netoKategori = Number(sumRow?.neto ?? 0);
  const rabNominal = rabRow?.nominal ?? null;

  if ((rabNominal === null || rabNominal <= 0) && netoKategori > 0) {
    const res = await createAnomalyIdempotent(db, {
      dedupKey: `PENGELUARAN_LUAR_RAB:${kopdes.id}:${periode}:${pengeluaranRow.kategori}`,
      kopdes,
      jenis: "PENGELUARAN_LUAR_RAB",
      keparahan: "SEDANG",
      referensiTipe: "PENGELUARAN",
      referensiId: pengeluaranRow.id,
      judul: `Pengeluaran luar RAB kategori ${pengeluaranRow.kategori} (${periode})`,
      nilaiTerukur: netoKategori,
      nilaiPembanding: 0,
      metadata: {
        periode,
        kategori: pengeluaranRow.kategori,
        total_pengeluaran_neto: netoKategori,
        anggaran_periode: rabNominal ?? 0,
        pengeluaran_pemicu_id: pengeluaranRow.id,
      },
      pesanNotifikasi: `Terdapat pengeluaran kategori ${pengeluaranRow.kategori} (${formatRupiah(netoKategori)}) pada periode ${periode} tanpa alokasi RAB.`,
      now,
    });
    if (res.created && res.id) createdIds.push(res.id);
  } else if (rabNominal !== null && rabNominal > 0) {
    const realisasiPersen = hitungRealisasiAnggaran(netoKategori, rabNominal);
    if (realisasiPersen !== null && realisasiPersen > 100) {
      const keparahan: TingkatKeparahan = realisasiPersen > 115 ? "TINGGI" : "SEDANG";
      const res = await createAnomalyIdempotent(db, {
        dedupKey: `OVER_BUDGET:${kopdes.id}:${periode}:${pengeluaranRow.kategori}`,
        kopdes,
        jenis: "OVER_BUDGET",
        keparahan,
        referensiTipe: "ANGGARAN",
        referensiId: rabRow?.id ?? pengeluaranRow.id,
        judul: `Realisasi RAB ${pengeluaranRow.kategori} melebihi anggaran (${realisasiPersen.toFixed(1)}%)`,
        nilaiTerukur: netoKategori,
        nilaiPembanding: rabNominal,
        metadata: {
          periode,
          kategori: pengeluaranRow.kategori,
          total_pengeluaran_neto: netoKategori,
          anggaran_periode: rabNominal,
          realisasi_persen: realisasiPersen,
          pengeluaran_pemicu_id: pengeluaranRow.id,
        },
        pesanNotifikasi: `Pengeluaran kategori ${pengeluaranRow.kategori} (${periode}) mencapai ${realisasiPersen.toFixed(1)}% (${formatRupiah(netoKategori)} dari RAB ${formatRupiah(rabNominal)}).`,
        now,
      });
      if (res.created && res.id) createdIds.push(res.id);
    }
  }

  // C. TRANSAKSI_BESAR (BR-12, FR-ANM-05) — hanya untuk entri normal > 0
  if (!pengeluaranRow.entriKoreksi && pengeluaranRow.nominal > 0) {
    const besar = cekTransaksiBesar({
      nominal: pengeluaranRow.nominal,
      rabBulananKategori: rabNominal,
      persenAmbangBesar: thresholds.ambangBesarPersenRab,
      nominalAmbangBesar: thresholds.ambangBesarNominal,
    });
    if (besar.isBesar && besar.keparahan) {
      const res = await createAnomalyIdempotent(db, {
        dedupKey: `TRANSAKSI_BESAR:${pengeluaranRow.id}`,
        kopdes,
        jenis: "TRANSAKSI_BESAR",
        keparahan: besar.keparahan,
        referensiTipe: "PENGELUARAN",
        referensiId: pengeluaranRow.id,
        judul: `Transaksi pengeluaran bernilai besar (${pengeluaranRow.kategori}): ${formatRupiah(pengeluaranRow.nominal)}`,
        nilaiTerukur: pengeluaranRow.nominal,
        nilaiPembanding: besar.batasEfektif,
        metadata: {
          periode,
          pengeluaran_id: pengeluaranRow.id,
          kategori: pengeluaranRow.kategori,
          tanggal: pengeluaranRow.tanggal,
          nominal: pengeluaranRow.nominal,
          batas_efektif: besar.batasEfektif,
          rab_kategori: rabNominal,
          ambang_persen_rab: thresholds.ambangBesarPersenRab,
          ambang_nominal: thresholds.ambangBesarNominal,
        },
        pesanNotifikasi: `Pengeluaran ${pengeluaranRow.kategori} senilai ${formatRupiah(pengeluaranRow.nominal)} melampaui ambang transaksi besar (${formatRupiah(besar.batasEfektif)}).`,
        now,
      });
      if (res.created && res.id) createdIds.push(res.id);
    }

    // D. PENGELUARAN_BERULANG (BR-20, FR-ANM-04)
    const windowStart = shiftIsoDate(
      pengeluaranRow.tanggal,
      -(Math.max(1, thresholds.berulangWindowHari) - 1),
    );
    const candidates = await db
      .select()
      .from(schema.pengeluaran)
      .where(
        and(
          eq(schema.pengeluaran.kopdesId, kopdes.id),
          eq(schema.pengeluaran.kategori, pengeluaranRow.kategori),
          eq(schema.pengeluaran.entriKoreksi, false),
          gte(schema.pengeluaran.tanggal, windowStart),
          lte(schema.pengeluaran.tanggal, pengeluaranRow.tanggal),
        ),
      );

    const tolRatio = thresholds.berulangToleransiPersen / 100;
    const minNominal = Math.floor(pengeluaranRow.nominal * (1 - tolRatio));
    const maxNominal = Math.ceil(pengeluaranRow.nominal * (1 + tolRatio));

    const cluster = candidates.filter((c) => {
      if (c.nominal < minNominal || c.nominal > maxNominal) return false;
      if (c.id === pengeluaranRow.id) return true;
      return isSimilarRecipientOrNote(
        { penerima: c.penerima, keterangan: c.keterangan },
        { penerima: pengeluaranRow.penerima, keterangan: pengeluaranRow.keterangan },
      );
    });

    if (cluster.length >= thresholds.berulangMinCount) {
      const sortedDates = cluster.map((c) => c.tanggal).sort();
      const earliestDate = sortedDates[0] ?? windowStart;
      // Bucket nominal berdasarkan ±5% agar tidak duplikat dalam klaster yang sama
      const nominalBucket = Math.round(
        pengeluaranRow.nominal / Math.max(1000, Math.round(pengeluaranRow.nominal * 0.05)),
      );
      const labelSeed = normalizeTextForSimilarity(
        pengeluaranRow.penerima || pengeluaranRow.keterangan,
      ).slice(0, 40);
      const labelHash = createHash("sha256").update(labelSeed).digest("hex").slice(0, 10);
      const dedupKey = `PENGELUARAN_BERULANG:${kopdes.id}:${pengeluaranRow.kategori}:${earliestDate}:${nominalBucket}:${labelHash}`;

      const totalKlaster = cluster.reduce((acc, c) => acc + c.nominal, 0);
      const res = await createAnomalyIdempotent(db, {
        dedupKey,
        kopdes,
        jenis: "PENGELUARAN_BERULANG",
        keparahan: "SEDANG",
        referensiTipe: "PENGELUARAN",
        referensiId: pengeluaranRow.id,
        judul: `Pengeluaran berulang ${cluster.length}× (${pengeluaranRow.kategori}) dalam ${thresholds.berulangWindowHari} hari`,
        nilaiTerukur: cluster.length,
        nilaiPembanding: thresholds.berulangMinCount,
        metadata: {
          periode,
          kategori: pengeluaranRow.kategori,
          jumlah_transaksi: cluster.length,
          window_hari: thresholds.berulangWindowHari,
          total_nominal_klaster: totalKlaster,
          rata_rata_nominal: Math.round(totalKlaster / cluster.length),
          penerima: pengeluaranRow.penerima,
          keterangan_contoh: pengeluaranRow.keterangan,
          pengeluaran_ids: cluster.map((c) => c.id),
        },
        pesanNotifikasi: `Terdeteksi ${cluster.length} pengeluaran mirip pada kategori ${pengeluaranRow.kategori} (~${formatRupiah(pengeluaranRow.nominal)}) dalam ${thresholds.berulangWindowHari} hari.`,
        now,
      });
      if (res.created && res.id) createdIds.push(res.id);
    }
  }

  return createdIds;
}

// =============================================================================
// 2. Evaluasi BUKTI_TIDAK_VALID (FR-PMT-03, FR-ANM-06)
// =============================================================================

export async function evaluateBuktiTidakValidAnomaly(
  db: DbExecutor,
  params: {
    kopdes: TargetKopdesInfo;
    buktiRow: typeof schema.buktiTransaksi.$inferSelect;
    catatan: string;
    diverifikasiOleh: string;
    nominalPengeluaran?: number | null;
    periode?: string | null;
    now?: Date;
  },
): Promise<UpsertAnomalyResult> {
  return createAnomalyIdempotent(db, {
    dedupKey: `BUKTI_TIDAK_VALID:${params.buktiRow.id}`,
    kopdes: params.kopdes,
    jenis: "BUKTI_TIDAK_VALID",
    keparahan: "TINGGI",
    referensiTipe: "BUKTI_TRANSAKSI",
    referensiId: params.buktiRow.id,
    judul: `Bukti transaksi (${params.buktiRow.jenis}) dinyatakan TIDAK VALID`,
    nilaiTerukur: params.nominalPengeluaran ?? null,
    nilaiPembanding: null,
    metadata: {
      ...(params.periode ? { periode: params.periode } : {}),
      bukti_id: params.buktiRow.id,
      pengeluaran_id: params.buktiRow.pengeluaranId,
      pembelian_id: params.buktiRow.pembelianId,
      jenis_bukti: params.buktiRow.jenis,
      original_filename: params.buktiRow.originalFilename,
      catatan_verifikasi: params.catatan,
      diverifikasi_oleh: params.diverifikasiOleh,
    },
    pesanNotifikasi: `Bukti transaksi '${params.buktiRow.originalFilename}' ditolak (TIDAK VALID): ${params.catatan}`,
    now: params.now,
  });
}

// =============================================================================
// 3. Evaluasi Harga Barang (HARGA_HET & HARGA_PASAR — FR-ANM-01, FR-ANM-02)
// =============================================================================

export async function evaluateHargaBarangAnomaly(
  db: DbExecutor,
  params: {
    kopdes: TargetKopdesInfo;
    barangRow: Pick<
      typeof schema.barang.$inferSelect,
      "id" | "kodeSku" | "nama" | "kategori" | "satuan" | "teregulasi"
    >;
    result: KlasifikasiHargaResult;
    tanggal: string;
    now?: Date;
  },
): Promise<UpsertAnomalyResult | null> {
  const candidate = params.result.anomalyCandidate;
  if (!candidate) return null;

  const isHet = candidate.jenis === "HARGA_HET";
  const pct = isHet ? params.result.selisihAcuanPersen : params.result.selisihPasarPersen;
  const judul = isHet
    ? `Harga ${params.barangRow.nama} (${params.barangRow.kodeSku}) melampaui HET (+${pct?.toFixed(1) ?? "0"}%)`
    : `Harga ${params.barangRow.nama} (${params.barangRow.kodeSku}) jauh di atas pasar (+${pct?.toFixed(1) ?? "0"}%)`;

  return createAnomalyIdempotent(db, {
    dedupKey: `${candidate.jenis}:${params.barangRow.id}:${params.tanggal}`,
    kopdes: params.kopdes,
    jenis: candidate.jenis,
    keparahan: candidate.keparahan,
    referensiTipe: "BARANG",
    referensiId: params.barangRow.id,
    judul,
    nilaiTerukur: candidate.nilaiTerukur,
    nilaiPembanding: candidate.nilaiPembanding,
    keandalanRendah: candidate.keandalanRendah,
    metadata: {
      barang_id: params.barangRow.id,
      kode_sku: params.barangRow.kodeSku,
      nama_barang: params.barangRow.nama,
      kategori: params.barangRow.kategori,
      satuan: params.barangRow.satuan,
      teregulasi: params.barangRow.teregulasi,
      tanggal: params.tanggal,
      harga_kopdes_baku: params.result.hargaKopdesBaku,
      selisih_pasar_persen: params.result.selisihPasarPersen,
      selisih_acuan_persen: params.result.selisihAcuanPersen,
      is_stale: params.result.isStale,
    },
    pesanNotifikasi: `${judul}: harga jual ${formatRupiah(candidate.nilaiTerukur)} vs pembanding ${formatRupiah(candidate.nilaiPembanding)}.`,
    now: params.now,
  });
}

// =============================================================================
// 4. Evaluasi OVERRIDE_HARGA_BERULANG (BR-20, FR-ANM-06)
// =============================================================================

export async function evaluateOverrideBerulangAnomaly(
  db: DbExecutor,
  params: {
    kopdes: TargetKopdesInfo & { zonaWaktu: ZonaWaktu };
    kasirId: string;
    penjualanId: string;
    waktuTransaksi: Date;
    now?: Date;
  },
): Promise<string[]> {
  const now = params.now ?? new Date();
  const createdIds: string[] = [];

  const localDate = toIsoDateInZone(params.waktuTransaksi, params.kopdes.zonaWaktu);
  const startOfDayUtc = new Date(params.waktuTransaksi.getTime() - 24 * 60 * 60 * 1000);
  const startOfWeekUtc = new Date(params.waktuTransaksi.getTime() - 7 * 24 * 60 * 60 * 1000);

  const recentOverrides = await db
    .select({
      id: schema.transaksiPenjualan.id,
      waktuTransaksi: schema.transaksiPenjualan.waktuTransaksi,
    })
    .from(schema.transaksiPenjualan)
    .where(
      and(
        eq(schema.transaksiPenjualan.kopdesId, params.kopdes.id),
        eq(schema.transaksiPenjualan.kasirId, params.kasirId),
        eq(schema.transaksiPenjualan.hasOverride, true),
        eq(schema.transaksiPenjualan.status, "NORMAL"),
        gte(schema.transaksiPenjualan.waktuTransaksi, startOfWeekUtc),
      ),
    );

  const sameDayCount = recentOverrides.filter(
    (r) =>
      r.waktuTransaksi >= startOfDayUtc &&
      toIsoDateInZone(r.waktuTransaksi, params.kopdes.zonaWaktu) === localDate,
  ).length;

  const sevenDayCount = recentOverrides.length;

  if (sameDayCount >= DEFAULT_THRESHOLDS.overrideHarianMinCount) {
    const res = await createAnomalyIdempotent(db, {
      dedupKey: `OVERRIDE_HARGA_BERULANG:${params.kopdes.id}:${params.kasirId}:DAY:${localDate}`,
      kopdes: params.kopdes,
      jenis: "OVERRIDE_HARGA_BERULANG",
      keparahan: "SEDANG",
      referensiTipe: "PENJUALAN",
      referensiId: params.penjualanId,
      judul: `Override harga berulang oleh kasir (${sameDayCount}× pada ${localDate})`,
      nilaiTerukur: sameDayCount,
      nilaiPembanding: DEFAULT_THRESHOLDS.overrideHarianMinCount,
      metadata: {
        kasir_id: params.kasirId,
        tanggal: localDate,
        window: "1_HARI",
        jumlah_override: sameDayCount,
        ambang: DEFAULT_THRESHOLDS.overrideHarianMinCount,
      },
      pesanNotifikasi: `Kasir melakukan ${sameDayCount}× override harga manual pada ${localDate} (ambang harian: ${DEFAULT_THRESHOLDS.overrideHarianMinCount}×).`,
      now,
    });
    if (res.created && res.id) createdIds.push(res.id);
  }

  if (sevenDayCount >= DEFAULT_THRESHOLDS.overrideMingguanMinCount) {
    const weekAnchor = shiftIsoDate(localDate, -6);
    const res = await createAnomalyIdempotent(db, {
      dedupKey: `OVERRIDE_HARGA_BERULANG:${params.kopdes.id}:${params.kasirId}:WEEK:${weekAnchor}`,
      kopdes: params.kopdes,
      jenis: "OVERRIDE_HARGA_BERULANG",
      keparahan: "SEDANG",
      referensiTipe: "PENJUALAN",
      referensiId: params.penjualanId,
      judul: `Override harga berulang oleh kasir (${sevenDayCount}× dalam 7 hari)`,
      nilaiTerukur: sevenDayCount,
      nilaiPembanding: DEFAULT_THRESHOLDS.overrideMingguanMinCount,
      metadata: {
        kasir_id: params.kasirId,
        tanggal_akhir: localDate,
        window: "7_HARI",
        jumlah_override: sevenDayCount,
        ambang: DEFAULT_THRESHOLDS.overrideMingguanMinCount,
      },
      pesanNotifikasi: `Kasir melakukan ${sevenDayCount}× override harga manual dalam 7 hari terakhir (ambang: ${DEFAULT_THRESHOLDS.overrideMingguanMinCount}×).`,
      now,
    });
    if (res.created && res.id) createdIds.push(res.id);
  }

  return createdIds;
}

// =============================================================================
// 5. Daily Sweep (BullMQ job `anomaly:daily-sweep` — 01:00 WIB)
// =============================================================================

export async function runAnomalyDailySweep(
  db: DbExecutor,
  now: Date = new Date(),
): Promise<{ kopdesChecked: number; anomaliesCreated: number }> {
  const activeKopdes = await db
    .select()
    .from(schema.kopdes)
    .where(eq(schema.kopdes.status, "AKTIF"));

  let anomaliesCreated = 0;

  for (const k of activeKopdes) {
    const todayLocal = toIsoDateInZone(now, k.zonaWaktu);
    const periode = todayLocal.slice(0, 7);
    const { startDate, endDate } = monthDateBounds(periode);

    // 1. Cek stok negatif yang mungkin terlewat
    const negStokRows = await db
      .select({
        barangId: schema.stok.barangId,
        saldo: schema.stok.saldo,
        kodeSku: schema.barang.kodeSku,
        nama: schema.barang.nama,
        satuan: schema.barang.satuan,
      })
      .from(schema.stok)
      .innerJoin(schema.barang, eq(schema.stok.barangId, schema.barang.id))
      .where(and(eq(schema.stok.kopdesId, k.id), lt(schema.stok.saldo, "0")));

    for (const ns of negStokRows) {
      const saldoNum = Number(ns.saldo);
      const res = await createAnomalyIdempotent(db, {
        dedupKey: `STOK_NEGATIF_SWEEP:${k.id}:${ns.barangId}:${todayLocal}`,
        kopdes: k,
        jenis: "STOK_NEGATIF",
        keparahan: "SEDANG",
        referensiTipe: "BARANG",
        referensiId: ns.barangId,
        judul: `Stok negatif ${ns.kodeSku} (${ns.nama}): ${saldoNum} ${ns.satuan}`,
        nilaiTerukur: saldoNum,
        nilaiPembanding: 0,
        metadata: {
          barang_id: ns.barangId,
          kode_sku: ns.kodeSku,
          nama_barang: ns.nama,
          saldo: saldoNum,
          sweep_date: todayLocal,
        },
        now,
      });
      if (res.created) anomaliesCreated++;
    }

    // 2. Cek pengeluaran bulan berjalan (tanpa bukti, over budget, luar RAB, besar, berulang)
    const expRows = await db
      .select()
      .from(schema.pengeluaran)
      .where(
        and(
          eq(schema.pengeluaran.kopdesId, k.id),
          eq(schema.pengeluaran.entriKoreksi, false),
          gte(schema.pengeluaran.tanggal, startDate),
          lte(schema.pengeluaran.tanggal, endDate),
        ),
      );

    for (const exp of expRows) {
      const created = await evaluatePengeluaranAnomalies(db, {
        kopdes: k,
        pengeluaranRow: exp,
        now,
      });
      anomaliesCreated += created.length;
    }

    // 3. Cek perbandingan harga terbaru yang masih ANOMALI
    const anomHargaRows = await db
      .select({
        ph: schema.perbandinganHarga,
        barang: {
          id: schema.barang.id,
          kodeSku: schema.barang.kodeSku,
          nama: schema.barang.nama,
          kategori: schema.barang.kategori,
          satuan: schema.barang.satuan,
          teregulasi: schema.barang.teregulasi,
        },
      })
      .from(schema.perbandinganHarga)
      .innerJoin(schema.barang, eq(schema.perbandinganHarga.barangId, schema.barang.id))
      .where(
        and(
          eq(schema.perbandinganHarga.kopdesId, k.id),
          eq(schema.perbandinganHarga.tanggal, todayLocal),
          eq(schema.perbandinganHarga.statusKewajaran, "ANOMALI"),
        ),
      );

    for (const row of anomHargaRows) {
      const isHet =
        row.barang.teregulasi &&
        row.ph.hargaAcuan !== null &&
        row.ph.hargaKopdesBaku > row.ph.hargaAcuan;
      const jenis: JenisAnomali = isHet ? "HARGA_HET" : "HARGA_PASAR";
      const pct = isHet
        ? Number(row.ph.selisihAcuanPersen ?? 0)
        : Number(row.ph.selisihPasarPersen ?? 0);
      const keparahan: TingkatKeparahan = isHet || pct > 35 ? "TINGGI" : "SEDANG";
      const res = await createAnomalyIdempotent(db, {
        dedupKey: `${jenis}:${row.barang.id}:${row.ph.tanggal}`,
        kopdes: k,
        jenis,
        keparahan,
        referensiTipe: "BARANG",
        referensiId: row.barang.id,
        judul: isHet
          ? `Harga ${row.barang.nama} (${row.barang.kodeSku}) melampaui HET (+${pct.toFixed(1)}%)`
          : `Harga ${row.barang.nama} (${row.barang.kodeSku}) melampaui harga pasar (+${pct.toFixed(1)}%)`,
        nilaiTerukur: row.ph.hargaKopdesBaku,
        nilaiPembanding: isHet ? row.ph.hargaAcuan : row.ph.hargaPasar,
        keandalanRendah: row.ph.isStale,
        metadata: {
          barang_id: row.barang.id,
          tanggal: row.ph.tanggal,
          selisih_pasar_persen: row.ph.selisihPasarPersen,
          selisih_acuan_persen: row.ph.selisihAcuanPersen,
        },
        now,
      });
      if (res.created) anomaliesCreated++;
    }
  }

  return { kopdesChecked: activeKopdes.length, anomaliesCreated };
}

export type { KategoriPengeluaran };
