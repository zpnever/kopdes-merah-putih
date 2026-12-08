import {
  type JenisAnomali,
  KATEGORI_PENGELUARAN_VALUES,
  type KategoriKepatuhan,
  type KategoriPengeluaran,
  METODE_BAYAR_VALUES,
  type MetodeBayar,
  STATUS_ANOMALI_VALUES,
  STATUS_KEWAJARAN_VALUES,
  SUMBER_BAYAR_VALUES,
  type StatusAnomali,
  type StatusKewajaran,
  type SumberBayar,
  TINGKAT_KEPARAHAN_VALUES,
  type TingkatKeparahan,
} from "@kopdes/shared/enums";
import { hitungRealisasiAnggaran } from "@kopdes/shared/rules";
import {
  type AnalyticsGranularity,
  HARI_MINGGU_LABELS,
  buildBucketSequence,
  computeDeltaPct,
  computeSharePct,
  formatHourLabel,
  round2,
  round3,
  toBucketKey,
} from "./helpers.ts";
import type {
  AnomalyComplianceResult,
  CategorySalesRow,
  CommoditySalesRow,
  ComplianceRegionRow,
  ComplianceTrendPoint,
  FinanceRabAnalyticsResult,
  FinanceRabCategoryRow,
  FinanceRabMonthlyPoint,
  FinanceRabSummary,
  KopdesSalesRankRow,
  PriceComplianceCommodityRow,
  PriceComplianceRegionRow,
  PriceComplianceResult,
  PriceComplianceTrendPoint,
  ProductAnalyticsResult,
  ProductRankRow,
  PurchaseAnalyticsResult,
  PurchaseItemPricePoint,
  PurchaseKpiMetrics,
  PurchasePriceVolatilityRow,
  RegionalSalesRow,
  SalesAnalyticsResult,
  SalesKpiMetrics,
  SlowMovingProductRow,
  SupplierRankRow,
  TimePatternAnalyticsResult,
  TimePatternCell,
  TimePatternDayRow,
  TimePatternHourRow,
} from "./interface.ts";

export interface RawKopdesDim {
  kopdes_id: string;
  kode: string;
  nama: string;
  provinsi_kode: string;
  provinsi_nama: string;
  kab_kota_kode: string;
  kab_kota_nama: string;
}

export interface RawKomoditasDim {
  komoditas_id: string;
  kode: string;
  nama_baku: string;
  kategori: string;
  satuan_baku: string;
  is_teregulasi: boolean;
}

export interface RawBarangDim {
  barang_id: string;
  kopdes_id: string;
  komoditas_id: string | null;
  kode_sku: string;
  nama: string;
  kategori: string;
  satuan: string;
  harga_jual: number;
  teregulasi: boolean;
  aktif: boolean;
  stok_saldo: number;
  stok_minimum: number;
}

export interface RawSalesDailyRow {
  kopdes_id: string;
  tanggal: string;
  metode_bayar: string;
  jumlah_trx: number;
  jumlah_void: number;
  jumlah_override: number;
  omzet_neto: number;
  total_diskon: number;
  total_ppn: number;
}

export interface RawPurchaseDailyTotalRow {
  kopdes_id: string;
  tanggal: string;
  total_pembelian: number;
}

export interface RawTimePatternRow {
  hari_minggu: number;
  jam_lokal: number;
  jumlah_trx: number;
  omzet_neto: number;
}

export interface RawSalesItemRow {
  kopdes_id: string;
  barang_id: string;
  komoditas_id: string | null;
  kode_sku: string;
  nama_barang: string;
  kategori: string;
  satuan: string;
  teregulasi: boolean;
  qty_terjual: number;
  omzet_neto: number;
  omzet_promo: number;
  total_diskon: number;
  jumlah_trx_item: number;
}

export interface RawPurchaseDailyRow {
  tanggal: string;
  pemasok_id: string;
  pemasok_nama: string;
  sumber_bayar: string;
  jumlah_po: number;
  total_pembelian: number;
  jumlah_item: number;
  jumlah_margin_tipis: number;
  jumlah_tanpa_bukti: number;
}

export interface RawPurchaseItemDailyRow {
  tanggal: string;
  barang_id: string;
  nama_barang: string;
  kategori: string;
  satuan: string;
  qty_dibeli: number;
  total_pembelian: number;
  harga_beli_min: number;
  harga_beli_max: number;
  harga_beli_avg: number;
  harga_jual_akhir: number;
  jumlah_margin_tipis: number;
  jumlah_baris: number;
}

export interface RawFinanceMonthlyRow {
  periode: string;
  kategori: string; // 'PEMASUKAN' | KategoriPengeluaran
  rab_nominal: number;
  pengeluaran_nominal: number;
  pemasukan_nominal: number;
  jumlah_transaksi: number;
  jumlah_tanpa_bukti: number;
  jumlah_bukti_valid: number;
}

export interface RawPriceObsRow {
  kopdes_id: string;
  komoditas_id: string | null;
  tanggal: string;
  harga_kopdes_baku: number;
  harga_pasar: number | null;
  harga_acuan: number | null;
  selisih_pasar_persen: number | null;
  selisih_acuan_persen: number | null;
  status_kewajaran: string;
  is_stale: boolean;
}

export interface RawAnomalyBucketRow {
  periode: string;
  jenis: string;
  keparahan: string;
  status: string;
  jumlah: number;
}

export interface RawComplianceRow {
  kopdes_id: string;
  periode: string;
  skor_total: number;
  kategori: string;
  skor_bukti: number;
  skor_sinkron: number;
  skor_anomali: number;
  skor_rab: number;
}

function summarizeSalesKpi(salesRows: RawSalesDailyRow[], purchaseTotal: number): SalesKpiMetrics {
  let omzet = 0;
  let trxTotal = 0;
  let voids = 0;
  let overrides = 0;
  let diskon = 0;
  let ppn = 0;
  for (const r of salesRows) {
    omzet += r.omzet_neto;
    trxTotal += r.jumlah_trx;
    voids += r.jumlah_void;
    overrides += r.jumlah_override;
    diskon += r.total_diskon;
    ppn += r.total_ppn;
  }
  const trxNormal = Math.max(0, trxTotal - voids);
  const avgBasket = trxNormal > 0 ? Math.round(omzet / trxNormal) : 0;
  return {
    omzet_neto: Math.round(omzet),
    total_pembelian: Math.round(purchaseTotal),
    jumlah_trx_total: trxTotal,
    jumlah_trx_normal: trxNormal,
    avg_basket: avgBasket,
    total_diskon: Math.round(diskon),
    total_ppn: Math.round(ppn),
    jumlah_void: voids,
    void_rate_persen: computeSharePct(voids, trxTotal),
    jumlah_override: overrides,
    override_rate_persen: computeSharePct(overrides, trxTotal),
  };
}

