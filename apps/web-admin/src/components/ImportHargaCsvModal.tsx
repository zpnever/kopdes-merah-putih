"use client";

import type { JenisHargaRef } from "@kopdes/shared/enums";
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, Upload } from "lucide-react";
import { type FormEvent, useState } from "react";
import { ApiClientError, apiRequest } from "../lib/api.ts";
import type { CsvImportHargaResultDto } from "../lib/types.ts";
import { ModalDialog } from "./ModalDialog.tsx";

const SAMPLE_CSV_HET = [
  "komoditas_kode,wilayah_kode,tanggal,harga,no_regulasi,berlaku_selesai,satuan",
  "BERAS_SPHP,00,2026-12-07,12500,Perbadan No. 5/2026,,kg",
  "MINYAKITA,00,2026-12-07,15700,Permendag No. 18/2024,,liter",
  "LPG_3KG,32,2026-12-07,19000,SK Gub Jabar 2026,,tabung",
].join("\n");

const SAMPLE_CSV_PIHPS = [
  "komoditas_kode,wilayah_kode,tanggal,harga,satuan",
  "TEPUNG_TERIGU,32,2026-12-07,13400,kg",
  "MINYAK_CURAH,32,2026-12-07,18500,kg",
  "BERAS_MEDIUM_2,3273,2026-12-07,15500,kg",
].join("\n");

interface ImportHargaCsvModalProps {
  open: boolean;
  onClose: () => void;
  defaultJenis?: JenisHargaRef;
  lockJenis?: boolean;
  onImported: (result: CsvImportHargaResultDto) => void;
}

