"use client";

import type { StatusAnomali } from "@kopdes/shared/enums";
import { ArrowLeft, CheckCircle2, FileText, Paperclip, Send } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { AppShell } from "../../../../components/AppShell.tsx";
import {
  DisclaimerBanner,
  JENIS_ANOMALI_LABELS,
  KeparahanBadge,
  STATUS_ANOMALI_LABELS,
  StatusAnomaliBadge,
} from "../../../../components/Badges.tsx";
import { ApiClientError, apiRequest } from "../../../../lib/api.ts";
import type { AnomaliDetailDto } from "../../../../lib/types.ts";

const NEXT_STATUS_BY_CURRENT: Record<StatusAnomali, StatusAnomali[]> = {
  BARU: ["DITINJAU", "DALAM_PEMERIKSAAN", "SELESAI_DIBENARKAN", "SELESAI_TERBUKTI"],
  DITINJAU: ["DALAM_PEMERIKSAAN", "SELESAI_DIBENARKAN", "SELESAI_TERBUKTI"],
  DALAM_PEMERIKSAAN: ["SELESAI_DIBENARKAN", "SELESAI_TERBUKTI"],
  SELESAI_DIBENARKAN: [],
  SELESAI_TERBUKTI: [],
};

export default function PemerintahAnomaliDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;

  const [detail, setDetail] = useState<AnomaliDetailDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);

  const [statusBaru, setStatusBaru] = useState<StatusAnomali>("DITINJAU");
  const [catatan, setCatatan] = useState("");
  const [kesimpulan, setKesimpulan] = useState("");
  const [lampiran, setLampiran] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const res = await apiRequest<AnomaliDetailDto>(`/anomali/${id}`);
      setDetail(res.data);
      const allowed = NEXT_STATUS_BY_CURRENT[res.data.status];
      if (allowed[0]) setStatusBaru(allowed[0]);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Gagal memuat detail anomali.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const isClosing = statusBaru === "SELESAI_DIBENARKAN" || statusBaru === "SELESAI_TERBUKTI";
  const allowedNext = detail ? NEXT_STATUS_BY_CURRENT[detail.status] : [];

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setErr(null);
    setOkMsg(null);
    if (isClosing && kesimpulan.trim().length < 10) {
      setErr("Kesimpulan akhir wajib diisi minimal 10 karakter saat menutup temuan.");
      return;
    }
    setSubmitting(true);
    try {
      if (lampiran) {
        const fd = new FormData();
        fd.append("status_baru", statusBaru);
        fd.append("catatan", catatan.trim());
        if (isClosing) fd.append("kesimpulan_akhir", kesimpulan.trim());
        fd.append("lampiran", lampiran);
        await apiRequest(`/anomali/${detail.id}/tindak-lanjut`, { method: "POST", body: fd });
      } else {
        await apiRequest(`/anomali/${detail.id}/tindak-lanjut`, {
          method: "POST",
          body: {
            status_baru: statusBaru,
            catatan: catatan.trim(),
            ...(isClosing ? { kesimpulan_akhir: kesimpulan.trim() } : {}),
          },
        });
      }
      setCatatan("");
      setKesimpulan("");
      setLampiran(null);
      setOkMsg("Tindak lanjut investigasi berhasil disimpan dan dicatat ke audit trail.");
      await loadDetail();
    } catch (ex) {
      setErr(ex instanceof ApiClientError ? ex.message : "Gagal menyimpan tindak lanjut.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppShell
      title={detail ? JENIS_ANOMALI_LABELS[detail.jenis] : "Detail Temuan Anomali"}
      subtitle={detail ? `${detail.kopdes.nama} (${detail.kopdes.kab_kota_nama})` : undefined}
      actions={
        <Link href="/pemerintah/anomali" className="kopdes-btn-secondary text-xs">
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Kembali ke Daftar
        </Link>
      }
    >
      <div className="mb-5">
        <DisclaimerBanner />
      </div>

      {err ? (
        <div
          role="alert"
          className="mb-4 rounded-[10px] border border-[#E3BFB6] bg-[#F5E2DD] px-4 py-3 text-xs text-[#8A2C1C]"
        >
          {err}
        </div>
      ) : null}
      {okMsg ? (
        <output className="mb-4 flex items-center gap-2 rounded-[10px] border border-[#C2D3BE] bg-[#E6EDE4] px-4 py-3 text-xs text-[#2F4F2B]">
          <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> {okMsg}
        </output>
      ) : null}

      {loading || !detail ? (
        <div className="rounded-[12px] border border-line bg-card p-8 text-center text-xs text-muted">
          Memuat detail temuan…
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Kolom Kiri: Ringkasan, Bukti, & Timeline */}
          <div className="space-y-5 lg:col-span-7">
            <div className="rounded-[12px] border border-line bg-card p-5 space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <KeparahanBadge keparahan={detail.keparahan} />
                <StatusAnomaliBadge status={detail.status} />
                <span className="font-mono text-[11px] text-subtle">
                  Terdeteksi: {new Date(detail.waktu_deteksi).toLocaleString("id-ID")}
                </span>
              </div>
              <h2 className="font-display text-2xl font-medium text-ink">{detail.judul}</h2>

              <div className="grid gap-3 rounded-[10px] border border-line bg-elevated/45 p-4 text-xs sm:grid-cols-3">
                <div>
                  <span className="text-muted">Nilai Terukur</span>
                  <div className="mt-0.5 font-mono font-bold tabular-nums text-ink">
                    {detail.nilai_terukur !== null
                      ? detail.nilai_terukur.toLocaleString("id-ID")
                      : "—"}
                  </div>
                </div>
                <div>
                  <span className="text-muted">Nilai Pembanding</span>
                  <div className="mt-0.5 font-mono font-bold tabular-nums text-ink">
                    {detail.nilai_pembanding !== null
                      ? detail.nilai_pembanding.toLocaleString("id-ID")
                      : "—"}
                  </div>
                </div>
                <div>
                  <span className="text-muted">Referensi Pemicu</span>
                  <div className="mt-0.5 font-mono text-ink">{detail.referensi_tipe}</div>
                </div>
              </div>

              {detail.kesimpulan_akhir ? (
                <div className="rounded-[10px] border border-[#C2D3BE] bg-[#E6EDE4]/70 p-4 text-xs text-[#2F4F2B]">
                  <strong>Kesimpulan Akhir ({detail.ditutup_oleh_nama ?? "Pemerintah"}):</strong>
                  <p className="mt-1">{detail.kesimpulan_akhir}</p>
                </div>
              ) : null}

              {detail.bukti_terkait.length > 0 ? (
                <div>
                  <h3 className="mb-2 font-mono text-[11px] font-semibold text-muted uppercase">
                    Bukti Transaksi Terkait
                  </h3>
                  <div className="space-y-2">
                    {detail.bukti_terkait.map((b) => (
                      <div
                        key={b.id}
                        className="flex items-center justify-between rounded-[8px] border border-line bg-canvas px-3 py-2 text-xs"
                      >
                        <span className="flex items-center gap-2 font-medium text-ink">
                          <FileText className="h-4 w-4 text-brand" aria-hidden="true" />
                          {b.original_filename} ({b.status_verifikasi})
                        </span>
                        <a
                          href={b.preview_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-semibold text-brand hover:underline"
                        >
                          Buka Berkas
                        </a>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              <div>
                <h3 className="mb-1.5 font-mono text-[11px] font-semibold text-muted uppercase">
                  Metadata Pemicu
                </h3>
                <pre className="max-h-48 overflow-auto rounded-[8px] border border-line bg-canvas p-3 font-mono text-[11px] text-ink">
                  {JSON.stringify(detail.metadata, null, 2)}
                </pre>
              </div>
            </div>

            {/* Timeline Tindak Lanjut */}
            <div className="rounded-[12px] border border-line bg-card p-5">
              <h3 className="font-display text-xl font-medium text-ink">
                Timeline Tindak Lanjut ({detail.tindak_lanjut.length})
              </h3>
              {detail.tindak_lanjut.length === 0 ? (
                <p className="mt-3 text-xs text-muted">
                  Belum ada catatan pemeriksaan pada temuan ini.
                </p>
              ) : (
                <div className="mt-4 space-y-3">
                  {detail.tindak_lanjut.map((tl) => (
                    <div
                      key={tl.id}
                      className="rounded-[10px] border border-line bg-elevated/35 p-3.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-ink">{tl.pengguna_nama}</span>
                        <span className="font-mono text-[10px] text-subtle">
                          {new Date(tl.waktu).toLocaleString("id-ID")}
                        </span>
                      </div>
                      <div className="mt-1 font-mono text-[11px] text-brand">
                        {STATUS_ANOMALI_LABELS[tl.status_sebelum]} →{" "}
                        {STATUS_ANOMALI_LABELS[tl.status_sesudah]}
                      </div>
                      <p className="mt-1.5 leading-relaxed text-ink">{tl.catatan}</p>
                      {tl.lampiran_url ? (
                        <a
                          href={tl.lampiran_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-2 inline-flex items-center gap-1 font-semibold text-[#284958] hover:underline"
                        >
                          <Paperclip className="h-3.5 w-3.5" aria-hidden="true" />
                          {tl.lampiran_nama ?? "Lihat Lampiran"}
                        </a>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Kolom Kanan: Form Tambah Tindak Lanjut */}
          <div className="lg:col-span-5">
            <div className="sticky top-20 rounded-[12px] border border-line bg-card p-5">
              <h3 className="font-display text-xl font-medium text-ink">Tambah Tindak Lanjut</h3>
              {allowedNext.length === 0 ? (
                <p className="mt-3 rounded-[8px] border border-line bg-elevated/50 p-3 text-xs text-muted">
                  Temuan ini telah ditutup secara permanen ({STATUS_ANOMALI_LABELS[detail.status]})
                  sesuai aturan imutabilitas BR-09.
                </p>
              ) : (
                <form onSubmit={handleSubmit} className="mt-4 space-y-4">
                  <div>
                    <label
                      htmlFor="tl-status"
                      className="mb-1 block text-xs font-semibold text-ink"
                    >
                      Ubah Status Menjadi
                    </label>
                    <select
                      id="tl-status"
                      value={statusBaru}
                      onChange={(e) => setStatusBaru(e.target.value as StatusAnomali)}
                      className="kopdes-input w-full text-xs"
                    >
                      {allowedNext.map((s) => (
                        <option key={s} value={s}>
                          {STATUS_ANOMALI_LABELS[s]}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="tl-catatan"
                      className="mb-1 block text-xs font-semibold text-ink"
                    >
                      Catatan Pemeriksaan <span className="text-brand">*</span>
                    </label>
                    <textarea
                      id="tl-catatan"
                      required
                      minLength={5}
                      rows={3}
                      value={catatan}
                      onChange={(e) => setCatatan(e.target.value)}
                      placeholder="Catat hasil klarifikasi atau temuan lapangan…"
                      className="kopdes-input w-full text-xs"
                    />
                  </div>

                  {isClosing ? (
                    <div>
                      <label
                        htmlFor="tl-kesimpulan"
                        className="mb-1 block text-xs font-semibold text-ink"
                      >
                        Kesimpulan Akhir (wajib ≥ 10 karakter) <span className="text-brand">*</span>
                      </label>
                      <textarea
                        id="tl-kesimpulan"
                        required
                        minLength={10}
                        rows={3}
                        value={kesimpulan}
                        onChange={(e) => setKesimpulan(e.target.value)}
                        placeholder="Ringkas keputusan akhir investigasi secara objektif…"
                        className="kopdes-input w-full text-xs"
                      />
                    </div>
                  ) : null}

                  <div>
                    <label
                      htmlFor="tl-lampiran"
                      className="mb-1 block text-xs font-semibold text-ink"
                    >
                      Lampiran Pemeriksaan (opsional, PDF/Gambar ≤ 5 MB)
                    </label>
                    <input
                      id="tl-lampiran"
                      type="file"
                      accept="image/jpeg,image/png,image/webp,application/pdf"
                      onChange={(e) => setLampiran(e.target.files?.[0] ?? null)}
                      className="kopdes-input w-full text-xs"
                    />
                  </div>

                  <button type="submit" disabled={submitting} className="kopdes-btn-primary w-full">
                    <Send className="h-4 w-4" aria-hidden="true" />
                    {submitting ? "Menyimpan…" : "Simpan Tindak Lanjut"}
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
