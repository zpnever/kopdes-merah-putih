"use client";

import type { StatusKewajaran } from "@kopdes/shared/enums";
import { formatRupiah } from "@kopdes/shared/format";
import {
  AlertTriangle,
  FileCheck2,
  Scale,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  Wallet,
} from "lucide-react";
import Link from "next/link";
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
import type {
  AnomalyComplianceDto,
  FinanceRabAnalyticsDto,
  PriceComplianceDto,
} from "../../lib/analytics-types.ts";
import {
  DisclaimerBanner,
  HetBadge,
  JENIS_ANOMALI_LABELS,
  KATEGORI_PENGELUARAN_LABELS,
  STATUS_ANOMALI_LABELS,
} from "../Badges.tsx";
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

const KEWAJARAN_META: Record<StatusKewajaran, { label: string; color: string }> = {
  NORMAL: { label: "Normal", color: CHART_COLORS.sage },
  PERLU_PERHATIAN: { label: "Perlu Perhatian", color: CHART_COLORS.amber },
  ANOMALI: { label: "Anomali", color: CHART_COLORS.brand },
  BELUM_ADA_PEMBANDING: { label: "Belum Ada Pembanding", color: "#9AA5AE" },
};

const STATUS_ANOMALI_COLORS: Record<string, string> = {
  BARU: CHART_COLORS.brand,
  DITINJAU: CHART_COLORS.mistLight,
  DALAM_PEMERIKSAAN: CHART_COLORS.amber,
  SELESAI_DIBENARKAN: CHART_COLORS.sage,
  SELESAI_TERBUKTI: CHART_COLORS.ink,
};

