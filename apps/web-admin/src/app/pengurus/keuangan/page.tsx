"use client";

import {
  JENIS_BUKTI_VALUES,
  type JenisBukti,
  KATEGORI_PENGELUARAN_VALUES,
  type KategoriPengeluaran,
  SUMBER_BAYAR_VALUES,
  type SumberBayar,
  type SumberPemasukan,
} from "@kopdes/shared/enums";
import { formatRupiah } from "@kopdes/shared/format";
import { Eye, FileDown, Plus, RotateCcw, Upload } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { AppShell } from "../../../components/AppShell.tsx";
import {
  KATEGORI_PENGELUARAN_LABELS,
  SUMBER_PEMASUKAN_LABELS,
  StatusBuktiBadge,
  VerifikasiBuktiBadge,
  getCurrentPeriodeClient,
} from "../../../components/Badges.tsx";
import { ModalDialog } from "../../../components/ModalDialog.tsx";
import { TableRegion } from "../../../components/TableRegion.tsx";
import { ApiClientError, apiRequest } from "../../../lib/api.ts";
import type { PemasukanDto, PengeluaranDto } from "../../../lib/types.ts";

const MANUAL_SUMBER_PEMASUKAN: Array<Exclude<SumberPemasukan, "PENJUALAN_POS">> = [
  "SIMPANAN_ANGGOTA",
  "MODAL_HIBAH",
  "LAINNYA",
];

