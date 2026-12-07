import { DEFAULT_BOBOT_KEPATUHAN, DEFAULT_THRESHOLDS, PENALTI_ANOMALI } from "./constants.ts";
import type {
  JenisAnomali,
  JenisPromo,
  KategoriKepatuhan,
  StatusAnomali,
  StatusKewajaran,
  TingkatKeparahan,
} from "./enums.ts";
import { formatDateCompactKopdes, formatRupiah } from "./format.ts";

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

// =============================================================================
// BR-17: Promo & Harga Grosir Otomatis (Non-Stackable, Dilarang untuk HET)
// =============================================================================

export interface PromoRuleInput {
  id: string;
  namaLabel: string;
  jenis: JenisPromo;
  minQty: number;
  nilai: number;
  berlakuMulai: Date;
  berlakuSelesai: Date | null;
  aktif: boolean;
}

export interface PromoEvaluationResult {
  hargaStandar: number;
  hargaFinalSatuan: number;
  diskonSatuan: number;
  promoTerpilih: {
    id: string;
    namaLabel: string;
    jenis: JenisPromo;
  } | null;
  upsellHint: string | null;
}

function computeCandidateUnitPrice(hargaStandar: number, rule: PromoRuleInput): number {
  switch (rule.jenis) {
    case "DISKON_NOMINAL":
      return Math.max(0, hargaStandar - Math.round(rule.nilai));
    case "DISKON_PERSEN": {
      const pct = Math.min(100, Math.max(0, rule.nilai));
      return Math.max(0, hargaStandar - Math.round((hargaStandar * pct) / 100));
    }
    case "HARGA_SPESIAL":
    case "GROSIR_BERTINGKAT":
      return Math.max(0, Math.min(hargaStandar, Math.round(rule.nilai)));
  }
}

/**
 * Mengevaluasi daftar promo/grosir untuk 1 item keranjang sesuai BR-17:
 * - Jika `teregulasi = true` (HET), seluruh promo diabaikan (harga terkunci).
 * - Jika beberapa promo aktif & memenuhi `minQty`, pilih SATU yang memberi harga satuan termurah.
 * - Menyertakan `upsellHint` jika ada promo grosir yang hampir tercapai.
 */
export function hitungPromoGrosir(params: {
  hargaStandar: number;
  jumlah: number;
  teregulasi: boolean;
  satuan: string;
  promos: readonly PromoRuleInput[];
  now?: Date;
}): PromoEvaluationResult {
  const { hargaStandar, jumlah, teregulasi, satuan, promos } = params;
  const now = params.now ?? new Date();

  if (teregulasi || jumlah <= 0 || hargaStandar <= 0) {
    return {
      hargaStandar,
      hargaFinalSatuan: hargaStandar,
      diskonSatuan: 0,
      promoTerpilih: null,
      upsellHint: null,
    };
  }

  const activePromos = promos.filter((p) => {
    if (!p.aktif) return false;
    if (now < p.berlakuMulai) return false;
    if (p.berlakuSelesai !== null && now > p.berlakuSelesai) return false;
    return true;
  });

  let bestPrice = hargaStandar;
  let bestRule: PromoRuleInput | null = null;

  for (const rule of activePromos) {
    if (jumlah >= rule.minQty) {
      const candidate = computeCandidateUnitPrice(hargaStandar, rule);
      if (candidate < bestPrice) {
        bestPrice = candidate;
        bestRule = rule;
      }
    }
  }

  // Cari tier berikutnya yang lebih murah untuk upsell hint di keranjang POS (Mockup #2)
  let nextHint: { sisa: number; price: number; label: string } | null = null;
  for (const rule of activePromos) {
    if (rule.minQty > jumlah) {
      const candidate = computeCandidateUnitPrice(hargaStandar, rule);
      if (candidate < bestPrice) {
        const sisa = round2(rule.minQty - jumlah);
        if (!nextHint || sisa < nextHint.sisa) {
          nextHint = { sisa, price: candidate, label: rule.namaLabel };
        }
      }
    }
  }

  return {
    hargaStandar,
    hargaFinalSatuan: bestPrice,
    diskonSatuan: hargaStandar - bestPrice,
    promoTerpilih: bestRule
      ? { id: bestRule.id, namaLabel: bestRule.namaLabel, jenis: bestRule.jenis }
      : null,
    upsellHint: nextHint
      ? `Tambah ${nextHint.sisa} ${satuan} → ${nextHint.label} ${formatRupiah(nextHint.price)}/${satuan}`
      : null,
  };
}

