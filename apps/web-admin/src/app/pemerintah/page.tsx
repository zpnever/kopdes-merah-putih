"use client";

import { KATEGORI_KEPATUHAN_VALUES, type KategoriKepatuhan } from "@kopdes/shared/enums";
import { formatRupiah } from "@kopdes/shared/format";
import { SCOPE_LEVEL_LABELS } from "@kopdes/ui/tokens";
import {
  AlertTriangle,
  ArrowUpDown,
  BarChart3,
  Building2,
  FileCheck2,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { AppShell } from "../../components/AppShell.tsx";
import { KepatuhanBadge, getCurrentPeriodeClient } from "../../components/Badges.tsx";
import { TableRegion } from "../../components/TableRegion.tsx";
import { AnalyticsSourceBadge, DeltaPill } from "../../components/analytics/AnalyticsShared.tsx";
import type { SalesAnalyticsDto } from "../../lib/analytics-types.ts";
import { apiRequest } from "../../lib/api.ts";
import { useAuth } from "../../lib/auth-context.tsx";
import type { KopdesComparisonRowDto } from "../../lib/types.ts";

interface GovSummaryDto {
  periode: string;
  total_kopdes: number;
  total_pemasukan: number;
  total_pengeluaran: number;
  saldo_periode: number;
  rata_rata_realisasi_rab: number | null;
  rata_rata_skor_kepatuhan: number;
  anomali_terbuka: number;
  anomali_terbuka_tinggi: number;
  bukti_menunggu_verifikasi: number;
}

type SortKey =
  | "skor_desc"
  | "skor_asc"
  | "realisasi_desc"
  | "realisasi_asc"
  | "anomali_desc"
  | "pemasukan_desc"
  | "pengeluaran_desc"
  | "nama_asc";

export default function PemerintahHomePage() {
  const { user } = useAuth();
  const [periode, setPeriode] = useState(getCurrentPeriodeClient);
  const [kategoriFilter, setKategoriFilter] = useState<"" | KategoriKepatuhan>("");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<SortKey>("skor_desc");
  const [summary, setSummary] = useState<GovSummaryDto | null>(null);
  const [sales30, setSales30] = useState<SalesAnalyticsDto | null>(null);
  const [rows, setRows] = useState<KopdesComparisonRowDto[]>([]);
  const [loading, setLoading] = useState(true);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const sp = new URLSearchParams({ periode, sort, limit: "50" });
      if (kategoriFilter) sp.set("kategori_kepatuhan", kategoriFilter);
      if (q.trim()) sp.set("q", q.trim());

      const [sumRes, listRes, salesRes] = await Promise.all([
        apiRequest<GovSummaryDto>(`/dashboard/ringkasan?periode=${periode}`),
        apiRequest<KopdesComparisonRowDto[]>(`/dashboard/nasional?${sp.toString()}`),
        apiRequest<SalesAnalyticsDto>(
          "/analitik/penjualan?auto_refresh=true&ranking_limit=3",
        ).catch(() => null),
      ]);
      setSummary(sumRes.data);
      setRows(listRes.data);
      if (salesRes) setSales30(salesRes.data);
    } finally {
      setLoading(false);
    }
  }, [periode, kategoriFilter, q, sort]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const scopeText =
    user?.scope_level === "NASIONAL"
      ? "Nasional (Seluruh Indonesia)"
      : user?.scope_level
        ? `${SCOPE_LEVEL_LABELS[user.scope_level]} · Kode ${user.scope_region_code}`
        : "—";

  const toggleSort = (col: "skor" | "realisasi" | "anomali" | "pemasukan" | "nama") => {
    if (col === "skor") setSort((s) => (s === "skor_desc" ? "skor_asc" : "skor_desc"));
    else if (col === "realisasi")
      setSort((s) => (s === "realisasi_desc" ? "realisasi_asc" : "realisasi_desc"));
    else if (col === "anomali") setSort("anomali_desc");
    else if (col === "pemasukan") setSort("pemasukan_desc");
    else setSort("nama_asc");
  };

  return (
    <AppShell
      bannerImage="/images/hero-sawah-nusantara.jpg"
      title="Dashboard Wilayah & Lintas Kopdes"
      subtitle="Perbandingan kinerja keuangan, realisasi RAB, temuan anomali terbuka, dan peringkat kepatuhan Kopdes dalam wilayah kewenangan Anda."
      actions={
        <div className="flex items-center gap-2">
          <label htmlFor="gov-periode" className="font-mono text-xs text-muted">
            Periode:
          </label>
          <input
            id="gov-periode"
            type="month"
            value={periode}
            onChange={(e) => setPeriode(e.target.value)}
            className="kopdes-input bg-card font-mono text-xs"
          />
        </div>
      }
    >
      {/* KPI Agregat */}
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="rounded-[12px] border border-line bg-card p-5">
          <div className="flex items-center justify-between text-xs text-muted">
            <span className="font-mono">Kopdes Diawasi</span>
            <Building2 className="h-4 w-4 text-brand" aria-hidden="true" />
          </div>
          <div className="font-display mt-2 text-4xl font-normal tabular-nums text-ink">
            {loading || !summary ? "—" : summary.total_kopdes}
          </div>
          <div className="mt-1 font-mono text-[11px] text-subtle">
            Rata-rata realisasi RAB:{" "}
            {summary?.rata_rata_realisasi_rab !== null &&
            summary?.rata_rata_realisasi_rab !== undefined
              ? `${summary.rata_rata_realisasi_rab}%`
              : "Belum ada RAB"}
          </div>
        </div>

        <div className="rounded-[12px] border border-line bg-card p-5">
          <div className="flex items-center justify-between text-xs text-muted">
            <span className="font-mono">Pemasukan / Pengeluaran ({periode})</span>
            <TrendingUp className="h-4 w-4 text-[#5E7E57]" aria-hidden="true" />
          </div>
          <div className="font-display mt-2 text-2xl font-normal tabular-nums text-ink">
            {loading || !summary ? "—" : formatRupiah(summary.total_pemasukan)}
          </div>
          <div className="mt-1 flex items-center gap-1.5 font-mono text-xs text-brand tabular-nums">
            <TrendingDown className="h-3.5 w-3.5" aria-hidden="true" />
            Keluar: {summary ? formatRupiah(summary.total_pengeluaran) : "—"}
          </div>
        </div>

        <div className="rounded-[10px] border border-[#E3BFB6] bg-[#F5E2DD]/55 p-5">
          <div className="flex items-center justify-between text-xs text-[#8A2C1C]">
            <span className="font-mono">Anomali Terbuka (Tinggi)</span>
            <AlertTriangle className="h-4 w-4 text-brand" aria-hidden="true" />
          </div>
          <div className="font-display mt-2 text-4xl font-normal tabular-nums text-[#8A2C1C]">
            {loading || !summary
              ? "—"
              : `${summary.anomali_terbuka} (${summary.anomali_terbuka_tinggi})`}
          </div>
          <div className="mt-1.5 flex flex-wrap gap-3 text-xs">
            <Link href="/pemerintah/anomali" className="font-semibold text-brand hover:underline">
              Investigasi Anomali →
            </Link>
            <Link
              href="/pemerintah/verifikasi-bukti"
              className="inline-flex items-center gap-1 font-semibold text-[#284958] hover:underline"
            >
              <FileCheck2 className="h-3.5 w-3.5" /> Bukti Antre:{" "}
              {summary?.bukti_menunggu_verifikasi ?? 0}
            </Link>
          </div>
        </div>
      </div>

      {/* Ringkasan Analitik OLAP 30 Hari */}
      <section className="mb-6 rounded-[12px] border border-line bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-xl font-medium text-ink">
                Sorotan Analitik OLAP (30 Hari Terakhir)
              </h2>
              <AnalyticsSourceBadge meta={sales30?.analytics_meta ?? null} />
            </div>
            <p className="mt-0.5 text-xs text-muted">
              Agregat tren penjualan POS, kulakan stok, komoditas HET, harga PIHPS, anomali &amp;
              kepatuhan lintas Kopdes.
            </p>
          </div>
          <Link
            href="/pemerintah/analitik"
            className="kopdes-btn-primary inline-flex items-center gap-1.5 text-xs"
          >
            <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
            Buka Analitik Lengkap →
          </Link>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-[10px] border border-line-subtle bg-canvas/60 p-3.5">
            <div className="font-mono text-[10px] text-muted">Omzet POS Wilayah (30H)</div>
            <div className="mt-1 font-mono text-sm font-bold text-[#2F4F2B] tabular-nums">
              {sales30 ? formatRupiah(sales30.kpi.omzet_neto) : "—"}
            </div>
            {sales30 ? (
              <div className="mt-1.5">
                <DeltaPill
                  delta={sales30.delta_persen.omzet_neto}
                  currentValue={sales30.kpi.omzet_neto}
                  prevValue={sales30.prev_kpi.omzet_neto}
                />
              </div>
            ) : null}
          </div>
          <div className="rounded-[10px] border border-line-subtle bg-canvas/60 p-3.5">
            <div className="font-mono text-[10px] text-muted">Belanja Stok Wilayah (30H)</div>
            <div className="mt-1 font-mono text-sm font-bold text-brand tabular-nums">
              {sales30 ? formatRupiah(sales30.kpi.total_pembelian) : "—"}
            </div>
            {sales30 ? (
              <div className="mt-1.5">
                <DeltaPill
                  delta={sales30.delta_persen.total_pembelian}
                  currentValue={sales30.kpi.total_pembelian}
                  prevValue={sales30.prev_kpi.total_pembelian}
                />
              </div>
            ) : null}
          </div>
          <div className="rounded-[10px] border border-line-subtle bg-canvas/60 p-3.5">
            <div className="font-mono text-[10px] text-muted">Volume Transaksi Normal</div>
            <div className="mt-1 font-mono text-sm font-bold text-ink tabular-nums">
              {sales30 ? `${sales30.kpi.jumlah_trx_normal.toLocaleString("id-ID")} trx` : "—"}
            </div>
            <div className="mt-1.5 font-mono text-[10px] text-subtle">
              {sales30 ? `Avg. keranjang ${formatRupiah(sales30.kpi.avg_basket)}` : "—"}
            </div>
          </div>
          <div className="rounded-[10px] border border-line-subtle bg-canvas/60 p-3.5">
            <div className="font-mono text-[10px] text-muted">Rasio Void / Override</div>
            <div className="mt-1 font-mono text-sm font-bold text-ink tabular-nums">
              {sales30
                ? `${sales30.kpi.void_rate_persen}% / ${sales30.kpi.override_rate_persen}%`
                : "—"}
            </div>
            <div className="mt-1.5 font-mono text-[10px] text-subtle">
              {sales30
                ? `${sales30.kpi.jumlah_void} void · ${sales30.kpi.jumlah_override} override`
                : "—"}
            </div>
          </div>
        </div>
      </section>

      {/* Filter & Peringkat Lintas Kopdes */}
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3 rounded-[10px] border border-line bg-card p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="nat-q" className="mb-1 block text-[11px] font-semibold text-muted">
              Cari Kopdes
            </label>
            <input
              id="nat-q"
              type="search"
              placeholder="Nama atau kode Kopdes…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className="kopdes-input text-xs"
            />
          </div>
          <div>
            <label htmlFor="nat-kat" className="mb-1 block text-[11px] font-semibold text-muted">
              Kategori Kepatuhan
            </label>
            <select
              id="nat-kat"
              value={kategoriFilter}
              onChange={(e) => setKategoriFilter(e.target.value as "" | KategoriKepatuhan)}
              className="kopdes-input text-xs"
            >
              <option value="">Semua Status</option>
              {KATEGORI_KEPATUHAN_VALUES.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex items-center gap-2 font-mono text-xs text-muted">
          <ShieldCheck className="h-4 w-4 text-[#5E7E57]" aria-hidden="true" />
          Rata-rata Kepatuhan:{" "}
          <strong className="text-ink">
            {summary ? summary.rata_rata_skor_kepatuhan.toFixed(1) : "—"} / 100
          </strong>
        </div>
      </div>

      <TableRegion labelledBy="gov-compare-caption">
        <table className="kopdes-table">
          <caption id="gov-compare-caption" className="visually-hidden">
            Perbandingan keuangan, realisasi RAB, anomali, dan skor kepatuhan lintas Kopdes
          </caption>
          <thead>
            <tr>
              <th scope="col" aria-sort={sort === "nama_asc" ? "ascending" : undefined}>
                <button
                  type="button"
                  {...({ "aria-description": "Sortable" } as Record<string, string>)}
                  onClick={() => toggleSort("nama")}
                  className="inline-flex cursor-pointer items-center gap-1 font-semibold hover:text-brand"
                >
                  Kopdes &amp; Wilayah
                  <ArrowUpDown className="h-3 w-3 opacity-60" aria-hidden="true" />
                </button>
              </th>
              <th scope="col" aria-sort={sort === "pemasukan_desc" ? "descending" : undefined}>
                <button
                  type="button"
                  {...({ "aria-description": "Sortable" } as Record<string, string>)}
                  onClick={() => toggleSort("pemasukan")}
                  className="inline-flex cursor-pointer items-center gap-1 font-semibold hover:text-brand"
                >
                  Pemasukan / Pengeluaran
                  <ArrowUpDown className="h-3 w-3 opacity-60" aria-hidden="true" />
                </button>
              </th>
              <th
                scope="col"
                aria-sort={
                  sort === "realisasi_desc"
                    ? "descending"
                    : sort === "realisasi_asc"
                      ? "ascending"
                      : undefined
                }
              >
                <button
                  type="button"
                  {...({ "aria-description": "Sortable" } as Record<string, string>)}
                  onClick={() => toggleSort("realisasi")}
                  className="inline-flex cursor-pointer items-center gap-1 font-semibold hover:text-brand"
                >
                  Realisasi RAB
                  <ArrowUpDown className="h-3 w-3 opacity-60" aria-hidden="true" />
                </button>
              </th>
              <th scope="col" aria-sort={sort === "anomali_desc" ? "descending" : undefined}>
                <button
                  type="button"
                  {...({ "aria-description": "Sortable" } as Record<string, string>)}
                  onClick={() => toggleSort("anomali")}
                  className="inline-flex cursor-pointer items-center gap-1 font-semibold hover:text-brand"
                >
                  Anomali Terbuka
                  <ArrowUpDown className="h-3 w-3 opacity-60" aria-hidden="true" />
                </button>
              </th>
              <th
                scope="col"
                aria-sort={
                  sort === "skor_desc"
                    ? "descending"
                    : sort === "skor_asc"
                      ? "ascending"
                      : undefined
                }
              >
                <button
                  type="button"
                  {...({ "aria-description": "Sortable" } as Record<string, string>)}
                  onClick={() => toggleSort("skor")}
                  className="inline-flex cursor-pointer items-center gap-1 font-semibold hover:text-brand"
                >
                  Skor Kepatuhan
                  <ArrowUpDown className="h-3 w-3 opacity-60" aria-hidden="true" />
                </button>
              </th>
              <th scope="col">Drilldown</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} className="py-10 text-center text-xs text-muted">
                  Memuat perbandingan Kopdes…
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-10 text-center text-xs text-muted">
                  Tidak ada Kopdes yang cocok dengan filter.
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.kopdes_id}>
                  <th scope="row">
                    <div className="font-semibold text-ink">{r.nama}</div>
                    <div className="font-mono text-[11px] font-normal text-muted">
                      {r.kode} · {r.kab_kota_nama}, {r.provinsi_nama}
                    </div>
                  </th>
                  <td data-label="Keuangan" className="font-mono text-xs tabular-nums">
                    <div className="text-[#2F4F2B]">+{formatRupiah(r.total_pemasukan)}</div>
                    <div className="text-brand">-{formatRupiah(r.total_pengeluaran)}</div>
                  </td>
                  <td data-label="Realisasi RAB" className="font-mono text-xs tabular-nums">
                    {r.realisasi_persen !== null ? (
                      <span
                        className={r.realisasi_persen > 100 ? "font-bold text-brand" : "text-ink"}
                      >
                        {r.realisasi_persen}%
                      </span>
                    ) : (
                      <span className="text-subtle">Belum ada RAB</span>
                    )}
                  </td>
                  <td data-label="Anomali" className="font-mono text-xs tabular-nums">
                    <span className={r.anomali_tinggi > 0 ? "font-bold text-brand" : "text-ink"}>
                      {r.anomali_terbuka}
                    </span>
                    {r.anomali_tinggi > 0 ? (
                      <span className="ml-1 text-[10px] text-brand">
                        ({r.anomali_tinggi} tinggi)
                      </span>
                    ) : null}
                  </td>
                  <td data-label="Kepatuhan">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold tabular-nums text-ink">
                        {r.skor_kepatuhan.toFixed(1)}
                      </span>
                      <KepatuhanBadge kategori={r.kategori_kepatuhan} />
                    </div>
                  </td>
                  <td data-label="Aksi">
                    <Link
                      href={`/pemerintah/anggaran?kopdes_id=${r.kopdes_id}&periode=${periode}`}
                      className="text-xs font-semibold text-brand hover:underline"
                    >
                      Lihat Anggaran →
                    </Link>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </TableRegion>
    </AppShell>
  );
}
