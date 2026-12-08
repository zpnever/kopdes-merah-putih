import { describe, expect, it } from "bun:test";
import {
  buildAnomalyComplianceResult,
  buildFinanceRabAnalyticsResult,
  buildPriceComplianceResult,
  buildProductAnalyticsResult,
  buildPurchaseAnalyticsResult,
  buildSalesAnalyticsResult,
  buildTimePatternAnalyticsResult,
} from "../repositories/analytics/builders.ts";
import {
  buildBucketSequence,
  buildPeriodeRange,
  buildPreviousPeriodeRange,
  computeDeltaPct,
  computePreviousDateRange,
  resolveAutoGranularity,
  startOfIsoWeekUtc,
} from "../repositories/analytics/helpers.ts";

describe("Analytics helpers & date bucketing", () => {
  it("menghitung rentang periode sebelumnya dengan jumlah hari identik", () => {
    const prev = computePreviousDateRange("2026-12-01", "2026-12-30");
    expect(prev.spanDays).toBe(30);
    expect(prev.prevFrom).toBe("2026-11-01");
    expect(prev.prevTo).toBe("2026-11-30");
  });

  it("mengelompokkan tanggal ke Senin awal minggu ISO dan membangun urutan bucket", () => {
    // 2026-12-08 adalah Selasa -> Senin adalah 2026-12-07
    expect(startOfIsoWeekUtc("2026-12-08")).toBe("2026-12-07");
    // 2026-12-13 adalah Minggu -> Senin adalah 2026-12-07
    expect(startOfIsoWeekUtc("2026-12-13")).toBe("2026-12-07");

    expect(buildBucketSequence("2026-12-01", "2026-12-03", "harian")).toEqual([
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
    ]);
    expect(buildPeriodeRange("2026-10-15", "2027-01-05")).toEqual([
      "2026-10",
      "2026-11",
      "2026-12",
      "2027-01",
    ]);
    expect(buildPreviousPeriodeRange(["2026-01", "2026-02"])).toEqual(["2025-11", "2025-12"]);
  });

  it("menghitung delta persentase dengan aman saat pembanding 0 dan memilih granularitas auto", () => {
    expect(computeDeltaPct(150, 100)).toBe(50);
    expect(computeDeltaPct(80, 100)).toBe(-20);
    expect(computeDeltaPct(500, 0)).toBeNull();
    expect(computeDeltaPct(0, 0)).toBeNull();

    expect(resolveAutoGranularity("2026-12-01", "2026-12-30")).toBe("harian");
    expect(resolveAutoGranularity("2026-09-01", "2026-12-01")).toBe("mingguan");
    expect(resolveAutoGranularity("2026-01-01", "2026-12-01")).toBe("bulanan");
  });
});