// =============================================================================
// PPN Sembako (Default 0% / 11% untuk barang kena pajak)
// =============================================================================

export function hitungPpn(subtotalSetelahDiskon: number, tarifPpnPersen: number): number {
  if (subtotalSetelahDiskon <= 0 || tarifPpnPersen <= 0) return 0;
  return Math.round((subtotalSetelahDiskon * tarifPpnPersen) / 100);
}

// =============================================================================
// BR-04, BR-05, BR-06: Klasifikasi Kewajaran Harga & Deteksi Kandidat Anomali
// =============================================================================

export interface HargaThresholds {
  ambangHargaPerhatianPersen: number;
  ambangHargaAnomaliPersen: number;
  ambangHargaTinggiPersen: number;
  toleransiHargaAcuanPersen: number;
}

export interface KlasifikasiHargaInput {
  hargaKopdesAsli: number;
  faktorKonversiSatuan: number;
  teregulasi: boolean;
  hargaPasar: number | null;
  hargaAcuan: number | null;
  isStale?: boolean;
  thresholds?: Partial<HargaThresholds>;
}

export interface KlasifikasiHargaResult {
  hargaKopdesBaku: number;
  selisihPasarNominal: number | null;
  selisihPasarPersen: number | null;
  selisihAcuanNominal: number | null;
  selisihAcuanPersen: number | null;
  statusKewajaran: StatusKewajaran;
  isStale: boolean;
  anomalyCandidate: {
    jenis: Extract<JenisAnomali, "HARGA_HET" | "HARGA_PASAR">;
    keparahan: TingkatKeparahan;
    keandalanRendah: boolean;
    nilaiTerukur: number;
    nilaiPembanding: number;
  } | null;
}