export function buildSalesAnalyticsResult(input: {
  fromDate: string;
  toDate: string;
  prevFromDate: string;
  prevToDate: string;
  granularity: AnalyticsGranularity;
  includeRegionalBreakdown: boolean;
  rankingLimit: number;
  kopdesDims: RawKopdesDim[];
  currentSales: RawSalesDailyRow[];
  prevSales: RawSalesDailyRow[];
  currentPurchases: RawPurchaseDailyTotalRow[];
  prevPurchaseTotal: number;
}): SalesAnalyticsResult {
  const curPurchaseSum = input.currentPurchases.reduce((s, r) => s + r.total_pembelian, 0);
  const kpi = summarizeSalesKpi(input.currentSales, curPurchaseSum);
  const prevKpi = summarizeSalesKpi(input.prevSales, input.prevPurchaseTotal);

  const buckets = buildBucketSequence(input.fromDate, input.toDate, input.granularity);
  const bucketMap = new Map(
    buckets.map((b) => [
      b,
      {
        bucket: b,
        omzet_neto: 0,
        omzet_tunai: 0,
        omzet_qris: 0,
        total_pembelian: 0,
        jumlah_trx_total: 0,
        jumlah_trx_normal: 0,
        jumlah_void: 0,
        jumlah_override: 0,
        total_diskon: 0,
        total_ppn: 0,
      },
    ]),
  );

  const metodeAgg = new Map<MetodeBayar, { omzet: number; trx: number; trxNormal: number }>(
    METODE_BAYAR_VALUES.map((m) => [m, { omzet: 0, trx: 0, trxNormal: 0 }]),
  );

  const kopdesSalesMap = new Map<
    string,
    {
      omzet: number;
      pembelian: number;
      trxTotal: number;
      trxNormal: number;
      voids: number;
      overrides: number;
    }
  >();

  for (const r of input.currentSales) {
    const key = toBucketKey(r.tanggal, input.granularity);
    const pt = bucketMap.get(key);
    const trxNormal = Math.max(0, r.jumlah_trx - r.jumlah_void);
    if (pt) {
      pt.omzet_neto += r.omzet_neto;
      if (r.metode_bayar === "TUNAI") pt.omzet_tunai += r.omzet_neto;
      else if (r.metode_bayar === "QRIS_STATIS") pt.omzet_qris += r.omzet_neto;
      pt.jumlah_trx_total += r.jumlah_trx;
      pt.jumlah_trx_normal += trxNormal;
      pt.jumlah_void += r.jumlah_void;
      pt.jumlah_override += r.jumlah_override;
      pt.total_diskon += r.total_diskon;
      pt.total_ppn += r.total_ppn;
    }

    if (r.metode_bayar === "TUNAI" || r.metode_bayar === "QRIS_STATIS") {
      const m = metodeAgg.get(r.metode_bayar);
      if (m) {
        m.omzet += r.omzet_neto;
        m.trx += r.jumlah_trx;
        m.trxNormal += trxNormal;
      }
    }

    if (input.includeRegionalBreakdown) {
      const cur = kopdesSalesMap.get(r.kopdes_id) ?? {
        omzet: 0,
        pembelian: 0,
        trxTotal: 0,
        trxNormal: 0,
        voids: 0,
        overrides: 0,
      };
      cur.omzet += r.omzet_neto;
      cur.trxTotal += r.jumlah_trx;
      cur.trxNormal += trxNormal;
      cur.voids += r.jumlah_void;
      cur.overrides += r.jumlah_override;
      kopdesSalesMap.set(r.kopdes_id, cur);
    }
  }

  for (const p of input.currentPurchases) {
    const key = toBucketKey(p.tanggal, input.granularity);
    const pt = bucketMap.get(key);
    if (pt) {
      pt.total_pembelian += p.total_pembelian;
    }
    if (input.includeRegionalBreakdown) {
      const cur = kopdesSalesMap.get(p.kopdes_id) ?? {
        omzet: 0,
        pembelian: 0,
        trxTotal: 0,
        trxNormal: 0,
        voids: 0,
        overrides: 0,
      };
      cur.pembelian += p.total_pembelian;
      kopdesSalesMap.set(p.kopdes_id, cur);
    }
  }

  const byMetode = METODE_BAYAR_VALUES.map((m) => {
    const entry = metodeAgg.get(m) ?? { omzet: 0, trx: 0, trxNormal: 0 };
    return {
      metode_bayar: m,
      omzet_neto: Math.round(entry.omzet),
      jumlah_trx: entry.trx,
      jumlah_trx_normal: entry.trxNormal,
      share_persen: computeSharePct(entry.omzet, kpi.omzet_neto),
    };
  });

  let byWilayah: RegionalSalesRow[] = [];
  let topKopdes: KopdesSalesRankRow[] = [];
  let bottomKopdes: KopdesSalesRankRow[] = [];

  if (input.includeRegionalBreakdown && input.kopdesDims.length > 0) {
    const distinctProvs = new Set(input.kopdesDims.map((k) => k.provinsi_kode));
    const groupByProv = distinctProvs.size > 1;

    const regMap = new Map<
      string,
      {
        kode: string;
        nama: string;
        level: "PROVINSI" | "KAB_KOTA";
        jumlahKopdes: number;
        omzet: number;
        pembelian: number;
        trxTotal: number;
        trxNormal: number;
        voids: number;
      }
    >();

    const allKopdesRows: KopdesSalesRankRow[] = input.kopdesDims.map((k) => {
      const st = kopdesSalesMap.get(k.kopdes_id) ?? {
        omzet: 0,
        pembelian: 0,
        trxTotal: 0,
        trxNormal: 0,
        voids: 0,
        overrides: 0,
      };
      const rKode = groupByProv ? k.provinsi_kode : k.kab_kota_kode;
      const rNama = groupByProv ? k.provinsi_nama : k.kab_kota_nama;
      const reg = regMap.get(rKode) ?? {
        kode: rKode,
        nama: rNama,
        level: groupByProv ? "PROVINSI" : "KAB_KOTA",
        jumlahKopdes: 0,
        omzet: 0,
        pembelian: 0,
        trxTotal: 0,
        trxNormal: 0,
        voids: 0,
      };
      reg.jumlahKopdes += 1;
      reg.omzet += st.omzet;
      reg.pembelian += st.pembelian;
      reg.trxTotal += st.trxTotal;
      reg.trxNormal += st.trxNormal;
      reg.voids += st.voids;
      regMap.set(rKode, reg);

      return {
        kopdes_id: k.kopdes_id,
        kode: k.kode,
        nama: k.nama,
        provinsi_kode: k.provinsi_kode,
        provinsi_nama: k.provinsi_nama,
        kab_kota_kode: k.kab_kota_kode,
        kab_kota_nama: k.kab_kota_nama,
        omzet_neto: Math.round(st.omzet),
        total_pembelian: Math.round(st.pembelian),
        jumlah_trx_normal: st.trxNormal,
        avg_basket: st.trxNormal > 0 ? Math.round(st.omzet / st.trxNormal) : 0,
        jumlah_void: st.voids,
        jumlah_override: st.overrides,
      };
    });

    byWilayah = [...regMap.values()]
      .map((r) => ({
        kode: r.kode,
        nama: r.nama,
        level: r.level,
        jumlah_kopdes: r.jumlahKopdes,
        omzet_neto: Math.round(r.omzet),
        total_pembelian: Math.round(r.pembelian),
        jumlah_trx_normal: r.trxNormal,
        avg_basket: r.trxNormal > 0 ? Math.round(r.omzet / r.trxNormal) : 0,
        jumlah_void: r.voids,
        void_rate_persen: computeSharePct(r.voids, r.trxTotal),
      }))
      .sort((a, b) => b.omzet_neto - a.omzet_neto || a.nama.localeCompare(b.nama));

    const limit = Math.max(1, Math.min(25, input.rankingLimit));
    const descSorted = [...allKopdesRows].sort(
      (a, b) => b.omzet_neto - a.omzet_neto || a.nama.localeCompare(b.nama),
    );
    topKopdes = descSorted.slice(0, limit);
    bottomKopdes = [...allKopdesRows]
      .sort((a, b) => a.omzet_neto - b.omzet_neto || a.nama.localeCompare(b.nama))
      .slice(0, limit);
  }

  return {
    from_date: input.fromDate,
    to_date: input.toDate,
    prev_from_date: input.prevFromDate,
    prev_to_date: input.prevToDate,
    granularity: input.granularity,
    kpi,
    prev_kpi: prevKpi,
    delta_persen: {
      omzet_neto: computeDeltaPct(kpi.omzet_neto, prevKpi.omzet_neto),
      total_pembelian: computeDeltaPct(kpi.total_pembelian, prevKpi.total_pembelian),
      jumlah_trx_normal: computeDeltaPct(kpi.jumlah_trx_normal, prevKpi.jumlah_trx_normal),
      avg_basket: computeDeltaPct(kpi.avg_basket, prevKpi.avg_basket),
      total_diskon: computeDeltaPct(kpi.total_diskon, prevKpi.total_diskon),
      jumlah_void: computeDeltaPct(kpi.jumlah_void, prevKpi.jumlah_void),
      jumlah_override: computeDeltaPct(kpi.jumlah_override, prevKpi.jumlah_override),
    },
    series: [...bucketMap.values()].map((p) => ({
      ...p,
      omzet_neto: Math.round(p.omzet_neto),
      omzet_tunai: Math.round(p.omzet_tunai),
      omzet_qris: Math.round(p.omzet_qris),
      total_pembelian: Math.round(p.total_pembelian),
      total_diskon: Math.round(p.total_diskon),
      total_ppn: Math.round(p.total_ppn),
    })),
    by_metode_bayar: byMetode,
    by_wilayah: byWilayah,
    kopdes_ranking: {
      top: topKopdes,
      bottom: bottomKopdes,
    },
  };
}

