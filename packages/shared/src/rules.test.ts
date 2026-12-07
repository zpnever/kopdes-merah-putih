import { describe, expect, it } from "bun:test";
import { USER_ROLES } from "./enums.ts";
import {
  type PromoRuleInput,
  cekMarginTipis,
  cekTransaksiBesar,
  hitungPpn,
  hitungPromoGrosir,
  hitungRealisasiAnggaran,
  hitungSkorKepatuhan,
  isHargaUsang,
  isTanggalHargaUsang,
  isValidAnomalyTransition,
  klasifikasiHarga,
} from "./rules.ts";

const NOW = new Date("2026-12-06T05:00:00.000Z");
const START = new Date("2026-01-01T00:00:00.000Z");
const END = new Date("2026-12-31T23:59:59.000Z");

describe("RBAC role enum invariant", () => {
  it("tidak mengandung peran PENGAWAS", () => {
    expect([...USER_ROLES]).toEqual(["KASIR", "PENGURUS", "PEMERINTAH", "ADMINISTRATOR"]);
    expect((USER_ROLES as readonly string[]).includes("PENGAWAS")).toBe(false);
  });
});

describe("BR-17 hitungPromoGrosir", () => {
  const promos: PromoRuleInput[] = [
    {
      id: "p1",
      namaLabel: "PROMO -1rb",
      jenis: "DISKON_NOMINAL",
      minQty: 1,
      nilai: 1000,
      berlakuMulai: START,
      berlakuSelesai: END,
      aktif: true,
    },
    {
      id: "p2",
      namaLabel: "GROSIR x3",
      jenis: "GROSIR_BERTINGKAT",
      minQty: 3,
      nilai: 16000,
      berlakuMulai: START,
      berlakuSelesai: END,
      aktif: true,
    },
    {
      id: "p3",
      namaLabel: "EXPIRED",
      jenis: "DISKON_PERSEN",
      minQty: 1,
      nilai: 50,
      berlakuMulai: new Date("2025-01-01T00:00:00.000Z"),
      berlakuSelesai: new Date("2025-12-31T23:59:59.000Z"),
      aktif: true,
    },
  ];

  it("mengabaikan seluruh promo untuk barang HET (teregulasi = true)", () => {
    const res = hitungPromoGrosir({
      hargaStandar: 15700,
      jumlah: 5,
      teregulasi: true,
      satuan: "pouch",
      promos,
      now: NOW,
    });
    expect(res.hargaFinalSatuan).toBe(15700);
    expect(res.diskonSatuan).toBe(0);
    expect(res.promoTerpilih).toBeNull();
    expect(res.upsellHint).toBeNull();
  });

  it("memilih SATU promo termurah (non-stackable) dan memberi upsellHint", () => {
    const qty2 = hitungPromoGrosir({
      hargaStandar: 17500,
      jumlah: 2,
      teregulasi: false,
      satuan: "bks",
      promos,
      now: NOW,
    });
    expect(qty2.hargaFinalSatuan).toBe(16500);
    expect(qty2.diskonSatuan).toBe(1000);
    expect(qty2.promoTerpilih?.id).toBe("p1");
    expect(qty2.upsellHint).toBe("Tambah 1 bks → GROSIR x3 Rp16.000/bks");

    const qty3 = hitungPromoGrosir({
      hargaStandar: 17500,
      jumlah: 3,
      teregulasi: false,
      satuan: "bks",
      promos,
      now: NOW,
    });
    // Tidak bertumpuk (bukan 16000 - 1000 = 15000), tapi tepat 16000!
    expect(qty3.hargaFinalSatuan).toBe(16000);
    expect(qty3.diskonSatuan).toBe(1500);
    expect(qty3.promoTerpilih?.id).toBe("p2");
    expect(qty3.upsellHint).toBeNull();
  });
});

describe("hitungPpn", () => {
  it("menghitung PPN 0% sembako dan 11% barang kena pajak", () => {
    expect(hitungPpn(163500, 0)).toBe(0);
    expect(hitungPpn(100000, 11)).toBe(11000);
  });
});

