"use client";

import type { JenisAnomali, KategoriKepatuhan, TingkatKeparahan } from "@kopdes/shared/enums";
import { formatRupiah } from "@kopdes/shared/format";
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Boxes,
  FileSpreadsheet,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AppShell } from "../../components/AppShell.tsx";
import {
  JENIS_ANOMALI_LABELS,
  KeparahanBadge,
  KepatuhanBadge,
  getCurrentPeriodeClient,
} from "../../components/Badges.tsx";
import { FinanceTrendChart } from "../../components/FinanceTrendChart.tsx";
import { AnalyticsSourceBadge, DeltaPill } from "../../components/analytics/AnalyticsShared.tsx";
import type { SalesAnalyticsDto } from "../../lib/analytics-types.ts";
import { apiRequest } from "../../lib/api.ts";
import { useAuth } from "../../lib/auth-context.tsx";
import type { FinanceTrendPointDto } from "../../lib/types.ts";

interface PengurusSummary {
  periode: string;
  total_pemasukan: number;
  total_pengeluaran: number;
  saldo_periode: number;
  saldo_kumulatif: number;
  total_anggaran: number;
  realisasi_persen: number | null;
  rab_terkunci: boolean;
  stok_rendah_habis: number;
  kritik_baru: number;
  bukti_tidak_valid: number;
  skor_kepatuhan: number;
  kategori_kepatuhan: KategoriKepatuhan;
  alerts: Array<{
    id: string;
    jenis: JenisAnomali;
    keparahan: TingkatKeparahan;
    judul: string;
    status: string;
    waktu_deteksi: string;
  }>;
}