export function buildTimePatternAnalyticsResult(input: {
  fromDate: string;
  toDate: string;
  rows: RawTimePatternRow[];
}): TimePatternAnalyticsResult {
  const hourMap = Array.from({ length: 24 }, (_, h) => ({
    jam_lokal: h,
    trx: 0,
    omzet: 0,
  }));
  const dayMap = Array.from({ length: 7 }, (_, d) => ({
    hari_minggu: d,
    trx: 0,
    omzet: 0,
  }));
  const cellMap = new Map<string, { trx: number; omzet: number }>();

  let totalTrx = 0;
  let totalOmzet = 0;
  for (const r of input.rows) {
    const d = Math.max(0, Math.min(6, Math.floor(r.hari_minggu)));
    const h = Math.max(0, Math.min(23, Math.floor(r.jam_lokal)));
    if (r.jumlah_trx <= 0 && r.omzet_neto <= 0) continue;
    totalTrx += r.jumlah_trx;
    totalOmzet += r.omzet_neto;
    const hr = hourMap[h];
    if (hr) {
      hr.trx += r.jumlah_trx;
      hr.omzet += r.omzet_neto;
    }
    const dy = dayMap[d];
    if (dy) {
      dy.trx += r.jumlah_trx;
      dy.omzet += r.omzet_neto;
    }
    const ck = `${d}|${h}`;
    const cell = cellMap.get(ck) ?? { trx: 0, omzet: 0 };
    cell.trx += r.jumlah_trx;
    cell.omzet += r.omzet_neto;
    cellMap.set(ck, cell);
  }

  const byHour: TimePatternHourRow[] = hourMap.map((h) => ({
    jam_lokal: h.jam_lokal,
    label: formatHourLabel(h.jam_lokal),
    jumlah_trx: h.trx,
    omzet_neto: Math.round(h.omzet),
    share_persen: computeSharePct(h.trx, totalTrx),
  }));

  const byDay: TimePatternDayRow[] = dayMap.map((d) => ({
    hari_minggu: d.hari_minggu,
    label: HARI_MINGGU_LABELS[d.hari_minggu] ?? `Hari ${d.hari_minggu}`,
    jumlah_trx: d.trx,
    omzet_neto: Math.round(d.omzet),
    share_persen: computeSharePct(d.trx, totalTrx),
  }));

  const heatmap: TimePatternCell[] = [];
  for (let d = 0; d < 7; d++) {
    for (let h = 0; h < 24; h++) {
      const c = cellMap.get(`${d}|${h}`);
      heatmap.push({
        hari_minggu: d,
        jam_lokal: h,
        jumlah_trx: c?.trx ?? 0,
        omzet_neto: Math.round(c?.omzet ?? 0),
      });
    }
  }

  const peakHour =
    totalTrx > 0
      ? ([...byHour].sort(
          (a, b) => b.jumlah_trx - a.jumlah_trx || b.omzet_neto - a.omzet_neto,
        )[0] ?? null)
      : null;
  const peakDay =
    totalTrx > 0
      ? ([...byDay].sort((a, b) => b.jumlah_trx - a.jumlah_trx || b.omzet_neto - a.omzet_neto)[0] ??
        null)
      : null;

  return {
    from_date: input.fromDate,
    to_date: input.toDate,
    total_trx: totalTrx,
    total_omzet: Math.round(totalOmzet),
    peak_hour: peakHour,
    peak_day: peakDay,
    by_hour: byHour,
    by_day: byDay,
    heatmap,
  };
}