describe("BR-04, BR-05, BR-06 klasifikasiHarga", () => {
  it("mengonversi satuan 5kg -> kg dan memprioritaskan HET (BR-05)", () => {
    const patuh = klasifikasiHarga({
      hargaKopdesAsli: 62500,
      faktorKonversiSatuan: 5,
      teregulasi: true,
      hargaPasar: 14000,
      hargaAcuan: 12500,
    });
    expect(patuh.hargaKopdesBaku).toBe(12500);
    expect(patuh.statusKewajaran).toBe("NORMAL");
    expect(patuh.anomalyCandidate).toBeNull();

    // Melebihi HET Rp100 saja -> ANOMALI TINGGI walau lebih murah dari pasar!
    const langgarHet = klasifikasiHarga({
      hargaKopdesAsli: 63000,
      faktorKonversiSatuan: 5,
      teregulasi: true,
      hargaPasar: 15000,
      hargaAcuan: 12500,
      isStale: true,
    });
    expect(langgarHet.hargaKopdesBaku).toBe(12600);
    expect(langgarHet.statusKewajaran).toBe("ANOMALI");
    expect(langgarHet.anomalyCandidate).toEqual({
      jenis: "HARGA_HET",
      keparahan: "TINGGI",
      keandalanRendah: true,
      nilaiTerukur: 12600,
      nilaiPembanding: 12500,
    });
  });

  it("mengklasifikasi selisih harga pasar sesuai ambang 10% / 20% / 35%", () => {
    // Lebih murah -> NORMAL
    expect(
      klasifikasiHarga({
        hargaKopdesAsli: 14000,
        faktorKonversiSatuan: 1,
        teregulasi: false,
        hargaPasar: 16000,
        hargaAcuan: null,
      }).statusKewajaran,
    ).toBe("NORMAL");

    // Tepat +10% -> NORMAL
    expect(
      klasifikasiHarga({
        hargaKopdesAsli: 11000,
        faktorKonversiSatuan: 1,
        teregulasi: false,
        hargaPasar: 10000,
        hargaAcuan: null,
      }).statusKewajaran,
    ).toBe("NORMAL");

    // +15% -> PERLU_PERHATIAN
    expect(
      klasifikasiHarga({
        hargaKopdesAsli: 11500,
        faktorKonversiSatuan: 1,
        teregulasi: false,
        hargaPasar: 10000,
        hargaAcuan: null,
      }).statusKewajaran,
    ).toBe("PERLU_PERHATIAN");

    // +25% -> ANOMALI SEDANG
    const sedang = klasifikasiHarga({
      hargaKopdesAsli: 12500,
      faktorKonversiSatuan: 1,
      teregulasi: false,
      hargaPasar: 10000,
      hargaAcuan: null,
    });
    expect(sedang.statusKewajaran).toBe("ANOMALI");
    expect(sedang.anomalyCandidate?.keparahan).toBe("SEDANG");

    // +40% -> ANOMALI TINGGI
    const tinggi = klasifikasiHarga({
      hargaKopdesAsli: 14000,
      faktorKonversiSatuan: 1,
      teregulasi: false,
      hargaPasar: 10000,
      hargaAcuan: null,
    });
    expect(tinggi.anomalyCandidate?.keparahan).toBe("TINGGI");

    // Tanpa pembanding
    expect(
      klasifikasiHarga({
        hargaKopdesAsli: 14000,
        faktorKonversiSatuan: 1,
        teregulasi: false,
        hargaPasar: null,
        hargaAcuan: null,
      }).statusKewajaran,
    ).toBe("BELUM_ADA_PEMBANDING");
  });

  it("mendeteksi data harga usang > 3 hari (BR-06) termasuk akhir pekan Jumat->Senin", () => {
    const fresh = new Date(NOW.getTime() - 2 * 24 * 60 * 60 * 1000);
    const stale = new Date(NOW.getTime() - 4 * 24 * 60 * 60 * 1000);
    expect(isHargaUsang(fresh, 3, NOW)).toBe(false);
    expect(isHargaUsang(stale, 3, NOW)).toBe(true);

    // Jumat 2026-12-04 -> Senin 2026-12-07 = tepat 3 hari kalender -> TIDAK usang!
    expect(isTanggalHargaUsang("2026-12-04", "2026-12-07", 3)).toBe(false);
    // Kamis 2026-12-03 -> Senin 2026-12-07 = 4 hari kalender -> USANG!
    expect(isTanggalHargaUsang("2026-12-03", "2026-12-07", 3)).toBe(true);
    // Via overload string + Date (WIB 2026-12-07)
    const mondayWib = new Date("2026-12-07T08:00:00.000Z"); // 15:00 WIB
    expect(isHargaUsang("2026-12-04", 3, mondayWib, "Asia/Jakarta")).toBe(false);
    expect(isHargaUsang("2026-12-03", 3, mondayWib, "Asia/Jakarta")).toBe(true);
  });
});

