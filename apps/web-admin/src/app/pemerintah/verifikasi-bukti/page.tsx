"use client";

import { STATUS_VERIFIKASI_VALUES, type StatusVerifikasi } from "@kopdes/shared/enums";
import { formatRupiah } from "@kopdes/shared/format";
import {
  AlertTriangle,
  CheckCircle2,
  HelpCircle,
  RotateCw,
  XCircle,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { AppShell } from "../../../components/AppShell.tsx";
import { KATEGORI_PENGELUARAN_LABELS, VerifikasiBuktiBadge } from "../../../components/Badges.tsx";
import { ApiClientError, apiRequest } from "../../../lib/api.ts";
import type { BuktiTransaksiDto } from "../../../lib/types.ts";

export default function PemerintahVerifikasiBuktiPage() {
  const [statusFilter, setStatusFilter] = useState<StatusVerifikasi | "">("BELUM_DIVERIFIKASI");
  const [items, setItems] = useState<BuktiTransaksiDto[]>([]);
  const [selected, setSelected] = useState<BuktiTransaksiDto | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);

  const [catatan, setCatatan] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    try {
      const sp = new URLSearchParams({ limit: "50" });
      if (statusFilter) sp.set("status_verifikasi", statusFilter);
      const res = await apiRequest<BuktiTransaksiDto[]>(`/keuangan/bukti?${sp.toString()}`);
      setItems(res.data);
      setSelected((prev) => {
        if (prev && res.data.some((d) => d.id === prev.id)) {
          return res.data.find((d) => d.id === prev.id) ?? null;
        }
        return res.data[0] ?? null;
      });
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  useEffect(() => {
    setZoom(1);
    setRotation(0);
    setCatatan(selected?.catatan_verifikasi ?? "");
    setPreviewUrl(null);
    if (!selected) return;

    let active = true;
    void (async () => {
      try {
        const res = await apiRequest<{ url: string }>(
          `/keuangan/bukti/${selected.id}/download-token`,
          { method: "POST", body: { disposition: "inline" } },
        );
        if (active) setPreviewUrl(res.data.url);
      } catch {
        if (active) setPreviewUrl(null);
      }
    })();
    return () => {
      active = false;
    };
  }, [selected]);

  const handleVerify = async (status: "VALID" | "TIDAK_VALID" | "PERLU_KLARIFIKASI") => {
    if (!selected) return;
    setErr(null);
    setMsg(null);
    if (status !== "VALID" && catatan.trim().length < 5) {
      setErr(
        "Catatan wajib diisi minimal 5 karakter untuk status Tidak Valid atau Perlu Klarifikasi.",
      );
      return;
    }
    setBusy(true);
    try {
      await apiRequest(`/keuangan/bukti/${selected.id}/verifikasi`, {
        method: "PATCH",
        body: {
          status_verifikasi: status,
          catatan: catatan.trim() || null,
        },
      });
      setMsg(
        status === "TIDAK_VALID"
          ? "Bukti ditandai TIDAK VALID. Anomali BUKTI_TIDAK_VALID (TINGGI) & notifikasi otomatis dibuat."
          : `Status bukti diperbarui menjadi ${status}.`,
      );
      await loadQueue();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Gagal memverifikasi bukti.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AppShell
      title="Antrean Verifikasi Bukti Transaksi"
      subtitle="Periksa pratinjau nota/invoice via tautan bertanda tangan 5 menit. Status Tidak Valid otomatis memicu anomali keparahan TINGGI."
      actions={
        <select
          aria-label="Filter status verifikasi"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as StatusVerifikasi | "")}
          className="kopdes-input bg-card text-xs"
        >
          <option value="">Semua Status</option>
          {STATUS_VERIFIKASI_VALUES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      }
    >
      {err ? (
        <div className="mb-4 rounded-[10px] border border-[#E3BFB6] bg-[#F5E2DD] px-4 py-3 text-xs text-[#8A2C1C]">
          {err}
        </div>
      ) : null}
      {msg ? (
        <div className="mb-4 rounded-[10px] border border-[#C2D3BE] bg-[#E6EDE4] px-4 py-3 text-xs text-[#2F4F2B]">
          {msg}
        </div>
      ) : null}

      {/* Split-Pane Reviewer */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Kiri: Daftar Antrean */}
        <div className="rounded-[12px] border border-line bg-card lg:col-span-5">
          <div className="border-b border-line px-4 py-3 font-mono text-xs text-muted">
            Antrean ({items.length} bukti)
          </div>
          <div className="max-h-[72vh] divide-y divide-line overflow-y-auto">
            {loading ? (
              <p className="p-6 text-center text-xs text-muted">Memuat antrean bukti…</p>
            ) : items.length === 0 ? (
              <p className="p-6 text-center text-xs text-muted">Tidak ada bukti pada status ini.</p>
            ) : (
              items.map((b) => {
                const isActive = selected?.id === b.id;
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setSelected(b)}
                    className={`block w-full cursor-pointer p-4 text-left transition ${
                      isActive ? "bg-elevated/85" : "hover:bg-elevated/40"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-semibold text-sm text-ink">{b.kopdes_nama}</span>
                      <VerifikasiBuktiBadge status={b.status_verifikasi} />
                    </div>
                    <div className="mt-1 flex items-center justify-between text-xs text-muted">
                      <span className="truncate">{b.original_filename}</span>
                      {b.pengeluaran?.nominal ? (
                        <span className="font-mono font-semibold tabular-nums text-ink">
                          {formatRupiah(b.pengeluaran.nominal)}
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-1 font-mono text-[10px] text-subtle">
                      {b.jenis} · {new Date(b.created_at).toLocaleString("id-ID")}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Kanan: Pratinjau & Panel Verifikasi */}
        <div className="rounded-[12px] border border-line bg-card p-5 lg:col-span-7">
          {!selected ? (
            <div className="flex h-80 items-center justify-center text-xs text-muted">
              Pilih bukti transaksi di panel kiri untuk melihat pratinjau dan memverifikasi.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
                <div>
                  <h2 className="font-display text-xl font-medium text-ink">
                    {selected.original_filename}
                  </h2>
                  <p className="font-mono text-xs text-muted">
                    {selected.kopdes_kode} · {selected.kopdes_nama} ({selected.kab_kota_nama})
                  </p>
                </div>
                {selected.mime_type !== "application/pdf" ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))}
                      aria-label="Perkecil gambar"
                      className="kopdes-btn-secondary p-1.5"
                    >
                      <ZoomOut className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setZoom((z) => Math.min(2.5, z + 0.25))}
                      aria-label="Perbesar gambar"
                      className="kopdes-btn-secondary p-1.5"
                    >
                      <ZoomIn className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setRotation((r) => (r + 90) % 360)}
                      aria-label="Putar gambar 90 derajat"
                      className="kopdes-btn-secondary p-1.5"
                    >
                      <RotateCw className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : null}
              </div>

              {/* Detail Pengeluaran Terkait */}
              {selected.pengeluaran ? (
                <div className="grid gap-3 rounded-[10px] border border-line bg-elevated/45 p-3.5 text-xs sm:grid-cols-3">
                  <div>
                    <span className="text-muted">Kategori</span>
                    <div className="font-semibold text-ink">
                      {selected.pengeluaran.kategori
                        ? KATEGORI_PENGELUARAN_LABELS[selected.pengeluaran.kategori]
                        : "—"}
                    </div>
                  </div>
                  <div>
                    <span className="text-muted">Nominal Pengeluaran</span>
                    <div className="font-mono font-bold tabular-nums text-ink">
                      {selected.pengeluaran.nominal !== null
                        ? formatRupiah(selected.pengeluaran.nominal)
                        : "—"}
                    </div>
                  </div>
                  <div>
                    <span className="text-muted">Tanggal / Penerima</span>
                    <div className="text-ink">
                      {selected.pengeluaran.tanggal ?? "—"} · {selected.pengeluaran.penerima ?? "—"}
                    </div>
                  </div>
                  <div className="sm:col-span-3">
                    <span className="text-muted">Keterangan: </span>
                    <span className="text-ink">{selected.pengeluaran.keterangan ?? "—"}</span>
                  </div>
                </div>
              ) : null}

              {/* Viewer Berkas */}
              <div className="flex h-72 items-center justify-center overflow-auto rounded-[10px] border border-line bg-canvas p-2">
                {!previewUrl ? (
                  <span className="font-mono text-xs text-muted">
                    Memuat tautan aman bertanda tangan…
                  </span>
                ) : selected.mime_type === "application/pdf" ? (
                  <iframe
                    src={previewUrl}
                    title={selected.original_filename}
                    className="h-full w-full rounded-[6px]"
                  />
                ) : (
                  <img
                    src={previewUrl}
                    alt={selected.original_filename}
                    style={{
                      transform: `scale(${zoom}) rotate(${rotation}deg)`,
                      transition: "transform 150ms ease",
                    }}
                    className="max-h-full max-w-full object-contain"
                  />
                )}
              </div>

              {/* Form Keputusan Verifikasi */}
              <div className="space-y-3 border-t border-line pt-4">
                <div>
                  <label
                    htmlFor="ver-catatan"
                    className="mb-1 block text-xs font-semibold text-ink"
                  >
                    Catatan Verifikasi (wajib ≥ 5 karakter untuk Tidak Valid / Perlu Klarifikasi)
                  </label>
                  <textarea
                    id="ver-catatan"
                    rows={2}
                    value={catatan}
                    onChange={(e) => setCatatan(e.target.value)}
                    placeholder="Tulis catatan hasil pemeriksaan nota/invoice…"
                    className="kopdes-input w-full text-xs"
                  />
                </div>
                <div className="flex items-start gap-2 rounded-[8px] border border-[#E2CCA4] bg-[#F7ECD9]/60 px-3 py-2 text-[11px] text-[#714A10]">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    Menandai <strong>Tidak Valid</strong> otomatis membuat anomali{" "}
                    <code>BUKTI_TIDAK_VALID</code> (keparahan <strong>TINGGI</strong>), mengirim
                    notifikasi ke Pengurus &amp; Pemerintah, serta menurunkan skor kepatuhan.
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleVerify("VALID")}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#2F4F2B] px-4 py-2 text-xs font-semibold text-[#F6F1E9] hover:opacity-90 disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> Valid
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleVerify("PERLU_KLARIFIKASI")}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#BDD0D9] bg-[#E3ECF0] px-4 py-2 text-xs font-semibold text-[#284958] hover:opacity-90 disabled:opacity-50"
                  >
                    <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" /> Perlu Klarifikasi
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleVerify("TIDAK_VALID")}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-brand px-4 py-2 text-xs font-semibold text-[#F6F1E9] hover:opacity-90 disabled:opacity-50"
                  >
                    <XCircle className="h-3.5 w-3.5" aria-hidden="true" /> Tidak Valid
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