export function buildProductAnalyticsResult(input: {
  fromDate: string;
  toDate: string;
  limit: number;
  kategori?: string;
  teregulasi?: boolean;
  includeSlowMoving: boolean;
  includeKomoditasBreakdown: boolean;
  allActiveBarang: RawBarangDim[];
  salesItems: RawSalesItemRow[];
  komoditasDims: RawKomoditasDim[];
}): ProductAnalyticsResult {
  const categorySet = new Set<string>();
  for (const b of input.allActiveBarang) {
    if (b.kategori) categorySet.add(b.kategori);
  }
  for (const s of input.salesItems) {
    if (s.kategori) categorySet.add(s.kategori);
  }

  const filteredBarang = input.allActiveBarang.filter((b) => {
    if (input.kategori && b.kategori !== input.kategori) return false;
    if (input.teregulasi !== undefined && b.teregulasi !== input.teregulasi) return false;
    return true;
  });

  const filteredSales = input.salesItems.filter((s) => {
    if (s.qty_terjual <= 0 && s.omzet_neto <= 0) return false;
    if (input.kategori && s.kategori !== input.kategori) return false;
    if (input.teregulasi !== undefined && s.teregulasi !== input.teregulasi) return false;
    return true;
  });

  const soldByBarang = new Map<
    string,
    {
      barang_id: string;
      kopdes_id: string;
      komoditas_id: string | null;
      kode_sku: string;
      nama_barang: string;
      kategori: string;
      satuan: string;
      teregulasi: boolean;
      qty: number;
      omzet: number;
      omzetPromo: number;
      diskon: number;
      trxItem: number;
    }
  >();

  const catMap = new Map<
    string,
    { omzet: number; qty: number; trxItem: number; skus: Set<string> }
  >();

  let totalOmzet = 0;
  let totalQty = 0;
  let omzetPromo = 0;
  let totalDiskon = 0;
  let omzetHet = 0;
  let omzetNonHet = 0;
  let qtyHet = 0;
  let qtyNonHet = 0;

  for (const s of filteredSales) {
    totalOmzet += s.omzet_neto;
    totalQty += s.qty_terjual;
    omzetPromo += s.omzet_promo;
    totalDiskon += s.total_diskon;
    if (s.teregulasi) {
      omzetHet += s.omzet_neto;
      qtyHet += s.qty_terjual;
    } else {
      omzetNonHet += s.omzet_neto;
      qtyNonHet += s.qty_terjual;
    }

    const existing = soldByBarang.get(s.barang_id);
    if (existing) {
      existing.qty += s.qty_terjual;
      existing.omzet += s.omzet_neto;
      existing.omzetPromo += s.omzet_promo;
      existing.diskon += s.total_diskon;
      existing.trxItem += s.jumlah_trx_item;
    } else {
      soldByBarang.set(s.barang_id, {
        barang_id: s.barang_id,
        kopdes_id: s.kopdes_id,
        komoditas_id: s.komoditas_id,
        kode_sku: s.kode_sku,
        nama_barang: s.nama_barang,
        kategori: s.kategori,
        satuan: s.satuan,
        teregulasi: s.teregulasi,
        qty: s.qty_terjual,
        omzet: s.omzet_neto,
        omzetPromo: s.omzet_promo,
        diskon: s.total_diskon,
        trxItem: s.jumlah_trx_item,
      });
    }

    const cat = catMap.get(s.kategori) ?? {
      omzet: 0,
      qty: 0,
      trxItem: 0,
      skus: new Set<string>(),
    };
    cat.omzet += s.omzet_neto;
    cat.qty += s.qty_terjual;
    cat.trxItem += s.jumlah_trx_item;
    cat.skus.add(s.barang_id);
    catMap.set(s.kategori, cat);
  }

  const limit = Math.max(1, Math.min(50, input.limit));

  const rankedProducts: ProductRankRow[] = [...soldByBarang.values()].map((p) => ({
    barang_id: p.barang_id,
    kopdes_id: p.kopdes_id,
    kode_sku: p.kode_sku,
    nama_barang: p.nama_barang,
    kategori: p.kategori,
    satuan: p.satuan,
    teregulasi: p.teregulasi,
    qty_terjual: round3(p.qty),
    omzet_neto: Math.round(p.omzet),
    omzet_promo: Math.round(p.omzetPromo),
    total_diskon: Math.round(p.diskon),
    jumlah_trx_item: p.trxItem,
    share_omzet_persen: computeSharePct(p.omzet, totalOmzet),
  }));

  const topByOmzet = [...rankedProducts]
    .sort((a, b) => b.omzet_neto - a.omzet_neto || a.nama_barang.localeCompare(b.nama_barang))
    .slice(0, limit);

  const topByQty = [...rankedProducts]
    .sort((a, b) => b.qty_terjual - a.qty_terjual || a.nama_barang.localeCompare(b.nama_barang))
    .slice(0, limit);

  const activeSoldCount = filteredBarang.filter(
    (b) => (soldByBarang.get(b.barang_id)?.qty ?? 0) > 0,
  ).length;

  let slowMoving: SlowMovingProductRow[] = [];
  if (input.includeSlowMoving) {
    slowMoving = filteredBarang
      .map((b) => {
        const sold = soldByBarang.get(b.barang_id);
        return {
          barang_id: b.barang_id,
          kode_sku: b.kode_sku,
          nama_barang: b.nama,
          kategori: b.kategori,
          satuan: b.satuan,
          teregulasi: b.teregulasi,
          stok_saldo: round3(b.stok_saldo),
          stok_minimum: round3(b.stok_minimum),
          harga_jual: Math.round(b.harga_jual),
          qty_terjual: round3(sold?.qty ?? 0),
          omzet_neto: Math.round(sold?.omzet ?? 0),
        };
      })
      .sort(
        (a, b) =>
          a.qty_terjual - b.qty_terjual ||
          b.stok_saldo - a.stok_saldo ||
          a.nama_barang.localeCompare(b.nama_barang),
      )
      .slice(0, limit);
  }

  const byKategori: CategorySalesRow[] = [...catMap.entries()]
    .map(([kategori, v]) => ({
      kategori,
      omzet_neto: Math.round(v.omzet),
      qty_terjual: round3(v.qty),
      jumlah_trx_item: v.trxItem,
      jumlah_sku: v.skus.size,
      share_omzet_persen: computeSharePct(v.omzet, totalOmzet),
    }))
    .sort((a, b) => b.omzet_neto - a.omzet_neto || a.kategori.localeCompare(b.kategori));

  let topKomoditas: CommoditySalesRow[] = [];
  if (input.includeKomoditasBreakdown) {
    const komDimMap = new Map(input.komoditasDims.map((k) => [k.komoditas_id, k]));
    const komAgg = new Map<string, { omzet: number; qty: number; kopdesSet: Set<string> }>();
    for (const s of filteredSales) {
      if (!s.komoditas_id) continue;
      const cur = komAgg.get(s.komoditas_id) ?? {
        omzet: 0,
        qty: 0,
        kopdesSet: new Set<string>(),
      };
      cur.omzet += s.omzet_neto;
      cur.qty += s.qty_terjual;
      cur.kopdesSet.add(s.kopdes_id);
      komAgg.set(s.komoditas_id, cur);
    }

    topKomoditas = [...komAgg.entries()]
      .map(([komId, v]) => {
        const meta = komDimMap.get(komId);
        return {
          komoditas_id: komId,
          kode: meta?.kode ?? "—",
          nama_baku: meta?.nama_baku ?? "Komoditas Tidak Dikenal",
          kategori: meta?.kategori ?? "Lainnya",
          satuan_baku: meta?.satuan_baku ?? "unit",
          is_teregulasi: meta?.is_teregulasi ?? false,
          omzet_neto: Math.round(v.omzet),
          qty_terjual: round3(v.qty),
          jumlah_kopdes: v.kopdesSet.size,
          share_omzet_persen: computeSharePct(v.omzet, totalOmzet),
        };
      })
      .sort((a, b) => b.omzet_neto - a.omzet_neto || a.nama_baku.localeCompare(b.nama_baku))
      .slice(0, limit);
  }

  return {
    from_date: input.fromDate,
    to_date: input.toDate,
    summary: {
      total_sku_aktif: filteredBarang.length,
      total_sku_terjual: soldByBarang.size,
      total_sku_tanpa_penjualan: Math.max(0, filteredBarang.length - activeSoldCount),
      total_omzet_item: Math.round(totalOmzet),
      total_qty_terjual: round3(totalQty),
      omzet_promo: Math.round(omzetPromo),
      promo_share_persen: computeSharePct(omzetPromo, totalOmzet),
      total_diskon_item: Math.round(totalDiskon),
      omzet_het: Math.round(omzetHet),
      omzet_non_het: Math.round(omzetNonHet),
      het_share_persen: computeSharePct(omzetHet, totalOmzet),
      qty_het: round3(qtyHet),
      qty_non_het: round3(qtyNonHet),
    },
    top_by_omzet: topByOmzet,
    top_by_qty: topByQty,
    slow_moving: slowMoving,
    by_kategori: byKategori,
    top_komoditas: topKomoditas,
    available_categories: [...categorySet].sort((a, b) => a.localeCompare(b)),
  };
}

function summarizePurchaseKpi(rows: RawPurchaseDailyRow[]): PurchaseKpiMetrics {
  let total = 0;
  let po = 0;
  let items = 0;
  let marginTipis = 0;
  let tanpaBukti = 0;
  const pemasokSet = new Set<string>();
  for (const r of rows) {
    total += r.total_pembelian;
    po += r.jumlah_po;
    items += r.jumlah_item;
    marginTipis += r.jumlah_margin_tipis;
    tanpaBukti += r.jumlah_tanpa_bukti;
    if (r.jumlah_po > 0) pemasokSet.add(r.pemasok_id);
  }
  return {
    total_pembelian: Math.round(total),
    jumlah_po: po,
    avg_po_value: po > 0 ? Math.round(total / po) : 0,
    jumlah_item: items,
    jumlah_margin_tipis: marginTipis,
    jumlah_tanpa_bukti: tanpaBukti,
    jumlah_pemasok_aktif: pemasokSet.size,
  };
}

