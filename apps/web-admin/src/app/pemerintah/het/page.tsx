"use client";

import { formatRupiah } from "@kopdes/shared/format";
import { CheckCircle2, Lock, Plus, Upload } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { AppShell } from "../../../components/AppShell.tsx";
import { ImportHargaCsvModal } from "../../../components/ImportHargaCsvModal.tsx";
import { ModalDialog } from "../../../components/ModalDialog.tsx";
import { TableRegion } from "../../../components/TableRegion.tsx";
import { ApiClientError, apiRequest } from "../../../lib/api.ts";
import { useAuth } from "../../../lib/auth-context.tsx";
import type { HargaReferensiDto, KomoditasReferensiDto, WilayahDto } from "../../../lib/types.ts";

export default function PemerintahHetPage() {
  const { user } = useAuth();
  const isNasional = user?.scope_level === "NASIONAL";

  const [rows, setRows] = useState<HargaReferensiDto[]>([]);
  const [komoditas, setKomoditas] = useState<KomoditasReferensiDto[]>([]);
  const [wilayah, setWilayah] = useState<WilayahDto[]>([]);
  const [loading, setLoading] = useState(true);

  const [openAdd, setOpenAdd] = useState(false);
  const [openCsv, setOpenCsv] = useState(false);
  const [komoditasId, setKomoditasId] = useState("");
  const [wilayahKode, setWilayahKode] = useState("00");
  const [tanggal, setTanggal] = useState(() => new Date().toISOString().slice(0, 10));
  const [harga, setHarga] = useState("");
  const [sumber, setSumber] = useState("Peraturan Bapanas / Kemendag");
  const [noRegulasi, setNoRegulasi] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [hRes, kRes, wRes] = await Promise.all([
        apiRequest<HargaReferensiDto[]>("/harga-referensi?jenis=HARGA_ACUAN_HET&limit=60"),
        apiRequest<KomoditasReferensiDto[]>("/komoditas-referensi?aktif=true&limit=100"),
        apiRequest<WilayahDto[]>("/wilayah"),
      ]);
      setRows(hRes.data);
      setKomoditas(kRes.data);
      setWilayah(wRes.data);
      if (kRes.data[0] && !komoditasId) setKomoditasId(kRes.data[0].id);
    } finally {
      setLoading(false);
    }
  }, [komoditasId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErr(null);
    setMsg(null);
    try {
      await apiRequest("/harga-referensi", {
        method: "POST",
        body: {
          komoditas_id: komoditasId,
          jenis: "HARGA_ACUAN_HET",
          wilayah_kode: wilayahKode,
          tanggal,
          harga: Number(harga),
          sumber: sumber.trim(),
          no_regulasi: noRegulasi.trim() || null,
        },
      });
      setOpenAdd(false);
      setHarga("");
      setNoRegulasi("");
      setMsg("Harga acuan HET berhasil ditambahkan & diverifikasi.");
      await loadData();
    } catch (ex) {
      setErr(ex instanceof ApiClientError ? ex.message : "Gagal menyimpan harga acuan HET.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppShell
      title="Harga Acuan (HET / HAP)"
      subtitle={
        isNasional
          ? "Kelola dan verifikasi Harga Eceran Tertinggi (HET) / Harga Acuan Pemerintah untuk komoditas teregulasi."
          : "Daftar resmi HET/HAP yang berlaku (baca saja untuk tingkat Provinsi/Kabupaten/Kota)."
      }
      actions={
        isNasional ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setOpenCsv(true)}
              className="kopdes-btn-ghost text-xs"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" /> Impor CSV HET
            </button>
            <button
              type="button"
              onClick={() => setOpenAdd(true)}
              className="kopdes-btn-primary text-xs"
            >
              <Plus className="h-4 w-4" aria-hidden="true" /> Input HET Baru
            </button>
          </div>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-elevated px-3 py-1.5 text-xs text-muted">
            <Lock className="h-3.5 w-3.5" aria-hidden="true" /> Baca Saja (Khusus Nasional)
          </span>
        )
      }
    >
      {msg ? (
        <div className="mb-4 flex items-center gap-2 rounded-[10px] border border-[#C2D3BE] bg-[#E6EDE4] px-4 py-3 text-xs text-[#2F4F2B]">
          <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> {msg}
        </div>
      ) : null}

      <TableRegion labelledBy="het-table-caption">
        <table className="kopdes-table">
          <caption id="het-table-caption" className="visually-hidden">
            Daftar harga acuan pemerintah HET/HAP
          </caption>
          <thead>
            <tr>
              <th>Komoditas</th>
              <th>Wilayah</th>
              <th>Harga HET</th>
              <th>Berlaku Mulai</th>
              <th>No. Regulasi &amp; Sumber</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={5} className="py-10 text-center text-xs text-muted">
                  Memuat daftar harga acuan HET…
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-10 text-center text-xs text-muted">
                  Belum ada data HET terdaftar.
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.id}>
                  <th scope="row">
                    <div className="font-semibold text-ink">{r.komoditas_nama}</div>
                    <div className="font-mono text-[10px] font-normal text-subtle">
                      {r.komoditas_kode} · per {r.satuan_baku}
                    </div>
                  </th>
                  <td data-label="Wilayah" className="text-xs text-ink">
                    {r.wilayah_nama} ({r.wilayah_kode})
                  </td>
                  <td
                    data-label="Harga HET"
                    className="font-mono text-sm font-bold tabular-nums text-ink"
                  >
                    {formatRupiah(r.harga)}
                  </td>
                  <td data-label="Berlaku" className="font-mono text-xs text-muted">
                    {r.tanggal}
                  </td>
                  <td data-label="Regulasi" className="text-xs text-muted">
                    <div className="font-medium text-ink">{r.no_regulasi ?? "—"}</div>
                    <div className="text-[11px]">{r.sumber}</div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </TableRegion>

      <ModalDialog
        open={openAdd}
        onClose={() => setOpenAdd(false)}
        title="Input & Verifikasi HET / HAP Baru"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {err ? (
            <div className="rounded-[8px] border border-[#E3BFB6] bg-[#F5E2DD] p-3 text-xs text-[#8A2C1C]">
              {err}
            </div>
          ) : null}
          <div>
            <label htmlFor="het-kom" className="mb-1 block text-xs font-semibold text-ink">
              Komoditas Referensi
            </label>
            <select
              id="het-kom"
              value={komoditasId}
              onChange={(e) => setKomoditasId(e.target.value)}
              className="kopdes-input w-full text-xs"
            >
              {komoditas.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.nama_baku} ({k.satuan_baku})
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="het-wil" className="mb-1 block text-xs font-semibold text-ink">
                Wilayah Berlaku
              </label>
              <select
                id="het-wil"
                value={wilayahKode}
                onChange={(e) => setWilayahKode(e.target.value)}
                className="kopdes-input w-full text-xs"
              >
                {wilayah.map((w) => (
                  <option key={w.kode} value={w.kode}>
                    {w.kode} — {w.nama}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="het-tgl" className="mb-1 block text-xs font-semibold text-ink">
                Tanggal Berlaku
              </label>
              <input
                id="het-tgl"
                type="date"
                required
                value={tanggal}
                onChange={(e) => setTanggal(e.target.value)}
                className="kopdes-input w-full text-xs"
              />
            </div>
          </div>
          <div>
            <label htmlFor="het-harga" className="mb-1 block text-xs font-semibold text-ink">
              Harga Acuan HET per Satuan Baku (Rp)
            </label>
            <input
              id="het-harga"
              type="number"
              required
              min={100}
              value={harga}
              onChange={(e) => setHarga(e.target.value)}
              className="kopdes-input w-full tabular-nums"
            />
          </div>
          <div>
            <label htmlFor="het-reg" className="mb-1 block text-xs font-semibold text-ink">
              Nomor Regulasi (mis. Perbadan No. 5/2026)
            </label>
            <input
              id="het-reg"
              type="text"
              required
              value={noRegulasi}
              onChange={(e) => setNoRegulasi(e.target.value)}
              className="kopdes-input w-full text-xs"
            />
          </div>
          <div>
            <label htmlFor="het-src" className="mb-1 block text-xs font-semibold text-ink">
              Sumber Resmi
            </label>
            <input
              id="het-src"
              type="text"
              required
              value={sumber}
              onChange={(e) => setSumber(e.target.value)}
              className="kopdes-input w-full text-xs"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setOpenAdd(false)}
              className="kopdes-btn-secondary"
            >
              Batal
            </button>
            <button type="submit" disabled={saving} className="kopdes-btn-primary">
              {saving ? "Menyimpan…" : "Simpan & Verifikasi HET"}
            </button>
          </div>
        </form>
      </ModalDialog>

      <ImportHargaCsvModal
        open={openCsv}
        onClose={() => setOpenCsv(false)}
        defaultJenis="HARGA_ACUAN_HET"
        lockJenis
        onImported={(res) => {
          setMsg(
            `Impor CSV HET selesai: ${res.imported} baris diverifikasi (${res.skipped} dilewati, ${res.recomputed_comparisons} perbandingan diperbarui).`,
          );
          void loadData();
        }}
      />
    </AppShell>
  );
}