export function klasifikasiHarga(input: KlasifikasiHargaInput): KlasifikasiHargaResult {
  if (input.faktorKonversiSatuan <= 0) {
    throw new Error("faktorKonversiSatuan harus > 0");
  }

  const t: HargaThresholds = {
    ambangHargaPerhatianPersen:
      input.thresholds?.ambangHargaPerhatianPersen ?? DEFAULT_THRESHOLDS.ambangHargaPerhatianPersen,
    ambangHargaAnomaliPersen:
      input.thresholds?.ambangHargaAnomaliPersen ?? DEFAULT_THRESHOLDS.ambangHargaAnomaliPersen,
    ambangHargaTinggiPersen:
      input.thresholds?.ambangHargaTinggiPersen ?? DEFAULT_THRESHOLDS.ambangHargaTinggiPersen,
    toleransiHargaAcuanPersen:
      input.thresholds?.toleransiHargaAcuanPersen ?? DEFAULT_THRESHOLDS.toleransiHargaAcuanPersen,
  };

  const isStale = input.isStale ?? false;
  const hargaKopdesBaku = Math.round(input.hargaKopdesAsli / input.faktorKonversiSatuan);

  const selisihPasarNominal =
    input.hargaPasar !== null && input.hargaPasar > 0 ? hargaKopdesBaku - input.hargaPasar : null;
  const selisihPasarPersen =
    selisihPasarNominal !== null && input.hargaPasar !== null && input.hargaPasar > 0
      ? round2((selisihPasarNominal / input.hargaPasar) * 100)
      : null;

  const selisihAcuanNominal =
    input.hargaAcuan !== null && input.hargaAcuan > 0 ? hargaKopdesBaku - input.hargaAcuan : null;
  const selisihAcuanPersen =
    selisihAcuanNominal !== null && input.hargaAcuan !== null && input.hargaAcuan > 0
      ? round2((selisihAcuanNominal / input.hargaAcuan) * 100)
      : null;

  // BR-05: Aturan HET mendahului harga pasar untuk komoditas teregulasi
  if (input.teregulasi && input.hargaAcuan !== null && input.hargaAcuan > 0) {
    const batasHet = input.hargaAcuan * (1 + t.toleransiHargaAcuanPersen / 100);
    if (hargaKopdesBaku > batasHet) {
      return {
        hargaKopdesBaku,
        selisihPasarNominal,
        selisihPasarPersen,
        selisihAcuanNominal,
        selisihAcuanPersen,
        statusKewajaran: "ANOMALI",
        isStale,
        anomalyCandidate: {
          jenis: "HARGA_HET",
          keparahan: "TINGGI",
          keandalanRendah: isStale,
          nilaiTerukur: hargaKopdesBaku,
          nilaiPembanding: input.hargaAcuan,
        },
      };
    }

    // Jika tidak ada harga pasar namun patuh HET -> NORMAL
    if (selisihPasarPersen === null) {
      return {
        hargaKopdesBaku,
        selisihPasarNominal,
        selisihPasarPersen,
        selisihAcuanNominal,
        selisihAcuanPersen,
        statusKewajaran: "NORMAL",
        isStale,
        anomalyCandidate: null,
      };
    }
  }

  // Tanpa pembanding sama sekali
  if (selisihPasarPersen === null || input.hargaPasar === null) {
    return {
      hargaKopdesBaku,
      selisihPasarNominal,
      selisihPasarPersen,
      selisihAcuanNominal,
      selisihAcuanPersen,
      statusKewajaran: "BELUM_ADA_PEMBANDING",
      isStale,
      anomalyCandidate: null,
    };
  }

  // BR-04: Harga <= pasar (selisih negatif) tetap NORMAL
  if (selisihPasarPersen > t.ambangHargaAnomaliPersen) {
    const keparahan: TingkatKeparahan =
      selisihPasarPersen > t.ambangHargaTinggiPersen ? "TINGGI" : "SEDANG";
    return {
      hargaKopdesBaku,
      selisihPasarNominal,
      selisihPasarPersen,
      selisihAcuanNominal,
      selisihAcuanPersen,
      statusKewajaran: "ANOMALI",
      isStale,
      anomalyCandidate: {
        jenis: "HARGA_PASAR",
        keparahan,
        keandalanRendah: isStale,
        nilaiTerukur: hargaKopdesBaku,
        nilaiPembanding: input.hargaPasar,
      },
    };
  }

  if (selisihPasarPersen > t.ambangHargaPerhatianPersen) {
    return {
      hargaKopdesBaku,
      selisihPasarNominal,
      selisihPasarPersen,
      selisihAcuanNominal,
      selisihAcuanPersen,
      statusKewajaran: "PERLU_PERHATIAN",
      isStale,
      anomalyCandidate: null,
    };
  }

  return {
    hargaKopdesBaku,
    selisihPasarNominal,
    selisihPasarPersen,
    selisihAcuanNominal,
    selisihAcuanPersen,
    statusKewajaran: "NORMAL",
    isStale,
    anomalyCandidate: null,
  };
}

function parseIsoCalendarDayUtcMs(isoDate: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!m) {
    throw new Error(`Format tanggal ISO tidak valid: ${isoDate}`);
  }
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

/**
 * BR-06: Data `harga_referensi` jenis `PASAR_PIHPS` dianggap usang (`is_stale = true`)
 * bila selisih hari kalender `tanggalAcuanLokal - tanggalObservasi > batasUsangHari` (default 3 hari).
 * Dihitung dari `tanggal` observasi harga (bukan `waktu_ambil`), sehingga akhir pekan normal
 * (`Jumat -> Senin` = 3 hari) tetap dianggap segar (`false`), sedangkan `>= 4` hari usang (`true`).
 */
export function isTanggalHargaUsang(
  tanggalObservasi: string,
  tanggalAcuanLokal: string,
  batasUsangHari: number = DEFAULT_THRESHOLDS.batasUsangHari,
): boolean {
  const obsMs = parseIsoCalendarDayUtcMs(tanggalObservasi);
  const refMs = parseIsoCalendarDayUtcMs(tanggalAcuanLokal);
  const diffDays = Math.floor((refMs - obsMs) / (24 * 60 * 60 * 1000));
  return diffDays > batasUsangHari;
}