export function buildPurchaseAnalyticsResult(input: {
  fromDate: string;
  toDate: string;
  prevFromDate: string;
  prevToDate: string;
  granularity: AnalyticsGranularity;
  limit: number;
  selectedBarangId?: string;
  currentRows: RawPurchaseDailyRow[];
  prevRows: RawPurchaseDailyRow[];
  itemRows: RawPurchaseItemDailyRow[];
}): PurchaseAnalyticsResult {
  const kpi = summarizePurchaseKpi(input.currentRows);
  const prevKpi = summarizePurchaseKpi(input.prevRows);

  const buckets = buildBucketSequence(input.fromDate, input.toDate, input.granularity);
  const bucketMap = new Map(
    buckets.map((b) => [
      b,
      { bucket: b, total_pembelian: 0, jumlah_po: 0, jumlah_margin_tipis: 0 },
    ]),
  );

  const sumberMap = new Map<SumberBayar, { total: number; po: number }>(
    SUMBER_BAYAR_VALUES.map((s) => [s, { total: 0, po: 0 }]),
  );
  const pemasokMap = new Map<
    string,
    { nama: string; po: number; total: number; item: number; marginTipis: number }
  >();

  for (const r of input.currentRows) {
    const key = toBucketKey(r.tanggal, input.granularity);
    const pt = bucketMap.get(key);
    if (pt) {
      pt.total_pembelian += r.total_pembelian;
      pt.jumlah_po += r.jumlah_po;
      pt.jumlah_margin_tipis += r.jumlah_margin_tipis;
    }

    if (r.sumber_bayar === "TRANSFER_PUSAT" || r.sumber_bayar === "LACI_KASIR") {
      const sb = sumberMap.get(r.sumber_bayar);
      if (sb) {
        sb.total += r.total_pembelian;
        sb.po += r.jumlah_po;
      }
    }

    const pm = pemasokMap.get(r.pemasok_id) ?? {
      nama: r.pemasok_nama,
      po: 0,
      total: 0,
      item: 0,
      marginTipis: 0,
    };
    pm.po += r.jumlah_po;
    pm.total += r.total_pembelian;
    pm.item += r.jumlah_item;
    pm.marginTipis += r.jumlah_margin_tipis;
    if (r.pemasok_nama) pm.nama = r.pemasok_nama;
    pemasokMap.set(r.pemasok_id, pm);
  }

  const limit = Math.max(1, Math.min(50, input.limit));
  const topPemasok: SupplierRankRow[] = [...pemasokMap.entries()]
    .map(([id, v]) => ({
      pemasok_id: id,
      pemasok_nama: v.nama,
      jumlah_po: v.po,
      total_pembelian: Math.round(v.total),
      jumlah_item: v.item,
      jumlah_margin_tipis: v.marginTipis,
      share_persen: computeSharePct(v.total, kpi.total_pembelian),
    }))
    .sort(
      (a, b) =>
        b.total_pembelian - a.total_pembelian || a.pemasok_nama.localeCompare(b.pemasok_nama),
    )
    .slice(0, limit);

  // Fluktuasi harga beli per barang
  const sortedItems = [...input.itemRows].sort((a, b) => a.tanggal.localeCompare(b.tanggal));
  const itemAgg = new Map<
    string,
    {
      barang_id: string;
      nama_barang: string;
      kategori: string;
      satuan: string;
      qty: number;
      total: number;
      min: number;
      max: number;
      weightedSum: number;
      weightCount: number;
      firstDate: string;
      firstAvg: number;
      lastDate: string;
      lastAvg: number;
      lastJual: number;
      marginTipis: number;
    }
  >();

  for (const r of sortedItems) {
    const cur = itemAgg.get(r.barang_id);
    if (!cur) {
      itemAgg.set(r.barang_id, {
        barang_id: r.barang_id,
        nama_barang: r.nama_barang,
        kategori: r.kategori,
        satuan: r.satuan,
        qty: r.qty_dibeli,
        total: r.total_pembelian,
        min: r.harga_beli_min,
        max: r.harga_beli_max,
        weightedSum: r.harga_beli_avg * Math.max(1, r.jumlah_baris),
        weightCount: Math.max(1, r.jumlah_baris),
        firstDate: r.tanggal,
        firstAvg: r.harga_beli_avg,
        lastDate: r.tanggal,
        lastAvg: r.harga_beli_avg,
        lastJual: r.harga_jual_akhir,
        marginTipis: r.jumlah_margin_tipis,
      });
    } else {
      cur.qty += r.qty_dibeli;
      cur.total += r.total_pembelian;
      cur.min = Math.min(cur.min, r.harga_beli_min);
      cur.max = Math.max(cur.max, r.harga_beli_max);
      cur.weightedSum += r.harga_beli_avg * Math.max(1, r.jumlah_baris);
      cur.weightCount += Math.max(1, r.jumlah_baris);
      if (r.tanggal < cur.firstDate) {
        cur.firstDate = r.tanggal;
        cur.firstAvg = r.harga_beli_avg;
      }
      if (r.tanggal >= cur.lastDate) {
        cur.lastDate = r.tanggal;
        cur.lastAvg = r.harga_beli_avg;
        cur.lastJual = r.harga_jual_akhir;
      }
      cur.marginTipis += r.jumlah_margin_tipis;
    }
  }

  const priceVolatility: PurchasePriceVolatilityRow[] = [...itemAgg.values()]
    .map((v) => {
      const avg = v.weightCount > 0 ? Math.round(v.weightedSum / v.weightCount) : 0;
      const perubahan = v.firstDate === v.lastDate ? 0 : computeDeltaPct(v.lastAvg, v.firstAvg);
      const marginPct =
        v.lastJual > 0 ? round2(((v.lastJual - v.lastAvg) / v.lastJual) * 100) : null;
      return {
        barang_id: v.barang_id,
        nama_barang: v.nama_barang,
        kategori: v.kategori,
        satuan: v.satuan,
        qty_dibeli: round3(v.qty),
        total_pembelian: Math.round(v.total),
        harga_beli_min: Math.round(v.min),
        harga_beli_max: Math.round(v.max),
        harga_beli_avg: avg,
        harga_beli_awal: Math.round(v.firstAvg),
        harga_beli_akhir: Math.round(v.lastAvg),
        perubahan_persen: perubahan,
        harga_jual_akhir: Math.round(v.lastJual),
        estimasi_margin_persen: marginPct,
        jumlah_margin_tipis: v.marginTipis,
      };
    })
    .sort(
      (a, b) =>
        b.jumlah_margin_tipis - a.jumlah_margin_tipis ||
        Math.abs(b.perubahan_persen ?? 0) - Math.abs(a.perubahan_persen ?? 0) ||
        b.total_pembelian - a.total_pembelian,
    )
    .slice(0, limit);

  const effectiveBarangId = input.selectedBarangId ?? priceVolatility[0]?.barang_id ?? null;
  const priceSeries: PurchaseItemPricePoint[] = effectiveBarangId
    ? sortedItems
        .filter((r) => r.barang_id === effectiveBarangId)
        .map((r) => ({
          tanggal: r.tanggal,
          harga_beli_min: Math.round(r.harga_beli_min),
          harga_beli_avg: Math.round(r.harga_beli_avg),
          harga_beli_max: Math.round(r.harga_beli_max),
          harga_jual_akhir: Math.round(r.harga_jual_akhir),
          qty_dibeli: round3(r.qty_dibeli),
          jumlah_margin_tipis: r.jumlah_margin_tipis,
        }))
    : [];

  return {
    from_date: input.fromDate,
    to_date: input.toDate,
    prev_from_date: input.prevFromDate,
    prev_to_date: input.prevToDate,
    granularity: input.granularity,
    kpi,
    prev_kpi: prevKpi,
    delta_persen: {
      total_pembelian: computeDeltaPct(kpi.total_pembelian, prevKpi.total_pembelian),
      jumlah_po: computeDeltaPct(kpi.jumlah_po, prevKpi.jumlah_po),
      avg_po_value: computeDeltaPct(kpi.avg_po_value, prevKpi.avg_po_value),
      jumlah_margin_tipis: computeDeltaPct(kpi.jumlah_margin_tipis, prevKpi.jumlah_margin_tipis),
    },
    series: [...bucketMap.values()].map((p) => ({
      ...p,
      total_pembelian: Math.round(p.total_pembelian),
    })),
    by_sumber_bayar: SUMBER_BAYAR_VALUES.map((s) => {
      const e = sumberMap.get(s) ?? { total: 0, po: 0 };
      return {
        sumber_bayar: s,
        total_pembelian: Math.round(e.total),
        jumlah_po: e.po,
        share_persen: computeSharePct(e.total, kpi.total_pembelian),
      };
    }),
    top_pemasok: topPemasok,
    price_volatility: priceVolatility,
    selected_barang_id: effectiveBarangId,
    price_series: priceSeries,
  };
}

function summarizeFinanceRab(rows: RawFinanceMonthlyRow[]): FinanceRabSummary {
  let pem = 0;
  let peng = 0;
  let rab = 0;
  let trxPeng = 0;
  let valid = 0;
  let tanpa = 0;
  for (const r of rows) {
    if (r.kategori === "PEMASUKAN") {
      pem += r.pemasukan_nominal;
    } else {
      peng += r.pengeluaran_nominal;
      rab += r.rab_nominal;
      trxPeng += r.jumlah_transaksi;
      valid += r.jumlah_bukti_valid;
      tanpa += r.jumlah_tanpa_bukti;
    }
  }
  return {
    total_pemasukan: Math.round(pem),
    total_pengeluaran: Math.round(peng),
    saldo_neto: Math.round(pem - peng),
    total_rab: Math.round(rab),
    realisasi_persen: hitungRealisasiAnggaran(Math.round(peng), rab > 0 ? Math.round(rab) : null),
    total_transaksi_pengeluaran: trxPeng,
    jumlah_bukti_valid: valid,
    jumlah_tanpa_bukti: tanpa,
    persen_bukti_valid: trxPeng > 0 ? computeSharePct(valid, trxPeng) : 100,
  };
}

