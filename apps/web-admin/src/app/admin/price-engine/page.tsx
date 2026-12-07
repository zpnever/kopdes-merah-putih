"use client";

import type { JobStatus } from "@kopdes/shared/enums";
import { formatTanggalKopdes } from "@kopdes/shared/format";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Eye,
  Play,
  RefreshCw,
  Server,
  XCircle,
} from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { AppShell } from "../../../components/AppShell.tsx";
import { ModalDialog } from "../../../components/ModalDialog.tsx";
import { TableRegion } from "../../../components/TableRegion.tsx";
import { ApiClientError, apiRequest } from "../../../lib/api.ts";
import type { JobExecutionLogDto, PriceEngineStatusDto } from "../../../lib/types.ts";

function defaultDatesWib() {
  const now = new Date();
  const wib = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  const end = wib.toISOString().slice(0, 10);
  const startDt = new Date(wib.getTime() - 7 * 24 * 60 * 60 * 1000);
  const start = startDt.toISOString().slice(0, 10);
  return { start, end };
}

function formatDuration(ms: number | null): string {
  if (ms === null) return "Berjalan…";
  if (ms < 1000) return `${ms} md`;
  const sec = ms / 1000;
  if (sec < 60) return `${sec.toFixed(1)} dtk`;
  const m = Math.floor(sec / 60);
  const rem = Math.round(sec % 60);
  return `${m}m ${rem}d`;
}