describe("BR-12, BR-13, BR-20 aturan keuangan & margin", () => {
  it("menghitung realisasi RAB dan mengembalikan null bila RAB belum ada", () => {
    expect(hitungRealisasiAnggaran(2_500_000, 10_000_000)).toBe(25);
    expect(hitungRealisasiAnggaran(1_000_000, 0)).toBeNull();
    expect(hitungRealisasiAnggaran(1_000_000, null)).toBeNull();
  });

  it("mendeteksi transaksi besar memakai MIN(20% RAB, Rp5.000.000)", () => {
    const smallRab = cekTransaksiBesar({ nominal: 2_500_000, rabBulananKategori: 10_000_000 });
    expect(smallRab.batasEfektif).toBe(2_000_000);
    expect(smallRab.isBesar).toBe(true);
    expect(smallRab.keparahan).toBe("SEDANG");

    const hugeRab = cekTransaksiBesar({ nominal: 12_000_000, rabBulananKategori: 100_000_000 });
    expect(hugeRab.batasEfektif).toBe(5_000_000);
    expect(hugeRab.isBesar).toBe(true);
    expect(hugeRab.keparahan).toBe("TINGGI");

    const noRab = cekTransaksiBesar({ nominal: 4_000_000, rabBulananKategori: null });
    expect(noRab.isBesar).toBe(false);
  });

  it("mendeteksi margin tipis seperti mockup #8 (Telur beli 26.500 vs jual 27.000)", () => {
    const telur = cekMarginTipis({ hargaBeliBaru: 26500, hargaJualSaatIni: 27000 });
    expect(telur.sisaMargin).toBe(500);
    expect(telur.batasMinimalMargin).toBe(1350); // 5% dari 27.000
    expect(telur.isMarginTipis).toBe(true);

    const gula = cekMarginTipis({ hargaBeliBaru: 14500, hargaJualSaatIni: 17500 });
    expect(gula.isMarginTipis).toBe(false);
  });
});

describe("BR-19 hitungSkorKepatuhan", () => {
  it("menghitung skor PATUH, CUKUP, dan PERLU_PEMBINAAN secara akurat", () => {
    const patuh = hitungSkorKepatuhan({
      totalPengeluaranAktif: 10,
      jumlahPengeluaranBuktiValid: 9,
      totalHariBertransaksi: 20,
      jumlahHariSinkronTepatWaktu: 20,
      anomaliTinggi: 0,
      anomaliSedang: 1,
      anomaliRendah: 0,
      totalKategoriBerRab: 5,
      jumlahKategoriPatuhRab: 5,
      adaPengeluaranPeriodeIni: true,
    });
    // 0.35*90 + 0.20*100 + 0.25*93 + 0.20*100 = 31.5 + 20 + 23.25 + 20 = 94.75
    expect(patuh.skorTotal).toBe(94.75);
    expect(patuh.kategori).toBe("PATUH");

    const cukup = hitungSkorKepatuhan({
      totalPengeluaranAktif: 10,
      jumlahPengeluaranBuktiValid: 6,
      totalHariBertransaksi: 10,
      jumlahHariSinkronTepatWaktu: 8,
      anomaliTinggi: 2,
      anomaliSedang: 1,
      anomaliRendah: 0,
      totalKategoriBerRab: 4,
      jumlahKategoriPatuhRab: 3,
      adaPengeluaranPeriodeIni: true,
    });
    // 0.35*60 + 0.20*80 + 0.25*63 + 0.20*75 = 21 + 16 + 15.75 + 15 = 67.75
    expect(cukup.skorTotal).toBe(67.75);
    expect(cukup.kategori).toBe("CUKUP");

    const buruk = hitungSkorKepatuhan({
      totalPengeluaranAktif: 5,
      jumlahPengeluaranBuktiValid: 1,
      totalHariBertransaksi: 10,
      jumlahHariSinkronTepatWaktu: 5,
      anomaliTinggi: 10, // floor 0
      anomaliSedang: 0,
      anomaliRendah: 0,
      totalKategoriBerRab: 0,
      jumlahKategoriPatuhRab: 0,
      adaPengeluaranPeriodeIni: true, // skorRab = 0
    });
    // 0.35*20 + 0.20*50 + 0 + 0 = 17
    expect(buruk.skorAnomali).toBe(0);
    expect(buruk.skorRab).toBe(0);
    expect(buruk.skorTotal).toBe(17);
    expect(buruk.kategori).toBe("PERLU_PEMBINAAN");
  });

  it("menolak bobot yang tidak berjumlah 100", () => {
    expect(() =>
      hitungSkorKepatuhan({
        totalPengeluaranAktif: 0,
        jumlahPengeluaranBuktiValid: 0,
        totalHariBertransaksi: 0,
        jumlahHariSinkronTepatWaktu: 0,
        anomaliTinggi: 0,
        anomaliSedang: 0,
        anomaliRendah: 0,
        totalKategoriBerRab: 0,
        jumlahKategoriPatuhRab: 0,
        adaPengeluaranPeriodeIni: false,
        bobot: { bukti: 40, sinkron: 20, anomali: 20, rab: 10 },
      }),
    ).toThrow();
  });
});

describe("BR-09 isValidAnomalyTransition", () => {
  it("mengizinkan transisi maju dan memblokir perubahan pasca-selesai", () => {
    expect(isValidAnomalyTransition("BARU", "DITINJAU")).toBe(true);
    expect(isValidAnomalyTransition("DITINJAU", "SELESAI_TERBUKTI")).toBe(true);
    expect(isValidAnomalyTransition("SELESAI_DIBENARKAN", "BARU")).toBe(false);
    expect(isValidAnomalyTransition("SELESAI_TERBUKTI", "DITINJAU")).toBe(false);
  });
});