export function buildFinanceRabAnalyticsResult(input: {
  periodes: string[];
  prevPeriodes: string[];
  currentRows: RawFinanceMonthlyRow[];
  prevRows: RawFinanceMonthlyRow[];
}): FinanceRabAnalyticsResult {
  const summary = summarizeFinanceRab(input.currentRows);
  const prevSummary = summarizeFinanceRab(input.prevRows);

  const monthMap = new Map(
    input.periodes.map((p) => [
      p,
      {
        periode: p,
        pem: 0,
        peng: 0,
        rab: 0,
        valid: 0,
        tanpa: 0,
        trxPeng: 0,
      },
    ]),
  );

  const catMap = new Map<
    KategoriPengeluaran,
    { rab: number; peng: number; trx: number; valid: number; tanpa: number }
  >(KATEGORI_PENGELUARAN_VALUES.map((k) => [k, { rab: 0, peng: 0, trx: 0, valid: 0, tanpa: 0 }]));

  for (const r of input.currentRows) {
    const m = monthMap.get(r.periode);
    if (r.kategori === "PEMASUKAN") {
      if (m) m.pem += r.pemasukan_nominal;
    } else {
      if (m) {
        m.peng += r.pengeluaran_nominal;
        m.rab += r.rab_nominal;
        m.valid += r.jumlah_bukti_valid;
        m.tanpa += r.jumlah_tanpa_bukti;
        m.trxPeng += r.jumlah_transaksi;
      }
      const c = catMap.get(r.kategori as KategoriPengeluaran);
      if (c) {
        c.rab += r.rab_nominal;
        c.peng += r.pengeluaran_nominal;
        c.trx += r.jumlah_transaksi;
        c.valid += r.jumlah_bukti_valid;
        c.tanpa += r.jumlah_tanpa_bukti;
      }
    }
  }

  const monthlySeries: FinanceRabMonthlyPoint[] = [...monthMap.values()].map((m) => ({
    periode: m.periode,
    total_pemasukan: Math.round(m.pem),
    total_pengeluaran: Math.round(m.peng),
    saldo_periode: Math.round(m.pem - m.peng),
    total_rab: Math.round(m.rab),
    realisasi_persen: hitungRealisasiAnggaran(
      Math.round(m.peng),
      m.rab > 0 ? Math.round(m.rab) : null,
    ),
    jumlah_bukti_valid: m.valid,
    jumlah_tanpa_bukti: m.tanpa,
    jumlah_transaksi_pengeluaran: m.trxPeng,
  }));

  const byKategori: FinanceRabCategoryRow[] = KATEGORI_PENGELUARAN_VALUES.map((kat) => {
    const c = catMap.get(kat) ?? { rab: 0, peng: 0, trx: 0, valid: 0, tanpa: 0 };
    const rabInt = Math.round(c.rab);
    const pengInt = Math.round(c.peng);
    return {
      kategori: kat,
      rab_nominal: rabInt,
      pengeluaran_nominal: pengInt,
      selisih_nominal: rabInt - pengInt,
      realisasi_persen: hitungRealisasiAnggaran(pengInt, rabInt > 0 ? rabInt : null),
      jumlah_transaksi: c.trx,
      jumlah_bukti_valid: c.valid,
      jumlah_tanpa_bukti: c.tanpa,
      persen_bukti_valid: c.trx > 0 ? computeSharePct(c.valid, c.trx) : 100,
    };
  });

  return {
    periodes: input.periodes,
    prev_periodes: input.prevPeriodes,
    summary,
    prev_summary: prevSummary,
    delta_persen: {
      total_pemasukan: computeDeltaPct(summary.total_pemasukan, prevSummary.total_pemasukan),
      total_pengeluaran: computeDeltaPct(summary.total_pengeluaran, prevSummary.total_pengeluaran),
      saldo_neto: computeDeltaPct(summary.saldo_neto, prevSummary.saldo_neto),
      total_rab: computeDeltaPct(summary.total_rab, prevSummary.total_rab),
    },
    monthly_series: monthlySeries,
    by_kategori: byKategori,
  };
}

