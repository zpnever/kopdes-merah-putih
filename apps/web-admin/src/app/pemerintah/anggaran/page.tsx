"use client";

import { formatRupiah } from "@kopdes/shared/format";
import { AlertCircle, CheckCircle2, Lock, Unlock } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { type FormEvent, Suspense, useCallback, useEffect, useState } from "react";
import { AppShell } from "../../../components/AppShell.tsx";
import {
  KATEGORI_PENGELUARAN_LABELS,
  getCurrentPeriodeClient,
} from "../../../components/Badges.tsx";
import { FinanceTrendChart } from "../../../components/FinanceTrendChart.tsx";
import { ModalDialog } from "../../../components/ModalDialog.tsx";
import { ApiClientError, apiRequest } from "../../../lib/api.ts";
import type { FinanceTrendPointDto, KopdesDto, RekapKeuanganDto } from "../../../lib/types.ts";

function AnggaranContent() {
  const searchParams = useSearchParams();
  const [kopdesList, setKopdesList] = useState<KopdesDto[]>([]);
  const [kopdesId, setKopdesId] = useState(searchParams.get("kopdes_id") ?? "");
  const [periode, setPeriode] = useState(searchParams.get("periode") ?? getCurrentPeriodeClient());
  const [months, setMonths] = useState<6 | 12>(6);

  const [rekap, setRekap] = useState<RekapKeuanganDto | null>(null);
  const [trend, setTrend] = useState<FinanceTrendPointDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const [unlockOpen, setUnlockOpen] = useState(false);
  const [unlockReason, setUnlockReason] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void (async () => {
      const res = await apiRequest<KopdesDto[]>("/kopdes?limit=100");
      setKopdesList(res.data);
      if (!kopdesId && res.data[0]) {
        setKopdesId(res.data[0].id);
      }
    })();
  }, [kopdesId]);

  const loadRekap = useCallback(async () => {
    if (!kopdesId) return;
    setLoading(true);
    setErr(null);
    try {
      const [rekRes, trRes] = await Promise.all([
        apiRequest<RekapKeuanganDto>(`/keuangan/rekap?kopdes_id=${kopdesId}&periode=${periode}`),
        apiRequest<{ series: FinanceTrendPointDto[] }>(
          `/dashboard/keuangan-tren?kopdes_id=${kopdesId}&months=${months}&periode=${periode}`,
        ),
      ]);
      setRekap(rekRes.data);
      setTrend(trRes.data.series);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Gagal memuat rekap anggaran.");
    } finally {
      setLoading(false);
    }
  }, [kopdesId, periode, months]);

  useEffect(() => {
    void loadRekap();
  }, [loadRekap]);

  const handleLock = async () => {
    if (!kopdesId) return;
    setBusy(true);
    setErr(null);
    setMsg(null);
    try {
      await apiRequest(`/keuangan/rab/${kopdesId}/${periode}/lock`, { method: "POST" });
      setMsg(`RAB periode ${periode} berhasil dikunci.`);
      await loadRekap();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Gagal mengunci RAB.");
    } finally {
      setBusy(false);
    }
  };

  const handleUnlock = async (e: FormEvent) => {
    e.preventDefault();
    if (!kopdesId) return;
    setBusy(true);
    setErr(null);
    setMsg(null);
    try {
      await apiRequest(`/keuangan/rab/${kopdesId}/${periode}/unlock`, {
        method: "POST",
        body: { alasan: unlockReason.trim() },
      });
      setUnlockOpen(false);
      setUnlockReason("");
      setMsg(`Kunci RAB periode ${periode} berhasil dibuka.`);
      await loadRekap();
    } catch (ex) {
      setErr(ex instanceof ApiClientError ? ex.message : "Gagal membuka kunci RAB.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AppShell
      title="Monitoring Anggaran & Kunci RAB"
      subtitle="Pantau realisasi RAB 5 kategori, tren keuangan 6–12 bulan, kelengkapan bukti, dan persetujuan kunci RAB Kopdes."
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Pilih Kopdes"
            value={kopdesId}
            onChange={(e) => setKopdesId(e.target.value)}
            className="kopdes-input bg-card text-xs"
          >
            {kopdesList.map((k) => (
              <option key={k.id} value={k.id}>
                {k.kode} — {k.nama}
              </option>
            ))}
          </select>
          <input
            aria-label="Periode"
            type="month"
            value={periode}
            onChange={(e) => setPeriode(e.target.value)}
            className="kopdes-input bg-card font-mono text-xs"
          />
          {rekap ? (
            rekap.rab_terkunci ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => setUnlockOpen(true)}
                className="kopdes-btn-secondary text-xs"
              >
                <Unlock className="h-3.5 w-3.5" aria-hidden="true" /> Buka Kunci RAB
              </button>
            ) : (
              <button
                type="button"
                disabled={busy || rekap.total_anggaran <= 0}
                onClick={handleLock}
                className="kopdes-btn-primary text-xs disabled:opacity-50"
              >
                <Lock className="h-3.5 w-3.5" aria-hidden="true" /> Setujui &amp; Kunci RAB
              </button>
            )
          ) : null}
        </div>
      }
    >
      {err ? (
        <div className="mb-4 rounded-[10px] border border-[#E3BFB6] bg-[#F5E2DD] px-4 py-3 text-xs text-[#8A2C1C]">
          {err}
        </div>
      ) : null}
      {msg ? (
        <div className="mb-4 flex items-center gap-2 rounded-[10px] border border-[#C2D3BE] bg-[#E6EDE4] px-4 py-3 text-xs text-[#2F4F2B]">
          <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> {msg}
        </div>
      ) : null}

      {rekap && !rekap.data_lengkap ? (
        <div className="mb-5 flex items-start gap-2.5 rounded-[10px] border border-[#E2CCA4] bg-[#F7ECD9] px-4 py-3 text-xs text-[#714A10]">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <strong>Data tidak lengkap:</strong>
            <ul className="mt-1 list-disc pl-4">
              {rekap.catatan_kelengkapan.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}

      {/* KPI Keuangan */}
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-[12px] border border-line bg-card p-5">
          <div className="font-mono text-[11px] text-muted">Total Pemasukan</div>
          <div className="font-display mt-2 text-2xl font-medium tabular-nums text-[#2F4F2B]">
            {loading || !rekap ? "—" : formatRupiah(rekap.total_pemasukan)}
          </div>
        </div>
        <div className="rounded-[12px] border border-line bg-card p-5">
          <div className="font-mono text-[11px] text-muted">Total Pengeluaran Neto</div>
          <div className="font-display mt-2 text-2xl font-medium tabular-nums text-brand">
            {loading || !rekap ? "—" : formatRupiah(rekap.total_pengeluaran)}
          </div>
        </div>
        <div className="rounded-[12px] border border-line bg-card p-5">
          <div className="font-mono text-[11px] text-muted">Saldo Periode / Kumulatif</div>
          <div className="font-display mt-2 text-2xl font-medium tabular-nums text-ink">
            {loading || !rekap ? "—" : formatRupiah(rekap.saldo_periode)}
          </div>
          <div className="mt-1 font-mono text-[11px] text-subtle">
            Kumulatif: {rekap ? formatRupiah(rekap.saldo_kumulatif) : "—"}
          </div>
        </div>
        <div className="rounded-[12px] border border-line bg-card p-5">
          <div className="font-mono text-[11px] text-muted">Realisasi Total RAB</div>
          <div className="font-display mt-2 text-2xl font-medium tabular-nums text-ink">
            {loading || !rekap
              ? "—"
              : rekap.realisasi_persen !== null
                ? `${rekap.realisasi_persen}%`
                : "RAB belum ditetapkan"}
          </div>
          <div className="mt-1 font-mono text-[11px] text-subtle">
            Status: {rekap?.rab_terkunci ? "🔒 Terkunci" : "Draf"}
          </div>
        </div>
      </div>

      {/* Progress Bar 5 Kategori */}
      <div className="mb-6 rounded-[12px] border border-line bg-card p-6">
        <h2 className="font-display text-xl font-medium text-ink">
          Realisasi RAB per Kategori ({periode})
        </h2>
        <div className="mt-4 space-y-4">
          {rekap?.rincian_kategori.map((rk) => {
            const pct = rk.realisasi_persen;
            const width = pct !== null ? Math.min(100, Math.max(0, pct)) : 0;
            const color =
              rk.status_rab === "OVER_BUDGET"
                ? "bg-brand"
                : rk.status_rab === "MENDEKATI_BATAS"
                  ? "bg-[#C1862A]"
                  : "bg-[#5E7E57]";
            return (
              <div key={rk.kategori}>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-ink">
                    {KATEGORI_PENGELUARAN_LABELS[rk.kategori]}
                  </span>
                  <span className="font-mono tabular-nums text-muted">
                    {formatRupiah(rk.pengeluaran_neto)} / {formatRupiah(rk.anggaran)} ·{" "}
                    <strong className={pct !== null && pct > 100 ? "text-brand" : "text-ink"}>
                      {pct !== null ? `${pct}%` : "RAB belum ditetapkan"}
                    </strong>
                  </span>
                </div>
                <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-elevated">
                  <div className={`h-full rounded-full ${color}`} style={{ width: `${width}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Grafik Tren 6 / 12 Bulan */}
      <div className="rounded-[12px] border border-line bg-card p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-xl font-medium text-ink">
              Tren Keuangan {months} Bulan
            </h2>
            <p className="text-xs text-muted">
              Agregasi pemasukan dan pengeluaran bulanan Kopdes terpilih.
            </p>
          </div>
          <div className="flex gap-1.5">
            {([6, 12] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMonths(m)}
                className={`cursor-pointer rounded-full px-3 py-1 font-mono text-xs font-semibold ${
                  months === m
                    ? "bg-ink text-[#F6F1E9]"
                    : "border border-line bg-canvas text-muted hover:text-ink"
                }`}
              >
                {m} Bulan
              </button>
            ))}
          </div>
        </div>
        <FinanceTrendChart data={trend} />
      </div>

      {/* Modal Buka Kunci RAB */}
      <ModalDialog
        open={unlockOpen}
        onClose={() => setUnlockOpen(false)}
        title="Buka Kunci RAB"
        description="Pembukaan kunci mengizinkan Pengurus merevisi draf RAB periode ini. Alasan wajib dicatat di audit trail."
      >
        <form onSubmit={handleUnlock} className="space-y-4">
          <div>
            <label htmlFor="unlock-reason" className="mb-1 block text-xs font-semibold text-ink">
              Alasan Pembukaan Kunci (minimal 10 karakter)
            </label>
            <textarea
              id="unlock-reason"
              required
              minLength={10}
              rows={3}
              value={unlockReason}
              onChange={(e) => setUnlockReason(e.target.value)}
              className="kopdes-input w-full"
              placeholder="Contoh: Persetujuan revisi alokasi pembelian barang sesuai surat dinas"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setUnlockOpen(false)}
              className="kopdes-btn-secondary"
            >
              Batal
            </button>
            <button type="submit" disabled={busy} className="kopdes-btn-primary">
              {busy ? "Memproses…" : "Buka Kunci"}
            </button>
          </div>
        </form>
      </ModalDialog>
    </AppShell>
  );
}

export default function PemerintahAnggaranPage() {
  return (
    <Suspense fallback={null}>
      <AnggaranContent />
    </Suspense>
  );
}