/**
 * BR-06: Data harga referensi dianggap usang jika lebih lama dari `batasUsangHari` (default 3 hari).
 * Menerima `string` (`YYYY-MM-DD`, disarankan — membandingkan hari kalender lokal)
 * atau `Date` (kompatibilitas mundur).
 */
export function isHargaUsang(
  tanggalAtauWaktu: Date | string,
  batasUsangHari: number = DEFAULT_THRESHOLDS.batasUsangHari,
  now: Date = new Date(),
  zonaWaktu: "Asia/Jakarta" | "Asia/Makassar" | "Asia/Jayapura" = "Asia/Jakarta",
): boolean {
  if (typeof tanggalAtauWaktu === "string") {
    const compact = formatDateCompactKopdes(now, zonaWaktu);
    const todayIso = `${compact.slice(0, 4)}-${compact.slice(4, 6)}-${compact.slice(6, 8)}`;
    return isTanggalHargaUsang(tanggalAtauWaktu, todayIso, batasUsangHari);
  }
  const diffMs = now.getTime() - tanggalAtauWaktu.getTime();
  return diffMs > batasUsangHari * 24 * 60 * 60 * 1000;
}

// =============================================================================
// BR-12 & BR-13: Transaksi Besar & Realisasi Anggaran (RAB)
// =============================================================================

export function hitungRealisasiAnggaran(
  totalPengeluaranNeto: number,
  anggaranPeriode: number | null,
): number | null {
  if (anggaranPeriode === null || anggaranPeriode <= 0) return null;
  return round2((totalPengeluaranNeto / anggaranPeriode) * 100);
}

export function cekTransaksiBesar(params: {
  nominal: number;
  rabBulananKategori: number | null;
  persenAmbangBesar?: number;
  nominalAmbangBesar?: number;
}): { isBesar: boolean; batasEfektif: number; keparahan: TingkatKeparahan | null } {
  const persen = params.persenAmbangBesar ?? DEFAULT_THRESHOLDS.ambangBesarPersenRab;
  const nominalBatas = params.nominalAmbangBesar ?? DEFAULT_THRESHOLDS.ambangBesarNominal;

  const batasEfektif =
    params.rabBulananKategori !== null && params.rabBulananKategori > 0
      ? Math.min(Math.round((params.rabBulananKategori * persen) / 100), nominalBatas)
      : nominalBatas;

  if (params.nominal <= batasEfektif) {
    return { isBesar: false, batasEfektif, keparahan: null };
  }

  return {
    isBesar: true,
    batasEfektif,
    keparahan: params.nominal > batasEfektif * 2 ? "TINGGI" : "SEDANG",
  };
}

// =============================================================================
// BR-20: Margin Tipis pada Barang Masuk
// =============================================================================

export function cekMarginTipis(params: {
  hargaBeliBaru: number;
  hargaJualSaatIni: number;
  marginTipisPersen?: number;
  marginTipisNominal?: number;
}): { isMarginTipis: boolean; sisaMargin: number; batasMinimalMargin: number } {
  const persen = params.marginTipisPersen ?? DEFAULT_THRESHOLDS.marginTipisPersen;
  const nominal = params.marginTipisNominal ?? DEFAULT_THRESHOLDS.marginTipisNominal;

  const sisaMargin = params.hargaJualSaatIni - params.hargaBeliBaru;
  const batasMinimalMargin = Math.max(
    nominal,
    Math.round((params.hargaJualSaatIni * persen) / 100),
  );

  return {
    isMarginTipis: sisaMargin <= batasMinimalMargin,
    sisaMargin,
    batasMinimalMargin,
  };
}

// =============================================================================
// BR-19: Rumus Skor Kepatuhan Koperasi (0–100)
// =============================================================================

export interface BobotKepatuhan {
  bukti: number;
  sinkron: number;
  anomali: number;
  rab: number;
}