export function ImportHargaCsvModal({
  open,
  onClose,
  defaultJenis = "HARGA_ACUAN_HET",
  lockJenis = false,
  onImported,
}: ImportHargaCsvModalProps) {
  const [jenis, setJenis] = useState<JenisHargaRef>(defaultJenis);
  const [sumber, setSumber] = useState(
    defaultJenis === "HARGA_ACUAN_HET"
      ? "Badan Pangan Nasional (Bapanas)"
      : "Impor Manual Dinas / Survei Pasar",
  );
  const [file, setFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CsvImportHargaResultDto | null>(null);

  const handleJenisChange = (next: JenisHargaRef) => {
    setJenis(next);
    setSumber(
      next === "HARGA_ACUAN_HET"
        ? "Badan Pangan Nasional (Bapanas)"
        : "Impor Manual Dinas / Survei Pasar",
    );
  };

  const downloadTemplate = () => {
    const content = jenis === "HARGA_ACUAN_HET" ? SAMPLE_CSV_HET : SAMPLE_CSV_PIHPS;
    const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download =
      jenis === "HARGA_ACUAN_HET" ? "template-het-referensi.csv" : "template-harga-pasar.csv";
    document.body.append(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleClose = () => {
    if (submitting) return;
    setError(null);
    setResult(null);
    setFile(null);
    onClose();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!file) {
      setError("Pilih berkas CSV terlebih dahulu sebelum mengimpor.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError("Ukuran berkas CSV melebihi batas maksimal 5 MB.");
      return;
    }
    setSubmitting(true);
    setError(null);
    setResult(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("jenis", lockJenis ? defaultJenis : jenis);
      fd.append("sumber", sumber.trim());

      const res = await apiRequest<CsvImportHargaResultDto>("/harga-referensi/import-csv", {
        method: "POST",
        body: fd,
      });
      setResult(res.data);
      onImported(res.data);
    } catch (ex) {
      setError(ex instanceof ApiClientError ? ex.message : "Gagal mengimpor berkas CSV.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={handleClose}
      title="Impor Batch Harga Referensi (CSV)"
      description="Unggah berkas CSV (maks. 5 MB) untuk menambahkan atau memperbarui data HET/HAP maupun harga pasar non-PIHPS seperti Tepung Terigu."
      maxWidthClass="max-w-xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="rounded-[10px] border border-line bg-elevated/60 p-3.5 text-xs text-muted">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
              <FileSpreadsheet className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
              Kolom wajib: <code className="font-mono">komoditas_kode</code>,{" "}
              <code className="font-mono">wilayah_kode</code>,{" "}
              <code className="font-mono">tanggal</code>, <code className="font-mono">harga</code>
            </span>
            <button
              type="button"
              onClick={downloadTemplate}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-line bg-card px-2.5 py-1 text-[11px] font-semibold text-ink hover:border-line-strong"
            >
              <Download className="h-3 w-3" aria-hidden="true" />
              Unduh Contoh CSV
            </button>
          </div>
          <p className="mt-1.5 leading-relaxed">
            Opsional: <code className="font-mono">no_regulasi</code>,{" "}
            <code className="font-mono">berlaku_selesai</code>,{" "}
            <code className="font-mono">satuan</code>. Untuk{" "}
            <code className="font-mono">PASAR_PIHPS</code> komoditas minyak goreng dengan{" "}
            <code className="font-mono">satuan=kg</code>, harga otomatis dikonversi ke{" "}
            <code className="font-mono">Rp/liter (× 0,90)</code>.
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="csv-jenis" className="mb-1 block text-xs font-semibold text-ink">
              Jenis Referensi
            </label>
            <select
              id="csv-jenis"
              value={lockJenis ? defaultJenis : jenis}
              disabled={lockJenis}
              onChange={(e) => handleJenisChange(e.target.value as JenisHargaRef)}
              className="kopdes-input"
            >
              <option value="HARGA_ACUAN_HET">Harga Acuan (HET / HAP)</option>
              <option value="PASAR_PIHPS">Harga Pasar (PIHPS / Survei)</option>
            </select>
          </div>
          <div>
            <label htmlFor="csv-sumber" className="mb-1 block text-xs font-semibold text-ink">
              Nama Sumber Resmi
            </label>
            <input
              id="csv-sumber"
              type="text"
              required
              minLength={2}
              maxLength={120}
              value={sumber}
              onChange={(e) => setSumber(e.target.value)}
              placeholder="Contoh: Bapanas / PIHPS"
              className="kopdes-input"
            />
          </div>
        </div>

        <div>
          <label htmlFor="csv-file" className="mb-1 block text-xs font-semibold text-ink">
            Berkas CSV (pemisah koma <code>,</code> atau titik koma <code>;</code>)
          </label>
          <input
            id="csv-file"
            type="file"
            accept=".csv,text/csv,text/plain"
            required
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
              setError(null);
            }}
            className="kopdes-input file:mr-3 file:cursor-pointer file:rounded-full file:border-0 file:bg-ink file:px-3 file:py-1 file:text-xs file:font-semibold file:text-[#F6F1E9]"
          />
          {file ? (
            <p className="mt-1 font-mono text-[11px] text-subtle">
              Terpilih: {file.name} ({(file.size / 1024).toFixed(1)} KB)
            </p>
          ) : null}
        </div>

        {error ? (
          <div
            role="alert"
            className="kopdes-alert-error flex items-start gap-2 px-3.5 py-2.5 text-xs"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        ) : null}

        {result ? (
          <output className="block rounded-[10px] border border-[#C2D3BE] bg-[#E6EDE4]/85 p-3.5 text-xs text-[#2F4F2B]">
            <div className="flex items-center gap-2 font-semibold">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              Impor selesai ({result.imported} tersimpan · {result.skipped} dilewati ·{" "}
              {result.recomputed_comparisons} perbandingan diperbarui)
            </div>
            <p className="mt-1 font-mono text-[10px] opacity-80">
              Parser: {result.parser === "price-engine" ? "FastAPI Price Engine" : "Parser lokal"}
            </p>
            {result.errors.length > 0 ? (
              <div className="mt-2 max-h-32 overflow-y-auto rounded-[8px] border border-[#DFC9A1] bg-[#F7ECD9] p-2 text-[11px] text-[#714A10]">
                <p className="font-semibold">Rincian baris dilewati ({result.errors.length}):</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-4">
                  {result.errors.map((err, i) => (
                    <li key={`${err.raw}-${i}`}>
                      <span className="font-mono">{err.raw || "Baris"}:</span> {err.reason}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </output>
        ) : null}

        <div className="flex items-center justify-end gap-2 border-t border-line pt-4">
          <button type="button" onClick={handleClose} className="kopdes-btn-ghost text-xs">
            Tutup
          </button>
          <button
            type="submit"
            disabled={submitting || !file}
            className="kopdes-btn-primary text-xs disabled:opacity-50"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            {submitting ? "Mengimpor…" : "Unggah & Impor CSV"}
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}