export function FinanceRabPanel({
  data,
  mode,
}: {
  data: FinanceRabAnalyticsDto;
  mode: "pengurus" | "pemerintah";
}) {
  const catChartData = data.by_kategori.map((c) => ({
    ...c,
    label: KATEGORI_PENGELUARAN_LABELS[c.kategori] ?? c.kategori,
  }));

  const hasData =
    data.summary.total_pemasukan > 0 ||
    data.summary.total_pengeluaran > 0 ||
    data.summary.total_rab > 0;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <AnalyticsKpiCard
          label="Total Pemasukan"
          value={formatRupiah(data.summary.total_pemasukan)}
          delta={data.delta_persen.total_pemasukan}
          currentValue={data.summary.total_pemasukan}
          prevValue={data.prev_summary.total_pemasukan}
          subtext={`${data.periodes.length} bulan`}
          icon={<TrendingUp className="h-4 w-4 text-[#5E7E57]" aria-hidden="true" />}
        />
        <AnalyticsKpiCard
          label="Total Pengeluaran"
          value={formatRupiah(data.summary.total_pengeluaran)}
          delta={data.delta_persen.total_pengeluaran}
          currentValue={data.summary.total_pengeluaran}
          prevValue={data.prev_summary.total_pengeluaran}
          invertDelta
          subtext={`${data.summary.total_transaksi_pengeluaran.toLocaleString("id-ID")} entri`}
          icon={<TrendingDown className="h-4 w-4 text-brand" aria-hidden="true" />}
        />
        <AnalyticsKpiCard
          label="Saldo Neto Periode"
          value={formatRupiah(data.summary.saldo_neto)}
          delta={data.delta_persen.saldo_neto}
          currentValue={data.summary.saldo_neto}
          prevValue={data.prev_summary.saldo_neto}
          tone={data.summary.saldo_neto < 0 ? "alert" : "positive"}
          icon={<Wallet className="h-4 w-4 text-[#284958]" aria-hidden="true" />}
        />
        <AnalyticsKpiCard
          label="Realisasi RAB"
          value={
            data.summary.realisasi_persen !== null
              ? `${data.summary.realisasi_persen}%`
              : "Belum ada"
          }
          subtext={`Pagu: ${formatRupiah(data.summary.total_rab)}`}
          tone={
            data.summary.realisasi_persen !== null && data.summary.realisasi_persen > 100
              ? "alert"
              : "default"
          }
        />
        <AnalyticsKpiCard
          label="Kelengkapan Bukti Valid"
          value={`${data.summary.persen_bukti_valid.toFixed(1)}%`}
          subtext={`Valid ${data.summary.jumlah_bukti_valid} · Tanpa ${data.summary.jumlah_tanpa_bukti}`}
          tone={data.summary.jumlah_tanpa_bukti > 0 ? "alert" : "positive"}
          icon={<FileCheck2 className="h-4 w-4 text-[#5E7E57]" aria-hidden="true" />}
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <ChartCard
          title="Tren Arus Kas & Pagu RAB Bulanan"
          subtitle={`Periode ${data.periodes[0] ?? "—"} s.d. ${data.periodes[data.periodes.length - 1] ?? "—"}.`}
        >
          {!hasData ? (
            <EmptyChartState />
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={data.monthly_series}
                  margin={{ top: 8, right: 12, left: 4, bottom: 4 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="var(--border-default)"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="periode"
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
                    formatter={(v: unknown, name: string) => [formatRupiah(Number(v ?? 0)), name]}
                    contentStyle={CHART_TOOLTIP_STYLE}
                  />
                  <Legend wrapperStyle={{ fontSize: "12px" }} />
                  <Bar
                    dataKey="total_pemasukan"
                    name="Pemasukan"
                    fill={CHART_COLORS.sage}
                    radius={[3, 3, 0, 0]}
                    maxBarSize={24}
                  />
                  <Bar
                    dataKey="total_pengeluaran"
                    name="Pengeluaran"
                    fill={CHART_COLORS.brand}
                    radius={[3, 3, 0, 0]}
                    maxBarSize={24}
                  />
                  <Line
                    type="monotone"
                    dataKey="total_rab"
                    name="Pagu RAB"
                    stroke={CHART_COLORS.mist}
                    strokeWidth={2}
                    strokeDasharray="4 4"
                    dot={{ r: 3 }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>

        <ChartCard
          title="Pagu RAB vs Realisasi per Kategori"
          subtitle="Membandingkan total anggaran dan pengeluaran aktual tiap pos (BR-13)."
        >
          {!hasData ? (
            <EmptyChartState />
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={catChartData} margin={{ top: 8, right: 12, left: 4, bottom: 4 }}>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="var(--border-default)"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 10, fill: "#4C5A64" }}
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
                    dataKey="rab_nominal"
                    name="Pagu RAB"
                    fill="#BDD0D9"
                    radius={[3, 3, 0, 0]}
                    maxBarSize={26}
                  />
                  <Bar
                    dataKey="pengeluaran_nominal"
                    name="Pengeluaran"
                    fill={CHART_COLORS.brand}
                    radius={[3, 3, 0, 0]}
                    maxBarSize={26}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>
      </div>

      <ChartCard
        title="Rincian Realisasi RAB & Kelengkapan Bukti per Kategori"
        subtitle="Kategori dengan realisasi >100% ditandai Over-Budget sesuai BR-13."
        action={
          <Link
            href={mode === "pengurus" ? "/pengurus/rab" : "/pemerintah/anggaran"}
            className="kopdes-btn-secondary text-xs"
          >
            {mode === "pengurus" ? "Kelola Draf RAB →" : "Detail & Kunci RAB →"}
          </Link>
        }
      >
        <TableRegion labelledBy="rab-cat-caption">
          <table className="kopdes-table">
            <caption id="rab-cat-caption" className="visually-hidden">
              Rincian realisasi RAB dan kelengkapan bukti per kategori
            </caption>
            <thead>
              <tr>
                <th scope="col">Kategori Pengeluaran</th>
                <th scope="col">Pagu RAB</th>
                <th scope="col">Pengeluaran Neto</th>
                <th scope="col">Sisa / Selisih</th>
                <th scope="col">Realisasi</th>
                <th scope="col">Bukti Valid / Total</th>
                <th scope="col">Tanpa Bukti</th>
              </tr>
            </thead>
            <tbody>
              {data.by_kategori.map((c) => {
                const over = c.realisasi_persen !== null && c.realisasi_persen > 100;
                const barWidth =
                  c.realisasi_persen !== null ? Math.min(100, Math.max(0, c.realisasi_persen)) : 0;
                return (
                  <tr key={c.kategori}>
                    <th scope="row" className="font-semibold text-ink">
                      {KATEGORI_PENGELUARAN_LABELS[c.kategori] ?? c.kategori}
                    </th>
                    <td data-label="Pagu RAB" className="font-mono text-xs">
                      {c.rab_nominal > 0 ? formatRupiah(c.rab_nominal) : "Belum ditetapkan"}
                    </td>
                    <td data-label="Pengeluaran" className="font-mono text-xs font-semibold">
                      {formatRupiah(c.pengeluaran_nominal)}
                    </td>
                    <td
                      data-label="Selisih"
                      className={`font-mono text-xs ${c.selisih_nominal < 0 ? "font-semibold text-brand" : "text-[#2F4F2B]"}`}
                    >
                      {c.rab_nominal > 0 ? formatRupiah(c.selisih_nominal) : "—"}
                    </td>
                    <td data-label="Realisasi" className="min-w-[130px]">
                      {c.realisasi_persen !== null ? (
                        <div>
                          <div className="flex items-center justify-between font-mono text-[11px]">
                            <span className={over ? "font-bold text-brand" : "text-ink"}>
                              {c.realisasi_persen}%
                            </span>
                            {over ? (
                              <span className="text-[10px] font-semibold text-brand">Over</span>
                            ) : null}
                          </div>
                          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-elevated">
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${barWidth}%`,
                                backgroundColor: over ? CHART_COLORS.brand : CHART_COLORS.sage,
                              }}
                            />
                          </div>
                        </div>
                      ) : (
                        <span className="font-mono text-[11px] text-subtle">—</span>
                      )}
                    </td>
                    <td data-label="Bukti Valid" className="font-mono text-xs">
                      {c.jumlah_bukti_valid} / {c.jumlah_transaksi}{" "}
                      <span className="text-muted">({c.persen_bukti_valid.toFixed(0)}%)</span>
                    </td>
                    <td data-label="Tanpa Bukti" className="font-mono text-xs">
                      {c.jumlah_tanpa_bukti > 0 ? (
                        <span className="inline-flex rounded-full border border-[#E3BFB6] bg-[#F5E2DD] px-2 py-0.5 text-[10px] font-semibold text-[#8A2C1C]">
                          {c.jumlah_tanpa_bukti}
                        </span>
                      ) : (
                        <span className="text-subtle">0</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableRegion>
      </ChartCard>
    </div>
  );
}

export function PriceCompliancePanel({
  data,
  selectedKomoditasId,
  onSelectKomoditas,
}: {
  data: PriceComplianceDto;
  selectedKomoditasId: string;
  onSelectKomoditas: (komoditasId: string) => void;
}) {
  const pieData = data.by_status
    .filter((s) => s.jumlah > 0)
    .map((s) => ({
      name: KEWAJARAN_META[s.status]?.label ?? s.status,
      value: s.jumlah,
      share: s.share_persen,
      color: KEWAJARAN_META[s.status]?.color ?? "#9AA5AE",
    }));

  const selectedMeta = data.by_komoditas.find((k) => k.komoditas_id === selectedKomoditasId);

  return (
    <div className="space-y-6">
      <DisclaimerBanner />

      <div className="flex flex-wrap items-end justify-between gap-3 rounded-[10px] border border-line bg-elevated/45 p-3.5">
        <div>
          <label htmlFor="prc-kom" className="mb-1 block text-[11px] font-semibold text-muted">
            Filter Komoditas Referensi
          </label>
          <select
            id="prc-kom"
            value={selectedKomoditasId}
            onChange={(e) => onSelectKomoditas(e.target.value)}
            className="kopdes-input bg-card text-xs"
          >
            <option value="">Semua Komoditas ({data.by_komoditas.length})</option>
            {data.by_komoditas.map((k) => (
              <option key={k.komoditas_id} value={k.komoditas_id}>
                {k.nama_baku} ({k.satuan_baku}){k.is_teregulasi ? " · HET" : ""}
              </option>
            ))}
          </select>
        </div>
        <Link href="/pemerintah/het" className="kopdes-btn-secondary text-xs">
          Kelola Harga Acuan HET →
        </Link>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <AnalyticsKpiCard
          label="Total Observasi Harga"
          value={data.summary.total_observasi.toLocaleString("id-ID")}
          subtext={`Data usang (>3H): ${data.summary.stale_count}`}
          icon={<Scale className="h-4 w-4 text-[#284958]" aria-hidden="true" />}
        />
        <AnalyticsKpiCard
          label="Tingkat Kewajaran"
          value={`${data.summary.persen_wajar.toFixed(1)}%`}
          subtext={`${data.summary.normal} observasi normal`}
          tone={data.summary.persen_wajar >= 85 ? "positive" : "default"}
        />
        <AnalyticsKpiCard
          label="Anomali Harga"
          value={data.summary.anomali.toLocaleString("id-ID")}
          subtext={`Perlu perhatian: ${data.summary.perlu_perhatian}`}
          tone={data.summary.anomali > 0 ? "alert" : "positive"}
        />
        <AnalyticsKpiCard
          label="Avg. Selisih vs PIHPS"
          value={
            data.summary.avg_selisih_pasar_persen !== null
              ? `${data.summary.avg_selisih_pasar_persen > 0 ? "+" : ""}${data.summary.avg_selisih_pasar_persen.toFixed(2)}%`
              : "—"
          }
          subtext="BR-04: normal ≤ +10%"
          tone={
            data.summary.avg_selisih_pasar_persen !== null &&
            data.summary.avg_selisih_pasar_persen > 10
              ? "alert"
              : "default"
          }
        />
        <AnalyticsKpiCard
          label="Avg. Selisih vs HET"
          value={
            data.summary.avg_selisih_acuan_persen !== null
              ? `${data.summary.avg_selisih_acuan_persen > 0 ? "+" : ""}${data.summary.avg_selisih_acuan_persen.toFixed(2)}%`
              : "—"
          }
          subtext="BR-05: toleransi HET 0%"
          tone={
            data.summary.avg_selisih_acuan_persen !== null &&
            data.summary.avg_selisih_acuan_persen > 0
              ? "alert"
              : "positive"
          }
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <ChartCard
          title="Tren Rata-rata Harga Kopdes vs PIHPS vs HET"
          subtitle={
            selectedMeta
              ? `Komoditas: ${selectedMeta.nama_baku} (Rp/${selectedMeta.satuan_baku})`
              : "Rata-rata gabungan seluruh komoditas (pilih 1 komoditas untuk angka satuan eksak)."
          }
          className="lg:col-span-2"
        >
          {data.trend.length === 0 ? (
            <EmptyChartState message="Belum ada observasi perbandingan harga pada rentang ini." />
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data.trend} margin={{ top: 8, right: 12, left: 4, bottom: 4 }}>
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
                    dataKey="avg_harga_kopdes"
                    name="Rata-rata Kopdes"
                    stroke={CHART_COLORS.brand}
                    strokeWidth={2.2}
                    dot={{ r: 2.5 }}
                    connectNulls
                  />
                  <Line
                    type="monotone"
                    dataKey="avg_harga_pasar"
                    name="Pasar PIHPS"
                    stroke={CHART_COLORS.mist}
                    strokeWidth={2}
                    dot={false}
                    connectNulls
                  />
                  <Line
                    type="monotone"
                    dataKey="avg_harga_acuan"
                    name="Acuan HET"
                    stroke={CHART_COLORS.sage}
                    strokeWidth={2}
                    strokeDasharray="5 5"
                    dot={false}
                    connectNulls
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>

        <ChartCard title="Sebaran Status Kewajaran" subtitle="Berdasarkan aturan BR-04 & BR-05.">
          {pieData.length === 0 ? (
            <EmptyChartState message="Belum ada observasi harga." />
          ) : (
            <div className="flex flex-col items-center">
              <div className="h-44 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={pieData}
                      dataKey="value"
                      innerRadius={42}
                      outerRadius={68}
                      paddingAngle={2}
                    >
                      {pieData.map((e) => (
                        <Cell key={e.name} fill={e.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(v: unknown) => [`${v} observasi`, "Jumlah"]}
                      contentStyle={CHART_TOOLTIP_STYLE}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-2 w-full space-y-1.5 border-t border-line-subtle pt-3 text-xs">
                {data.by_status.map((s) => (
                  <div key={s.status} className="flex items-center justify-between">
                    <span className="flex items-center gap-2 text-ink">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: KEWAJARAN_META[s.status]?.color }}
                      />
                      {KEWAJARAN_META[s.status]?.label}
                    </span>
                    <span className="font-mono text-[11px] text-muted">
                      {s.jumlah} ({s.share_persen}%)
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </ChartCard>
      </div>

      {/* Tabel per Komoditas */}
      <ChartCard
        title="Deviasi Harga per Komoditas"
        subtitle="Klik nama komoditas untuk memfokuskan grafik tren di atas."
      >
        <TableRegion labelledBy="price-kom-caption">
          <table className="kopdes-table">
            <caption id="price-kom-caption" className="visually-hidden">
              Deviasi harga Kopdes terhadap pasar PIHPS dan HET per komoditas
            </caption>
            <thead>
              <tr>
                <th scope="col">Komoditas</th>
                <th scope="col">Regulasi</th>
                <th scope="col">Avg. Kopdes</th>
                <th scope="col">Avg. PIHPS</th>
                <th scope="col">Avg. HET</th>
                <th scope="col">Selisih PIHPS</th>
                <th scope="col">Selisih HET</th>
                <th scope="col">Anomali / Perhatian</th>
              </tr>
            </thead>
            <tbody>
              {data.by_komoditas.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-xs text-muted">
                    Belum ada data perbandingan komoditas.
                  </td>
                </tr>
              ) : (
                data.by_komoditas.map((k) => (
                  <tr
                    key={k.komoditas_id}
                    className={
                      selectedKomoditasId === k.komoditas_id ? "bg-brand-soft/35" : undefined
                    }
                  >
                    <th scope="row">
                      <button
                        type="button"
                        onClick={() =>
                          onSelectKomoditas(
                            selectedKomoditasId === k.komoditas_id ? "" : k.komoditas_id,
                          )
                        }
                        className="cursor-pointer text-left font-semibold text-ink hover:text-brand hover:underline"
                      >
                        {k.nama_baku}
                      </button>
                      <div className="font-mono text-[11px] font-normal text-muted">
                        {k.kode} · /{k.satuan_baku} · {k.jumlah_observasi} obs
                      </div>
                    </th>
                    <td data-label="Regulasi">
                      <HetBadge teregulasi={k.is_teregulasi} />
                    </td>
                    <td data-label="Kopdes" className="font-mono text-xs font-semibold">
                      {k.avg_harga_kopdes !== null ? formatRupiah(k.avg_harga_kopdes) : "—"}
                    </td>
                    <td data-label="PIHPS" className="font-mono text-xs text-muted">
                      {k.avg_harga_pasar !== null ? formatRupiah(k.avg_harga_pasar) : "—"}
                    </td>
                    <td data-label="HET" className="font-mono text-xs text-muted">
                      {k.avg_harga_acuan !== null ? formatRupiah(k.avg_harga_acuan) : "—"}
                    </td>
                    <td data-label="Selisih PIHPS" className="font-mono text-xs">
                      {k.avg_selisih_pasar_persen !== null ? (
                        <span
                          className={
                            k.avg_selisih_pasar_persen > 20
                              ? "font-bold text-brand"
                              : k.avg_selisih_pasar_persen > 10
                                ? "font-semibold text-[#714A10]"
                                : "text-[#2F4F2B]"
                          }
                        >
                          {k.avg_selisih_pasar_persen > 0 ? "+" : ""}
                          {k.avg_selisih_pasar_persen.toFixed(1)}%
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td data-label="Selisih HET" className="font-mono text-xs">
                      {k.avg_selisih_acuan_persen !== null ? (
                        <span
                          className={
                            k.avg_selisih_acuan_persen > 0
                              ? "font-bold text-brand"
                              : "text-[#2F4F2B]"
                          }
                        >
                          {k.avg_selisih_acuan_persen > 0 ? "+" : ""}
                          {k.avg_selisih_acuan_persen.toFixed(1)}%
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td data-label="Anomali" className="font-mono text-xs">
                      <span
                        className={k.jumlah_anomali > 0 ? "font-bold text-brand" : "text-subtle"}
                      >
                        {k.jumlah_anomali}
                      </span>{" "}
                      / <span className="text-[#714A10]">{k.jumlah_perhatian}</span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </TableRegion>
      </ChartCard>

      {/* Tabel per Wilayah */}
      {data.by_wilayah.length > 0 ? (
        <ChartCard
          title={`Kewajaran Harga per ${
            data.by_wilayah[0]?.level === "PROVINSI" ? "Provinsi" : "Kabupaten/Kota"
          }`}
        >
          <TableRegion labelledBy="price-reg-caption">
            <table className="kopdes-table">
              <caption id="price-reg-caption" className="visually-hidden">
                Kewajaran harga per wilayah
              </caption>
              <thead>
                <tr>
                  <th scope="col">Wilayah</th>
                  <th scope="col">Observasi</th>
                  <th scope="col">Normal</th>
                  <th scope="col">Perlu Perhatian</th>
                  <th scope="col">Anomali</th>
                  <th scope="col">Avg. Selisih PIHPS</th>
                  <th scope="col">% Wajar</th>
                </tr>
              </thead>
              <tbody>
                {data.by_wilayah.map((w) => (
                  <tr key={w.kode}>
                    <th scope="row" className="font-semibold text-ink">
                      {w.nama}{" "}
                      <span className="font-mono text-[11px] font-normal text-subtle">
                        ({w.kode})
                      </span>
                    </th>
                    <td data-label="Observasi" className="font-mono text-xs">
                      {w.jumlah_observasi}
                    </td>
                    <td data-label="Normal" className="font-mono text-xs text-[#2F4F2B]">
                      {w.normal}
                    </td>
                    <td data-label="Perhatian" className="font-mono text-xs text-[#714A10]">
                      {w.perlu_perhatian}
                    </td>
                    <td
                      data-label="Anomali"
                      className={`font-mono text-xs ${w.anomali > 0 ? "font-bold text-brand" : "text-subtle"}`}
                    >
                      {w.anomali}
                    </td>
                    <td data-label="Selisih" className="font-mono text-xs">
                      {w.avg_selisih_pasar_persen !== null
                        ? `${w.avg_selisih_pasar_persen > 0 ? "+" : ""}${w.avg_selisih_pasar_persen.toFixed(1)}%`
                        : "—"}
                    </td>
                    <td data-label="% Wajar" className="font-mono text-xs font-semibold">
                      {w.persen_wajar.toFixed(1)}%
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

export function AnomalyCompliancePanel({ data }: { data: AnomalyComplianceDto }) {
  const jenisChart = data.anomaly_by_jenis.map((a) => ({
    ...a,
    label: JENIS_ANOMALI_LABELS[a.jenis] ?? a.jenis,
  }));

  const statusPie = data.anomaly_by_status
    .filter((s) => s.total > 0)
    .map((s) => ({
      name: STATUS_ANOMALI_LABELS[s.status] ?? s.status,
      value: s.total,
      share: s.share_persen,
      color: STATUS_ANOMALI_COLORS[s.status] ?? "#9AA5AE",
    }));

  const compComponents = [
    {
      name: "Bukti Valid (35%)",
      skor: data.compliance_summary.avg_skor_bukti,
      color: CHART_COLORS.sage,
    },
    {
      name: "Sinkron POS (20%)",
      skor: data.compliance_summary.avg_skor_sinkron,
      color: CHART_COLORS.mist,
    },
    {
      name: "Bebas Anomali (25%)",
      skor: data.compliance_summary.avg_skor_anomali,
      color: CHART_COLORS.brand,
    },
    {
      name: "Disiplin RAB (20%)",
      skor: data.compliance_summary.avg_skor_rab,
      color: CHART_COLORS.amber,
    },
  ];

  return (
    <div className="space-y-8">
      {/* Bagian A: Anomali Terpadu */}
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-2xl font-medium text-ink">
              Tren &amp; Sebaran Anomali Terpadu
            </h2>
            <p className="text-xs text-muted">
              Periode {data.periodes[0] ?? "—"} s.d.{" "}
              {data.periodes[data.periodes.length - 1] ?? "—"}.
            </p>
          </div>
          <Link href="/pemerintah/anomali" className="kopdes-btn-secondary text-xs">
            Buka Investigasi Anomali →
          </Link>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <AnalyticsKpiCard
            label="Total Anomali Periode"
            value={data.anomaly_summary.total.toLocaleString("id-ID")}
            delta={data.anomaly_summary.delta_total_persen}
            currentValue={data.anomaly_summary.total}
            prevValue={data.anomaly_summary.prev_total}
            invertDelta
            icon={<AlertTriangle className="h-4 w-4 text-brand" aria-hidden="true" />}
          />
          <AnalyticsKpiCard
            label="Masih Terbuka (Tinggi)"
            value={`${data.anomaly_summary.terbuka} (${data.anomaly_summary.terbuka_tinggi})`}
            subtext="BARU / DITINJAU / DIPERIKSA"
            tone={data.anomaly_summary.terbuka_tinggi > 0 ? "alert" : "default"}
          />
          <AnalyticsKpiCard
            label="Rasio Penyelesaian"
            value={`${data.anomaly_summary.rasio_selesai_persen.toFixed(1)}%`}
            subtext={`Dibenarkan: ${data.anomaly_summary.selesai_dibenarkan}`}
            tone={data.anomaly_summary.rasio_selesai_persen >= 70 ? "positive" : "default"}
          />
          <AnalyticsKpiCard
            label="Selesai Terbukti"
            value={data.anomaly_summary.selesai_terbukti.toLocaleString("id-ID")}
            subtext="Temuan audit terkonfirmasi"
          />
        </div>

        <div className="grid gap-5 lg:grid-cols-3">
          <ChartCard
            title="Tren Bulanan Anomali per Keparahan"
            subtitle="Akumulasi temuan TINGGI, SEDANG, dan RENDAH."
            className="lg:col-span-2"
          >
            {data.anomaly_summary.total === 0 ? (
              <EmptyChartState message="Tidak ada anomali terdeteksi pada rentang bulan ini." />
            ) : (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={data.anomaly_trend}
                    margin={{ top: 8, right: 12, left: 0, bottom: 4 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="var(--border-default)"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="periode"
                      tick={{ fontSize: 11, fill: "#4C5A64", fontFamily: "var(--font-mono)" }}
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
                    <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                    <Legend wrapperStyle={{ fontSize: "12px" }} />
                    <Bar
                      dataKey="tinggi"
                      name="Tinggi"
                      stackId="a"
                      fill={CHART_COLORS.brand}
                      maxBarSize={32}
                    />
                    <Bar
                      dataKey="sedang"
                      name="Sedang"
                      stackId="a"
                      fill={CHART_COLORS.amber}
                      maxBarSize={32}
                    />
                    <Bar
                      dataKey="rendah"
                      name="Rendah"
                      stackId="a"
                      fill={CHART_COLORS.mistLight}
                      radius={[3, 3, 0, 0]}
                      maxBarSize={32}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </ChartCard>

          <ChartCard title="Status Penyelesaian" subtitle="Proporsi siklus hidup BR-09.">
            {statusPie.length === 0 ? (
              <EmptyChartState message="Belum ada anomali." />
            ) : (
              <div className="flex flex-col items-center">
                <div className="h-44 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={statusPie}
                        dataKey="value"
                        innerRadius={42}
                        outerRadius={68}
                        paddingAngle={2}
                      >
                        {statusPie.map((e) => (
                          <Cell key={e.name} fill={e.color} />
                        ))}
                      </Pie>
                      <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="mt-2 w-full space-y-1.5 border-t border-line-subtle pt-3 text-[11px]">
                  {data.anomaly_by_status.map((s) => (
                    <div key={s.status} className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-ink">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: STATUS_ANOMALI_COLORS[s.status] }}
                        />
                        {STATUS_ANOMALI_LABELS[s.status]}
                      </span>
                      <span className="font-mono text-muted">
                        {s.total} ({s.share_persen}%)
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </ChartCard>
        </div>

        {jenisChart.length > 0 ? (
          <ChartCard
            title="Sebaran Anomali per Jenis"
            subtitle="Jenis temuan paling sering muncul — klik tautan untuk investigasi detail."
          >
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={jenisChart}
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
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: "#4C5A64", fontFamily: "var(--font-mono)" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    type="category"
                    dataKey="label"
                    width={165}
                    tick={{ fontSize: 11, fill: "#1A2935" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                  <Legend wrapperStyle={{ fontSize: "12px" }} />
                  <Bar
                    dataKey="tinggi"
                    name="Tinggi"
                    stackId="j"
                    fill={CHART_COLORS.brand}
                    maxBarSize={20}
                  />
                  <Bar
                    dataKey="sedang"
                    name="Sedang"
                    stackId="j"
                    fill={CHART_COLORS.amber}
                    maxBarSize={20}
                  />
                  <Bar
                    dataKey="rendah"
                    name="Rendah"
                    stackId="j"
                    fill={CHART_COLORS.mistLight}
                    radius={[0, 4, 4, 0]}
                    maxBarSize={20}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="mt-3 flex flex-wrap gap-2 border-t border-line-subtle pt-3">
              {data.anomaly_by_jenis.map((a) => (
                <Link
                  key={a.jenis}
                  href={`/pemerintah/anomali?jenis=${a.jenis}`}
                  className="rounded-full border border-line bg-canvas px-2.5 py-1 text-[11px] font-medium text-ink transition hover:border-brand hover:text-brand"
                >
                  {JENIS_ANOMALI_LABELS[a.jenis] ?? a.jenis}{" "}
                  <span className="font-mono text-muted">({a.terbuka} terbuka)</span>
                </Link>
              ))}
            </div>
          </ChartCard>
        ) : null}
      </div>

      {/* Bagian B: Kepatuhan Koperasi BR-19 */}
      <div className="space-y-5 border-t border-line pt-7">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-2xl font-medium text-ink">
              Tren &amp; Komponen Kepatuhan (BR-19)
            </h2>
            <p className="text-xs text-muted">
              Ringkasan snapshot periode akhir{" "}
              <strong className="font-mono text-ink">
                {data.compliance_summary.periode_akhir || "—"}
              </strong>{" "}
              ({data.compliance_summary.jumlah_kopdes} Kopdes terhitung).
            </p>
          </div>
          <Link href="/pemerintah/kepatuhan" className="kopdes-btn-secondary text-xs">
            Detail Kepatuhan Koperasi →
          </Link>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <AnalyticsKpiCard
            label="Rata-rata Skor Kepatuhan"
            value={`${data.compliance_summary.avg_skor_total.toFixed(1)} / 100`}
            delta={data.compliance_summary.delta_skor}
            deltaSuffix=" poin"
            icon={<ShieldCheck className="h-4 w-4 text-[#5E7E57]" aria-hidden="true" />}
          />
          <AnalyticsKpiCard
            label="Kategori PATUH (≥80)"
            value={String(data.compliance_summary.patuh)}
            subtext="Kopdes"
            tone="positive"
          />
          <AnalyticsKpiCard
            label="Kategori CUKUP (60–79,9)"
            value={String(data.compliance_summary.cukup)}
            subtext="Kopdes"
          />
          <AnalyticsKpiCard
            label="Perlu Pembinaan (<60)"
            value={String(data.compliance_summary.perlu_pembinaan)}
            subtext="Kopdes prioritas pembinaan"
            tone={data.compliance_summary.perlu_pembinaan > 0 ? "alert" : "default"}
          />
        </div>

        <div className="grid gap-5 lg:grid-cols-3">
          <ChartCard
            title="Tren Skor Kepatuhan Bulanan"
            subtitle="Pergerakan skor total & 4 sub-indikator BR-19."
            className="lg:col-span-2"
          >
            {data.compliance_trend.every((c) => c.jumlah_kopdes === 0) ? (
              <EmptyChartState message="Belum ada riwayat skor kepatuhan pada rentang bulan ini." />
            ) : (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={data.compliance_trend}
                    margin={{ top: 8, right: 12, left: 0, bottom: 4 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="var(--border-default)"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="periode"
                      tick={{ fontSize: 11, fill: "#4C5A64", fontFamily: "var(--font-mono)" }}
                      axisLine={{ stroke: "var(--border-default)" }}
                      tickLine={false}
                    />
                    <YAxis
                      domain={[0, 100]}
                      tick={{ fontSize: 11, fill: "#4C5A64", fontFamily: "var(--font-mono)" }}
                      axisLine={false}
                      tickLine={false}
                      width={38}
                    />
                    <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                    <Legend wrapperStyle={{ fontSize: "11px" }} />
                    <Line
                      type="monotone"
                      dataKey="avg_skor_total"
                      name="Skor Total"
                      stroke={CHART_COLORS.ink}
                      strokeWidth={2.6}
                      dot={{ r: 3 }}
                    />
                    <Line
                      type="monotone"
                      dataKey="avg_skor_bukti"
                      name="Bukti (35%)"
                      stroke={CHART_COLORS.sage}
                      strokeWidth={1.6}
                      dot={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="avg_skor_sinkron"
                      name="Sinkron (20%)"
                      stroke={CHART_COLORS.mist}
                      strokeWidth={1.6}
                      dot={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="avg_skor_anomali"
                      name="Anomali (25%)"
                      stroke={CHART_COLORS.brand}
                      strokeWidth={1.6}
                      dot={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="avg_skor_rab"
                      name="RAB (20%)"
                      stroke={CHART_COLORS.amber}
                      strokeWidth={1.6}
                      dot={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </ChartCard>

          <ChartCard
            title="Rata-rata 4 Komponen"
            subtitle={`Periode ${data.compliance_summary.periode_akhir || "—"}.`}
          >
            <div className="space-y-4 pt-2">
              {compComponents.map((comp) => (
                <div key={comp.name}>
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <span className="font-medium text-ink">{comp.name}</span>
                    <span className="font-mono font-semibold tabular-nums text-ink">
                      {comp.skor.toFixed(1)}
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-elevated">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${Math.min(100, Math.max(0, comp.skor))}%`,
                        backgroundColor: comp.color,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </ChartCard>
        </div>

        {data.compliance_by_wilayah.length > 0 ? (
          <ChartCard
            title={`Skor Kepatuhan per ${
              data.compliance_by_wilayah[0]?.level === "PROVINSI" ? "Provinsi" : "Kabupaten/Kota"
            } (${data.compliance_summary.periode_akhir})`}
          >
            <TableRegion labelledBy="comp-reg-caption">
              <table className="kopdes-table">
                <caption id="comp-reg-caption" className="visually-hidden">
                  Rata-rata skor kepatuhan BR-19 per wilayah
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Wilayah</th>
                    <th scope="col">Kopdes</th>
                    <th scope="col">Skor Total</th>
                    <th scope="col">Bukti</th>
                    <th scope="col">Sinkron</th>
                    <th scope="col">Anomali</th>
                    <th scope="col">RAB</th>
                    <th scope="col">Patuh / Cukup / Bina</th>
                  </tr>
                </thead>
                <tbody>
                  {data.compliance_by_wilayah.map((w) => (
                    <tr key={w.kode}>
                      <th scope="row" className="font-semibold text-ink">
                        {w.nama}
                      </th>
                      <td data-label="Kopdes" className="font-mono text-xs">
                        {w.jumlah_kopdes}
                      </td>
                      <td data-label="Total" className="font-mono text-xs font-bold text-ink">
                        {w.avg_skor_total.toFixed(1)}
                      </td>
                      <td data-label="Bukti" className="font-mono text-xs text-muted">
                        {w.avg_skor_bukti.toFixed(1)}
                      </td>
                      <td data-label="Sinkron" className="font-mono text-xs text-muted">
                        {w.avg_skor_sinkron.toFixed(1)}
                      </td>
                      <td data-label="Anomali" className="font-mono text-xs text-muted">
                        {w.avg_skor_anomali.toFixed(1)}
                      </td>
                      <td data-label="RAB" className="font-mono text-xs text-muted">
                        {w.avg_skor_rab.toFixed(1)}
                      </td>
                      <td data-label="Distribusi" className="font-mono text-xs">
                        <span className="font-semibold text-[#2F4F2B]">{w.patuh}</span> /{" "}
                        <span className="text-[#714A10]">{w.cukup}</span> /{" "}
                        <span
                          className={w.perlu_pembinaan > 0 ? "font-bold text-brand" : "text-subtle"}
                        >
                          {w.perlu_pembinaan}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableRegion>
          </ChartCard>
        ) : null}
      </div>
    </div>
  );
}
