"use client";

import { AUDIT_AKSI_VALUES } from "@kopdes/shared/enums";
import { ChevronDown, ChevronRight, FileDown } from "lucide-react";
import { Fragment, useCallback, useEffect, useState } from "react";
import { apiRequest } from "../lib/api.ts";
import type { AuditTrailDto, KopdesDto } from "../lib/types.ts";
import { TableRegion } from "./TableRegion.tsx";

export function AuditTrailViewer({ adminMode = false }: { adminMode?: boolean }) {
  const [rows, setRows] = useState<AuditTrailDto[]>([]);
  const [kopdesList, setKopdesList] = useState<KopdesDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);

  const [kopdesId, setKopdesId] = useState("");
  const [aksi, setAksi] = useState("");
  const [objekTipe, setObjekTipe] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const sp = new URLSearchParams({ page: String(page), limit: "25" });
      if (kopdesId) sp.set("kopdes_id", kopdesId);
      if (aksi) sp.set("aksi", aksi);
      if (objekTipe) sp.set("objek_tipe", objekTipe);
      if (fromDate) sp.set("from", fromDate);
      if (toDate) sp.set("to", toDate);

      const res = await apiRequest<AuditTrailDto[]>(`/audit-trail?${sp.toString()}`);
      setRows(res.data);
      setTotal(res.meta.pagination?.total ?? res.data.length);
      setTotalPages(res.meta.pagination?.total_pages ?? 1);
    } finally {
      setLoading(false);
    }
  }, [page, kopdesId, aksi, objekTipe, fromDate, toDate]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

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

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const buildExportHref = (format: "csv" | "pdf" | "xlsx") => {
    const sp = new URLSearchParams({ jenis: "audit_trail", format });
    if (kopdesId) sp.set("kopdes_id", kopdesId);
    if (fromDate) sp.set("from", fromDate);
    if (toDate) sp.set("to", toDate);
    return `/api/v1/internal/laporan/export?${sp.toString()}`;
  };

  return (
    <div className="space-y-5">
      {/* Filter Bar */}
      <div className="rounded-[10px] border border-line bg-card p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label htmlFor="aud-kopdes" className="mb-1 block text-[11px] font-semibold text-muted">
              Kopdes
            </label>
            <select
              id="aud-kopdes"
              value={kopdesId}
              onChange={(e) => {
                setKopdesId(e.target.value);
                setPage(1);
              }}
              className="kopdes-input w-full text-xs"
            >
              <option value="">Semua Kopdes</option>
              {kopdesList.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.kode} — {k.nama}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="aud-aksi" className="mb-1 block text-[11px] font-semibold text-muted">
              Aksi
            </label>
            <select
              id="aud-aksi"
              value={aksi}
              onChange={(e) => {
                setAksi(e.target.value);
                setPage(1);
              }}
              className="kopdes-input w-full text-xs"
            >
              <option value="">Semua Aksi</option>
              {AUDIT_AKSI_VALUES.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="aud-obj" className="mb-1 block text-[11px] font-semibold text-muted">
              Tipe Objek
            </label>
            <input
              id="aud-obj"
              type="text"
              placeholder="Mis. ANGGARAN, BUKTI_TRANSAKSI"
              value={objekTipe}
              onChange={(e) => {
                setObjekTipe(e.target.value);
                setPage(1);
              }}
              className="kopdes-input w-full text-xs"
            />
          </div>
          <div>
            <label htmlFor="aud-from" className="mb-1 block text-[11px] font-semibold text-muted">
              Dari Tanggal
            </label>
            <input
              id="aud-from"
              type="date"
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                setPage(1);
              }}
              className="kopdes-input w-full text-xs"
            />
          </div>
          <div>
            <label htmlFor="aud-to" className="mb-1 block text-[11px] font-semibold text-muted">
              Sampai Tanggal
            </label>
            <input
              id="aud-to"
              type="date"
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                setPage(1);
              }}
              className="kopdes-input w-full text-xs"
            />
          </div>
        </div>

        {!adminMode ? (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
            <span className="font-mono text-xs text-muted">
              Total {total.toLocaleString("id-ID")} entri audit append-only
            </span>
            <div className="flex items-center gap-2">
              <a
                href={buildExportHref("csv")}
                target="_blank"
                rel="noopener noreferrer"
                className="kopdes-btn-secondary text-xs"
              >
                <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
                Ekspor CSV
              </a>
              <a
                href={buildExportHref("pdf")}
                target="_blank"
                rel="noopener noreferrer"
                className="kopdes-btn-secondary text-xs"
              >
                <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
                Ekspor PDF
              </a>
              <a
                href={buildExportHref("xlsx")}
                target="_blank"
                rel="noopener noreferrer"
                className="kopdes-btn-secondary text-xs"
              >
                <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
                Ekspor XLSX
              </a>
            </div>
          </div>
        ) : null}
      </div>

      {/* Tabel Append-Only dengan Expandable JSON Diff */}
      <TableRegion labelledBy="audit-trail-caption">
        <table className="kopdes-table">
          <caption id="audit-trail-caption" className="visually-hidden">
            Tabel jejak audit append-only
          </caption>
          <thead>
            <tr>
              <th className="w-8">Diff</th>
              <th>Waktu</th>
              <th>Pengguna</th>
              <th>Kopdes</th>
              <th>Aksi</th>
              <th>Objek</th>
              <th>IP / Request</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-xs text-muted">
                  Memuat audit trail…
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-xs text-muted">
                  Tidak ada catatan audit pada filter yang dipilih.
                </td>
              </tr>
            ) : (
              rows.map((r) => {
                const isOpen = expandedIds.has(r.id);
                return (
                  <Fragment key={r.id}>
                    <tr>
                      <td>
                        <button
                          type="button"
                          onClick={() => toggleExpand(r.id)}
                          aria-expanded={isOpen}
                          aria-label={`Lihat JSON diff untuk entri ${r.aksi}`}
                          className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-muted hover:bg-elevated hover:text-ink"
                        >
                          {isOpen ? (
                            <ChevronDown className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <ChevronRight className="h-4 w-4" aria-hidden="true" />
                          )}
                        </button>
                      </td>
                      <td data-label="Waktu" className="font-mono text-xs tabular-nums text-muted">
                        {new Date(r.waktu).toLocaleString("id-ID")}
                      </td>
                      <td data-label="Pengguna">
                        <div className="text-xs font-semibold text-ink">
                          {r.pengguna_nama ?? "Sistem / Anonim"}
                        </div>
                        <div className="font-mono text-[10px] text-subtle">
                          {r.peran ?? "—"}
                          {r.pengguna_username ? ` · @${r.pengguna_username}` : ""}
                        </div>
                      </td>
                      <td data-label="Kopdes" className="text-xs text-ink">
                        {r.kopdes_kode ? `${r.kopdes_kode} · ${r.kopdes_nama}` : "—"}
                      </td>
                      <td data-label="Aksi">
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                            r.aksi === "ACCESS_DENIED" || r.aksi === "LOGIN_FAILED"
                              ? "border-[#E3BFB6] bg-[#F5E2DD] text-[#8A2C1C]"
                              : r.aksi === "EXPORT" || r.aksi === "DOWNLOAD_EVIDENCE"
                                ? "border-[#E2CCA4] bg-[#F7ECD9] text-[#714A10]"
                                : "border-line bg-elevated text-ink"
                          }`}
                        >
                          {r.aksi}
                        </span>
                      </td>
                      <td data-label="Objek" className="font-mono text-xs text-ink">
                        <div>{r.objek_tipe}</div>
                        {r.objek_id ? (
                          <div className="max-w-[160px] truncate text-[10px] text-subtle">
                            {r.objek_id}
                          </div>
                        ) : null}
                      </td>
                      <td data-label="IP" className="font-mono text-[11px] text-subtle">
                        <div>{r.ip_address ?? "—"}</div>
                        <div className="max-w-[120px] truncate text-[10px]">
                          {r.request_id ?? "—"}
                        </div>
                      </td>
                    </tr>
                    {isOpen ? (
                      <tr className="bg-elevated/40">
                        <td colSpan={7} className="p-4">
                          <div className="grid gap-4 md:grid-cols-2">
                            <div>
                              <div className="mb-1.5 text-xs font-semibold text-muted">
                                Nilai Sebelum (Teredaksi)
                              </div>
                              <pre className="max-h-60 overflow-auto rounded-[8px] border border-line bg-card p-3 font-mono text-[11px] text-ink">
                                {r.nilai_sebelum !== null
                                  ? JSON.stringify(r.nilai_sebelum, null, 2)
                                  : "— (Tidak ada)"}
                              </pre>
                            </div>
                            <div>
                              <div className="mb-1.5 text-xs font-semibold text-muted">
                                Nilai Sesudah (Teredaksi)
                              </div>
                              <pre className="max-h-60 overflow-auto rounded-[8px] border border-line bg-card p-3 font-mono text-[11px] text-ink">
                                {r.nilai_sesudah !== null
                                  ? JSON.stringify(r.nilai_sesudah, null, 2)
                                  : "— (Tidak ada)"}
                              </pre>
                            </div>
                          </div>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </TableRegion>

      {/* Pagination */}
      {totalPages > 1 ? (
        <div className="flex items-center justify-between text-xs text-muted">
          <span>
            Halaman {page} dari {totalPages}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="kopdes-btn-secondary text-xs disabled:opacity-50"
            >
              Sebelumnya
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="kopdes-btn-secondary text-xs disabled:opacity-50"
            >
              Berikutnya
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