export function buildPriceComplianceResult(input: {
  fromDate: string;
  toDate: string;
  selectedKomoditasId?: string;
  kopdesDims: RawKopdesDim[];
  komoditasDims: RawKomoditasDim[];
  rows: RawPriceObsRow[];
}): PriceComplianceResult {
  const kopdesMap = new Map(input.kopdesDims.map((k) => [k.kopdes_id, k]));
  const komMap = new Map(input.komoditasDims.map((k) => [k.komoditas_id, k]));

  const distinctProvs = new Set(input.kopdesDims.map((k) => k.provinsi_kode));
  const groupByProv = distinctProvs.size > 1;

  const statusCounts = new Map<StatusKewajaran, number>(STATUS_KEWAJARAN_VALUES.map((s) => [s, 0]));
  let staleCount = 0;
  let sumSelPasar = 0;
  let cntSelPasar = 0;
  let sumSelAcuan = 0;
  let cntSelAcuan = 0;

  const trendMap = new Map<
    string,
    {
      sumKop: number;
      cntKop: number;
      sumPas: number;
      cntPas: number;
      sumAc: number;
      cntAc: number;
      sumSelPas: number;
      cntSelPas: number;
      anom: number;
    }
  >();

  const komAgg = new Map<
    string,
    {
      sumKop: number;
      cntKop: number;
      sumPas: number;
      cntPas: number;
      sumAc: number;
      cntAc: number;
      sumSelPas: number;
      cntSelPas: number;
      sumSelAc: number;
      cntSelAc: number;
      normal: number;
      perhatian: number;
      anom: number;
    }
  >();

  const regAgg = new Map<
    string,
    {
      kode: string;
      nama: string;
      level: "PROVINSI" | "KAB_KOTA";
      total: number;
      normal: number;
      perhatian: number;
      anom: number;
      belum: number;
      sumSelPas: number;
      cntSelPas: number;
    }
  >();

  const scopedRows = input.selectedKomoditasId
    ? input.rows.filter((r) => r.komoditas_id === input.selectedKomoditasId)
    : input.rows;

  // Hitung komoditas breakdown dari seluruh rows agar dropdown & tabel komoditas selalu lengkap
  for (const r of input.rows) {
    if (!r.komoditas_id) continue;
    const ka = komAgg.get(r.komoditas_id) ?? {
      sumKop: 0,
      cntKop: 0,
      sumPas: 0,
      cntPas: 0,
      sumAc: 0,
      cntAc: 0,
      sumSelPas: 0,
      cntSelPas: 0,
      sumSelAc: 0,
      cntSelAc: 0,
      normal: 0,
      perhatian: 0,
      anom: 0,
    };
    ka.sumKop += r.harga_kopdes_baku;
    ka.cntKop += 1;
    if (r.harga_pasar !== null) {
      ka.sumPas += r.harga_pasar;
      ka.cntPas += 1;
    }
    if (r.harga_acuan !== null) {
      ka.sumAc += r.harga_acuan;
      ka.cntAc += 1;
    }
    if (r.selisih_pasar_persen !== null) {
      ka.sumSelPas += r.selisih_pasar_persen;
      ka.cntSelPas += 1;
    }
    if (r.selisih_acuan_persen !== null) {
      ka.sumSelAc += r.selisih_acuan_persen;
      ka.cntSelAc += 1;
    }
    if (r.status_kewajaran === "NORMAL") ka.normal += 1;
    else if (r.status_kewajaran === "PERLU_PERHATIAN") ka.perhatian += 1;
    else if (r.status_kewajaran === "ANOMALI") ka.anom += 1;
    komAgg.set(r.komoditas_id, ka);
  }

  for (const r of scopedRows) {
    const st = r.status_kewajaran as StatusKewajaran;
    if (statusCounts.has(st)) {
      statusCounts.set(st, (statusCounts.get(st) ?? 0) + 1);
    }
    if (r.is_stale) staleCount += 1;
    if (r.selisih_pasar_persen !== null) {
      sumSelPasar += r.selisih_pasar_persen;
      cntSelPasar += 1;
    }
    if (r.selisih_acuan_persen !== null) {
      sumSelAcuan += r.selisih_acuan_persen;
      cntSelAcuan += 1;
    }

    const tp = trendMap.get(r.tanggal) ?? {
      sumKop: 0,
      cntKop: 0,
      sumPas: 0,
      cntPas: 0,
      sumAc: 0,
      cntAc: 0,
      sumSelPas: 0,
      cntSelPas: 0,
      anom: 0,
    };
    tp.sumKop += r.harga_kopdes_baku;
    tp.cntKop += 1;
    if (r.harga_pasar !== null) {
      tp.sumPas += r.harga_pasar;
      tp.cntPas += 1;
    }
    if (r.harga_acuan !== null) {
      tp.sumAc += r.harga_acuan;
      tp.cntAc += 1;
    }
    if (r.selisih_pasar_persen !== null) {
      tp.sumSelPas += r.selisih_pasar_persen;
      tp.cntSelPas += 1;
    }
    if (r.status_kewajaran === "ANOMALI") tp.anom += 1;
    trendMap.set(r.tanggal, tp);

    const k = kopdesMap.get(r.kopdes_id);
    if (k) {
      const rKode = groupByProv ? k.provinsi_kode : k.kab_kota_kode;
      const rNama = groupByProv ? k.provinsi_nama : k.kab_kota_nama;
      const ra = regAgg.get(rKode) ?? {
        kode: rKode,
        nama: rNama,
        level: groupByProv ? "PROVINSI" : "KAB_KOTA",
        total: 0,
        normal: 0,
        perhatian: 0,
        anom: 0,
        belum: 0,
        sumSelPas: 0,
        cntSelPas: 0,
      };
      ra.total += 1;
      if (r.status_kewajaran === "NORMAL") ra.normal += 1;
      else if (r.status_kewajaran === "PERLU_PERHATIAN") ra.perhatian += 1;
      else if (r.status_kewajaran === "ANOMALI") ra.anom += 1;
      else ra.belum += 1;
      if (r.selisih_pasar_persen !== null) {
        ra.sumSelPas += r.selisih_pasar_persen;
        ra.cntSelPas += 1;
      }
      regAgg.set(rKode, ra);
    }
  }

  const totalObs = scopedRows.length;
  const normal = statusCounts.get("NORMAL") ?? 0;
  const perluPerhatian = statusCounts.get("PERLU_PERHATIAN") ?? 0;
  const anomali = statusCounts.get("ANOMALI") ?? 0;
  const belum = statusCounts.get("BELUM_ADA_PEMBANDING") ?? 0;
  const compared = normal + perluPerhatian + anomali;

  const trend: PriceComplianceTrendPoint[] = [...trendMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([tanggal, v]) => ({
      tanggal,
      avg_harga_kopdes: v.cntKop > 0 ? Math.round(v.sumKop / v.cntKop) : null,
      avg_harga_pasar: v.cntPas > 0 ? Math.round(v.sumPas / v.cntPas) : null,
      avg_harga_acuan: v.cntAc > 0 ? Math.round(v.sumAc / v.cntAc) : null,
      avg_selisih_pasar_persen: v.cntSelPas > 0 ? round2(v.sumSelPas / v.cntSelPas) : null,
      jumlah_anomali: v.anom,
      jumlah_observasi: v.cntKop,
    }));

  const byKomoditas: PriceComplianceCommodityRow[] = [...komAgg.entries()]
    .map(([komId, v]) => {
      const meta = komMap.get(komId);
      return {
        komoditas_id: komId,
        kode: meta?.kode ?? "—",
        nama_baku: meta?.nama_baku ?? "Komoditas",
        satuan_baku: meta?.satuan_baku ?? "kg",
        is_teregulasi: meta?.is_teregulasi ?? false,
        jumlah_observasi: v.cntKop,
        avg_harga_kopdes: v.cntKop > 0 ? Math.round(v.sumKop / v.cntKop) : null,
        avg_harga_pasar: v.cntPas > 0 ? Math.round(v.sumPas / v.cntPas) : null,
        avg_harga_acuan: v.cntAc > 0 ? Math.round(v.sumAc / v.cntAc) : null,
        avg_selisih_pasar_persen: v.cntSelPas > 0 ? round2(v.sumSelPas / v.cntSelPas) : null,
        avg_selisih_acuan_persen: v.cntSelAc > 0 ? round2(v.sumSelAc / v.cntSelAc) : null,
        jumlah_normal: v.normal,
        jumlah_perhatian: v.perhatian,
        jumlah_anomali: v.anom,
      };
    })
    .sort(
      (a, b) =>
        b.jumlah_anomali - a.jumlah_anomali ||
        (b.avg_selisih_pasar_persen ?? -999) - (a.avg_selisih_pasar_persen ?? -999) ||
        a.nama_baku.localeCompare(b.nama_baku),
    );

  const byWilayah: PriceComplianceRegionRow[] = [...regAgg.values()]
    .map((r) => {
      const cmp = r.normal + r.perhatian + r.anom;
      return {
        kode: r.kode,
        nama: r.nama,
        level: r.level,
        jumlah_observasi: r.total,
        normal: r.normal,
        perlu_perhatian: r.perhatian,
        anomali: r.anom,
        belum_ada_pembanding: r.belum,
        avg_selisih_pasar_persen: r.cntSelPas > 0 ? round2(r.sumSelPas / r.cntSelPas) : null,
        persen_wajar: cmp > 0 ? computeSharePct(r.normal, cmp) : 0,
      };
    })
    .sort((a, b) => b.anomali - a.anomali || a.nama.localeCompare(b.nama));

  return {
    from_date: input.fromDate,
    to_date: input.toDate,
    selected_komoditas_id: input.selectedKomoditasId ?? null,
    summary: {
      total_observasi: totalObs,
      normal,
      perlu_perhatian: perluPerhatian,
      anomali,
      belum_ada_pembanding: belum,
      stale_count: staleCount,
      avg_selisih_pasar_persen: cntSelPasar > 0 ? round2(sumSelPasar / cntSelPasar) : null,
      avg_selisih_acuan_persen: cntSelAcuan > 0 ? round2(sumSelAcuan / cntSelAcuan) : null,
      persen_wajar: compared > 0 ? computeSharePct(normal, compared) : 0,
    },
    by_status: STATUS_KEWAJARAN_VALUES.map((st) => {
      const j = statusCounts.get(st) ?? 0;
      return { status: st, jumlah: j, share_persen: computeSharePct(j, totalObs) };
    }),
    trend,
    by_komoditas: byKomoditas,
    by_wilayah: byWilayah,
  };
}