function JobStatusPill({ status }: { status: JobStatus }) {
  const cfg = {
    SUCCESS: {
      label: "Sukses",
      cls: "border-[#C2D3BE] bg-[#E6EDE4] text-[#2F4F2B]",
      Icon: CheckCircle2,
    },
    PARTIAL: {
      label: "Parsial",
      cls: "border-[#DFC9A1] bg-[#F7ECD9] text-[#714A10]",
      Icon: AlertTriangle,
    },
    FAILED: {
      label: "Gagal",
      cls: "border-[#E3BFB6] bg-[#F5E2DD] text-[#8A2C1C]",
      Icon: XCircle,
    },
    RUNNING: {
      label: "Berjalan",
      cls: "border-[#BDD0D9] bg-[#E3ECF0] text-[#284958]",
      Icon: Clock,
    },
  }[status];
  const Icon = cfg.Icon;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${cfg.cls}`}
    >
      <Icon className="h-3 w-3" aria-hidden="true" />
      {cfg.label}
    </span>
  );
}

const REGION_PRESETS = [
  { label: "Semua 133 Wilayah BI (Penuh)", value: "" },
  {
    label: "Wilayah Pilot (00, 32, 3273, 33, 3302, 3374, 35)",
    value: "00,32,3273,33,3302,3374,35",
  },
  { label: "Nasional & DKI (00, 31, 3171)", value: "00,31,3171" },
  { label: "Papua + 4 DOB Proksi (91, 92)", value: "91,92" },
] as const;

export default function AdminPriceEnginePage() {
  const initialDates = defaultDatesWib();
  const [status, setStatus] = useState<PriceEngineStatusDto | null>(null);
  const [logs, setLogs] = useState<JobExecutionLogDto[]>([]);
  const [totalLogs, setTotalLogs] = useState(0);
  const [page, setPage] = useState(1);
  const [filterStatus, setFilterStatus] = useState<"ALL" | JobStatus>("ALL");
  const [filterAdapter, setFilterAdapter] = useState<"ALL" | "pihps" | "mock">("ALL");
  const [loading, setLoading] = useState(true);

  // Form trigger manual
  const [adapter, setAdapter] = useState<"pihps" | "mock">("pihps");
  const [startDate, setStartDate] = useState(initialDates.start);
  const [endDate, setEndDate] = useState(initialDates.end);
  const [regionInput, setRegionInput] = useState("");
  const [triggering, setTriggering] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Detail log modal
  const [selectedLog, setSelectedLog] = useState<JobExecutionLogDto | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ page: String(page), limit: "15" });
      if (filterStatus !== "ALL") qs.set("status", filterStatus);
      if (filterAdapter !== "ALL") qs.set("adapter", filterAdapter);

      const [stRes, logsRes] = await Promise.all([
        apiRequest<PriceEngineStatusDto>("/jobs/price-engine/status"),
        apiRequest<JobExecutionLogDto[]>(`/jobs/logs?${qs.toString()}`),
      ]);
      setStatus(stRes.data);
      setLogs(logsRes.data);
      setTotalLogs(logsRes.meta.pagination?.total ?? logsRes.data.length);
    } catch (ex) {
      setFeedback({
        type: "err",
        text: ex instanceof ApiClientError ? ex.message : "Gagal memuat status Price Engine.",
      });
    } finally {
      setLoading(false);
    }
  }, [page, filterStatus, filterAdapter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Auto-poll ringan jika ada job berstatus RUNNING
  useEffect(() => {
    const anyRunning = status?.is_running || logs.some((l) => l.status === "RUNNING");
    if (!anyRunning) return;
    const timer = setInterval(() => {
      void loadData();
    }, 5000);
    return () => clearInterval(timer);
  }, [status?.is_running, logs, loadData]);

  const handleTrigger = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (endDate < startDate) {
      setFeedback({ type: "err", text: "Tanggal akhir harus sama atau setelah tanggal mulai." });
      return;
    }
    const diffDays = Math.floor(
      (Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / 86_400_000,
    );
    if (diffDays > 90) {
      setFeedback({
        type: "err",
        text: `Rentang tanggal ${diffDays} hari melebihi batas maksimal 90 hari per permintaan.`,
      });
      return;
    }

    const regionCodes = regionInput
      .split(/[,\s;]+/)
      .map((s) => s.trim().replace(/\./g, ""))
      .filter(Boolean);

    setTriggering(true);
    try {
      const res = await apiRequest<{
        execution_mode: "sync" | "queued" | "background";
        adapter: string;
        start_date: string;
        end_date: string;
        target_count: number;
        log: JobExecutionLogDto | null;
        recomputed_count: number;
      }>("/jobs/price-fetch/trigger", {
        method: "POST",
        body: {
          adapter,
          start_date: startDate,
          end_date: endDate,
          ...(regionCodes.length > 0 ? { region_codes: regionCodes } : {}),
        },
      });

      if (res.data.execution_mode === "sync" && res.data.log) {
        const l = res.data.log;
        setFeedback({
          type: l.status === "FAILED" ? "err" : "ok",
          text:
            l.status === "SUCCESS"
              ? `Pengambilan selesai (${l.adapter_name}): ${l.records_saved.toLocaleString("id-ID")} baris disimpan, ${res.data.recomputed_count} perbandingan diperbarui.`
              : l.status === "PARTIAL"
                ? `Selesai parsial: ${l.records_saved.toLocaleString("id-ID")} baris disimpan, ${l.records_failed} gagal. Lihat detail log untuk daftar wilayah gagal.`
                : `Pengambilan gagal: ${l.error_message ?? "Price Engine tidak terjangkau."}`,
        });
      } else {
        setFeedback({
          type: "ok",
          text: `Job price:fetch-pihps (${res.data.adapter}, ${res.data.target_count} wilayah, ${res.data.start_date} s.d. ${res.data.end_date}) dijalankan di latar belakang (${res.data.execution_mode}). Daftar log akan diperbarui otomatis.`,
        });
      }
      setPage(1);
      await loadData();
    } catch (ex) {
      setFeedback({
        type: "err",
        text: ex instanceof ApiClientError ? ex.message : "Gagal memicu job pengambilan harga.",
      });
    } finally {
      setTriggering(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(totalLogs / 15));

  return (
    <AppShell
      title="Job & Log Price Engine"
      subtitle="Penarikan harga pasar tradisional dari PIHPS Bank Indonesia: jadwal otomatis, penarikan manual hingga 90 hari, dan riwayat hasilnya."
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
      {/* Ringkasan status layanan & jadwal: satu panel, empat sel */}
      <dl className="mb-6 grid gap-px overflow-hidden rounded-[12px] border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
        <div className="bg-card px-5 py-4">
          <dt className="text-xs text-muted">Layanan Price Engine</dt>
          <dd className="font-display mt-2 flex items-center gap-2 text-2xl text-ink">
            <span
              className={`h-2.5 w-2.5 rounded-full ${
                !status
                  ? "bg-line-strong"
                  : status.price_engine.status === "ok"
                    ? "bg-[#5E7E57]"
                    : "bg-[#C1862A]"
              }`}
              aria-hidden="true"
            />
            {status
              ? status.price_engine.status === "ok"
                ? "Terhubung"
                : "Tidak terhubung"
              : "Memeriksa…"}
          </dd>
          <dd className="mt-1.5 text-xs text-subtle">
            Adapter default {status?.default_adapter ?? "pihps"}, minyak{" "}
            {status ? status.oil_density_kg_per_l.toFixed(2).replace(".", ",") : "0,90"} kg/L
          </dd>
        </div>
        <div className="bg-card px-5 py-4">
          <dt className="text-xs text-muted">Jadwal otomatis</dt>
          <dd className="font-display mt-2 text-2xl text-ink tabular-nums">07.00 dan 15.00 WIB</dd>
          <dd className="mt-1.5 text-xs text-subtle">
            Cron UTC <code className="font-mono">{status?.cron_schedule ?? "0 0,8 * * *"}</code>
          </dd>
        </div>
        <div className="bg-card px-5 py-4">
          <dt className="text-xs text-muted">Permintaan per penarikan</dt>
          <dd className="font-display mt-2 text-2xl text-ink tabular-nums">
            {status?.default_target_count ?? 133} wilayah BI
          </dd>
          <dd className="mt-1.5 text-xs text-subtle">
            Nasional, 38 provinsi, 98 kab/kota; {status?.chunk_size ?? 20} per batch
          </dd>
        </div>
        <div className="bg-card px-5 py-4">
          <dt className="text-xs text-muted">Harga referensi tersimpan</dt>
          <dd className="font-display mt-2 text-2xl text-ink tabular-nums">
            {status ? status.total_harga_referensi.toLocaleString("id-ID") : "—"}
          </dd>
          <dd className="mt-1.5 text-xs text-subtle">
            {status?.is_running
              ? `Sedang berjalan, terkunci ${status.lock_ttl_seconds} detik`
              : "Tidak ada penarikan berjalan"}
          </dd>
        </div>
      </dl>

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

      {/* Form pemicu manual */}
      <section className="mb-6 rounded-[12px] border border-line bg-card p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
          <div>
            <h2 className="font-display text-xl font-medium text-ink">Tarik harga sekarang</h2>
            <p className="mt-0.5 text-xs text-muted">
              Default 7 hari terakhir (kalender WIB), maksimal 90 hari sekali jalan. Hanya satu
              penarikan boleh berjalan dalam satu waktu.
            </p>
          </div>
          {status?.is_running ? <JobStatusPill status="RUNNING" /> : null}
        </div>

        <form onSubmit={handleTrigger} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="pe-adapter" className="mb-1 block text-xs font-semibold text-ink">
                Adapter Sumber Data
              </label>
              <select
                id="pe-adapter"
                value={adapter}
                onChange={(e) => setAdapter(e.target.value as "pihps" | "mock")}
                className="kopdes-input"
              >
                <option value="pihps">pihps — API Resmi BI (GetGridDataDaerah)</option>
                <option value="mock">mock — Data Seed Deterministik (Offline)</option>
              </select>
            </div>

            <div>
              <label htmlFor="pe-start" className="mb-1 block text-xs font-semibold text-ink">
                Tanggal Mulai (WIB)
              </label>
              <input
                id="pe-start"
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="kopdes-input font-mono"
              />
            </div>

            <div>
              <label htmlFor="pe-end" className="mb-1 block text-xs font-semibold text-ink">
                Tanggal Akhir (WIB)
              </label>
              <input
                id="pe-end"
                type="date"
                required
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="kopdes-input font-mono"
              />
            </div>

            <div>
              <label htmlFor="pe-regions" className="mb-1 block text-xs font-semibold text-ink">
                Kode Wilayah (Opsional)
              </label>
              <input
                id="pe-regions"
                type="text"
                value={regionInput}
                onChange={(e) => setRegionInput(e.target.value)}
                placeholder="Kosong = semua 133 wilayah"
                className="kopdes-input font-mono text-xs"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-subtle">Preset wilayah:</span>
              {REGION_PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => setRegionInput(p.value)}
                  className={`cursor-pointer rounded-full border px-2.5 py-1 text-[11px] transition ${
                    regionInput === p.value
                      ? "border-brand bg-brand-soft font-semibold text-[#8A2C1C]"
                      : "border-line bg-elevated/60 text-muted hover:border-line-strong hover:text-ink"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <button
              type="submit"
              disabled={triggering || Boolean(status?.is_running)}
              className="kopdes-btn-primary text-xs disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              {triggering ? "Menjalankan…" : "Jalankan Pengambilan Manual"}
            </button>
          </div>
        </form>
      </section>

      {/* Filter & tabel log */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-xl font-medium text-ink">
          Riwayat penarikan <span className="text-base text-muted tabular-nums">({totalLogs})</span>
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter status job"
            value={filterStatus}
            onChange={(e) => {
              setFilterStatus(e.target.value as "ALL" | JobStatus);
              setPage(1);
            }}
            className="kopdes-input w-auto text-xs"
          >
            <option value="ALL">Semua status</option>
            <option value="SUCCESS">Sukses</option>
            <option value="PARTIAL">Parsial</option>
            <option value="FAILED">Gagal</option>
            <option value="RUNNING">Berjalan</option>
          </select>
          <select
            aria-label="Filter adapter"
            value={filterAdapter}
            onChange={(e) => {
              setFilterAdapter(e.target.value as "ALL" | "pihps" | "mock");
              setPage(1);
            }}
            className="kopdes-input w-auto text-xs"
          >
            <option value="ALL">Semua adapter</option>
            <option value="pihps">pihps</option>
            <option value="mock">mock</option>
          </select>
        </div>
      </div>

      <TableRegion labelledBy="job-logs-caption">
        <table className="kopdes-table">
          <caption id="job-logs-caption" className="visually-hidden">
            Riwayat eksekusi job Price Engine
          </caption>
          <thead>
            <tr>
              <th>Waktu Mulai</th>
              <th>Adapter &amp; Rentang</th>
              <th>Pemicu</th>
              <th>Status</th>
              <th>Durasi</th>
              <th>Fetched / Saved / Failed</th>
              <th className="text-right">Detail</th>
            </tr>
          </thead>
          <tbody>
            {loading && logs.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-xs text-muted">
                  Memuat riwayat eksekusi job…
                </td>
              </tr>
            ) : logs.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-xs text-muted">
                  Belum ada log eksekusi job yang sesuai filter.
                </td>
              </tr>
            ) : (
              logs.map((log) => (
                <tr key={log.id}>
                  <th scope="row" className="font-mono text-xs font-medium text-ink">
                    {formatTanggalKopdes(log.started_at)}
                  </th>
                  <td data-label="Adapter & Rentang">
                    <span className="rounded-full border border-line bg-elevated px-2 py-0.5 font-mono text-[11px] font-semibold text-ink">
                      {log.adapter_name ?? "—"}
                    </span>
                    {log.metadata?.start_date ? (
                      <div className="mt-1 font-mono text-[10px] text-subtle">
                        {log.metadata.start_date} → {log.metadata.end_date} (
                        {log.metadata.target_count ?? "—"} wil.)
                      </div>
                    ) : null}
                  </td>
                  <td data-label="Pemicu" className="text-xs text-muted">
                    <div className="font-semibold text-ink">
                      {log.triggered_by === "SCHEDULE" ? "Terjadwal" : "Manual"}
                    </div>
                    {log.triggered_by_user_nama ? (
                      <div className="text-[11px] text-subtle">{log.triggered_by_user_nama}</div>
                    ) : null}
                  </td>
                  <td data-label="Status">
                    <JobStatusPill status={log.status} />
                  </td>
                  <td data-label="Durasi" className="font-mono text-xs tabular-nums text-muted">
                    {formatDuration(log.duration_ms)}
                  </td>
                  <td data-label="Ringkasan Baris" className="font-mono text-xs tabular-nums">
                    <span className="text-ink">{log.records_fetched.toLocaleString("id-ID")}</span>{" "}
                    /{" "}
                    <span className="font-semibold text-[#2F4F2B]">
                      {log.records_saved.toLocaleString("id-ID")}
                    </span>{" "}
                    /{" "}
                    <span
                      className={
                        log.records_failed > 0 ? "font-semibold text-[#8A2C1C]" : "text-subtle"
                      }
                    >
                      {log.records_failed.toLocaleString("id-ID")}
                    </span>
                  </td>
                  <td data-label="Detail" className="text-right">
                    <button
                      type="button"
                      onClick={() => setSelectedLog(log)}
                      className="kopdes-btn-ghost text-xs"
                    >
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      Rincian
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </TableRegion>

      {totalPages > 1 ? (
        <div className="mt-4 flex items-center justify-between text-xs text-muted">
          <span className="font-mono">
            Halaman {page} dari {totalPages}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="kopdes-btn-ghost text-xs disabled:opacity-40"
            >
              Sebelumnya
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="kopdes-btn-ghost text-xs disabled:opacity-40"
            >
              Berikutnya
            </button>
          </div>
        </div>
      ) : null}

      <ModalDialog
        open={Boolean(selectedLog)}
        onClose={() => setSelectedLog(null)}
        title="Rincian Eksekusi Job Price Engine"
        description={
          selectedLog
            ? `${selectedLog.job_name} · ${selectedLog.adapter_name ?? "—"} · ${formatTanggalKopdes(selectedLog.started_at)}`
            : undefined
        }
        maxWidthClass="max-w-2xl"
      >
        {selectedLog ? (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <JobStatusPill status={selectedLog.status} />
              <span className="font-mono text-subtle">
                Durasi: {formatDuration(selectedLog.duration_ms)}
              </span>
              {selectedLog.metadata?.recomputed_comparisons !== undefined ? (
                <span className="font-mono text-subtle">
                  Perbandingan dihitung ulang: {selectedLog.metadata.recomputed_comparisons}
                </span>
              ) : null}
              {selectedLog.metadata?.skipped_count !== undefined ? (
                <span className="font-mono text-subtle">
                  Sel kosong/&quot;-&quot; dilewati: {selectedLog.metadata.skipped_count}
                </span>
              ) : null}
            </div>

            {selectedLog.error_message ? (
              <div className="rounded-[10px] border border-[#E3BFB6] bg-[#F5E2DD] p-3 text-[#8A2C1C]">
                <strong>Pesan galat:</strong> {selectedLog.error_message}
              </div>
            ) : null}

            <div className="grid grid-cols-2 gap-3 rounded-[10px] border border-line bg-elevated/55 p-3 tabular-nums sm:grid-cols-4">
              <div>
                <div className="text-xs text-muted">Rentang</div>
                <div className="mt-0.5 text-ink">
                  {selectedLog.metadata?.start_date ?? "—"} →{" "}
                  {selectedLog.metadata?.end_date ?? "—"}
                </div>
              </div>
              <div>
                <div className="text-xs text-muted">Chunk</div>
                <div className="mt-0.5 text-ink">
                  {selectedLog.metadata?.chunk_count ?? "—"} batch (
                  {selectedLog.metadata?.chunk_size ?? "—"}/batch)
                </div>
              </div>
              <div>
                <div className="text-xs text-muted">Tersimpan</div>
                <div className="mt-0.5 font-semibold text-[#2F4F2B]">
                  {selectedLog.records_saved.toLocaleString("id-ID")} baris
                </div>
              </div>
              <div>
                <div className="text-xs text-muted">Wilayah Gagal</div>
                <div className="mt-0.5 font-semibold text-[#8A2C1C]">
                  {selectedLog.metadata?.failed_regions?.length ?? 0}
                </div>
              </div>
            </div>

            {selectedLog.metadata?.failed_regions &&
            selectedLog.metadata.failed_regions.length > 0 ? (
              <div>
                <h3 className="mb-1.5 font-semibold text-ink">
                  Daftar Wilayah Gagal ({selectedLog.metadata.failed_regions.length})
                </h3>
                <div className="max-h-48 overflow-y-auto rounded-[8px] border border-line bg-canvas p-2.5 font-mono text-[11px]">
                  <ul className="space-y-1">
                    {selectedLog.metadata.failed_regions.map((fr, idx) => (
                      <li
                        key={`${fr.region_code}-${idx}`}
                        className="flex flex-wrap items-center justify-between gap-2 border-b border-line/60 pb-1 last:border-b-0"
                      >
                        <span className="font-semibold text-ink">{fr.region_code}</span>
                        <span className="text-[#8A2C1C]">
                          {fr.status_code ? `HTTP ${fr.status_code} · ` : ""}
                          {fr.reason}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            ) : null}

            {selectedLog.metadata?.errors && selectedLog.metadata.errors.length > 0 ? (
              <div>
                <h3 className="mb-1.5 font-semibold text-ink">
                  Peringatan Parsing ({selectedLog.metadata.errors.length})
                </h3>
                <div className="max-h-36 overflow-y-auto rounded-[8px] border border-[#DFC9A1] bg-[#F7ECD9] p-2.5 font-mono text-[11px] text-[#714A10]">
                  <ul className="list-disc space-y-0.5 pl-4">
                    {selectedLog.metadata.errors.map((err, idx) => (
                      <li key={`${err.raw}-${idx}`}>
                        {err.raw}: {err.reason}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            ) : null}

            <div className="flex justify-end border-t border-line pt-3">
              <button
                type="button"
                onClick={() => setSelectedLog(null)}
                className="kopdes-btn-ghost text-xs"
              >
                Tutup
              </button>
            </div>
          </div>
        ) : null}
      </ModalDialog>
    </AppShell>
  );
}