describe("Analytics shared builders (parity Postgres & ClickHouse)", () => {
  const kopdesDims = [
    {
      kopdes_id: "k1",
      kode: "KMP01",
      nama: "Kopdes Satu",
      provinsi_kode: "32",
      provinsi_nama: "Jawa Barat",
      kab_kota_kode: "3204",
      kab_kota_nama: "Kab. Bandung",
    },
    {
      kopdes_id: "k2",
      kode: "KMP02",
      nama: "Kopdes Dua",
      provinsi_kode: "33",
      provinsi_nama: "Jawa Tengah",
      kab_kota_kode: "3302",
      kab_kota_nama: "Kab. Banyumas",
    },
  ];

  it("buildSalesAnalyticsResult menghitung KPI, delta %, metode bayar, dan breakdown provinsi", () => {
    const res = buildSalesAnalyticsResult({
      fromDate: "2026-12-01",
      toDate: "2026-12-02",
      prevFromDate: "2026-11-29",
      prevToDate: "2026-11-30",
      granularity: "harian",
      includeRegionalBreakdown: true,
      rankingLimit: 5,
      kopdesDims,
      currentSales: [
        {
          kopdes_id: "k1",
          tanggal: "2026-12-01",
          metode_bayar: "TUNAI",
          jumlah_trx: 10,
          jumlah_void: 1,
          jumlah_override: 2,
          omzet_neto: 900_000,
          total_diskon: 30_000,
          total_ppn: 10_000,
        },
        {
          kopdes_id: "k2",
          tanggal: "2026-12-02",
          metode_bayar: "QRIS_STATIS",
          jumlah_trx: 6,
          jumlah_void: 0,
          jumlah_override: 0,
          omzet_neto: 600_000,
          total_diskon: 0,
          total_ppn: 0,
        },
      ],
      prevSales: [
        {
          kopdes_id: "k1",
          tanggal: "2026-11-29",
          metode_bayar: "TUNAI",
          jumlah_trx: 10,
          jumlah_void: 0,
          jumlah_override: 1,
          omzet_neto: 1_000_000,
          total_diskon: 20_000,
          total_ppn: 0,
        },
      ],
      currentPurchases: [{ kopdes_id: "k1", tanggal: "2026-12-01", total_pembelian: 500_000 }],
      prevPurchaseTotal: 400_000,
    });

    expect(res.kpi.omzet_neto).toBe(1_500_000);
    expect(res.kpi.jumlah_trx_normal).toBe(15);
    expect(res.kpi.avg_basket).toBe(100_000);
    expect(res.kpi.void_rate_persen).toBe(6.25);
    expect(res.delta_persen.omzet_neto).toBe(50);
    expect(res.delta_persen.total_pembelian).toBe(25);
    expect(res.by_metode_bayar.find((m) => m.metode_bayar === "QRIS_STATIS")?.share_persen).toBe(
      40,
    );
    expect(res.by_wilayah.length).toBe(2);
    expect(res.by_wilayah[0]?.level).toBe("PROVINSI");
    expect(res.kopdes_ranking.top[0]?.kopdes_id).toBe("k1");
    expect(res.kopdes_ranking.bottom[0]?.kopdes_id).toBe("k2");
  });

  it("buildTimePatternAnalyticsResult mendeteksi jam dan hari paling ramai serta matriks 7x24", () => {
    const res = buildTimePatternAnalyticsResult({
      fromDate: "2026-12-01",
      toDate: "2026-12-07",
      rows: [
        { hari_minggu: 6, jam_lokal: 9, jumlah_trx: 22, omzet_neto: 1_200_000 },
        { hari_minggu: 1, jam_lokal: 17, jumlah_trx: 14, omzet_neto: 700_000 },
      ],
    });
    expect(res.heatmap.length).toBe(168);
    expect(res.peak_hour?.label).toBe("09:00");
    expect(res.peak_day?.label).toBe("Sabtu");
    expect(res.total_trx).toBe(36);
  });

  it("buildProductAnalyticsResult menyertakan SKU aktif 0 terjual di slow_moving & hitung porsi HET/promo", () => {
    const res = buildProductAnalyticsResult({
      fromDate: "2026-12-01",
      toDate: "2026-12-07",
      limit: 10,
      includeSlowMoving: true,
      includeKomoditasBreakdown: true,
      allActiveBarang: [
        {
          barang_id: "b1",
          kopdes_id: "k1",
          komoditas_id: "km1",
          kode_sku: "BRS-01",
          nama: "Beras SPHP",
          kategori: "Sembako",
          satuan: "kg",
          harga_jual: 12_500,
          teregulasi: true,
          aktif: true,
          stok_saldo: 40,
          stok_minimum: 10,
        },
        {
          barang_id: "b2",
          kopdes_id: "k1",
          komoditas_id: null,
          kode_sku: "KCP-01",
          nama: "Kecap Manis",
          kategori: "Bumbu",
          satuan: "btl",
          harga_jual: 15_000,
          teregulasi: false,
          aktif: true,
          stok_saldo: 25,
          stok_minimum: 5,
        },
      ],
      salesItems: [
        {
          kopdes_id: "k1",
          barang_id: "b1",
          komoditas_id: "km1",
          kode_sku: "BRS-01",
          nama_barang: "Beras SPHP",
          kategori: "Sembako",
          satuan: "kg",
          teregulasi: true,
          qty_terjual: 20,
          omzet_neto: 250_000,
          omzet_promo: 0,
          total_diskon: 0,
          jumlah_trx_item: 8,
        },
      ],
      komoditasDims: [
        {
          komoditas_id: "km1",
          kode: "BERAS_SPHP",
          nama_baku: "Beras SPHP",
          kategori: "Beras",
          satuan_baku: "kg",
          is_teregulasi: true,
        },
      ],
    });

    expect(res.summary.total_sku_aktif).toBe(2);
    expect(res.summary.total_sku_tanpa_penjualan).toBe(1);
    expect(res.summary.het_share_persen).toBe(100);
    expect(res.slow_moving[0]?.barang_id).toBe("b2");
    expect(res.slow_moving[0]?.qty_terjual).toBe(0);
    expect(res.top_komoditas[0]?.kode).toBe("BERAS_SPHP");
  });

  it("buildPurchaseAnalyticsResult menghitung perubahan harga beli & seri barang terpilih", () => {
    const res = buildPurchaseAnalyticsResult({
      fromDate: "2026-12-01",
      toDate: "2026-12-10",
      prevFromDate: "2026-11-21",
      prevToDate: "2026-11-30",
      granularity: "harian",
      limit: 10,
      currentRows: [
        {
          tanggal: "2026-12-01",
          pemasok_id: "s1",
          pemasok_nama: "Bulog",
          sumber_bayar: "TRANSFER_PUSAT",
          jumlah_po: 1,
          total_pembelian: 1_000_000,
          jumlah_item: 1,
          jumlah_margin_tipis: 0,
          jumlah_tanpa_bukti: 0,
        },
        {
          tanggal: "2026-12-08",
          pemasok_id: "s1",
          pemasok_nama: "Bulog",
          sumber_bayar: "LACI_KASIR",
          jumlah_po: 1,
          total_pembelian: 1_100_000,
          jumlah_item: 1,
          jumlah_margin_tipis: 1,
          jumlah_tanpa_bukti: 1,
        },
      ],
      prevRows: [],
      itemRows: [
        {
          tanggal: "2026-12-01",
          barang_id: "b1",
          nama_barang: "Beras",
          kategori: "Sembako",
          satuan: "kg",
          qty_dibeli: 100,
          total_pembelian: 1_000_000,
          harga_beli_min: 10_000,
          harga_beli_max: 10_000,
          harga_beli_avg: 10_000,
          harga_jual_akhir: 12_500,
          jumlah_margin_tipis: 0,
          jumlah_baris: 1,
        },
        {
          tanggal: "2026-12-08",
          barang_id: "b1",
          nama_barang: "Beras",
          kategori: "Sembako",
          satuan: "kg",
          qty_dibeli: 100,
          total_pembelian: 1_200_000,
          harga_beli_min: 12_000,
          harga_beli_max: 12_000,
          harga_beli_avg: 12_000,
          harga_jual_akhir: 12_500,
          jumlah_margin_tipis: 1,
          jumlah_baris: 1,
        },
      ],
    });

    expect(res.kpi.total_pembelian).toBe(2_100_000);
    expect(res.kpi.jumlah_margin_tipis).toBe(1);
    expect(res.price_volatility[0]?.perubahan_persen).toBe(20);
    expect(res.price_volatility[0]?.estimasi_margin_persen).toBe(4);
    expect(res.price_series.length).toBe(2);
  });

  it("buildFinanceRabAnalyticsResult, buildPriceComplianceResult, dan buildAnomalyComplianceResult akurat", () => {
    const fin = buildFinanceRabAnalyticsResult({
      periodes: ["2026-12"],
      prevPeriodes: ["2026-11"],
      currentRows: [
        {
          periode: "2026-12",
          kategori: "PEMASUKAN",
          rab_nominal: 0,
          pengeluaran_nominal: 0,
          pemasukan_nominal: 5_000_000,
          jumlah_transaksi: 20,
          jumlah_tanpa_bukti: 0,
          jumlah_bukti_valid: 0,
        },
        {
          periode: "2026-12",
          kategori: "OPERASIONAL",
          rab_nominal: 1_000_000,
          pengeluaran_nominal: 1_200_000,
          pemasukan_nominal: 0,
          jumlah_transaksi: 4,
          jumlah_tanpa_bukti: 1,
          jumlah_bukti_valid: 3,
        },
      ],
      prevRows: [],
    });
    expect(fin.summary.realisasi_persen).toBe(120);
    expect(fin.summary.persen_bukti_valid).toBe(75);
    expect(fin.summary.saldo_neto).toBe(3_800_000);

    const prc = buildPriceComplianceResult({
      fromDate: "2026-12-01",
      toDate: "2026-12-02",
      kopdesDims,
      komoditasDims: [
        {
          komoditas_id: "km1",
          kode: "BERAS",
          nama_baku: "Beras",
          kategori: "Beras",
          satuan_baku: "kg",
          is_teregulasi: true,
        },
      ],
      rows: [
        {
          kopdes_id: "k1",
          komoditas_id: "km1",
          tanggal: "2026-12-01",
          harga_kopdes_baku: 12_000,
          harga_pasar: 12_500,
          harga_acuan: 12_500,
          selisih_pasar_persen: -4,
          selisih_acuan_persen: -4,
          status_kewajaran: "NORMAL",
          is_stale: false,
        },
        {
          kopdes_id: "k2",
          komoditas_id: "km1",
          tanggal: "2026-12-01",
          harga_kopdes_baku: 15_000,
          harga_pasar: 12_500,
          harga_acuan: 12_500,
          selisih_pasar_persen: 20,
          selisih_acuan_persen: 20,
          status_kewajaran: "ANOMALI",
          is_stale: true,
        },
      ],
    });
    expect(prc.summary.persen_wajar).toBe(50);
    expect(prc.summary.stale_count).toBe(1);
    expect(prc.summary.avg_selisih_pasar_persen).toBe(8);

    const ac = buildAnomalyComplianceResult({
      periodes: ["2026-12"],
      prevPeriodes: ["2026-11"],
      kopdesDims,
      currentAnomalies: [
        { periode: "2026-12", jenis: "HARGA_HET", keparahan: "TINGGI", status: "BARU", jumlah: 2 },
        {
          periode: "2026-12",
          jenis: "TANPA_BUKTI",
          keparahan: "SEDANG",
          status: "SELESAI_TERBUKTI",
          jumlah: 2,
        },
      ],
      prevAnomalyTotal: 2,
      complianceRows: [
        {
          kopdes_id: "k1",
          periode: "2026-12",
          skor_total: 88,
          kategori: "PATUH",
          skor_bukti: 90,
          skor_sinkron: 100,
          skor_anomali: 80,
          skor_rab: 85,
        },
        {
          kopdes_id: "k2",
          periode: "2026-12",
          skor_total: 52,
          kategori: "PERLU_PEMBINAAN",
          skor_bukti: 50,
          skor_sinkron: 60,
          skor_anomali: 40,
          skor_rab: 65,
        },
      ],
      prevLastComplianceRows: [],
    });
    expect(ac.anomaly_summary.total).toBe(4);
    expect(ac.anomaly_summary.delta_total_persen).toBe(100);
    expect(ac.anomaly_summary.rasio_selesai_persen).toBe(50);
    expect(ac.compliance_summary.avg_skor_total).toBe(70);
    expect(ac.compliance_summary.patuh).toBe(1);
    expect(ac.compliance_summary.perlu_pembinaan).toBe(1);
  });
});