export default function PengurusHomePage() {
  const { user } = useAuth();
  const [periode, setPeriode] = useState(getCurrentPeriodeClient);
  const [summary, setSummary] = useState<PengurusSummary | null>(null);
  const [trend, setTrend] = useState<FinanceTrendPointDto[]>([]);
  const [sales30, setSales30] = useState<SalesAnalyticsDto | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    void (async () => {
      try {
        const [sumRes, trendRes, salesRes] = await Promise.all([
          apiRequest<PengurusSummary>(`/dashboard/ringkasan?periode=${periode}`),
          apiRequest<{ series: FinanceTrendPointDto[] }>(
            `/dashboard/keuangan-tren?months=6&periode=${periode}`,
          ),
          apiRequest<SalesAnalyticsDto>("/analitik/penjualan?auto_refresh=true").catch(() => null),
        ]);
        setSummary(sumRes.data);
        setTrend(trendRes.data.series);
        if (salesRes) setSales30(salesRes.data);
      } finally {
        setLoading(false);
      }
    })();
  }, [periode]);

  return (
    <AppShell
      bannerImage="/images/banner-desa-horizon.jpg"
      title={user?.kopdes?.nama ?? "Dashboard Kopdes"}
      subtitle="Ringkasan operasional, realisasi anggaran RAB, kepatuhan koperasi, dan peringatan margin atau bukti."
      actions={
        <div className="flex items-center gap-2">
          <label htmlFor="pgr-periode" className="font-mono text-xs text-muted">
            Periode:
          </label>
          <input
            id="pgr-periode"
            type="month"
            value={periode}
            onChange={(e) => setPeriode(e.target.value)}
            className="kopdes-input bg-card text-xs font-mono"
          />
        </div>
      }
    >
      {/* KPI Grid */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-[12px] border border-line bg-card p-5">
          <div className="flex items-center justify-between text-xs text-muted">
            <span className="font-mono">Pemasukan ({periode})</span>
            <TrendingUp className="h-4 w-4 text-[#5E7E57]" aria-hidden="true" />
          </div>
          <div className="font-display mt-3 text-3xl font-normal tabular-nums text-ink">
            {loading || !summary ? "—" : formatRupiah(summary.total_pemasukan)}
          </div>
          <Link
            href="/pengurus/keuangan"
            className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-brand hover:underline"
          >
            Kelola Pemasukan <ArrowRight className="h-3 w-3" />
          </Link>
        </div>

        <div className="rounded-[12px] border border-line bg-card p-5">
          <div className="flex items-center justify-between text-xs text-muted">
            <span className="font-mono">Pengeluaran ({periode})</span>
            <TrendingDown className="h-4 w-4 text-brand" aria-hidden="true" />
          </div>
          <div className="font-display mt-3 text-3xl font-normal tabular-nums text-ink">
            {loading || !summary ? "—" : formatRupiah(summary.total_pengeluaran)}
          </div>
          <div className="mt-2 font-mono text-[11px] text-muted">
            Saldo periode: {summary ? formatRupiah(summary.saldo_periode) : "—"}
          </div>
        </div>

        <div className="rounded-[12px] border border-line bg-card p-5">
          <div className="flex items-center justify-between text-xs text-muted">
            <span className="font-mono">Realisasi RAB</span>
            <FileSpreadsheet className="h-4 w-4 text-[#284958]" aria-hidden="true" />
          </div>
          <div className="font-display mt-3 text-3xl font-normal tabular-nums text-ink">
            {loading || !summary
              ? "—"
              : summary.realisasi_persen !== null
                ? `${summary.realisasi_persen}%`
                : "Belum ada"}
          </div>
          <div className="mt-2 flex items-center justify-between text-[11px] text-muted">
            <span>{summary?.rab_terkunci ? "🔒 Dikunci Pemerintah" : "Draf RAB"}</span>
            <Link href="/pengurus/rab" className="font-semibold text-brand hover:underline">
              Lihat RAB
            </Link>
          </div>
        </div>

        <div className="rounded-[12px] border border-line bg-card p-5">
          <div className="flex items-center justify-between text-xs text-muted">
            <span className="font-mono">Skor Kepatuhan</span>
            <ShieldCheck className="h-4 w-4 text-[#5E7E57]" aria-hidden="true" />
          </div>
          <div className="mt-3 flex items-baseline gap-2.5">
            <span className="font-display text-3xl font-normal tabular-nums text-ink">
              {loading || !summary ? "—" : summary.skor_kepatuhan.toFixed(1)}
            </span>
            {summary ? <KepatuhanBadge kategori={summary.kategori_kepatuhan} /> : null}
          </div>
          <div className="mt-2 flex items-center gap-3 font-mono text-[11px] text-muted">
            <span>Stok rendah: {summary?.stok_rendah_habis ?? 0}</span>
            <span>·</span>
            <span>Bukti ditolak: {summary?.bukti_tidak_valid ?? 0}</span>
          </div>
        </div>
      </div>

      {/* Ringkasan Analitik OLAP 30 Hari */}
      <section className="mt-6 rounded-[12px] border border-line bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-xl font-medium text-ink">
                Ringkasan Analitik 30 Hari Terakhir
              </h2>
              <AnalyticsSourceBadge meta={sales30?.analytics_meta ?? null} />
            </div>
            <p className="mt-0.5 text-xs text-muted">
              Sorotan cepat performa penjualan POS, rata-rata keranjang, dan belanja stok kulakan.
            </p>
          </div>
          <Link
            href="/pengurus/analitik"
            className="kopdes-btn-primary inline-flex items-center gap-1.5 text-xs"
          >
            <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
            Buka Analitik Lengkap →
          </Link>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-[10px] border border-line-subtle bg-canvas/60 p-3.5">
            <div className="font-mono text-[10px] text-muted">Omzet POS (30H)</div>
            <div className="mt-1 font-mono text-sm font-bold text-ink tabular-nums">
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
            <div className="font-mono text-[10px] text-muted">Transaksi Normal</div>
            <div className="mt-1 font-mono text-sm font-bold text-ink tabular-nums">
              {sales30 ? `${sales30.kpi.jumlah_trx_normal.toLocaleString("id-ID")} trx` : "—"}
            </div>
            <div className="mt-1.5 font-mono text-[10px] text-subtle">
              {sales30 ? `Avg. belanja ${formatRupiah(sales30.kpi.avg_basket)}` : "Memuat…"}
            </div>
          </div>
          <div className="rounded-[10px] border border-line-subtle bg-canvas/60 p-3.5">
            <div className="font-mono text-[10px] text-muted">Pembelian Stok (30H)</div>
            <div className="mt-1 font-mono text-sm font-bold text-brand tabular-nums">
              {sales30 ? formatRupiah(sales30.kpi.total_pembelian) : "—"}
            </div>
            <div className="mt-1.5 font-mono text-[10px] text-subtle">
              {sales30 ? `Diskon promo: ${formatRupiah(sales30.kpi.total_diskon)}` : "—"}
            </div>
          </div>
          <div className="rounded-[10px] border border-line-subtle bg-canvas/60 p-3.5">
            <div className="font-mono text-[10px] text-muted">Porsi QRIS / Void</div>
            <div className="mt-1 font-mono text-sm font-bold text-[#284958] tabular-nums">
              {sales30
                ? `${(
                    sales30.by_metode_bayar.find((m) => m.metode_bayar === "QRIS_STATIS")
                      ?.share_persen ?? 0
                  ).toFixed(1)}% QRIS`
                : "—"}
            </div>
            <div className="mt-1.5 font-mono text-[10px] text-subtle">
              {sales30
                ? `Void: ${sales30.kpi.jumlah_void} (${sales30.kpi.void_rate_persen}%)`
                : "—"}
            </div>
          </div>
        </div>
      </section>

      {/* Grafik Tren 6 Bulan & Alert Panel */}
      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <div className="rounded-[12px] border border-line bg-card p-5 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="font-display text-xl font-medium text-ink">
                Tren Keuangan 6 Bulan Terakhir
              </h2>
              <p className="text-xs text-muted">
                Perbandingan total pemasukan dan pengeluaran bulanan Kopdes.
              </p>
            </div>
            <Link href="/pengurus/keuangan" className="kopdes-btn-secondary text-xs">
              <Wallet className="h-3.5 w-3.5" aria-hidden="true" /> Detail Keuangan
            </Link>
          </div>
          <FinanceTrendChart data={trend} />
        </div>

        <div className="rounded-[12px] border border-line bg-card p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-xl font-medium text-ink">Peringatan Aktif</h2>
            <AlertTriangle className="h-4 w-4 text-brand" aria-hidden="true" />
          </div>
          <p className="mb-4 text-xs text-muted">
            Notifikasi margin tipis pembelian &amp; bukti transaksi tidak valid.
          </p>

          {loading ? (
            <p className="py-6 text-center text-xs text-muted">Memuat peringatan…</p>
          ) : !summary || summary.alerts.length === 0 ? (
            <div className="rounded-[10px] border border-[#C2D3BE] bg-[#E6EDE4]/60 p-4 text-xs text-[#2F4F2B]">
              Tidak ada alert margin tipis atau bukti ditolak yang aktif.
            </div>
          ) : (
            <div className="space-y-2.5">
              {summary.alerts.map((a) => (
                <div
                  key={a.id}
                  className="rounded-[10px] border border-line bg-elevated/45 p-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] font-semibold text-muted">
                      {JENIS_ANOMALI_LABELS[a.jenis]}
                    </span>
                    <KeparahanBadge keparahan={a.keparahan} />
                  </div>
                  <p className="mt-1 font-medium text-ink">{a.judul}</p>
                </div>
              ))}
            </div>
          )}

          <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4">
            <Link href="/pengurus/anomali" className="kopdes-btn-secondary text-xs">
              Lihat Semua Anomali
            </Link>
            <Link href="/pengurus/stok" className="kopdes-btn-secondary text-xs">
              <Boxes className="h-3.5 w-3.5" aria-hidden="true" /> Cek Stok (
              {summary?.stok_rendah_habis ?? 0})
            </Link>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
