"use client";

import { FileDown } from "lucide-react";
import { useEffect, useState } from "react";
import { AppShell } from "../../../components/AppShell.tsx";
import { getCurrentPeriodeClient } from "../../../components/Badges.tsx";
import { apiRequest } from "../../../lib/api.ts";
import type { KopdesDto } from "../../../lib/types.ts";

const REPORT_TYPES = [
  {
    key: "audit",
    label: "Laporan Audit Terpadu (Lintas Kopdes)",
    desc: "Konsolidasi pemasukan, pengeluaran, realisasi RAB %, anomali terbuka, dan skor kepatuhan.",
  },
  {
    key: "keuangan",
    label: "Rekapitulasi Keuangan & Realisasi RAB",
    desc: "Rincian pemasukan, pengeluaran, saldo periode, dan status kelengkapan data keuangan.",
  },
  {
    key: "kepatuhan",
    label: "Laporan Kepatuhan Koperasi (BR-19)",
    desc: "Skor total 0–100 serta rincian 4 komponen (Bukti, Sinkron, Anomali, RAB).",
  },
  {
    key: "anomali",
    label: "Laporan Monitoring Anomali",
    desc: "Daftar temuan anomali, keparahan, status investigasi, dan kesimpulan akhir.",
  },
  {
    key: "audit_trail",
    label: "Ekspor Audit Trail Append-Only",
    desc: "Rekaman aktivitas pengguna internal beserta waktu, objek, dan alamat IP.",
  },
] as const;

export default function PemerintahLaporanPage() {
  const [jenis, setJenis] = useState<(typeof REPORT_TYPES)[number]["key"]>("audit");
  const [format, setFormat] = useState<"pdf" | "csv" | "xlsx">("pdf");
  const [periode, setPeriode] = useState(getCurrentPeriodeClient);
  const [kopdesId, setKopdesId] = useState("");
  const [kopdesList, setKopdesList] = useState<KopdesDto[]>([]);

  useEffect(() => {
    void (async () => {
      try {
        const res = await apiRequest<KopdesDto[]>("/kopdes?limit=100");
        setKopdesList(res.data);
      } catch {
        // ignore
      }
    })();
  }, []);

  const sp = new URLSearchParams({ jenis, format, periode });
  if (kopdesId) sp.set("kopdes_id", kopdesId);
  const downloadHref = `/api/v1/internal/laporan/export?${sp.toString()}`;

  return (
    <AppShell
      title="Unduh Laporan Keuangan & Audit"
      subtitle="Ekspor laporan terverifikasi dalam format PDF, CSV, atau Excel (.xlsx). Setiap unduhan tercatat otomatis pada audit trail (BR-15)."
    >
      <div className="max-w-3xl rounded-[12px] border border-line bg-card p-6 space-y-6">
        <div>
          <h2 className="font-display text-xl font-medium text-ink">1. Pilih Jenis Laporan</h2>
          <div className="mt-3 grid gap-2.5">
            {REPORT_TYPES.map((rt) => (
              <label
                key={rt.key}
                className={`flex cursor-pointer items-start gap-3 rounded-[10px] border p-3.5 transition ${
                  jenis === rt.key
                    ? "border-brand bg-brand-soft/40"
                    : "border-line bg-canvas/40 hover:border-line-strong"
                }`}
              >
                <input
                  type="radio"
                  name="report-jenis"
                  value={rt.key}
                  checked={jenis === rt.key}
                  onChange={() => setJenis(rt.key)}
                  className="mt-1 accent-[#B8432E]"
                />
                <div>
                  <div className="text-sm font-semibold text-ink">{rt.label}</div>
                  <div className="text-xs text-muted">{rt.desc}</div>
                </div>
              </label>
            ))}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="lap-periode" className="mb-1 block text-xs font-semibold text-ink">
              Periode (Bulan)
            </label>
            <input
              id="lap-periode"
              type="month"
              value={periode}
              onChange={(e) => setPeriode(e.target.value)}
              className="kopdes-input w-full font-mono text-xs"
            />
          </div>
          <div>
            <label htmlFor="lap-kopdes" className="mb-1 block text-xs font-semibold text-ink">
              Cakupan Kopdes
            </label>
            <select
              id="lap-kopdes"
              value={kopdesId}
              onChange={(e) => setKopdesId(e.target.value)}
              className="kopdes-input w-full text-xs"
            >
              <option value="">Seluruh Wilayah Kewenangan</option>
              {kopdesList.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.kode} — {k.nama}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="lap-format" className="mb-1 block text-xs font-semibold text-ink">
              Format Berkas
            </label>
            <select
              id="lap-format"
              value={format}
              onChange={(e) => setFormat(e.target.value as "pdf" | "csv" | "xlsx")}
              className="kopdes-input w-full text-xs"
            >
              <option value="pdf">PDF (Siap Cetak)</option>
              <option value="csv">CSV (UTF-8 Spreadsheet)</option>
              <option value="xlsx">Excel (.xlsx — Workbook)</option>
            </select>
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-line pt-4">
          <p className="text-xs text-muted">
            Mendukung <code>PDF</code>, <code>CSV</code> (UTF-8 BOM), dan Excel <code>.xlsx</code>{" "}
            (termasuk ringkasan &amp; disclaimer).
          </p>
          <a
            href={downloadHref}
            target="_blank"
            rel="noopener noreferrer"
            className="kopdes-btn-primary"
          >
            <FileDown className="h-4 w-4" aria-hidden="true" />
            Unduh Laporan ({format.toUpperCase()})
          </a>
        </div>
      </div>
    </AppShell>
  );
}