export function buildAnomalyComplianceResult(input: {
  periodes: string[];
  prevPeriodes: string[];
  kopdesDims: RawKopdesDim[];
  currentAnomalies: RawAnomalyBucketRow[];
  prevAnomalyTotal: number;
  complianceRows: RawComplianceRow[];
  prevLastComplianceRows: RawComplianceRow[];
}): AnomalyComplianceResult {
  const trendMap = new Map(
    input.periodes.map((p) => [
      p,
      {
        periode: p,
        total: 0,
        tinggi: 0,
        sedang: 0,
        rendah: 0,
        terbuka: 0,
        selesai_terbukti: 0,
        selesai_dibenarkan: 0,
      },
    ]),
  );

  const byJenisMap = new Map<
    JenisAnomali,
    { total: number; terbuka: number; tinggi: number; sedang: number; rendah: number }
  >();
  const byStatusMap = new Map<StatusAnomali, number>(STATUS_ANOMALI_VALUES.map((s) => [s, 0]));
  const byKepMap = new Map<TingkatKeparahan, number>(TINGKAT_KEPARAHAN_VALUES.map((k) => [k, 0]));

  let total = 0;
  let terbuka = 0;
  let terbukaTinggi = 0;
  let selesaiTerbukti = 0;
  let selesaiDibenarkan = 0;

  for (const r of input.currentAnomalies) {
    if (r.jumlah <= 0) continue;
    const isOpen =
      r.status === "BARU" || r.status === "DITINJAU" || r.status === "DALAM_PEMERIKSAAN";
    total += r.jumlah;
    if (isOpen) {
      terbuka += r.jumlah;
      if (r.keparahan === "TINGGI") terbukaTinggi += r.jumlah;
    } else if (r.status === "SELESAI_TERBUKTI") {
      selesaiTerbukti += r.jumlah;
    } else if (r.status === "SELESAI_DIBENARKAN") {
      selesaiDibenarkan += r.jumlah;
    }

    const pt = trendMap.get(r.periode);
    if (pt) {
      pt.total += r.jumlah;
      if (r.keparahan === "TINGGI") pt.tinggi += r.jumlah;
      else if (r.keparahan === "SEDANG") pt.sedang += r.jumlah;
      else if (r.keparahan === "RENDAH") pt.rendah += r.jumlah;
      if (isOpen) pt.terbuka += r.jumlah;
      else if (r.status === "SELESAI_TERBUKTI") pt.selesai_terbukti += r.jumlah;
      else if (r.status === "SELESAI_DIBENARKAN") pt.selesai_dibenarkan += r.jumlah;
    }

    const jKey = r.jenis as JenisAnomali;
    const je = byJenisMap.get(jKey) ?? { total: 0, terbuka: 0, tinggi: 0, sedang: 0, rendah: 0 };
    je.total += r.jumlah;
    if (isOpen) je.terbuka += r.jumlah;
    if (r.keparahan === "TINGGI") je.tinggi += r.jumlah;
    else if (r.keparahan === "SEDANG") je.sedang += r.jumlah;
    else if (r.keparahan === "RENDAH") je.rendah += r.jumlah;
    byJenisMap.set(jKey, je);

    const stKey = r.status as StatusAnomali;
    if (byStatusMap.has(stKey)) byStatusMap.set(stKey, (byStatusMap.get(stKey) ?? 0) + r.jumlah);
    const kpKey = r.keparahan as TingkatKeparahan;
    if (byKepMap.has(kpKey)) byKepMap.set(kpKey, (byKepMap.get(kpKey) ?? 0) + r.jumlah);
  }

  const selesaiTotal = selesaiTerbukti + selesaiDibenarkan;

  // Kepatuhan BR-19
  const compByPeriode = new Map<string, RawComplianceRow[]>();
  for (const r of input.complianceRows) {
    const arr = compByPeriode.get(r.periode) ?? [];
    arr.push(r);
    compByPeriode.set(r.periode, arr);
  }

  const summarizeCompSlice = (rows: RawComplianceRow[]) => {
    const n = rows.length;
    if (n === 0) {
      return {
        n: 0,
        total: 0,
        bukti: 0,
        sinkron: 0,
        anomali: 0,
        rab: 0,
        patuh: 0,
        cukup: 0,
        pembinaan: 0,
      };
    }
    let sTot = 0;
    let sBuk = 0;
    let sSin = 0;
    let sAno = 0;
    let sRab = 0;
    let patuh = 0;
    let cukup = 0;
    let pembinaan = 0;
    for (const r of rows) {
      sTot += r.skor_total;
      sBuk += r.skor_bukti;
      sSin += r.skor_sinkron;
      sAno += r.skor_anomali;
      sRab += r.skor_rab;
      const kat = r.kategori as KategoriKepatuhan;
      if (kat === "PATUH") patuh++;
      else if (kat === "CUKUP") cukup++;
      else pembinaan++;
    }
    return {
      n,
      total: round2(sTot / n),
      bukti: round2(sBuk / n),
      sinkron: round2(sSin / n),
      anomali: round2(sAno / n),
      rab: round2(sRab / n),
      patuh,
      cukup,
      pembinaan,
    };
  };

  const complianceTrend: ComplianceTrendPoint[] = input.periodes.map((p) => {
    const s = summarizeCompSlice(compByPeriode.get(p) ?? []);
    return {
      periode: p,
      jumlah_kopdes: s.n,
      avg_skor_total: s.total,
      avg_skor_bukti: s.bukti,
      avg_skor_sinkron: s.sinkron,
      avg_skor_anomali: s.anomali,
      avg_skor_rab: s.rab,
      patuh: s.patuh,
      cukup: s.cukup,
      perlu_pembinaan: s.pembinaan,
    };
  });

  const periodeAkhir = input.periodes[input.periodes.length - 1] ?? "";
  const lastRows = compByPeriode.get(periodeAkhir) ?? [];
  const lastSummary = summarizeCompSlice(lastRows);
  const prevLastSummary = summarizeCompSlice(input.prevLastComplianceRows);

  const kopdesMap = new Map(input.kopdesDims.map((k) => [k.kopdes_id, k]));
  const distinctProvs = new Set(input.kopdesDims.map((k) => k.provinsi_kode));
  const groupByProv = distinctProvs.size > 1;
  const regCompMap = new Map<
    string,
    { kode: string; nama: string; level: "PROVINSI" | "KAB_KOTA"; rows: RawComplianceRow[] }
  >();

  for (const r of lastRows) {
    const k = kopdesMap.get(r.kopdes_id);
    if (!k) continue;
    const rKode = groupByProv ? k.provinsi_kode : k.kab_kota_kode;
    const rNama = groupByProv ? k.provinsi_nama : k.kab_kota_nama;
    const entry = regCompMap.get(rKode) ?? {
      kode: rKode,
      nama: rNama,
      level: groupByProv ? "PROVINSI" : "KAB_KOTA",
      rows: [],
    };
    entry.rows.push(r);
    regCompMap.set(rKode, entry);
  }

  const complianceByWilayah: ComplianceRegionRow[] = [...regCompMap.values()]
    .map((entry) => {
      const s = summarizeCompSlice(entry.rows);
      return {
        kode: entry.kode,
        nama: entry.nama,
        level: entry.level,
        jumlah_kopdes: s.n,
        avg_skor_total: s.total,
        avg_skor_bukti: s.bukti,
        avg_skor_sinkron: s.sinkron,
        avg_skor_anomali: s.anomali,
        avg_skor_rab: s.rab,
        patuh: s.patuh,
        cukup: s.cukup,
        perlu_pembinaan: s.pembinaan,
      };
    })
    .sort((a, b) => b.avg_skor_total - a.avg_skor_total || a.nama.localeCompare(b.nama));

  return {
    periodes: input.periodes,
    prev_periodes: input.prevPeriodes,
    anomaly_summary: {
      total,
      prev_total: input.prevAnomalyTotal,
      delta_total_persen: computeDeltaPct(total, input.prevAnomalyTotal),
      terbuka,
      terbuka_tinggi: terbukaTinggi,
      selesai_terbukti: selesaiTerbukti,
      selesai_dibenarkan: selesaiDibenarkan,
      rasio_selesai_persen: computeSharePct(selesaiTotal, total),
    },
    anomaly_trend: [...trendMap.values()],
    anomaly_by_jenis: [...byJenisMap.entries()]
      .map(([jenis, v]) => ({ jenis, ...v }))
      .sort((a, b) => b.total - a.total || a.jenis.localeCompare(b.jenis)),
    anomaly_by_status: STATUS_ANOMALI_VALUES.map((st) => {
      const t = byStatusMap.get(st) ?? 0;
      return { status: st, total: t, share_persen: computeSharePct(t, total) };
    }),
    anomaly_by_keparahan: TINGKAT_KEPARAHAN_VALUES.map((kp) => {
      const t = byKepMap.get(kp) ?? 0;
      return { keparahan: kp, total: t, share_persen: computeSharePct(t, total) };
    }),
    compliance_summary: {
      periode_akhir: periodeAkhir,
      jumlah_kopdes: lastSummary.n,
      avg_skor_total: lastSummary.total,
      prev_avg_skor_total: prevLastSummary.n > 0 ? prevLastSummary.total : null,
      delta_skor: prevLastSummary.n > 0 ? round2(lastSummary.total - prevLastSummary.total) : null,
      avg_skor_bukti: lastSummary.bukti,
      avg_skor_sinkron: lastSummary.sinkron,
      avg_skor_anomali: lastSummary.anomali,
      avg_skor_rab: lastSummary.rab,
      patuh: lastSummary.patuh,
      cukup: lastSummary.cukup,
      perlu_pembinaan: lastSummary.pembinaan,
    },
    compliance_trend: complianceTrend,
    compliance_by_wilayah: complianceByWilayah,
  };
}
