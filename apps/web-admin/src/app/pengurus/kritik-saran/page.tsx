"use client";

import type { KategoriKritik, StatusKritik } from "@kopdes/shared/enums";
import { KATEGORI_KRITIK_VALUES } from "@kopdes/shared/enums";
import { formatTanggalKopdes } from "@kopdes/shared/format";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  MessageSquare,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { AppShell } from "../../../components/AppShell.tsx";
import { ApiClientError, apiRequest } from "../../../lib/api.ts";
import type { KritikRingkasanDto, KritikSaranInternalDto } from "../../../lib/types.ts";

const KATEGORI_LABELS: Record<KategoriKritik, string> = {
  HARGA: "Harga Barang",
  KUALITAS_BARANG: "Kualitas Barang",
  PELAYANAN: "Pelayanan",
  STOK: "Ketersediaan Stok",
  LAINNYA: "Lainnya",
};

function KritikStatusPill({ status }: { status: StatusKritik }) {
  const cfg = {
    BARU: {
      label: "Baru",
      cls: "border-[#E3BFB6] bg-[#F5E2DD] text-[#8A2C1C]",
      dot: "bg-[#B8432E]",
    },
    DITINJAU: {
      label: "Ditinjau",
      cls: "border-[#BDD0D9] bg-[#E3ECF0] text-[#284958]",
      dot: "bg-[#5B8292]",
    },
    SELESAI: {
      label: "Selesai",
      cls: "border-[#C2D3BE] bg-[#E6EDE4] text-[#2F4F2B]",
      dot: "bg-[#5E7E57]",
    },
  }[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${cfg.cls}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${cfg.dot}`} aria-hidden="true" />
      {cfg.label}
    </span>
  );
}

export default function PengurusKritikSaranPage() {
  const [items, setItems] = useState<KritikSaranInternalDto[]>([]);
  const [ringkasan, setRingkasan] = useState<KritikRingkasanDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<"ALL" | StatusKritik>("ALL");
  const [kategoriFilter, setKategoriFilter] = useState<"ALL" | KategoriKritik>("ALL");
  const [searchInput, setSearchInput] = useState("");
  const [queryQ, setQueryQ] = useState("");

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [replyStatus, setReplyStatus] = useState<"DITINJAU" | "SELESAI">("DITINJAU");
  const [replyText, setReplyText] = useState("");
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const selected = items.find((i) => i.id === selectedId) ?? items[0] ?? null;

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ limit: "50" });
      if (statusFilter !== "ALL") qs.set("status", statusFilter);
      if (kategoriFilter !== "ALL") qs.set("kategori", kategoriFilter);
      if (queryQ) qs.set("q", queryQ);

      const res = await apiRequest<KritikSaranInternalDto[]>(`/kritik-saran?${qs.toString()}`);
      setItems(res.data);
      const meta = res.meta as { ringkasan?: KritikRingkasanDto };
      if (meta.ringkasan) setRingkasan(meta.ringkasan);
      if (res.data.length > 0) {
        setSelectedId((prev) =>
          prev && res.data.some((d) => d.id === prev) ? prev : (res.data[0]?.id ?? null),
        );
      } else {
        setSelectedId(null);
      }
    } catch (ex) {
      setFeedback({
        type: "err",
        text: ex instanceof ApiClientError ? ex.message : "Gagal memuat daftar kritik & saran.",
      });
    } finally {
      setLoading(false);
    }
  }, [statusFilter, kategoriFilter, queryQ]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!selected) return;
    setReplyStatus(selected.status === "SELESAI" ? "SELESAI" : "DITINJAU");
    setReplyText(selected.tanggapan ?? "");
  }, [selected]);

  const handleReplySubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    const trimmed = replyText.trim();
    const minLen = replyStatus === "SELESAI" ? 10 : 5;
    if (trimmed.length < minLen) {
      setFeedback({
        type: "err",
        text: `Tanggapan minimal ${minLen} karakter untuk status ${replyStatus}.`,
      });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      await apiRequest(`/kritik-saran/${selected.id}/tanggapi`, {
        method: "PATCH",
        body: { status: replyStatus, tanggapan: trimmed },
      });
      setFeedback({
        type: "ok",
        text: `Tanggapan untuk tiket ${selected.tracking_code} berhasil disimpan (${replyStatus}). Warga kini dapat melihat balasan lewat halaman pelacakan tiket.`,
      });
      await loadData();
    } catch (ex) {
      setFeedback({
        type: "err",
        text: ex instanceof ApiClientError ? ex.message : "Gagal menyimpan tanggapan.",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppShell
      title="Kritik & Saran Warga"
      subtitle="Tinjau dan balas masukan masyarakat yang masuk melalui portal publik atau pemindaian QR struk belanja Kopdes Anda."
      actions={
        <button
          type="button"
          onClick={() => void loadData()}
          disabled={loading}
          className="kopdes-btn-ghost text-xs"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
            aria-hidden="true"
          />
          Muat Ulang
        </button>
      }
    >
      {/* Ringkasan KPI */}
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-[12px] border border-line bg-card p-5">
          <div className="font-mono text-[11px] text-muted">Menunggu (Baru)</div>
          <div className="font-display mt-2 text-4xl tabular-nums text-[#8A2C1C]">
            {ringkasan ? ringkasan.baru : "—"}
          </div>
        </div>
        <div className="rounded-[12px] border border-line bg-card p-5">
          <div className="font-mono text-[11px] text-muted">Sedang Ditinjau</div>
          <div className="font-display mt-2 text-4xl tabular-nums text-[#284958]">
            {ringkasan ? ringkasan.ditinjau : "—"}
          </div>
        </div>
        <div className="rounded-[12px] border border-line bg-card p-5">
          <div className="font-mono text-[11px] text-muted">Selesai Ditanggapi</div>
          <div className="font-display mt-2 text-4xl tabular-nums text-[#2F4F2B]">
            {ringkasan ? ringkasan.selesai : "—"}
          </div>
        </div>
        <div className="rounded-[12px] border border-line bg-card p-5">
          <div className="font-mono text-[11px] text-muted">Rata-rata Respons</div>
          <div className="font-display mt-2 text-4xl tabular-nums text-ink">
            {ringkasan?.rata_rata_respons_jam !== null &&
            ringkasan?.rata_rata_respons_jam !== undefined
              ? `${ringkasan.rata_rata_respons_jam} jam`
              : "—"}
          </div>
        </div>
      </div>

      {feedback ? (
        <div
          role={feedback.type === "err" ? "alert" : "status"}
          className={`mb-5 flex items-start gap-2 rounded-[10px] px-4 py-3 text-xs ${
            feedback.type === "err" ? "kopdes-alert-error" : "kopdes-alert-success"
          }`}
        >
          {feedback.type === "err" ? (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span>{feedback.text}</span>
        </div>
      ) : null}

      {/* Filter bar */}
      <search className="mb-5 rounded-[10px] border border-line bg-card p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setQueryQ(searchInput.trim());
          }}
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_180px_200px_auto]"
        >
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-subtle"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Cari kode tiket (KRS-...) atau isi pesan…"
              aria-label="Cari kritik dan saran"
              className="kopdes-input pl-9 text-xs"
            />
          </div>
          <select
            aria-label="Filter status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as "ALL" | StatusKritik)}
            className="kopdes-input text-xs"
          >
            <option value="ALL">Semua status</option>
            <option value="BARU">Baru</option>
            <option value="DITINJAU">Ditinjau</option>
            <option value="SELESAI">Selesai</option>
          </select>
          <select
            aria-label="Filter kategori"
            value={kategoriFilter}
            onChange={(e) => setKategoriFilter(e.target.value as "ALL" | KategoriKritik)}
            className="kopdes-input text-xs"
          >
            <option value="ALL">Semua kategori</option>
            {KATEGORI_KRITIK_VALUES.map((k) => (
              <option key={k} value={k}>
                {KATEGORI_LABELS[k]}
              </option>
            ))}
          </select>
          <button type="submit" className="kopdes-btn-primary text-xs">
            Terapkan
          </button>
        </form>
      </search>

      {/* Split-pane daftar & panel tanggapan */}
      <div className="grid gap-6 lg:grid-cols-[400px_1fr]">
        <div className="space-y-2.5">
          {loading && items.length === 0 ? (
            <div className="rounded-[12px] border border-line bg-card p-8 text-center text-xs text-muted">
              Memuat masukan masyarakat…
            </div>
          ) : items.length === 0 ? (
            <div className="rounded-[12px] border border-line bg-card p-8 text-center">
              <MessageSquare className="mx-auto h-7 w-7 text-subtle" aria-hidden="true" />
              <p className="mt-3 text-sm font-semibold text-ink">Belum ada kritik &amp; saran</p>
              <p className="mt-1 text-xs text-muted">
                Masukan warga dari halaman publik Kopdes Anda akan muncul di sini.
              </p>
            </div>
          ) : (
            items.map((item) => {
              const active = selected?.id === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(item.id);
                    setFeedback(null);
                  }}
                  className={`w-full cursor-pointer rounded-[10px] border p-4 text-left transition ${
                    active
                      ? "border-brand bg-card ring-1 ring-brand/25"
                      : "border-line bg-card/75 hover:border-line-strong hover:bg-card"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-semibold text-ink">
                      {item.tracking_code}
                    </span>
                    <KritikStatusPill status={item.status} />
                  </div>
                  <div className="mt-1.5 flex items-center gap-2 text-[11px] text-subtle">
                    <span className="rounded-full bg-elevated px-2 py-0.5 font-medium text-muted">
                      {KATEGORI_LABELS[item.kategori]}
                    </span>
                    <span className="font-mono">
                      {formatTanggalKopdes(item.created_at, "Asia/Jakarta", false)}
                    </span>
                  </div>
                  <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-ink">{item.pesan}</p>
                </button>
              );
            })
          )}
        </div>

        <div>
          {selected ? (
            <div className="rounded-[12px] border border-line bg-card p-6">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-semibold text-ink">
                      {selected.tracking_code}
                    </span>
                    <KritikStatusPill status={selected.status} />
                    <span className="rounded-full border border-line bg-elevated px-2.5 py-0.5 text-[11px] font-medium text-muted">
                      {KATEGORI_LABELS[selected.kategori]}
                    </span>
                  </div>
                  <p className="mt-1.5 flex items-center gap-1.5 font-mono text-[11px] text-subtle">
                    <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                    Dikirim: {formatTanggalKopdes(selected.created_at)}
                  </p>
                </div>
              </div>

              <div className="mt-4 rounded-[10px] border border-line bg-canvas p-4">
                <div className="mb-1.5 font-mono text-[10px] tracking-[0.06em] text-subtle uppercase">
                  Pesan Warga
                </div>
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink">
                  {selected.pesan}
                </p>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-line bg-elevated/55 px-4 py-3 text-xs">
                <div className="flex items-center gap-2 text-muted">
                  <UserRound className="h-4 w-4 shrink-0 text-subtle" aria-hidden="true" />
                  {selected.anonim ? (
                    <span>Pelapor anonim (tidak menyertakan identitas/kontak)</span>
                  ) : (
                    <span>
                      Pelapor: <strong className="text-ink">{selected.nama_pelapor ?? "—"}</strong>
                      {selected.kontak_pelapor ? (
                        <>
                          {" "}
                          · Kontak:{" "}
                          <span className="font-mono text-ink">{selected.kontak_pelapor}</span>
                        </>
                      ) : null}
                    </span>
                  )}
                </div>
                <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[#2F4F2B]">
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  Tersembunyi di publik (UU PDP)
                </span>
              </div>

              {selected.waktu_tanggapan ? (
                <p className="mt-4 font-mono text-[11px] text-subtle">
                  Terakhir ditanggapi: {formatTanggalKopdes(selected.waktu_tanggapan)}
                  {selected.ditanggapi_oleh_nama ? ` oleh ${selected.ditanggapi_oleh_nama}` : ""}
                </p>
              ) : null}

              <form
                onSubmit={handleReplySubmit}
                className="mt-5 space-y-4 border-t border-line pt-5"
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="reply-status"
                      className="mb-1 block text-xs font-semibold text-ink"
                    >
                      Ubah Status Tiket
                    </label>
                    <select
                      id="reply-status"
                      value={replyStatus}
                      onChange={(e) => setReplyStatus(e.target.value as "DITINJAU" | "SELESAI")}
                      className="kopdes-input text-xs"
                    >
                      <option value="DITINJAU" disabled={selected.status === "SELESAI"}>
                        DITINJAU — Sedang ditindaklanjuti
                      </option>
                      <option value="SELESAI">SELESAI — Tanggapan final</option>
                    </select>
                  </div>
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <label htmlFor="reply-text" className="text-xs font-semibold text-ink">
                      Tanggapan Resmi Pengurus (Tampil di Pelacakan Tiket Publik)
                    </label>
                    <span className="font-mono text-[10px] text-subtle tabular-nums">
                      {replyText.trim().length} / 2000
                    </span>
                  </div>
                  <textarea
                    id="reply-text"
                    rows={5}
                    required
                    minLength={replyStatus === "SELESAI" ? 10 : 5}
                    maxLength={2000}
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder="Tulis penjelasan sopan, jelas, dan langkah perbaikan yang dilakukan koperasi. Jangan menuliskan data pribadi/kontak pelapor di kolom ini."
                    className="kopdes-input min-h-[120px] resize-y text-sm leading-relaxed"
                  />
                  <p className="mt-1 text-[11px] text-subtle">
                    Jangan cantumkan nomor HP atau nama pribadi pelapor karena isi tanggapan ini
                    dapat dilihat siapa saja yang memiliki kode tiket.
                  </p>
                </div>

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="submit"
                    disabled={saving}
                    className="kopdes-btn-primary text-xs disabled:opacity-50"
                  >
                    <Send className="h-3.5 w-3.5" aria-hidden="true" />
                    {saving ? "Menyimpan…" : "Simpan & Publikasikan Tanggapan"}
                  </button>
                </div>
              </form>
            </div>
          ) : (
            <div className="rounded-[12px] border border-dashed border-line bg-card/50 p-12 text-center text-xs text-muted">
              Pilih satu tiket di sisi kiri untuk membaca detail dan menulis tanggapan.
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