export interface KepatuhanInput {
  totalPengeluaranAktif: number;
  jumlahPengeluaranBuktiValid: number;
  totalHariBertransaksi: number;
  jumlahHariSinkronTepatWaktu: number;
  anomaliTinggi: number;
  anomaliSedang: number;
  anomaliRendah: number; // tidak termasuk MARGIN_TIPIS
  totalKategoriBerRab: number;
  jumlahKategoriPatuhRab: number; // realisasi <= 100%
  adaPengeluaranPeriodeIni: boolean;
  bobot?: BobotKepatuhan;
}

export interface KepatuhanResult {
  skorTotal: number;
  kategori: KategoriKepatuhan;
  skorBukti: number;
  skorSinkron: number;
  skorAnomali: number;
  skorRab: number;
  bobot: BobotKepatuhan;
}

export function hitungSkorKepatuhan(input: KepatuhanInput): KepatuhanResult {
  const bobot = input.bobot ?? { ...DEFAULT_BOBOT_KEPATUHAN };
  const totalBobot = bobot.bukti + bobot.sinkron + bobot.anomali + bobot.rab;
  if (Math.abs(totalBobot - 100) > 0.001) {
    throw new Error(`Total bobot kepatuhan harus 100, diterima ${totalBobot}`);
  }

  const skorBukti =
    input.totalPengeluaranAktif <= 0
      ? 100
      : round2(
          (Math.min(input.jumlahPengeluaranBuktiValid, input.totalPengeluaranAktif) /
            input.totalPengeluaranAktif) *
            100,
        );

  const skorSinkron =
    input.totalHariBertransaksi <= 0
      ? 100
      : round2(
          (Math.min(input.jumlahHariSinkronTepatWaktu, input.totalHariBertransaksi) /
            input.totalHariBertransaksi) *
            100,
        );

  const penalti =
    input.anomaliTinggi * PENALTI_ANOMALI.TINGGI +
    input.anomaliSedang * PENALTI_ANOMALI.SEDANG +
    input.anomaliRendah * PENALTI_ANOMALI.RENDAH;
  const skorAnomali = round2(Math.max(0, 100 - penalti));

  const skorRab =
    input.totalKategoriBerRab <= 0
      ? input.adaPengeluaranPeriodeIni
        ? 0
        : 100
      : round2(
          (Math.min(input.jumlahKategoriPatuhRab, input.totalKategoriBerRab) /
            input.totalKategoriBerRab) *
            100,
        );

  const skorTotal = round2(
    (bobot.bukti / 100) * skorBukti +
      (bobot.sinkron / 100) * skorSinkron +
      (bobot.anomali / 100) * skorAnomali +
      (bobot.rab / 100) * skorRab,
  );

  let kategori: KategoriKepatuhan;
  if (skorTotal >= 80) {
    kategori = "PATUH";
  } else if (skorTotal >= 60) {
    kategori = "CUKUP";
  } else {
    kategori = "PERLU_PEMBINAAN";
  }

  return {
    skorTotal,
    kategori,
    skorBukti,
    skorSinkron,
    skorAnomali,
    skorRab,
    bobot,
  };
}

// =============================================================================
// BR-09: Validasi Transisi Status Anomali
// =============================================================================

const ALLOWED_ANOMALY_TRANSITIONS: Record<StatusAnomali, readonly StatusAnomali[]> = {
  BARU: ["DITINJAU", "DALAM_PEMERIKSAAN", "SELESAI_DIBENARKAN", "SELESAI_TERBUKTI"],
  DITINJAU: ["DALAM_PEMERIKSAAN", "SELESAI_DIBENARKAN", "SELESAI_TERBUKTI"],
  DALAM_PEMERIKSAAN: ["SELESAI_DIBENARKAN", "SELESAI_TERBUKTI"],
  SELESAI_DIBENARKAN: [],
  SELESAI_TERBUKTI: [],
};

export function isValidAnomalyTransition(from: StatusAnomali, to: StatusAnomali): boolean {
  return ALLOWED_ANOMALY_TRANSITIONS[from].includes(to);
}