export default function PengurusKeuanganPage() {
  const [tab, setTab] = useState<"pemasukan" | "pengeluaran">("pengeluaran");
  const [periode, setPeriode] = useState(getCurrentPeriodeClient);
  const [pemasukan, setPemasukan] = useState<PemasukanDto[]>([]);
  const [pengeluaran, setPengeluaran] = useState<PengeluaranDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Modal tambah pemasukan
  const [openAddPem, setOpenAddPem] = useState(false);
  const [pemSumber, setPemSumber] =
    useState<Exclude<SumberPemasukan, "PENJUALAN_POS">>("MODAL_HIBAH");
  const [pemNominal, setPemNominal] = useState("");
  const [pemTanggal, setPemTanggal] = useState(() => new Date().toISOString().slice(0, 10));
  const [pemKet, setPemKet] = useState("");

  // Modal tambah pengeluaran
  const [openAddPeng, setOpenAddPeng] = useState(false);
  const [pengKat, setPengKat] = useState<KategoriPengeluaran>("OPERASIONAL");
  const [pengNominal, setPengNominal] = useState("");
  const [pengTanggal, setPengTanggal] = useState(() => new Date().toISOString().slice(0, 10));
  const [pengPenerima, setPengPenerima] = useState("");
  const [pengKet, setPengKet] = useState("");
  const [pengSumberBayar, setPengSumberBayar] = useState<SumberBayar>("TRANSFER_PUSAT");

  // Modal koreksi BR-01
  const [koreksiTarget, setKoreksiTarget] = useState<{
    kind: "pemasukan" | "pengeluaran";
    id: string;
    nominalAsal: number;
    keterangan: string;
  } | null>(null);
  const [korNominal, setKorNominal] = useState("");
  const [korAlasan, setKorAlasan] = useState("");

  // Modal upload bukti
  const [uploadTarget, setUploadTarget] = useState<PengeluaranDto | null>(null);
  const [buktiJenis, setBuktiJenis] = useState<JenisBukti>("NOTA");
  const [buktiFile, setBuktiFile] = useState<File | null>(null);

  // Pratinjau bukti
  const [previewInfo, setPreviewInfo] = useState<{
    url: string;
    mime: string;
    name: string;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formErr, setFormErr] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [pemRes, pengRes] = await Promise.all([
        apiRequest<PemasukanDto[]>("/keuangan/pemasukan?limit=50"),
        apiRequest<PengeluaranDto[]>("/keuangan/pengeluaran?limit=50"),
      ]);
      setPemasukan(pemRes.data);
      setPengeluaran(pengRes.data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Gagal memuat data keuangan.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleAddPemasukan = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFormErr(null);
    try {
      await apiRequest("/keuangan/pemasukan", {
        method: "POST",
        body: {
          sumber: pemSumber,
          nominal: Number(pemNominal),
          tanggal: pemTanggal,
          keterangan: pemKet.trim(),
        },
      });
      setOpenAddPem(false);
      setPemNominal("");
      setPemKet("");
      await loadData();
    } catch (err) {
      setFormErr(err instanceof ApiClientError ? err.message : "Gagal menyimpan pemasukan.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddPengeluaran = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFormErr(null);
    try {
      await apiRequest("/keuangan/pengeluaran", {
        method: "POST",
        body: {
          kategori: pengKat,
          nominal: Number(pengNominal),
          tanggal: pengTanggal,
          penerima: pengPenerima.trim() || null,
          keterangan: pengKet.trim(),
          sumber_bayar: pengSumberBayar,
        },
      });
      setOpenAddPeng(false);
      setPengNominal("");
      setPengPenerima("");
      setPengKet("");
      await loadData();
    } catch (err) {
      setFormErr(err instanceof ApiClientError ? err.message : "Gagal menyimpan pengeluaran.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleKoreksi = async (e: FormEvent) => {
    e.preventDefault();
    if (!koreksiTarget) return;
    setSubmitting(true);
    setFormErr(null);
    try {
      await apiRequest(`/keuangan/${koreksiTarget.kind}/${koreksiTarget.id}/koreksi`, {
        method: "POST",
        body: {
          nominal_koreksi: Number(korNominal),
          alasan: korAlasan.trim(),
        },
      });
      setKoreksiTarget(null);
      setKorNominal("");
      setKorAlasan("");
      await loadData();
    } catch (err) {
      setFormErr(err instanceof ApiClientError ? err.message : "Gagal mencatat koreksi.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleUploadBukti = async (e: FormEvent) => {
    e.preventDefault();
    if (!uploadTarget || !buktiFile) return;
    setSubmitting(true);
    setFormErr(null);
    try {
      const fd = new FormData();
      fd.append("file", buktiFile);
      fd.append("jenis", buktiJenis);
      fd.append("pengeluaran_id", uploadTarget.id);
      await apiRequest("/keuangan/bukti/upload", { method: "POST", body: fd });
      setUploadTarget(null);
      setBuktiFile(null);
      await loadData();
    } catch (err) {
      setFormErr(err instanceof ApiClientError ? err.message : "Gagal mengunggah bukti.");
    } finally {
      setSubmitting(false);
    }
  };

  const openBuktiPreview = async (buktiId: string, mime: string, name: string) => {
    const res = await apiRequest<{ url: string }>(`/keuangan/bukti/${buktiId}/download-token`, {
      method: "POST",
      body: { disposition: "inline" },
    });
    setPreviewInfo({ url: res.data.url, mime, name });
  };

  return (
    <AppShell
      title="Pemasukan, Pengeluaran & Bukti"
      subtitle="Catat arus kas manual, unggah foto/PDF bukti transaksi (maks 5 MB), lakukan koreksi transparan, dan ekspor rekap Kopdes."
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <input
            aria-label="Periode ekspor"
            type="month"
            value={periode}
            onChange={(e) => setPeriode(e.target.value)}
            className="kopdes-input bg-card font-mono text-xs"
          />
          <a
            href={`/api/v1/internal/laporan/export?jenis=keuangan&format=csv&periode=${periode}`}
            target="_blank"
            rel="noopener noreferrer"
            className="kopdes-btn-secondary text-xs"
          >
            <FileDown className="h-3.5 w-3.5" aria-hidden="true" /> CSV
          </a>
          <a
            href={`/api/v1/internal/laporan/export?jenis=keuangan&format=pdf&periode=${periode}`}
            target="_blank"
            rel="noopener noreferrer"
            className="kopdes-btn-secondary text-xs"
          >
            <FileDown className="h-3.5 w-3.5" aria-hidden="true" /> PDF
          </a>
          <a
            href={`/api/v1/internal/laporan/export?jenis=keuangan&format=xlsx&periode=${periode}`}
            target="_blank"
            rel="noopener noreferrer"
            className="kopdes-btn-secondary text-xs"
          >
            <FileDown className="h-3.5 w-3.5" aria-hidden="true" /> XLSX
          </a>
          <button
            type="button"
            onClick={() => {
              setFormErr(null);
              if (tab === "pemasukan") setOpenAddPem(true);
              else setOpenAddPeng(true);
            }}
            className="kopdes-btn-primary text-xs"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            {tab === "pemasukan" ? "Catat Pemasukan" : "Catat Pengeluaran"}
          </button>
        </div>
      }
    >
      {error ? (
        <div className="mb-4 rounded-[10px] border border-[#E3BFB6] bg-[#F5E2DD] px-4 py-3 text-xs text-[#8A2C1C]">
          {error}
        </div>
      ) : null}

      <div
        role="tablist"
        aria-label="Tab keuangan koperasi"
        className="mb-5 flex gap-1 overflow-x-auto border-b border-line"
      >
        {(
          [
            { key: "pengeluaran", label: `Pengeluaran (${pengeluaran.length})` },
            { key: "pemasukan", label: `Pemasukan (${pemasukan.length})` },
          ] as const
        ).map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={`relative shrink-0 cursor-pointer px-4 py-2.5 text-sm font-medium transition ${
              tab === t.key ? "text-ink" : "text-muted hover:text-ink"
            }`}
          >
            {t.label}
            {tab === t.key ? (
              <span className="absolute right-0 bottom-0 left-0 border-b-[2.5px] border-brand" />
            ) : null}
          </button>
        ))}
      </div>

      {tab === "pengeluaran" ? (
        <TableRegion labelledBy="pengeluaran-caption">
          <table className="kopdes-table">
            <caption id="pengeluaran-caption" className="visually-hidden">
              Daftar pengeluaran koperasi
            </caption>
            <thead>
              <tr>
                <th>Tanggal</th>
                <th>Kategori &amp; Keterangan</th>
                <th>Nominal</th>
                <th>Bukti &amp; Verifikasi</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-xs text-muted">
                    Memuat data pengeluaran…
                  </td>
                </tr>
              ) : pengeluaran.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-xs text-muted">
                    Belum ada pengeluaran tercatat.
                  </td>
                </tr>
              ) : (
                pengeluaran.map((p) => (
                  <tr key={p.id}>
                    <td data-label="Tanggal" className="font-mono text-xs tabular-nums text-muted">
                      {p.tanggal}
                    </td>
                    <td data-label="Keterangan">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-ink">
                          {KATEGORI_PENGELUARAN_LABELS[p.kategori]}
                        </span>
                        {p.entri_koreksi ? (
                          <span className="rounded-full bg-[#F7ECD9] px-2 py-0.5 text-[10px] font-semibold text-[#714A10]">
                            Koreksi
                          </span>
                        ) : null}
                        {p.memiliki_koreksi ? (
                          <span className="rounded-full border border-line bg-elevated px-2 py-0.5 text-[10px] text-muted">
                            Dikoreksi
                          </span>
                        ) : null}
                      </div>
                      <div className="text-xs text-muted">{p.keterangan}</div>
                      {p.penerima ? (
                        <div className="text-[11px] text-subtle">Penerima: {p.penerima}</div>
                      ) : null}
                    </td>
                    <td
                      data-label="Nominal"
                      className={`font-mono text-xs font-semibold tabular-nums ${
                        p.nominal < 0 ? "text-[#2F4F2B]" : "text-ink"
                      }`}
                    >
                      {formatRupiah(p.nominal)}
                    </td>
                    <td data-label="Bukti">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusBuktiBadge status={p.status_bukti} />
                        {p.status_verifikasi_terbaru ? (
                          <VerifikasiBuktiBadge status={p.status_verifikasi_terbaru} />
                        ) : null}
                        {p.bukti[0] ? (
                          <button
                            type="button"
                            onClick={() => {
                              const first = p.bukti[0];
                              if (first) {
                                void openBuktiPreview(
                                  first.id,
                                  first.mime_type,
                                  first.original_filename,
                                );
                              }
                            }}
                            className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-brand hover:underline"
                          >
                            <Eye className="h-3.5 w-3.5" /> Lihat
                          </button>
                        ) : null}
                      </div>
                    </td>
                    <td data-label="Aksi">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {!p.entri_koreksi ? (
                          <button
                            type="button"
                            onClick={() => {
                              setUploadTarget(p);
                              setBuktiFile(null);
                              setFormErr(null);
                            }}
                            className="kopdes-btn-secondary px-2.5 py-1 text-xs"
                          >
                            <Upload className="h-3 w-3" /> Unggah Bukti
                          </button>
                        ) : null}
                        {!p.entri_koreksi ? (
                          <button
                            type="button"
                            onClick={() => {
                              setKoreksiTarget({
                                kind: "pengeluaran",
                                id: p.id,
                                nominalAsal: p.nominal,
                                keterangan: p.keterangan,
                              });
                              setKorNominal(String(-p.nominal));
                              setKorAlasan("");
                              setFormErr(null);
                            }}
                            className="kopdes-btn-secondary px-2.5 py-1 text-xs"
                          >
                            <RotateCcw className="h-3 w-3" /> Koreksi
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </TableRegion>
      ) : (
        <TableRegion labelledBy="pemasukan-caption">
          <table className="kopdes-table">
            <caption id="pemasukan-caption" className="visually-hidden">
              Daftar pemasukan koperasi
            </caption>
            <thead>
              <tr>
                <th>Tanggal</th>
                <th>Sumber &amp; Keterangan</th>
                <th>Nominal</th>
                <th>Dicatat Oleh</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-xs text-muted">
                    Memuat data pemasukan…
                  </td>
                </tr>
              ) : pemasukan.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-xs text-muted">
                    Belum ada pemasukan tercatat.
                  </td>
                </tr>
              ) : (
                pemasukan.map((p) => (
                  <tr key={p.id}>
                    <td data-label="Tanggal" className="font-mono text-xs tabular-nums text-muted">
                      {p.tanggal}
                    </td>
                    <td data-label="Keterangan">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-ink">
                          {SUMBER_PEMASUKAN_LABELS[p.sumber]}
                        </span>
                        {p.entri_koreksi ? (
                          <span className="rounded-full bg-[#F7ECD9] px-2 py-0.5 text-[10px] font-semibold text-[#714A10]">
                            Koreksi
                          </span>
                        ) : null}
                        {p.memiliki_koreksi ? (
                          <span className="rounded-full border border-line bg-elevated px-2 py-0.5 text-[10px] text-muted">
                            Dikoreksi
                          </span>
                        ) : null}
                      </div>
                      <div className="text-xs text-muted">{p.keterangan}</div>
                    </td>
                    <td
                      data-label="Nominal"
                      className={`font-mono text-xs font-semibold tabular-nums ${
                        p.nominal < 0 ? "text-brand" : "text-[#2F4F2B]"
                      }`}
                    >
                      {formatRupiah(p.nominal)}
                    </td>
                    <td data-label="Dicatat Oleh" className="text-xs text-muted">
                      {p.dibuat_oleh_nama}
                    </td>
                    <td data-label="Aksi">
                      {!p.entri_koreksi ? (
                        <button
                          type="button"
                          onClick={() => {
                            setKoreksiTarget({
                              kind: "pemasukan",
                              id: p.id,
                              nominalAsal: p.nominal,
                              keterangan: p.keterangan,
                            });
                            setKorNominal(String(-p.nominal));
                            setKorAlasan("");
                            setFormErr(null);
                          }}
                          className="kopdes-btn-secondary px-2.5 py-1 text-xs"
                        >
                          <RotateCcw className="h-3 w-3" /> Koreksi
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </TableRegion>
      )}

      {/* Modal Tambah Pemasukan */}
      <ModalDialog
        open={openAddPem}
        onClose={() => setOpenAddPem(false)}
        title="Catat Pemasukan Manual"
        description="Pemasukan dari penjualan POS dicatat otomatis. Gunakan form ini untuk simpanan anggota, hibah, atau sumber lain."
      >
        <form onSubmit={handleAddPemasukan} className="space-y-4">
          {formErr ? (
            <div className="rounded-[8px] border border-[#E3BFB6] bg-[#F5E2DD] p-3 text-xs text-[#8A2C1C]">
              {formErr}
            </div>
          ) : null}
          <div>
            <label htmlFor="pem-sumber" className="mb-1 block text-xs font-semibold text-ink">
              Sumber Pemasukan
            </label>
            <select
              id="pem-sumber"
              value={pemSumber}
              onChange={(e) =>
                setPemSumber(e.target.value as Exclude<SumberPemasukan, "PENJUALAN_POS">)
              }
              className="kopdes-input w-full"
            >
              {MANUAL_SUMBER_PEMASUKAN.map((s) => (
                <option key={s} value={s}>
                  {SUMBER_PEMASUKAN_LABELS[s]}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="pem-nom" className="mb-1 block text-xs font-semibold text-ink">
                Nominal (Rp)
              </label>
              <input
                id="pem-nom"
                type="number"
                required
                min={1}
                value={pemNominal}
                onChange={(e) => setPemNominal(e.target.value)}
                className="kopdes-input w-full tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="pem-tgl" className="mb-1 block text-xs font-semibold text-ink">
                Tanggal
              </label>
              <input
                id="pem-tgl"
                type="date"
                required
                value={pemTanggal}
                onChange={(e) => setPemTanggal(e.target.value)}
                className="kopdes-input w-full"
              />
            </div>
          </div>
          <div>
            <label htmlFor="pem-ket" className="mb-1 block text-xs font-semibold text-ink">
              Keterangan
            </label>
            <textarea
              id="pem-ket"
              required
              minLength={3}
              rows={2}
              value={pemKet}
              onChange={(e) => setPemKet(e.target.value)}
              className="kopdes-input w-full"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setOpenAddPem(false)}
              className="kopdes-btn-secondary"
            >
              Batal
            </button>
            <button type="submit" disabled={submitting} className="kopdes-btn-primary">
              {submitting ? "Menyimpan…" : "Simpan Pemasukan"}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Modal Tambah Pengeluaran */}
      <ModalDialog
        open={openAddPeng}
        onClose={() => setOpenAddPeng(false)}
        title="Catat Pengeluaran Baru"
        description="Pengeluaran tanpa bukti otomatis berstatus 'Tanpa Bukti' (BR-11). Segera unggah foto nota/invoice setelah menyimpan."
      >
        <form onSubmit={handleAddPengeluaran} className="space-y-4">
          {formErr ? (
            <div className="rounded-[8px] border border-[#E3BFB6] bg-[#F5E2DD] p-3 text-xs text-[#8A2C1C]">
              {formErr}
            </div>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="peng-kat" className="mb-1 block text-xs font-semibold text-ink">
                Kategori
              </label>
              <select
                id="peng-kat"
                value={pengKat}
                onChange={(e) => setPengKat(e.target.value as KategoriPengeluaran)}
                className="kopdes-input w-full"
              >
                {KATEGORI_PENGELUARAN_VALUES.map((k) => (
                  <option key={k} value={k}>
                    {KATEGORI_PENGELUARAN_LABELS[k]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="peng-sumber" className="mb-1 block text-xs font-semibold text-ink">
                Sumber Dana
              </label>
              <select
                id="peng-sumber"
                value={pengSumberBayar}
                onChange={(e) => setPengSumberBayar(e.target.value as SumberBayar)}
                className="kopdes-input w-full"
              >
                {SUMBER_BAYAR_VALUES.map((s) => (
                  <option key={s} value={s}>
                    {s === "LACI_KASIR" ? "Kas Laci Kasir" : "Transfer / Kas Pusat"}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="peng-nom" className="mb-1 block text-xs font-semibold text-ink">
                Nominal (Rp)
              </label>
              <input
                id="peng-nom"
                type="number"
                required
                min={1}
                value={pengNominal}
                onChange={(e) => setPengNominal(e.target.value)}
                className="kopdes-input w-full tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="peng-tgl" className="mb-1 block text-xs font-semibold text-ink">
                Tanggal
              </label>
              <input
                id="peng-tgl"
                type="date"
                required
                value={pengTanggal}
                onChange={(e) => setPengTanggal(e.target.value)}
                className="kopdes-input w-full"
              />
            </div>
          </div>
          <div>
            <label htmlFor="peng-penerima" className="mb-1 block text-xs font-semibold text-ink">
              Penerima / Rekanan (opsional)
            </label>
            <input
              id="peng-penerima"
              type="text"
              value={pengPenerima}
              onChange={(e) => setPengPenerima(e.target.value)}
              className="kopdes-input w-full"
            />
          </div>
          <div>
            <label htmlFor="peng-ket" className="mb-1 block text-xs font-semibold text-ink">
              Keterangan
            </label>
            <textarea
              id="peng-ket"
              required
              minLength={3}
              rows={2}
              value={pengKet}
              onChange={(e) => setPengKet(e.target.value)}
              className="kopdes-input w-full"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setOpenAddPeng(false)}
              className="kopdes-btn-secondary"
            >
              Batal
            </button>
            <button type="submit" disabled={submitting} className="kopdes-btn-primary">
              {submitting ? "Menyimpan…" : "Simpan Pengeluaran"}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Modal Koreksi BR-01 */}
      <ModalDialog
        open={Boolean(koreksiTarget)}
        onClose={() => setKoreksiTarget(null)}
        title="Buat Entri Koreksi (BR-01)"
        description={`Entri asli (${formatRupiah(koreksiTarget?.nominalAsal ?? 0)}) tidak dihapus. Masukkan nominal penyesuaian (negatif untuk mengurangi/membalik).`}
      >
        <form onSubmit={handleKoreksi} className="space-y-4">
          {formErr ? (
            <div className="rounded-[8px] border border-[#E3BFB6] bg-[#F5E2DD] p-3 text-xs text-[#8A2C1C]">
              {formErr}
            </div>
          ) : null}
          <div>
            <label htmlFor="kor-nom" className="mb-1 block text-xs font-semibold text-ink">
              Nominal Koreksi (Rp, boleh negatif)
            </label>
            <input
              id="kor-nom"
              type="number"
              required
              value={korNominal}
              onChange={(e) => setKorNominal(e.target.value)}
              className="kopdes-input w-full tabular-nums"
            />
          </div>
          <div>
            <label htmlFor="kor-alasan" className="mb-1 block text-xs font-semibold text-ink">
              Alasan Koreksi (minimal 5 karakter)
            </label>
            <textarea
              id="kor-alasan"
              required
              minLength={5}
              rows={3}
              value={korAlasan}
              onChange={(e) => setKorAlasan(e.target.value)}
              className="kopdes-input w-full"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setKoreksiTarget(null)}
              className="kopdes-btn-secondary"
            >
              Batal
            </button>
            <button type="submit" disabled={submitting} className="kopdes-btn-primary">
              {submitting ? "Menyimpan…" : "Simpan Koreksi"}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Modal Upload Bukti <= 5 MB */}
      <ModalDialog
        open={Boolean(uploadTarget)}
        onClose={() => setUploadTarget(null)}
        title="Unggah Bukti Transaksi"
        description="Format JPEG, PNG, WebP, atau PDF maksimal 5 MB. Berkas divalidasi magic bytes & disimpan aman."
      >
        <form onSubmit={handleUploadBukti} className="space-y-4">
          {formErr ? (
            <div className="rounded-[8px] border border-[#E3BFB6] bg-[#F5E2DD] p-3 text-xs text-[#8A2C1C]">
              {formErr}
            </div>
          ) : null}
          <div>
            <label htmlFor="up-jenis" className="mb-1 block text-xs font-semibold text-ink">
              Jenis Bukti
            </label>
            <select
              id="up-jenis"
              value={buktiJenis}
              onChange={(e) => setBuktiJenis(e.target.value as JenisBukti)}
              className="kopdes-input w-full"
            >
              {JENIS_BUKTI_VALUES.map((j) => (
                <option key={j} value={j}>
                  {j}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="up-file" className="mb-1 block text-xs font-semibold text-ink">
              Berkas Bukti (≤ 5 MB)
            </label>
            <input
              id="up-file"
              type="file"
              required
              accept="image/jpeg,image/png,image/webp,application/pdf"
              onChange={(e) => setBuktiFile(e.target.files?.[0] ?? null)}
              className="kopdes-input w-full text-xs"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setUploadTarget(null)}
              className="kopdes-btn-secondary"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting || !buktiFile}
              className="kopdes-btn-primary"
            >
              {submitting ? "Mengunggah…" : "Unggah Bukti"}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Modal Pratinjau Bukti */}
      <ModalDialog
        open={Boolean(previewInfo)}
        onClose={() => setPreviewInfo(null)}
        title={previewInfo?.name ?? "Pratinjau Bukti"}
        maxWidthClass="max-w-3xl"
      >
        {previewInfo ? (
          previewInfo.mime === "application/pdf" ? (
            <iframe
              src={previewInfo.url}
              title={previewInfo.name}
              className="h-[65vh] w-full rounded-[8px] border border-line"
            />
          ) : (
            <img
              src={previewInfo.url}
              alt={previewInfo.name}
              className="max-h-[65vh] w-full rounded-[8px] border border-line object-contain bg-canvas"
            />
          )
        ) : null}
      </ModalDialog>
    </AppShell>
  );
}
