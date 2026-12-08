"use client";

import { formatRupiah } from "@kopdes/shared/format";
import {
  AlertTriangle,
  Clock,
  CreditCard,
  Receipt,
  ShoppingBag,
  Tag,
  TrendingUp,
  Truck,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { SalesAnalyticsDto, TimePatternAnalyticsDto } from "../../lib/analytics-types.ts";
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

const METODE_LABELS = {
  TUNAI: "Tunai",
  QRIS_STATIS: "QRIS Statis",
} as const;

const DAY_SHORT = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"] as const;

export function SalesTrendPanel({
  data,
  mode,
  onSelectKopdes,
}: {
  data: SalesAnalyticsDto;
  mode: "pengurus" | "pemerintah";
  onSelectKopdes?: (kopdesId: string) => void;
}) {
  const [rankTab, setRankTab] = useState<"top" | "bottom">("top");
  const hasAnySales = data.kpi.jumlah_trx_total > 0 || data.kpi.total_pembelian > 0;
  const metodePie = data.by_metode_bayar.map((m) => ({
    name: METODE_LABELS[m.metode_bayar] ?? m.metode_bayar,
    value: m.omzet_neto,
    trx: m.jumlah_trx_normal,
    share: m.share_persen,
    color: m.metode_bayar === "TUNAI" ? CHART_COLORS.sage : CHART_COLORS.mist,
  }));
  const qrisShare =
    data.by_metode_bayar.find((m) => m.metode_bayar === "QRIS_STATIS")?.share_persen ?? 0;

  const rankingRows = rankTab === "top" ? data.kopdes_ranking.top : data.kopdes_ranking.bottom;

  return (
    <div className="space-y-6">
      {/* KPI Utama + Delta % */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <AnalyticsKpiCard
          label="Omzet Neto POS"
          value={formatRupiah(data.kpi.omzet_neto)}
          delta={data.delta_persen.omzet_neto}
          currentValue={data.kpi.omzet_neto}
          prevValue={data.prev_kpi.omzet_neto}
          subtext={`Granularitas: ${data.granularity}`}
          icon={<TrendingUp className="h-4 w-4 text-[#5E7E57]" aria-hidden="true" />}
        />
        <AnalyticsKpiCard
          label="Transaksi Normal"
          value={data.kpi.jumlah_trx_normal.toLocaleString("id-ID")}
          delta={data.delta_persen.jumlah_trx_normal}
          currentValue={data.kpi.jumlah_trx_normal}
          prevValue={data.prev_kpi.jumlah_trx_normal}
          subtext={`Total: ${data.kpi.jumlah_trx_total.toLocaleString("id-ID")}`}
          icon={<Receipt className="h-4 w-4 text-[#284958]" aria-hidden="true" />}
        />
        <AnalyticsKpiCard
          label="Rata-rata Belanja"
          value={formatRupiah(data.kpi.avg_basket)}
          delta={data.delta_persen.avg_basket}
          currentValue={data.kpi.avg_basket}
          prevValue={data.prev_kpi.avg_basket}
          subtext={`QRIS: ${qrisShare.toFixed(1)}%`}
          icon={<ShoppingBag className="h-4 w-4 text-[#284958]" aria-hidden="true" />}
        />
        <AnalyticsKpiCard
          label="Pembelian Stok (PO)"
          value={formatRupiah(data.kpi.total_pembelian)}
          delta={data.delta_persen.total_pembelian}
          currentValue={data.kpi.total_pembelian}
          prevValue={data.prev_kpi.total_pembelian}
          subtext="Kulakan ke pemasok"
          icon={<Truck className="h-4 w-4 text-[#C1862A]" aria-hidden="true" />}
        />
        <AnalyticsKpiCard
          label="Total Diskon Promo"
          value={formatRupiah(data.kpi.total_diskon)}
          delta={data.delta_persen.total_diskon}
          currentValue={data.kpi.total_diskon}
          prevValue={data.prev_kpi.total_diskon}
          subtext={`PPN: ${formatRupiah(data.kpi.total_ppn)}`}
          icon={<Tag className="h-4 w-4 text-[#5E7E57]" aria-hidden="true" />}
        />
        <AnalyticsKpiCard
          label="Void / Override"
          value={`${data.kpi.jumlah_void} / ${data.kpi.jumlah_override}`}
          delta={data.delta_persen.jumlah_void}
          currentValue={data.kpi.jumlah_void}
          prevValue={data.prev_kpi.jumlah_void}
          invertDelta
          subtext={`Void ${data.kpi.void_rate_persen}% · Ovr ${data.kpi.override_rate_persen}%`}
          tone={data.kpi.void_rate_persen > 10 ? "alert" : "default"}
          icon={<AlertTriangle className="h-4 w-4 text-brand" aria-hidden="true" />}
        />
      </div>

      {/* Grafik Utama: Omzet Penjualan vs Pembelian Stok + Donut Metode Bayar */}
      <div className="grid gap-5 lg:grid-cols-3">
        <ChartCard
          title="Tren Penjualan POS vs Pembelian Stok"
          subtitle={`Periode ${data.from_date} s.d. ${data.to_date} (pembanding: ${data.prev_from_date} s.d. ${data.prev_to_date})`}
          className="lg:col-span-2"
        >
          {!hasAnySales ? (
            <EmptyChartState
              message="Belum ada transaksi penjualan atau pembelian pada rentang ini."
              hint={
                mode === "pemerintah"
                  ? "Minta Administrator menjalankan Simulasi Data Demo di menu OLAP & Simulasi, atau tunggu sinkronisasi POS."
                  : "Transaksi akan muncul otomatis setelah kasir melakukan penjualan / barang masuk di tablet POS."
              }
            />
          ) : (
            <div className="h-72 w-full" aria-label="Grafik tren penjualan dan pembelian stok">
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
                    tickFormatter={formatShortRp}
                    tick={{ fontSize: 11, fill: "#4C5A64", fontFamily: "var(--font-mono)" }}
                    axisLine={false}
                    tickLine={false}
                    width={58}
                  />
                  <Tooltip
                    formatter={(value: unknown, name: string) => [
                      formatRupiah(Number(value ?? 0)),
                      name,
                    ]}
                    contentStyle={CHART_TOOLTIP_STYLE}
                  />
                  <Legend wrapperStyle={{ fontSize: "12px", paddingTop: "8px" }} />
                  <Area
                    type="monotone"
                    dataKey="omzet_neto"
                    name="Omzet Penjualan POS"
                    fill="#E6EDE4"
                    stroke={CHART_COLORS.sage}
                    strokeWidth={2.2}
                  />
                  <Bar
                    dataKey="total_pembelian"
                    name="Pembelian Stok (PO)"
                    fill={CHART_COLORS.brand}
                    fillOpacity={0.78}
                    radius={[3, 3, 0, 0]}
                    maxBarSize={22}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>

        <ChartCard
          title="Komposisi Metode Bayar"
          subtitle="Porsi omzet Tunai dibanding QRIS Statis Koperasi."
          action={<CreditCard className="h-4 w-4 text-subtle" aria-hidden="true" />}
        >
          {data.kpi.omzet_neto <= 0 ? (
            <EmptyChartState message="Belum ada omzet tercatat." />
          ) : (
            <div className="flex flex-col items-center">
              <div className="h-48 w-full" aria-label="Diagram lingkaran metode pembayaran">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={metodePie}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={48}
                      outerRadius={76}
                      paddingAngle={3}
                    >
                      {metodePie.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(val: unknown) => [formatRupiah(Number(val ?? 0)), "Omzet"]}
                      contentStyle={CHART_TOOLTIP_STYLE}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-2 w-full space-y-2 border-t border-line-subtle pt-3 text-xs">
                {metodePie.map((m) => (
                  <div key={m.name} className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 font-medium text-ink">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: m.color }}
                        aria-hidden="true"
                      />
                      {m.name}
                    </span>
                    <span className="font-mono text-[11px] text-muted tabular-nums">
                      {formatRupiah(m.value)} · <strong className="text-ink">{m.share}%</strong> (
                      {m.trx.toLocaleString("id-ID")} trx)
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </ChartCard>
      </div>

      {/* Baris Kedua: Stacked Tunai vs QRIS & Tren Void / Override */}
      <div className="grid gap-5 lg:grid-cols-2">
        <ChartCard
          title="Rincian Omzet Tunai vs QRIS"
          subtitle="Perbandingan pergerakan pembayaran tunai dan non-tunai per periode."
        >
          {!hasAnySales ? (
            <EmptyChartState heightClass="h-52" />
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.series} margin={{ top: 8, right: 8, left: 4, bottom: 4 }}>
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
                  <Bar
                    dataKey="omzet_tunai"
                    name="Tunai"
                    stackId="a"
                    fill={CHART_COLORS.sage}
                    maxBarSize={28}
                  />
                  <Bar
                    dataKey="omzet_qris"
                    name="QRIS Statis"
                    stackId="a"
                    fill={CHART_COLORS.mist}
                    radius={[3, 3, 0, 0]}
                    maxBarSize={28}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>

        <ChartCard
          title="Tren Volume Transaksi, Void & Override"
          subtitle="Memantau pembatalan (void) dan penyesuaian harga manual non-HET oleh kasir."
        >
          {!hasAnySales ? (
            <EmptyChartState heightClass="h-52" />
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={data.series} margin={{ top: 8, right: 8, left: 0, bottom: 4 }}>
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
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: "#4C5A64", fontFamily: "var(--font-mono)" }}
                    axisLine={false}
                    tickLine={false}
                    width={42}
                  />
                  <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                  <Legend wrapperStyle={{ fontSize: "12px" }} />
                  <Bar
                    dataKey="jumlah_trx_normal"
                    name="Trx Normal"
                    fill="#C2D3BE"
                    radius={[3, 3, 0, 0]}
                    maxBarSize={24}
                  />
                  <Line
                    type="monotone"
                    dataKey="jumlah_void"
                    name="Void"
                    stroke={CHART_COLORS.brand}
                    strokeWidth={2}
                    dot={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="jumlah_override"
                    name="Override Harga"
                    stroke={CHART_COLORS.amber}
                    strokeWidth={2}
                    dot={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>
      </div>

      {/* Khusus PEMERINTAH: Perbandingan Wilayah & Peringkat Kopdes */}
      {mode === "pemerintah" ? (
        <div className="space-y-5">
          {data.by_wilayah.length > 0 ? (
            <ChartCard
              title={`Perbandingan Omzet & Pembelian per ${
                data.by_wilayah[0]?.level === "PROVINSI" ? "Provinsi" : "Kabupaten/Kota"
              }`}
              subtitle="Agregat omzet penjualan POS dan belanja stok kulakan sesuai cakupan wilayah Anda."
            >
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={data.by_wilayah}
                    margin={{ top: 8, right: 16, left: 4, bottom: 8 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="var(--border-default)"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="nama"
                      tick={{ fontSize: 11, fill: "#4C5A64" }}
                      axisLine={{ stroke: "var(--border-default)" }}
                      tickLine={false}
                    />
                    <YAxis
                      tickFormatter={formatShortRp}
                      tick={{ fontSize: 11, fill: "#4C5A64", fontFamily: "var(--font-mono)" }}
                      axisLine={false}
                      tickLine={false}
                      width={58}
                    />
                    <Tooltip
                      formatter={(v: unknown, name: string) => [formatRupiah(Number(v ?? 0)), name]}
                      contentStyle={CHART_TOOLTIP_STYLE}
                    />
                    <Legend wrapperStyle={{ fontSize: "12px" }} />
                    <Bar
                      dataKey="omzet_neto"
                      name="Omzet POS"
                      fill={CHART_COLORS.sage}
                      radius={[4, 4, 0, 0]}
                      maxBarSize={36}
                    />
                    <Bar
                      dataKey="total_pembelian"
                      name="Pembelian Stok"
                      fill={CHART_COLORS.brand}
                      radius={[4, 4, 0, 0]}
                      maxBarSize={36}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>
          ) : null}

          <ChartCard
            title="Peringkat Kinerja Kopdes"
            subtitle="Klik nama Kopdes untuk memfilter seluruh halaman Analitik ke unit tersebut."
            action={
              <div className="inline-flex rounded-full border border-line bg-canvas p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setRankTab("top")}
                  className={`cursor-pointer rounded-full px-3 py-1 font-semibold transition ${
                    rankTab === "top" ? "bg-brand text-[#FFFDF9]" : "text-muted hover:text-ink"
                  }`}
                >
                  Tertinggi
                </button>
                <button
                  type="button"
                  onClick={() => setRankTab("bottom")}
                  className={`cursor-pointer rounded-full px-3 py-1 font-semibold transition ${
                    rankTab === "bottom" ? "bg-brand text-[#FFFDF9]" : "text-muted hover:text-ink"
                  }`}
                >
                  Terendah
                </button>
              </div>
            }
          >
            <TableRegion labelledBy="kopdes-rank-caption">
              <table className="kopdes-table">
                <caption id="kopdes-rank-caption" className="visually-hidden">
                  Peringkat omzet dan transaksi Kopdes
                </caption>
                <thead>
                  <tr>
                    <th scope="col">#</th>
                    <th scope="col">Kopdes &amp; Wilayah</th>
                    <th scope="col">Omzet Neto</th>
                    <th scope="col">Pembelian Stok</th>
                    <th scope="col">Trx Normal</th>
                    <th scope="col">Avg. Belanja</th>
                    <th scope="col">Void / Ovr</th>
                    <th scope="col">Drilldown</th>
                  </tr>
                </thead>
                <tbody>
                  {rankingRows.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-xs text-muted">
                        Belum ada Kopdes dalam cakupan filter.
                      </td>
                    </tr>
                  ) : (
                    rankingRows.map((row, idx) => (
                      <tr key={row.kopdes_id}>
                        <td data-label="#" className="font-mono text-xs text-subtle">
                          {idx + 1}
                        </td>
                        <th scope="row">
                          {onSelectKopdes ? (
                            <button
                              type="button"
                              onClick={() => onSelectKopdes(row.kopdes_id)}
                              className="cursor-pointer text-left font-semibold text-ink hover:text-brand hover:underline"
                            >
                              {row.nama}
                            </button>
                          ) : (
                            <span className="font-semibold text-ink">{row.nama}</span>
                          )}
                          <div className="font-mono text-[11px] font-normal text-muted">
                            {row.kode} · {row.kab_kota_nama}, {row.provinsi_nama}
                          </div>
                        </th>
                        <td
                          data-label="Omzet Neto"
                          className="font-mono text-xs font-semibold text-[#2F4F2B]"
                        >
                          {formatRupiah(row.omzet_neto)}
                        </td>
                        <td data-label="Pembelian Stok" className="font-mono text-xs text-brand">
                          {formatRupiah(row.total_pembelian)}
                        </td>
                        <td data-label="Trx Normal" className="font-mono text-xs">
                          {row.jumlah_trx_normal.toLocaleString("id-ID")}
                        </td>
                        <td data-label="Avg. Belanja" className="font-mono text-xs">
                          {formatRupiah(row.avg_basket)}
                        </td>
                        <td data-label="Void / Ovr" className="font-mono text-xs text-muted">
                          {row.jumlah_void} / {row.jumlah_override}
                        </td>
                        <td data-label="Drilldown" className="text-xs">
                          <div className="flex flex-wrap gap-2">
                            <Link
                              href={`/pemerintah/transaksi?kopdes_id=${row.kopdes_id}`}
                              className="font-semibold text-[#284958] hover:underline"
                            >
                              Transaksi
                            </Link>
                            <Link
                              href={`/pemerintah/anggaran?kopdes_id=${row.kopdes_id}`}
                              className="font-semibold text-brand hover:underline"
                            >
                              RAB →
                            </Link>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </TableRegion>
          </ChartCard>
        </div>
      ) : null}
    </div>
  );
}

export function TimePatternPanel({ data }: { data: TimePatternAnalyticsDto }) {
  const maxCellTrx = data.heatmap.reduce((m, c) => Math.max(m, c.jumlah_trx), 0);
  const hasLateHours = data.heatmap.some(
    (c) => (c.jam_lokal < 6 || c.jam_lokal > 21) && c.jumlah_trx > 0,
  );
  const visibleHours = hasLateHours
    ? Array.from({ length: 24 }, (_, i) => i)
    : Array.from({ length: 16 }, (_, i) => i + 6); // 06:00 - 21:00 default agar ringkas

  const cellLookup = new Map(data.heatmap.map((c) => [`${c.hari_minggu}|${c.jam_lokal}`, c]));

  // Urutkan hari dari Senin (1..6) lalu Minggu (0) sesuai kebiasaan Indonesia
  const dayOrder = [1, 2, 3, 4, 5, 6, 0];

  const getCellBg = (trx: number): string => {
    if (trx <= 0 || maxCellTrx <= 0) return "#F2ECE0";
    const ratio = trx / maxCellTrx;
    if (ratio < 0.25) return "#F5DFD9";
    if (ratio < 0.5) return "#E6B2A6";
    if (ratio < 0.75) return "#D27966";
    return "#B8432E";
  };

  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-3">
        <AnalyticsKpiCard
          label="Jam Paling Ramai (Lokal)"
          value={data.peak_hour ? data.peak_hour.label : "—"}
          subtext={
            data.peak_hour
              ? `${data.peak_hour.jumlah_trx.toLocaleString("id-ID")} trx (${data.peak_hour.share_persen}%)`
              : "Belum ada transaksi"
          }
          tone="info"
          icon={<Clock className="h-4 w-4 text-[#284958]" aria-hidden="true" />}
        />
        <AnalyticsKpiCard
          label="Hari Paling Ramai"
          value={data.peak_day ? data.peak_day.label : "—"}
          subtext={
            data.peak_day
              ? `${data.peak_day.jumlah_trx.toLocaleString("id-ID")} trx · ${formatRupiah(data.peak_day.omzet_neto)}`
              : "Belum ada transaksi"
          }
          tone="positive"
        />
        <AnalyticsKpiCard
          label="Total Sampel Transaksi"
          value={data.total_trx.toLocaleString("id-ID")}
          subtext={`Omzet: ${formatRupiah(data.total_omzet)}`}
        />
      </div>

      {data.total_trx === 0 ? (
        <ChartCard
          title="Pola Jam & Hari Ramai Kasir"
          subtitle="Menggunakan zona waktu lokal Kopdes (WIB/WITA/WIT) untuk membantu penjadwalan kasir."
        >
          <EmptyChartState message="Belum ada transaksi penjualan normal untuk dihitung pola waktunya." />
        </ChartCard>
      ) : (
        <>
          <div className="grid gap-5 lg:grid-cols-3">
            <ChartCard
              title="Distribusi Transaksi per Jam Lokal"
              subtitle="Jumlah transaksi normal per jam (zona waktu Kopdes)."
              className="lg:col-span-2"
            >
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.by_hour} margin={{ top: 8, right: 8, left: 0, bottom: 4 }}>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="var(--border-default)"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="label"
                      interval={1}
                      tick={{ fontSize: 10, fill: "#4C5A64", fontFamily: "var(--font-mono)" }}
                      axisLine={{ stroke: "var(--border-default)" }}
                      tickLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fontSize: 11, fill: "#4C5A64", fontFamily: "var(--font-mono)" }}
                      axisLine={false}
                      tickLine={false}
                      width={38}
                    />
                    <Tooltip
                      formatter={(val: unknown, name: string) => [
                        name === "Omzet"
                          ? formatRupiah(Number(val ?? 0))
                          : `${Number(val ?? 0).toLocaleString("id-ID")} trx`,
                        name,
                      ]}
                      contentStyle={CHART_TOOLTIP_STYLE}
                    />
                    <Bar
                      dataKey="jumlah_trx"
                      name="Transaksi"
                      fill={CHART_COLORS.brand}
                      radius={[3, 3, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>

            <ChartCard title="Transaksi per Hari" subtitle="Akumulasi transaksi Senin – Minggu.">
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={dayOrder.map((d) => data.by_day[d]).filter(Boolean)}
                    margin={{ top: 8, right: 8, left: 0, bottom: 4 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="var(--border-default)"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="label"
                      tickFormatter={(v: string) => v.slice(0, 3)}
                      tick={{ fontSize: 11, fill: "#4C5A64" }}
                      axisLine={{ stroke: "var(--border-default)" }}
                      tickLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fontSize: 11, fill: "#4C5A64", fontFamily: "var(--font-mono)" }}
                      axisLine={false}
                      tickLine={false}
                      width={36}
                    />
                    <Tooltip
                      formatter={(val: unknown) => [
                        `${Number(val ?? 0).toLocaleString("id-ID")} trx`,
                        "Transaksi",
                      ]}
                      contentStyle={CHART_TOOLTIP_STYLE}
                    />
                    <Bar
                      dataKey="jumlah_trx"
                      name="Transaksi"
                      fill={CHART_COLORS.mist}
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>
          </div>

          {/* Heatmap Hari x Jam */}
          <ChartCard
            title="Heatmap Kepadatan Belanja (Hari × Jam)"
            subtitle="Warna makin gelap menandakan volume transaksi lebih tinggi. Arahkan kursor ke sel untuk detail."
            action={
              <div className="flex items-center gap-1.5 font-mono text-[10px] text-muted">
                <span>Sepi</span>
                {["#F2ECE0", "#F5DFD9", "#E6B2A6", "#D27966", "#B8432E"].map((bg) => (
                  <span
                    key={bg}
                    className="h-3 w-3 rounded-[3px] border border-line-subtle"
                    style={{ backgroundColor: bg }}
                    aria-hidden="true"
                  />
                ))}
                <span>Ramai</span>
              </div>
            }
          >
            <div className="overflow-x-auto pb-1">
              <table className="w-full min-w-[540px] border-separate border-spacing-1">
                <caption className="visually-hidden">
                  Heatmap jumlah transaksi normal per hari dan jam lokal
                </caption>
                <thead>
                  <tr>
                    <th scope="col" className="w-12 text-left font-mono text-[10px] text-subtle">
                      Hari
                    </th>
                    {visibleHours.map((h) => (
                      <th
                        key={`hdr-${h}`}
                        scope="col"
                        className="text-center font-mono text-[10px] font-normal text-subtle tabular-nums"
                      >
                        {String(h).padStart(2, "0")}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {dayOrder.map((d) => (
                    <tr key={`row-${d}`}>
                      <th
                        scope="row"
                        className="pr-1 text-left font-mono text-[11px] font-semibold text-muted"
                      >
                        {DAY_SHORT[d]}
                      </th>
                      {visibleHours.map((h) => {
                        const c = cellLookup.get(`${d}|${h}`);
                        const trx = c?.jumlah_trx ?? 0;
                        const omzet = c?.omzet_neto ?? 0;
                        const ratio = maxCellTrx > 0 ? trx / maxCellTrx : 0;
                        const label = `${data.by_day[d]?.label ?? ""} ${String(h).padStart(2, "0")}:00 — ${trx} trx (${formatRupiah(omzet)})`;
                        return (
                          <td
                            key={`cell-${d}-${h}`}
                            title={label}
                            aria-label={label}
                            className={`h-7 rounded-[4px] border border-line-subtle/60 text-center font-mono text-[10px] tabular-nums ${
                              ratio >= 0.65 ? "font-semibold text-[#FFFDF9]" : "text-ink/75"
                            }`}
                            style={{ backgroundColor: getCellBg(trx) }}
                          >
                            {trx > 0 ? trx : ""}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </ChartCard>
        </>
      )}
    </div>
  );
}
