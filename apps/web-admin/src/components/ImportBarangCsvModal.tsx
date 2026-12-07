"use client";

import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, Upload } from "lucide-react";
import { type FormEvent, useRef, useState } from "react";
import { ApiClientError, apiRequest } from "../lib/api.ts";
import type { CsvImportBarangResultDto } from "../lib/types.ts";
import { ModalDialog } from "./ModalDialog.tsx";

const SAMPLE_CSV_BARANG = [
  "kode_sku,barcode,nama,kategori,satuan,faktor_konversi_satuan,harga_beli,harga_jual,teregulasi,kena_ppn,tarif_ppn_persen,stok_minimum,stok_awal,komoditas_kode,is_quick_sku",
  "KCM-001,8991234560011,Kacang Hijau Lokal 1kg,Sembako,kg,1,21000,24500,false,false,0,5,25,,false",
  "GML-001,8991234560028,Garam Halus Beryodium 250g,Bumbu Desa,bks,0.25,2500,3500,false,false,0,10,40,,true",
  "KCP-001,8991234560035,Kecap Manis Botol 275ml,Bumbu Desa,btl,1,12000,15000,false,true,11,6,18,,false",
].join("\n");

interface ImportBarangCsvModalProps {
  open: boolean;
  onClose: () => void;
  onImported: (result: CsvImportBarangResultDto) => void;
}

export function ImportBarangCsvModal({ open, onClose, onImported }: ImportBarangCsvModalProps) {
  const [file, setFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CsvImportBarangResultDto | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const downloadTemplate = () => {
    const blob = new Blob([`\uFEFF${SAMPLE_CSV_BARANG}\r\n`], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "template-master-barang-kopdes.csv";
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
    if (fileInputRef.current) fileInputRef.current.value = "";
    onClose();
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!file) {
      setError("Pilih berkas CSV master barang terlebih dahulu sebelum mengimpor.");
      fileInputRef.current?.focus();
      return;
    }
    if (file.size === 0) {
      setError("Berkas CSV kosong. Pastikan terdapat baris header dan minimal 1 data barang.");
      fileInputRef.current?.focus();
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError("Ukuran berkas CSV melebihi batas maksimal 5 MB.");
      fileInputRef.current?.focus();
      return;
    }

    setSubmitting(true);
    setError(null);
    setResult(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await apiRequest<CsvImportBarangResultDto>("/barang/import-csv", {
        method: "POST",
        body: fd,
      });
      setResult(res.data);
      onImported(res.data);
    } catch (ex) {
      setError(ex instanceof ApiClientError ? ex.message : "Gagal mengimpor berkas CSV barang.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={handleClose}
      title="Impor Master Barang (CSV)"
      description="Unggah berkas CSV (maks. 1.000 baris & 5 MB, FR-BRG-06). Baris valid langsung ditambahkan beserta stok awal; baris invalid dilewati dengan laporan rinci."
      maxWidthClass="max-w-2xl"
    >
      <form method="POST" onSubmit={handleSubmit} noValidate className="space-y-4">
        <div className="rounded-[10px] border border-line bg-elevated/60 p-3.5 text-xs text-muted">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
              <FileSpreadsheet className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
              Kolom wajib: <code className="font-mono">kode_sku</code>,{" "}
              <code className="font-mono">nama</code>, <code className="font-mono">kategori</code>,{" "}
              <code className="font-mono">satuan</code>,{" "}
              <code className="font-mono">harga_beli</code>,{" "}
              <code className="font-mono">harga_jual</code>
            </span>
            <button
              type="button"
              onClick={downloadTemplate}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-line bg-card px-2.5 py-1 text-[11px] font-semibold text-ink hover:border-line-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              <Download className="h-3 w-3" aria-hidden="true" />
              Unduh Contoh CSV
            </button>
          </div>
          <p id="barang-csv-help" className="mt-1.5 leading-relaxed">
            Opsional: <code className="font-mono">barcode</code>,{" "}
            <code className="font-mono">faktor_konversi_satuan</code> (default 1),{" "}
            <code className="font-mono">teregulasi</code> (true/false),{" "}
            <code className="font-mono">kena_ppn</code> (true/false),{" "}
            <code className="font-mono">tarif_ppn_persen</code>,{" "}
            <code className="font-mono">stok_minimum</code> (default 5),{" "}
            <code className="font-mono">stok_awal</code> (default 0),{" "}
            <code className="font-mono">komoditas_kode</code> (mis.{" "}
            <code className="font-mono">BERAS_SPHP</code>),{" "}
            <code className="font-mono">is_quick_sku</code>. Pemisah koma (<code>,</code>) atau
            titik koma (<code>;</code>).
          </p>
        </div>

        <div>
          <label htmlFor="barang-csv-file" className="mb-1 block text-xs font-semibold text-ink">
            Berkas CSV Master Barang <span aria-hidden="true">*</span>
          </label>
          <input
            ref={fileInputRef}
            id="barang-csv-file"
            name="file"
            type="file"
            accept=".csv,text/csv,text/plain"
            required
            aria-describedby={error ? "barang-csv-help barang-csv-error" : "barang-csv-help"}
            aria-invalid={error ? "true" : "false"}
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
            id="barang-csv-error"
            role="alert"
            className="kopdes-alert-error flex items-start gap-2 px-3.5 py-2.5 text-xs"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        ) : null}

        {result ? (
          <output
            aria-live="polite"
            className={`block rounded-[10px] border p-3.5 text-xs ${
              result.imported > 0
                ? "border-[#C2D3BE] bg-[#E6EDE4]/85 text-[#2F4F2B]"
                : "border-[#DFC9A1] bg-[#F7ECD9] text-[#714A10]"
            }`}
          >
            <div className="flex items-center gap-2 font-semibold">
              {result.imported > 0 ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              Impor selesai: {result.imported} berhasil · {result.skipped} dilewati dari{" "}
              {result.total_rows} baris data.
            </div>
            {result.errors.length > 0 ? (
              <div className="mt-2.5 max-h-48 overflow-y-auto rounded-[8px] border border-[#DFC9A1] bg-[#FBF5E9] p-2.5 text-[11px] text-[#714A10]">
                <p className="font-semibold">
                  Laporan baris dilewati ({result.errors.length} baris):
                </p>
                <table className="mt-1.5 w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-[#DFC9A1] text-[10px] uppercase">
                      <th className="py-1 pr-2 font-mono">Baris</th>
                      <th className="py-1 pr-2 font-mono">SKU</th>
                      <th className="py-1 font-semibold">Alasan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.errors.map((err, i) => (
                      <tr
                        key={`${err.row}-${err.kode_sku ?? "empty"}-${i}`}
                        className="border-b border-[#DFC9A1]/50 last:border-0"
                      >
                        <td className="py-1 pr-2 font-mono tabular-nums">#{err.row}</td>
                        <td className="py-1 pr-2 font-mono">{err.kode_sku ?? "—"}</td>
                        <td className="py-1">{err.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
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
            disabled={submitting}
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
