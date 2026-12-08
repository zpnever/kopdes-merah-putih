"use client";

import { formatRupiah } from "@kopdes/shared/format";
import { AlertTriangle, Lock, Package, Percent, TrendingDown, Truck } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { ProductAnalyticsDto, PurchaseAnalyticsDto } from "../../lib/analytics-types.ts";
import { HetBadge, formatQty } from "../Badges.tsx";
import { TableRegion } from "../TableRegion.tsx";
import {
  AnalyticsKpiCard,
  CHART_COLORS,
  CHART_TOOLTIP_STYLE,
  ChartCard,
  EmptyChartState,
  formatShortDate,
  formatShortRp,
} from "./AnalyticsShared.tsx";

const SUMBER_BAYAR_LABELS = {
  TRANSFER_PUSAT: "Transfer Pusat / Bank",
  LACI_KASIR: "Laci Kasir (Tunai)",
} as const;

export function ProductAnalyticsPanel({
  data,
  mode,
  kategori,
  teregulasi,
  onChangeKategori,
  onChangeTeregulasi,
}: {
  data: ProductAnalyticsDto;
  mode: "pengurus" | "pemerintah";
  kategori: string;
  teregulasi: "all" | "true" | "false";
  onChangeKategori: (val: string) => void;
  onChangeTeregulasi: (val: "all" | "true" | "false") => void;
}) {
  const [sortMode, setSortMode] = useState<"omzet" | "qty">("omzet");
  const topRows = sortMode === "omzet" ? data.top_by_omzet : data.top_by_qty;

  const hetPie = [
    {
      name: "Barang HET (Teregulasi)",
      value: data.summary.omzet_het,
      qty: data.summary.qty_het,
      color: CHART_COLORS.mist,
    },
    {
      name: "Barang Non-HET",
      value: data.summary.omzet_non_het,
      qty: data.summary.qty_non_het,
      color: CHART_COLORS.sage,
    },
  ];

  const promoPie = [
    {
      name: "Penjualan Promo / Grosir",
      value: data.summary.omzet_promo,
      color: CHART_COLORS.amber,
    },
    {
      name: "Harga Normal",
      value: Math.max(0, data.summary.total_omzet_item - data.summary.omzet_promo),
      color: "#C2D3BE",
    },
  ];

  return (
    <div className="space-y-6">
      {/* Sub-filter Kategori & HET */}
      <div className="flex flex-wrap items-end gap-3 rounded-[10px] border border-line bg-elevated/45 p-3.5">
        <div>
          <label htmlFor="prod-kat" className="mb-1 block text-[11px] font-semibold text-muted">
            Kategori Barang
          </label>
          <select
            id="prod-kat"
            value={kategori}
            onChange={(e) => onChangeKategori(e.target.value)}
            className="kopdes-input bg-card text-xs"
          >
            <option value="">Semua Kategori ({data.available_categories.length})</option>
            {data.available_categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="prod-het" className="mb-1 block text-[11px] font-semibold text-muted">
            Status Regulasi (HET)
          </label>
          <select
            id="prod-het"
            value={teregulasi}
            onChange={(e) => onChangeTeregulasi(e.target.value as "all" | "true" | "false")}
            className="kopdes-input bg-card text-xs"
          >
            <option value="all">Semua Barang</option>
            <option value="true">Khusus HET / Bersubsidi</option>
            <option value="false">Non-HET Saja</option>
          </select>
        </div>

        {kategori || teregulasi !== "all" ? (
          <button
            type="button"
            onClick={() => {
              onChangeKategori("");
              onChangeTeregulasi("all");
            }}
            className="kopdes-btn-ghost text-xs"
          >
            Reset Filter Produk
          </button>
        ) : null}
      </div>

      {/* KPI Ringkas Produk */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <AnalyticsKpiCard
          label="Total Omzet Item"
          value={formatRupiah(data.summary.total_omzet_item)}
          subtext={`Qty terjual: ${formatQty(data.summary.total_qty_terjual)}`}
          icon={<Package className="h-4 w-4 text-[#5E7E57]" aria-hidden="true" />}
        />
        <AnalyticsKpiCard
          label="SKU Terjual / Aktif"
          value={`${data.summary.total_sku_terjual} / ${data.summary.total_sku_aktif}`}
          subtext={`Belum terjual: ${data.summary.total_sku_tanpa_penjualan} SKU`}
          tone={data.summary.total_sku_tanpa_penjualan > 0 ? "info" : "default"}
        />
        <AnalyticsKpiCard
          label="Porsi Barang HET"
          value={`${data.summary.het_share_persen.toFixed(1)}%`}
          subtext={formatRupiah(data.summary.omzet_het)}
          icon={<Lock className="h-4 w-4 text-[#284958]" aria-hidden="true" />}
        />
        <AnalyticsKpiCard
          label="Kontribusi Promo / Grosir"
          value={`${data.summary.promo_share_persen.toFixed(1)}%`}
          subtext={`Diskon: ${formatRupiah(data.summary.total_diskon_item)}`}
          icon={<Percent className="h-4 w-4 text-[#C1862A]" aria-hidden="true" />}
        />
      </div>

      {/* Grafik Kategori + Donut HET + Donut Promo */}
      <div className="grid gap-5 lg:grid-cols-3">
        <ChartCard
          title="Omzet per Kategori Barang"
          subtitle="Urutan kategori dengan kontribusi omzet terbesar."
          className="lg:col-span-2"
        >
          {data.by_kategori.length === 0 ? (
            <EmptyChartState message="Belum ada penjualan item untuk kategori yang dipilih." />
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={data.by_kategori.slice(0, 10)}
                  layout="vertical"
                  margin={{ top: 4, right: 20, left: 12, bottom: 4 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="var(--border-default)"
                    horizontal={false}
                  />
                  <XAxis
                    type="number"
                    tickFormatter={formatShortRp}
                    tick={{ fontSize: 11, fill: "#4C5A64", fontFamily: "var(--font-mono)" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    type="category"
                    dataKey="kategori"
                    width={118}
                    tick={{ fontSize: 11, fill: "#1A2935" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    formatter={(v: unknown) => [formatRupiah(Number(v ?? 0)), "Omzet Neto"]}
                    contentStyle={CHART_TOOLTIP_STYLE}
                  />
                  <Bar
                    dataKey="omzet_neto"
                    name="Omzet"
                    fill={CHART_COLORS.sage}
                    radius={[0, 4, 4, 0]}
                    maxBarSize={22}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>

        <div className="grid gap-5">
          <ChartCard title="HET vs Non-HET" subtitle="Distribusi omzet komoditas teregulasi.">
            {data.summary.total_omzet_item <= 0 ? (
              <EmptyChartState heightClass="h-28" message="Belum ada data." />
            ) : (
              <div className="flex items-center gap-3">
                <div className="h-28 w-28 shrink-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={hetPie}
                        dataKey="value"
                        innerRadius={26}
                        outerRadius={46}
                        paddingAngle={2}
                      >
                        {hetPie.map((e) => (
                          <Cell key={e.name} fill={e.color} />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(v: unknown) => [formatRupiah(Number(v ?? 0)), "Omzet"]}
                        contentStyle={CHART_TOOLTIP_STYLE}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="min-w-0 flex-1 space-y-2 text-[11px]">
                  <div>
                    <div className="flex items-center gap-1.5 font-semibold text-[#284958]">
                      <span className="h-2 w-2 rounded-full bg-[#284958]" /> HET Resmi (
                      {data.summary.het_share_persen}%)
                    </div>
                    <div className="font-mono text-muted">
                      {formatRupiah(data.summary.omzet_het)} · {formatQty(data.summary.qty_het)} qty
                    </div>
                  </div>
                  <div>
                    <div className="flex items-center gap-1.5 font-semibold text-[#2F4F2B]">
                      <span className="h-2 w-2 rounded-full bg-[#5E7E57]" /> Non-HET (
                      {(100 - data.summary.het_share_persen).toFixed(2)}%)
                    </div>
                    <div className="font-mono text-muted">
                      {formatRupiah(data.summary.omzet_non_het)} ·{" "}
                      {formatQty(data.summary.qty_non_het)} qty
                    </div>
                  </div>
                </div>
              </div>
            )}
          </ChartCard>

          <ChartCard title="Dampak Promo & Grosir" subtitle="BR-17: hanya berlaku untuk non-HET.">
            {data.summary.total_omzet_item <= 0 ? (
              <EmptyChartState heightClass="h-28" message="Belum ada data." />
            ) : (
              <div className="flex items-center gap-3">
                <div className="h-28 w-28 shrink-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={promoPie}
                        dataKey="value"
                        innerRadius={26}
                        outerRadius={46}
                        paddingAngle={2}
                      >
                        {promoPie.map((e) => (
                          <Cell key={e.name} fill={e.color} />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(v: unknown) => [formatRupiah(Number(v ?? 0)), "Omzet"]}
                        contentStyle={CHART_TOOLTIP_STYLE}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="min-w-0 flex-1 space-y-1.5 text-[11px]">
                  <div className="font-semibold text-[#714A10]">
                    Promo: {data.summary.promo_share_persen}%
                  </div>
                  <div className="font-mono text-muted">
                    Omzet promo: {formatRupiah(data.summary.omzet_promo)}
                  </div>
                  <div className="font-mono text-muted">
                    Hemat warga: {formatRupiah(data.summary.total_diskon_item)}
                  </div>
                </div>
              </div>
            )}
          </ChartCard>
        </div>
      </div>

      {/* Khusus PEMERINTAH: Komoditas Referensi Baku Terlaris Lintas Wilayah */}
      {mode === "pemerintah" ? (
        <ChartCard
          title="Komoditas Referensi Terlaris Lintas Wilayah"
          subtitle="Agregat barang yang terpetakan ke master komoditas baku (termasuk sembako HET bersubsidi)."
        >
          <TableRegion labelledBy="top-komoditas-caption">
            <table className="kopdes-table">
              <caption id="top-komoditas-caption" className="visually-hidden">
                Komoditas referensi terlaris lintas wilayah
              </caption>
              <thead>
                <tr>
                  <th scope="col">#</th>
                  <th scope="col">Komoditas Baku</th>
                  <th scope="col">Kategori</th>
                  <th scope="col">Regulasi</th>
                  <th scope="col">Kopdes Aktif</th>
                  <th scope="col">Total Qty</th>
                  <th scope="col">Omzet Neto</th>
                  <th scope="col">Porsi</th>
                </tr>
              </thead>
              <tbody>
                {data.top_komoditas.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-xs text-muted">
                      Belum ada penjualan komoditas referensi pada rentang tanggal ini.
                    </td>
                  </tr>
                ) : (
                  data.top_komoditas.map((km, idx) => (
                    <tr key={km.komoditas_id}>
                      <td data-label="#" className="font-mono text-xs text-subtle">
                        {idx + 1}
                      </td>
                      <th scope="row">
                        <div className="font-semibold text-ink">{km.nama_baku}</div>
                        <div className="font-mono text-[11px] font-normal text-muted">
                          {km.kode} · satuan {km.satuan_baku}
                        </div>
                      </th>
                      <td data-label="Kategori" className="text-xs text-muted">
                        {km.kategori}
                      </td>
                      <td data-label="Regulasi">
                        <HetBadge teregulasi={km.is_teregulasi} />
                      </td>
                      <td data-label="Kopdes" className="font-mono text-xs">
                        {km.jumlah_kopdes} unit
                      </td>
                      <td data-label="Qty" className="font-mono text-xs">
                        {formatQty(km.qty_terjual)} {km.satuan_baku}
                      </td>
                      <td
                        data-label="Omzet"
                        className="font-mono text-xs font-semibold text-[#2F4F2B]"
                      >
                        {formatRupiah(km.omzet_neto)}
                      </td>
                      <td data-label="Porsi" className="font-mono text-xs text-muted">
                        {km.share_omzet_persen}%
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </TableRegion>
        </ChartCard>
      ) : null}

      {/* Top Produk (Omzet / Qty) */}
      <ChartCard
        title="Produk Terlaris"
        subtitle="Daftar SKU dengan performa penjualan tertinggi pada rentang terpilih."
        action={
          <div className="inline-flex rounded-full border border-line bg-canvas p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setSortMode("omzet")}
              className={`cursor-pointer rounded-full px-3 py-1 font-semibold transition ${
                sortMode === "omzet" ? "bg-brand text-[#FFFDF9]" : "text-muted hover:text-ink"
              }`}
            >
              By Omzet
            </button>
            <button
              type="button"
              onClick={() => setSortMode("qty")}
              className={`cursor-pointer rounded-full px-3 py-1 font-semibold transition ${
                sortMode === "qty" ? "bg-brand text-[#FFFDF9]" : "text-muted hover:text-ink"
              }`}
            >
              By Kuantitas
            </button>
          </div>
        }
      >
        <TableRegion labelledBy="top-prod-caption">
          <table className="kopdes-table">
            <caption id="top-prod-caption" className="visually-hidden">
              Daftar produk terlaris
            </caption>
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">Barang &amp; SKU</th>
                <th scope="col">Kategori</th>
                <th scope="col">HET</th>
                <th scope="col">Qty Terjual</th>
                <th scope="col">Omzet Neto</th>
                <th scope="col">Diskon</th>
                <th scope="col">Porsi</th>
              </tr>
            </thead>
            <tbody>
              {topRows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-xs text-muted">
                    Belum ada produk terjual pada rentang tanggal ini.
                  </td>
                </tr>
              ) : (
                topRows.map((p, idx) => (
                  <tr key={p.barang_id}>
                    <td data-label="#" className="font-mono text-xs text-subtle">
                      {idx + 1}
                    </td>
                    <th scope="row">
                      <div className="font-semibold text-ink">{p.nama_barang}</div>
                      <div className="font-mono text-[11px] font-normal text-muted">
                        {p.kode_sku}
                      </div>
                    </th>
                    <td data-label="Kategori" className="text-xs text-muted">
                      {p.kategori}
                    </td>
                    <td data-label="HET">
                      <HetBadge teregulasi={p.teregulasi} />
                    </td>
                    <td data-label="Qty" className="font-mono text-xs">
                      {formatQty(p.qty_terjual)} {p.satuan}
                    </td>
                    <td
                      data-label="Omzet"
                      className="font-mono text-xs font-semibold text-[#2F4F2B]"
                    >
                      {formatRupiah(p.omzet_neto)}
                    </td>
                    <td data-label="Diskon" className="font-mono text-xs text-muted">
                      {p.total_diskon > 0 ? formatRupiah(p.total_diskon) : "—"}
                    </td>
                    <td data-label="Porsi" className="font-mono text-xs text-muted">
                      {p.share_omzet_persen}%
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </TableRegion>
      </ChartCard>

      {/* Produk Lambat Laku (Slow-Moving — Pengurus atau Pemerintah saat filter 1 Kopdes) */}
      {data.slow_moving.length > 0 ? (
        <ChartCard
          title="Produk Kurang Laku (Slow-Moving)"
          subtitle="SKU aktif dengan kuantitas terjual paling rendah (termasuk 0 terjual) — prioritaskan evaluasi stok atau promo non-HET."
          action={
            mode === "pengurus" ? (
              <Link href="/pengurus/barang" className="kopdes-btn-secondary text-xs">
                Kelola Barang &amp; Promo →
              </Link>
            ) : undefined
          }
        >
          <TableRegion labelledBy="slow-prod-caption">
            <table className="kopdes-table">
              <caption id="slow-prod-caption" className="visually-hidden">
                Daftar produk kurang laku
              </caption>
              <thead>
                <tr>
                  <th scope="col">Barang &amp; SKU</th>
                  <th scope="col">Kategori</th>
                  <th scope="col">HET</th>
                  <th scope="col">Stok Tersedia</th>
                  <th scope="col">Harga Jual</th>
                  <th scope="col">Qty Terjual</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {data.slow_moving.map((s) => (
                  <tr key={s.barang_id}>
                    <th scope="row">
                      <div className="font-semibold text-ink">{s.nama_barang}</div>
                      <div className="font-mono text-[11px] font-normal text-muted">
                        {s.kode_sku}
                      </div>
                    </th>
                    <td data-label="Kategori" className="text-xs text-muted">
                      {s.kategori}
                    </td>
                    <td data-label="HET">
                      <HetBadge teregulasi={s.teregulasi} />
                    </td>
                    <td data-label="Stok" className="font-mono text-xs">
                      {formatQty(s.stok_saldo)} {s.satuan}
                    </td>
                    <td data-label="Harga Jual" className="font-mono text-xs">
                      {formatRupiah(s.harga_jual)}
                    </td>
                    <td data-label="Qty Terjual" className="font-mono text-xs font-semibold">
                      {formatQty(s.qty_terjual)} {s.satuan}
                    </td>
                    <td data-label="Status">
                      {s.qty_terjual === 0 ? (
                        <span className="inline-flex items-center rounded-full border border-[#E3BFB6] bg-[#F5E2DD] px-2.5 py-0.5 text-[10px] font-semibold text-[#8A2C1C]">
                          0 Terjual
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-full border border-[#E2CCA4] bg-[#F7ECD9] px-2.5 py-0.5 text-[10px] font-semibold text-[#714A10]">
                          Lambat
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableRegion>
        </ChartCard>
      ) : null}
    </div>
  );
}

export function PurchaseAnalyticsPanel({
  data,
  selectedBarangId,
  onSelectBarang,
}: {
  data: PurchaseAnalyticsDto;
  selectedBarangId: string;
  onSelectBarang: (barangId: string) => void;
}) {
  const effectiveBarang =
    data.price_volatility.find(
      (v) => v.barang_id === (selectedBarangId || data.selected_barang_id),
    ) ??
    data.price_volatility[0] ??
    null;

  const sumberPie = data.by_sumber_bayar.map((s) => ({
    name: SUMBER_BAYAR_LABELS[s.sumber_bayar] ?? s.sumber_bayar,
    value: s.total_pembelian,
    po: s.jumlah_po,
    share: s.share_persen,
    color: s.sumber_bayar === "TRANSFER_PUSAT" ? CHART_COLORS.mist : CHART_COLORS.amber,
  }));

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <AnalyticsKpiCard
          label="Total Belanja Stok"
          value={formatRupiah(data.kpi.total_pembelian)}
          delta={data.delta_persen.total_pembelian}
          currentValue={data.kpi.total_pembelian}
          prevValue={data.prev_kpi.total_pembelian}
          subtext={`${data.kpi.jumlah_pemasok_aktif} pemasok aktif`}
          icon={<Truck className="h-4 w-4 text-brand" aria-hidden="true" />}
        />
        <AnalyticsKpiCard
          label="Jumlah PO / Penerimaan"
          value={data.kpi.jumlah_po.toLocaleString("id-ID")}
          delta={data.delta_persen.jumlah_po}
          currentValue={data.kpi.jumlah_po}
          prevValue={data.prev_kpi.jumlah_po}
          subtext={`${data.kpi.jumlah_item.toLocaleString("id-ID")} baris item`}
        />
        <AnalyticsKpiCard
          label="Rata-rata Nilai PO"
          value={formatRupiah(data.kpi.avg_po_value)}
          delta={data.delta_persen.avg_po_value}
          currentValue={data.kpi.avg_po_value}
          prevValue={data.prev_kpi.avg_po_value}
          subtext={`Tanpa bukti: ${data.kpi.jumlah_tanpa_bukti} PO`}
        />
        <AnalyticsKpiCard
          label="Kasus Margin Tipis"
          value={data.kpi.jumlah_margin_tipis.toLocaleString("id-ID")}
          delta={data.delta_persen.jumlah_margin_tipis}
          currentValue={data.kpi.jumlah_margin_tipis}
          prevValue={data.prev_kpi.jumlah_margin_tipis}
          invertDelta
          subtext="BR-20: margin ≤5% / Rp500"
          tone={data.kpi.jumlah_margin_tipis > 0 ? "alert" : "positive"}
          icon={<AlertTriangle className="h-4 w-4 text-brand" aria-hidden="true" />}
        />
      </div>

      {/* Tren Pembelian Stok + Sumber Bayar */}
      <div className="grid gap-5 lg:grid-cols-3">
        <ChartCard
          title="Tren Pembelian Stok (Kulakan)"
          subtitle="Nilai penerimaan barang masuk dan jumlah item berstatus margin tipis."
          className="lg:col-span-2"
        >
          {data.kpi.jumlah_po === 0 ? (
            <EmptyChartState message="Belum ada catatan pembelian stok pada rentang ini." />
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={data.series}
                  margin={{ top: 8, right: 12, left: 4, bottom: 4 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="var(--border-default)"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="bucket"
                    tickFormatter={formatShortDate}
                    tick={{ fontSize: 11, fill: "#4C5A64", fontFamily: "var(--font-mono)" }}
                    axisLine={{ stroke: "var(--border-default)" }}
                    tickLine={false}
                  />
                  <YAxis
                    yAxisId="left"
                    tickFormatter={formatShortRp}
                    tick={{ fontSize: 11, fill: "#4C5A64", fontFamily: "var(--font-mono)" }}
                    axisLine={false}
                    tickLine={false}
                    width={58}
                  />
                  <YAxis
                    yAxisId="right"
                    orientation="right"
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: "#C1862A", fontFamily: "var(--font-mono)" }}
                    axisLine={false}
                    tickLine={false}
                    width={32}
                  />
                  <Tooltip
                    formatter={(v: unknown, name: string) => [
                      name === "Total Pembelian" ? formatRupiah(Number(v ?? 0)) : `${v} kasus`,
                      name,
                    ]}
                    contentStyle={CHART_TOOLTIP_STYLE}
                  />
                  <Legend wrapperStyle={{ fontSize: "12px" }} />
                  <Bar
                    yAxisId="left"
                    dataKey="total_pembelian"
                    name="Total Pembelian"
                    fill={CHART_COLORS.brand}
                    radius={[3, 3, 0, 0]}
                    maxBarSize={28}
                  />
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="jumlah_margin_tipis"
                    name="Margin Tipis"
                    stroke={CHART_COLORS.amber}
                    strokeWidth={2}
                    dot={{ r: 3 }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>

        <ChartCard
          title="Sumber Pembayaran Kulakan"
          subtitle="Distribusi dana Transfer Pusat vs Laci Kasir."
        >
          {data.kpi.total_pembelian <= 0 ? (
            <EmptyChartState message="Belum ada data sumber bayar." />
          ) : (
            <div className="flex flex-col items-center">
              <div className="h-44 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={sumberPie}
                      dataKey="value"
                      innerRadius={42}
                      outerRadius={68}
                      paddingAngle={3}
                    >
                      {sumberPie.map((e) => (
                        <Cell key={e.name} fill={e.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(v: unknown) => [formatRupiah(Number(v ?? 0)), "Total"]}
                      contentStyle={CHART_TOOLTIP_STYLE}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-2 w-full space-y-2 border-t border-line-subtle pt-3 text-xs">
                {sumberPie.map((s) => (
                  <div key={s.name} className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 font-medium text-ink">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: s.color }}
                      />
                      {s.name}
                    </span>
                    <span className="font-mono text-[11px] text-muted">
                      {s.share}% ({s.po} PO)
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </ChartCard>
      </div>

      {/* Top Pemasok & Grafik Riwayat Harga Beli Item */}
      <div className="grid gap-5 lg:grid-cols-2">
        <ChartCard
          title="Pemasok Utama (Top Suppliers)"
          subtitle="Berdasarkan total nilai belanja stok."
        >
          {data.top_pemasok.length === 0 ? (
            <EmptyChartState heightClass="h-56" />
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={data.top_pemasok.slice(0, 8)}
                  layout="vertical"
                  margin={{ top: 4, right: 20, left: 10, bottom: 4 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="var(--border-default)"
                    horizontal={false}
                  />
                  <XAxis
                    type="number"
                    tickFormatter={formatShortRp}
                    tick={{ fontSize: 11, fill: "#4C5A64", fontFamily: "var(--font-mono)" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    type="category"
                    dataKey="pemasok_nama"
                    width={130}
                    tick={{ fontSize: 11, fill: "#1A2935" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    formatter={(v: unknown) => [formatRupiah(Number(v ?? 0)), "Total Belanja"]}
                    contentStyle={CHART_TOOLTIP_STYLE}
                  />
                  <Bar
                    dataKey="total_pembelian"
                    fill={CHART_COLORS.mist}
                    radius={[0, 4, 4, 0]}
                    maxBarSize={22}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>

        <ChartCard
          title="Riwayat Harga Beli vs Harga Jual"
          subtitle={
            effectiveBarang
              ? `${effectiveBarang.nama_barang} (${effectiveBarang.satuan}) — klik baris tabel di bawah untuk mengganti barang.`
              : "Pilih barang untuk melihat pergerakan harga beli."
          }
          action={<TrendingDown className="h-4 w-4 text-subtle" aria-hidden="true" />}
        >
          {data.price_series.length === 0 ? (
            <EmptyChartState heightClass="h-56" message="Belum ada riwayat harga beli barang." />
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={data.price_series}
                  margin={{ top: 8, right: 12, left: 4, bottom: 4 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="var(--border-default)"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="tanggal"
                    tickFormatter={formatShortDate}
                    tick={{ fontSize: 11, fill: "#4C5A64", fontFamily: "var(--font-mono)" }}
                    axisLine={{ stroke: "var(--border-default)" }}
                    tickLine={false}
                  />
                  <YAxis
                    tickFormatter={formatShortRp}
                    tick={{ fontSize: 11, fill: "#4C5A64", fontFamily: "var(--font-mono)" }}
                    axisLine={false}
                    tickLine={false}
                    width={54}
                  />
                  <Tooltip
                    formatter={(v: unknown, name: string) => [formatRupiah(Number(v ?? 0)), name]}
                    contentStyle={CHART_TOOLTIP_STYLE}
                  />
                  <Legend wrapperStyle={{ fontSize: "12px" }} />
                  <Line
                    type="monotone"
                    dataKey="harga_jual_akhir"
                    name="Harga Jual Toko"
                    stroke={CHART_COLORS.sage}
                    strokeWidth={2}
                    strokeDasharray="4 4"
                    dot={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="harga_beli_avg"
                    name="Rata-rata Harga Beli"
                    stroke={CHART_COLORS.brand}
                    strokeWidth={2.2}
                    dot={{ r: 3 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="harga_beli_max"
                    name="Harga Beli Tertinggi"
                    stroke={CHART_COLORS.amber}
                    strokeWidth={1.5}
                    dot={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>
      </div>

      {/* Tabel Fluktuasi Harga Beli & Margin */}
      <ChartCard
        title="Fluktuasi Harga Beli & Risiko Margin Tipis"
        subtitle="Klik nama barang untuk menampilkan kurva riwayat harga belinya di grafik atas."
      >
        <TableRegion labelledBy="price-vol-caption">
          <table className="kopdes-table">
            <caption id="price-vol-caption" className="visually-hidden">
              Tabel fluktuasi harga beli barang
            </caption>
            <thead>
              <tr>
                <th scope="col">Barang</th>
                <th scope="col">Qty Masuk</th>
                <th scope="col">Min / Avg / Max Beli</th>
                <th scope="col">Perubahan</th>
                <th scope="col">Harga Jual</th>
                <th scope="col">Est. Margin</th>
                <th scope="col">Margin Tipis</th>
              </tr>
            </thead>
            <tbody>
              {data.price_volatility.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-xs text-muted">
                    Belum ada detail pembelian barang pada rentang ini.
                  </td>
                </tr>
              ) : (
                data.price_volatility.map((v) => {
                  const isSelected = effectiveBarang?.barang_id === v.barang_id;
                  return (
                    <tr key={v.barang_id} className={isSelected ? "bg-brand-soft/35" : undefined}>
                      <th scope="row">
                        <button
                          type="button"
                          onClick={() => onSelectBarang(v.barang_id)}
                          className="cursor-pointer text-left font-semibold text-ink hover:text-brand hover:underline"
                        >
                          {v.nama_barang}
                        </button>
                        <div className="text-[11px] font-normal text-muted">{v.kategori}</div>
                      </th>
                      <td data-label="Qty Masuk" className="font-mono text-xs">
                        {formatQty(v.qty_dibeli)} {v.satuan}
                      </td>
                      <td data-label="Harga Beli" className="font-mono text-xs">
                        <span className="text-muted">{formatRupiah(v.harga_beli_min)}</span> ·{" "}
                        <strong className="text-ink">{formatRupiah(v.harga_beli_avg)}</strong> ·{" "}
                        <span className="text-brand">{formatRupiah(v.harga_beli_max)}</span>
                      </td>
                      <td data-label="Perubahan" className="font-mono text-xs">
                        {v.perubahan_persen === null ? (
                          "—"
                        ) : (
                          <span
                            className={
                              v.perubahan_persen > 5
                                ? "font-semibold text-brand"
                                : v.perubahan_persen < 0
                                  ? "font-semibold text-[#2F4F2B]"
                                  : "text-muted"
                            }
                          >
                            {v.perubahan_persen > 0 ? "+" : ""}
                            {v.perubahan_persen.toFixed(1)}%
                          </span>
                        )}
                      </td>
                      <td data-label="Harga Jual" className="font-mono text-xs">
                        {formatRupiah(v.harga_jual_akhir)}
                      </td>
                      <td data-label="Est. Margin" className="font-mono text-xs">
                        {v.estimasi_margin_persen !== null ? (
                          <span
                            className={
                              v.estimasi_margin_persen <= 5
                                ? "font-bold text-brand"
                                : "text-[#2F4F2B]"
                            }
                          >
                            {v.estimasi_margin_persen.toFixed(1)}%
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td data-label="Margin Tipis" className="font-mono text-xs">
                        {v.jumlah_margin_tipis > 0 ? (
                          <span className="inline-flex rounded-full border border-[#E3BFB6] bg-[#F5E2DD] px-2 py-0.5 text-[10px] font-semibold text-[#8A2C1C]">
                            {v.jumlah_margin_tipis}×
                          </span>
                        ) : (
                          <span className="text-subtle">0</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </TableRegion>
      </ChartCard>
    </div>
  );
}
