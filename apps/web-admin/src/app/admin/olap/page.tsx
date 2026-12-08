"use client";

import type { JobStatus } from "@kopdes/shared/enums";
import { formatRupiah, formatTanggalKopdes } from "@kopdes/shared/format";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Database,
  Flame,
  History,
  Play,
  RefreshCw,
  Square,
  XCircle,
  Zap,
} from "lucide-react";
import { useCallback, useEffect, useId, useState } from "react";
import { AccessibleTabs, type TabDefinition } from "../../../components/AccessibleTabs.tsx";
import { AppShell } from "../../../components/AppShell.tsx";
import { ModalDialog } from "../../../components/ModalDialog.tsx";
import { TableRegion } from "../../../components/TableRegion.tsx";
import type {
  OlapStatusDto,
  SimulatorBurstResultDto,
  SimulatorStatusDto,
} from "../../../lib/analytics-types.ts";
import { ApiClientError, apiRequest } from "../../../lib/api.ts";
import type { KopdesDto } from "../../../lib/types.ts";

type AdminOlapTab = "sync" | "simulator";

const TABS: ReadonlyArray<TabDefinition<AdminOlapTab>> = [
  { id: "sync", label: "Sinkronisasi ClickHouse", icon: Database },
  { id: "simulator", label: "Simulasi Data Demo", icon: Zap },
];

function formatDuration(ms: number | null): string {
  if (ms === null) return "Berjalan…";
  if (ms < 1000) return `${ms} md`;
  const sec = ms / 1000;
  if (sec < 60) return `${sec.toFixed(1)} dtk`;
  return `${Math.floor(sec / 60)}m ${Math.round(sec % 60)}d`;
}

function JobPill({ status }: { status: JobStatus }) {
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

const BURST_DAY_PRESETS = [7, 30, 90, 180] as const;

export default function AdminOlapPage() {
  const tabPrefix = useId();
  const [activeTab, setActiveTab] = useState<AdminOlapTab>("sync");

  // State tab Sinkronisasi ClickHouse
  const [olap, setOlap] = useState<OlapStatusDto | null>(null);
  const [olapLoading, setOlapLoading] = useState(true);
  const [syncBusy, setSyncBusy] = useState<"incremental" | "full" | null>(null);
  const [confirmFullOpen, setConfirmFullOpen] = useState(false);

  // State tab Simulasi Data Demo
  const [simStatus, setSimStatus] = useState<SimulatorStatusDto | null>(null);
  const [kopdesList, setKopdesList] = useState<KopdesDto[]>([]);
  const [filterProv, setFilterProv] = useState("");
  const [filterKab, setFilterKab] = useState("");
  const [selectedKopdesIds, setSelectedKopdesIds] = useState<string[]>([]);
  const [simBusy, setSimBusy] = useState(false);

  // Config Live Stream
  const [ratePerSec, setRatePerSec] = useState(5);
  const [maxDurationSec, setMaxDurationSec] = useState(60);
  const [maxTransactions, setMaxTransactions] = useState(400);
  const [syncIntervalSec, setSyncIntervalSec] = useState(5);

  // Config Variasi Bersama
  const [qrisPct, setQrisPct] = useState(35);
  const [voidPct, setVoidPct] = useState(4);
  const [overridePct, setOverridePct] = useState(5);
  const [marginTipisPct, setMarginTipisPct] = useState(14);
  const [tanpaBuktiPct, setTanpaBuktiPct] = useState(12);
  const [includeRestock, setIncludeRestock] = useState(true);
  const [includeAnomalies, setIncludeAnomalies] = useState(true);

  // Config Burst Historis
  const [burstDays, setBurstDays] = useState<number>(30);
  const [burstAvgPerDay, setBurstAvgPerDay] = useState<number>(8);
  const [burstIncludeRab, setBurstIncludeRab] = useState(true);
  const [burstSyncCh, setBurstSyncCh] = useState(true);
  const [confirmBurstOpen, setConfirmBurstOpen] = useState(false);
  const [burstBusy, setBurstBusy] = useState(false);
  const [burstResult, setBurstResult] = useState<SimulatorBurstResultDto | null>(null);

  // Feedback banner
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadOlapStatus = useCallback(async () => {
    setOlapLoading(true);
    try {
      const res = await apiRequest<OlapStatusDto>("/jobs/olap/status");
      setOlap(res.data);
    } catch (e) {
      setErrorMsg(e instanceof ApiClientError ? e.message : "Gagal memuat status ClickHouse.");
    } finally {
      setOlapLoading(false);
    }
  }, []);

  const loadSimStatus = useCallback(async () => {
    try {
      const res = await apiRequest<SimulatorStatusDto>("/admin/simulator/status");
      setSimStatus(res.data);
    } catch {
      // Abaikan saat poll gagal sementara
    }
  }, []);

  useEffect(() => {
    void loadOlapStatus();
    void loadSimStatus();
    void (async () => {
      try {
        const res = await apiRequest<KopdesDto[]>("/kopdes?limit=100&status=AKTIF");
        setKopdesList(res.data);
        // Default pilih Kopdes di provinsi pertama agar langsung satu wilayah
        const firstProv = res.data[0]?.provinsi_kode;
        if (firstProv) {
          setFilterProv(firstProv);
          setSelectedKopdesIds(
            res.data.filter((k) => k.provinsi_kode === firstProv).map((k) => k.id),
          );
        }
      } catch {
        // Abaikan
      }
    })();
  }, [loadOlapStatus, loadSimStatus]);

  // Polling cepat 1,5 detik saat live stream aktif
  useEffect(() => {
    if (!simStatus?.running && !simStatus?.burst_running) return undefined;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void loadSimStatus();
      }
    }, 1500);
    return () => window.clearInterval(id);
  }, [simStatus?.running, simStatus?.burst_running, loadSimStatus]);

  const handleTriggerSync = async (mode: "incremental" | "full") => {
    setSyncBusy(mode);
    setConfirmFullOpen(false);
    setNotice(null);
    setErrorMsg(null);
    try {
      const res = await apiRequest<{
        mode: string;
        totalRows: number;
        durationMs: number;
      }>("/jobs/olap/sync", {
        method: "POST",
        body: { mode },
      });
      setNotice(
        `Sinkronisasi ClickHouse (${res.data.mode}) selesai: ${res.data.totalRows.toLocaleString("id-ID")} baris diproses dalam ${formatDuration(res.data.durationMs)}.`,
      );
      await loadOlapStatus();
    } catch (e) {
      setErrorMsg(e instanceof ApiClientError ? e.message : "Gagal menjalankan sinkronisasi OLAP.");
    } finally {
      setSyncBusy(null);
    }
  };

  const provinces = [
    ...new Map(
      kopdesList.map((k) => [k.provinsi_kode, { kode: k.provinsi_kode, nama: k.provinsi_nama }]),
    ).values(),
  ].sort((a, b) => a.nama.localeCompare(b.nama));

  const kabKotas = [
    ...new Map(
      kopdesList
        .filter((k) => !filterProv || k.provinsi_kode === filterProv)
        .map((k) => [k.kab_kota_kode, { kode: k.kab_kota_kode, nama: k.kab_kota_nama }]),
    ).values(),
  ].sort((a, b) => a.nama.localeCompare(b.nama));

  const visibleKopdes = kopdesList.filter((k) => {
    if (filterProv && k.provinsi_kode !== filterProv) return false;
    if (filterKab && k.kab_kota_kode !== filterKab) return false;
    return true;
  });

  const toggleKopdes = (id: string) => {
    setSelectedKopdesIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleStartLive = async () => {
    if (selectedKopdesIds.length === 0) {
      setErrorMsg("Pilih minimal 1 Kopdes target terlebih dahulu.");
      return;
    }
    setSimBusy(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      const res = await apiRequest<SimulatorStatusDto>("/admin/simulator/start", {
        method: "POST",
        body: {
          kopdes_ids: selectedKopdesIds,
          rate_per_sec: ratePerSec,
          max_duration_sec: maxDurationSec,
          max_transactions: maxTransactions,
          sync_interval_sec: syncIntervalSec,
          qris_ratio: qrisPct / 100,
          void_ratio: voidPct / 100,
          override_ratio: overridePct / 100,
          margin_tipis_ratio: marginTipisPct / 100,
          tanpa_bukti_ratio: tanpaBuktiPct / 100,
          include_restock: includeRestock,
          include_anomalies: includeAnomalies,
        },
      });
      setSimStatus(res.data);
      setNotice(
        `Live Stream dimulai untuk ${res.data.target_kopdes.length} Kopdes (${ratePerSec} trx/dtk). Buka halaman Analitik Pemerintah/Pengurus dengan Auto-Refresh untuk melihat grafik bergerak!`,
      );
    } catch (e) {
      setErrorMsg(e instanceof ApiClientError ? e.message : "Gagal memulai live stream simulator.");
    } finally {
      setSimBusy(false);
    }
  };

  const handleStopLive = async () => {
    setSimBusy(true);
    setErrorMsg(null);
    try {
      const res = await apiRequest<SimulatorStatusDto>("/admin/simulator/stop", {
        method: "POST",
      });
      setSimStatus(res.data);
      setNotice(
        `Live Stream dihentikan. Total ${res.data.stats.generated_sales.toLocaleString("id-ID")} penjualan & ${res.data.stats.generated_purchases.toLocaleString("id-ID")} PO restock tercatat.`,
      );
      void loadOlapStatus();
    } catch (e) {
      setErrorMsg(e instanceof ApiClientError ? e.message : "Gagal menghentikan simulator.");
    } finally {
      setSimBusy(false);
    }
  };

  const handleRunBurst = async () => {
    setConfirmBurstOpen(false);
    if (selectedKopdesIds.length === 0) {
      setErrorMsg("Pilih minimal 1 Kopdes target terlebih dahulu.");
      return;
    }
    setBurstBusy(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      const res = await apiRequest<SimulatorBurstResultDto>("/admin/simulator/burst", {
        method: "POST",
        body: {
          kopdes_ids: selectedKopdesIds,
          days: burstDays,
          avg_sales_per_day_per_kopdes: burstAvgPerDay,
          qris_ratio: qrisPct / 100,
          void_ratio: voidPct / 100,
          override_ratio: overridePct / 100,
          margin_tipis_ratio: marginTipisPct / 100,
          tanpa_bukti_ratio: tanpaBuktiPct / 100,
          include_restock: includeRestock,
          include_rab_expenses: burstIncludeRab,
          include_anomalies: includeAnomalies,
          sync_clickhouse: burstSyncCh,
        },
      });
      setBurstResult(res.data);
      setNotice(
        `Burst historis ${res.data.days} hari selesai dalam ${formatDuration(res.data.duration_ms)}: ${res.data.generated_sales.toLocaleString("id-ID")} penjualan, ${res.data.generated_purchases.toLocaleString("id-ID")} PO, ${res.data.generated_anomalies.toLocaleString("id-ID")} anomali.`,
      );
      await Promise.all([loadSimStatus(), loadOlapStatus()]);
    } catch (e) {
      setErrorMsg(e instanceof ApiClientError ? e.message : "Gagal menjalankan burst historis.");
    } finally {
      setBurstBusy(false);
    }
  };

  const estimatedBurstTx = selectedKopdesIds.length * burstDays * burstAvgPerDay;
  const burstTooBig = estimatedBurstTx > 12_000;
  const simEnabled = simStatus?.enabled ?? false;
  const isRunning = simStatus?.running ?? false;

  return (
    <AppShell
      title="OLAP ClickHouse & Simulasi Data"
      subtitle="Pantau kesehatan & watermark sinkronisasi PostgreSQL → ClickHouse, serta jalankan simulator transaksi acak untuk demo analitik (non-produksi)."
      actions={
        <button
          type="button"
          onClick={() => {
            void loadOlapStatus();
            void loadSimStatus();
          }}
          className="kopdes-btn-secondary inline-flex items-center gap-1.5 text-xs"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${olapLoading ? "animate-spin" : ""}`}
            aria-hidden="true"
          />
          Segarkan Status
        </button>
      }
    >
      {notice ? (
        <output className="mb-4 flex items-start gap-2.5 rounded-[10px] border border-[#C2D3BE] bg-[#E6EDE4] px-4 py-3 text-xs text-[#2F4F2B]">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{notice}</span>
        </output>
      ) : null}

      {errorMsg ? (
        <div
          role="alert"
          className="mb-4 flex items-start gap-2.5 rounded-[10px] border border-[#E3BFB6] bg-[#F5E2DD] px-4 py-3 text-xs text-[#8A2C1C]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      ) : null}

      <AccessibleTabs
        idPrefix={tabPrefix}
        ariaLabel="Menu OLAP dan Simulasi Data"
        tabs={TABS.map((t) => (t.id === "simulator" && isRunning ? { ...t, badge: "LIVE" } : t))}
        activeId={activeTab}
        onChange={setActiveTab}
      />

      {/* TAB 1: SINKRONISASI CLICKHOUSE */}
      {activeTab === "sync" ? (
        <div role="tabpanel" aria-labelledby={`${tabPrefix}-tab-sync`} className="space-y-6">
          {/* Ringkasan & Tombol Aksi */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-[12px] border border-line bg-card p-5">
              <div className="font-mono text-[11px] text-muted">Status ClickHouse</div>
              <div className="mt-2 flex items-center gap-2">
                <span
                  className={`h-2.5 w-2.5 rounded-full ${
                    olap?.clickhouse_status === "ok" ? "bg-[#5E7E57]" : "bg-[#B8432E]"
                  }`}
                />
                <span className="font-display text-2xl text-ink">
                  {olapLoading && !olap
                    ? "—"
                    : olap?.clickhouse_status === "ok"
                      ? "Terhubung"
                      : "Tidak Aktif"}
                </span>
              </div>
              <div className="mt-1 font-mono text-[11px] text-subtle">
                {olap?.clickhouse_host ?? "—"}
              </div>
            </div>

            <div className="rounded-[12px] border border-line bg-card p-5">
              <div className="font-mono text-[11px] text-muted">ANALYTICS_DRIVER</div>
              <div className="font-display mt-2 text-2xl text-ink uppercase">
                {olap?.configured_driver ?? "—"}
              </div>
              <div className="mt-1 text-[11px] text-subtle">
                Auto-fallback aman ke PostgreSQL aktif
              </div>
            </div>

            <div className="rounded-[12px] border border-line bg-card p-5">
              <div className="font-mono text-[11px] text-muted">Jadwal Worker ETL</div>
              <div className="font-mono mt-2 text-xl font-semibold text-ink">
                {olap?.olap_sync_cron ?? "*/5 * * * *"}
              </div>
              <div className="mt-1 text-[11px] text-subtle">
                {olap?.olap_sync_enabled ? "Auto-sync worker aktif" : "Auto-sync worker nonaktif"}
              </div>
            </div>

            <div className="rounded-[12px] border border-line bg-card p-5">
              <div className="font-mono text-[11px] text-muted">Sinkron Terakhir</div>
              <div className="mt-2 font-mono text-sm font-semibold text-ink">
                {olap?.last_synced_at ? formatTanggalKopdes(olap.last_synced_at) : "Belum pernah"}
              </div>
              <div className="mt-1 text-[11px] text-subtle">
                {olap?.streams.length ?? 0} stream terdaftar
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 rounded-[12px] border border-line bg-card p-5">
            <div>
              <h2 className="font-display text-xl font-medium text-ink">
                Pemicu Manual Sinkronisasi OLAP
              </h2>
              <p className="mt-1 text-xs text-muted">
                <strong>Sinkron Inkremental</strong> hanya memproses perubahan sejak watermark
                terakhir. <strong>Backfill Penuh</strong> mengosongkan lalu mengisi ulang seluruh 13
                tabel ClickHouse dari PostgreSQL.
              </p>
              {olap && olap.clickhouse_status !== "ok" ? (
                <p className="mt-2 font-mono text-[11px] text-brand">
                  ClickHouse offline — jalankan <code>bun run olap:up</code> di folder{" "}
                  <code>app/</code> untuk mengaktifkannya.
                </p>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={syncBusy !== null || olap?.clickhouse_status !== "ok"}
                onClick={() => void handleTriggerSync("incremental")}
                className="kopdes-btn-primary inline-flex items-center gap-1.5 text-xs"
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                {syncBusy === "incremental" ? "Menyinkronkan…" : "Sinkron Inkremental"}
              </button>
              <button
                type="button"
                disabled={syncBusy !== null || olap?.clickhouse_status !== "ok"}
                onClick={() => setConfirmFullOpen(true)}
                className="kopdes-btn-secondary inline-flex items-center gap-1.5 text-xs"
              >
                <Database className="h-3.5 w-3.5" aria-hidden="true" />
                {syncBusy === "full" ? "Memproses Backfill…" : "Backfill Penuh"}
              </button>
            </div>
          </div>

          {/* Tabel Watermark 12 Stream */}
          <section className="rounded-[12px] border border-line bg-card p-5">
            <h2 className="font-display mb-1 text-xl font-medium text-ink">
              Watermark &amp; Jumlah Baris per Tabel (12 Stream)
            </h2>
            <p className="mb-4 text-xs text-muted">
              Isolasi BR-10: <code>analytics_public</code> terpisah penuh dari{" "}
              <code>analytics_internal</code>.
            </p>
            <TableRegion labelledBy="olap-wm-caption">
              <table className="kopdes-table">
                <caption id="olap-wm-caption" className="visually-hidden">
                  Daftar watermark sinkronisasi ClickHouse
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Stream / Label</th>
                    <th scope="col">Database &amp; Tabel</th>
                    <th scope="col">Baris Tersimpan</th>
                    <th scope="col">Baris Sync Terakhir</th>
                    <th scope="col">Watermark Terakhir</th>
                  </tr>
                </thead>
                <tbody>
                  {!olap || olap.streams.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-xs text-muted">
                        {olap?.clickhouse_status === "ok"
                          ? "Belum ada data watermark — klik Backfill Penuh untuk inisialisasi awal."
                          : "ClickHouse sedang offline. Aktifkan container untuk melihat daftar watermark."}
                      </td>
                    </tr>
                  ) : (
                    olap.streams.map((st) => (
                      <tr key={st.stream_name}>
                        <th scope="row" className="text-xs font-semibold text-ink">
                          {st.label}
                        </th>
                        <td data-label="Tabel" className="font-mono text-[11px] text-muted">
                          <span
                            className={`mr-1.5 inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                              st.database === "analytics_public"
                                ? "bg-[#E6EDE4] text-[#2F4F2B]"
                                : "bg-[#E3ECF0] text-[#284958]"
                            }`}
                          >
                            {st.database === "analytics_public" ? "PUBLIK" : "INTERNAL"}
                          </span>
                          {st.table_name}
                        </td>
                        <td data-label="Tersimpan" className="font-mono text-xs font-semibold">
                          {st.stored_rows.toLocaleString("id-ID")}
                        </td>
                        <td data-label="Terakhir Sync" className="font-mono text-xs text-muted">
                          {st.rows_last_synced.toLocaleString("id-ID")}
                        </td>
                        <td data-label="Watermark" className="font-mono text-[11px] text-muted">
                          {st.last_watermark ? formatTanggalKopdes(st.last_watermark) : "—"}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </TableRegion>
          </section>

          {/* Riwayat Eksekusi Job */}
          <section className="rounded-[12px] border border-line bg-card p-5">
            <h2 className="font-display mb-1 text-xl font-medium text-ink">
              Riwayat Eksekusi <code>olap:sync-clickhouse</code>
            </h2>
            <p className="mb-4 text-xs text-muted">20 eksekusi sinkronisasi terakhir.</p>
            <TableRegion labelledBy="olap-log-caption">
              <table className="kopdes-table">
                <caption id="olap-log-caption" className="visually-hidden">
                  Riwayat job sinkronisasi ClickHouse
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Waktu Mulai</th>
                    <th scope="col">Mode / Pemicu</th>
                    <th scope="col">Status</th>
                    <th scope="col">Baris Tersimpan</th>
                    <th scope="col">Durasi</th>
                    <th scope="col">Catatan</th>
                  </tr>
                </thead>
                <tbody>
                  {!olap || olap.recent_logs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-xs text-muted">
                        Belum ada log eksekusi sinkronisasi ClickHouse.
                      </td>
                    </tr>
                  ) : (
                    olap.recent_logs.map((log) => {
                      const modeLabel =
                        typeof log.metadata?.mode === "string" ? log.metadata.mode : "incremental";
                      return (
                        <tr key={log.id}>
                          <th scope="row" className="font-mono text-[11px] font-medium text-ink">
                            {formatTanggalKopdes(log.started_at)}
                          </th>
                          <td data-label="Mode" className="text-xs">
                            <span className="font-mono font-semibold uppercase">{modeLabel}</span>{" "}
                            <span className="text-muted">
                              · {log.triggered_by}
                              {log.triggered_by_user_nama ? ` (${log.triggered_by_user_nama})` : ""}
                            </span>
                          </td>
                          <td data-label="Status">
                            <JobPill status={log.status} />
                          </td>
                          <td data-label="Baris" className="font-mono text-xs">
                            {log.records_saved.toLocaleString("id-ID")}
                          </td>
                          <td data-label="Durasi" className="font-mono text-xs text-muted">
                            {formatDuration(log.duration_ms)}
                          </td>
                          <td data-label="Catatan" className="max-w-xs truncate text-xs text-brand">
                            {log.error_message ?? <span className="text-subtle">—</span>}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </TableRegion>
          </section>
        </div>
      ) : (
        /* TAB 2: SIMULASI DATA DEMO */
        <div role="tabpanel" aria-labelledby={`${tabPrefix}-tab-simulator`} className="space-y-6">
          {/* Banner Guardrail */}
          {!simEnabled ? (
            <div
              role="alert"
              className="flex items-start gap-3 rounded-[12px] border border-[#E3BFB6] bg-[#F5E2DD] p-4 text-xs text-[#8A2C1C]"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-semibold">
                  {simStatus?.is_production
                    ? "Simulator Data Demo Nonaktif Permanen (Production)"
                    : "Simulator Data Demo Belum Diaktifkan"}
                </p>
                <p className="mt-1">
                  {simStatus?.is_production
                    ? "Demi integritas audit, fitur ini selalu diblokir saat NODE_ENV=production."
                    : "Tambahkan ENABLE_DEMO_SIMULATOR=true pada file app/.env lalu restart API server untuk mengaktifkan simulasi demo."}
                </p>
              </div>
            </div>
          ) : (
            <div className="flex items-start gap-3 rounded-[12px] border border-[#DFC9A1] bg-[#F7ECD9]/75 p-4 text-xs text-[#714A10]">
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0 text-[#C1862A]"
                aria-hidden="true"
              />
              <div>
                <p className="font-semibold">Mode Demo E2E (PostgreSQL → ClickHouse)</p>
                <p className="mt-1 leading-relaxed">
                  Transaksi simulasi ditulis langsung ke PostgreSQL dengan perangkat{" "}
                  <code className="font-mono font-semibold">SIM01</code>, tetap mematuhi aturan{" "}
                  <code>BR-01</code>–<code>BR-18</code> (kunci HET, auto pemasukan/pengeluaran,
                  koreksi void), lalu otomatis disinkronkan ke ClickHouse. Karena trigger
                  imutabilitas <code>BR-01/BR-08</code>, data tidak dapat dihapus dari UI — untuk
                  membersihkan jalankan{" "}
                  <code className="font-mono font-semibold">
                    bun run db:reset &amp;&amp; bun run db:migrate &amp;&amp; bun run db:seed
                  </code>
                  .
                </p>
              </div>
            </div>
          )}

          {/* Panel 1: Pilih Wilayah & Target Kopdes */}
          <section className="rounded-[12px] border border-line bg-card p-5">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="font-display text-xl font-medium text-ink">
                  1. Pilih Wilayah &amp; Target Kopdes
                </h2>
                <p className="text-xs text-muted">
                  Pilih beberapa Kopdes dalam satu wilayah yang sama agar perbandingan grafik
                  Pemerintah lebih kontras. Terpilih:{" "}
                  <strong className="font-mono text-ink">{selectedKopdesIds.length} Kopdes</strong>.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedKopdesIds(visibleKopdes.map((k) => k.id))}
                  className="kopdes-btn-ghost text-xs"
                >
                  Pilih Semua di Filter ({visibleKopdes.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedKopdesIds([])}
                  className="kopdes-btn-ghost text-xs"
                >
                  Kosongkan
                </button>
              </div>
            </div>

            <div className="mb-4 flex flex-wrap gap-3">
              <div>
                <label
                  htmlFor="sim-prov"
                  className="mb-1 block text-[11px] font-semibold text-muted"
                >
                  Filter Provinsi
                </label>
                <select
                  id="sim-prov"
                  value={filterProv}
                  onChange={(e) => {
                    const next = e.target.value;
                    setFilterProv(next);
                    setFilterKab("");
                    setSelectedKopdesIds(
                      kopdesList.filter((k) => !next || k.provinsi_kode === next).map((k) => k.id),
                    );
                  }}
                  className="kopdes-input text-xs"
                >
                  <option value="">Semua Provinsi ({kopdesList.length} Kopdes)</option>
                  {provinces.map((p) => (
                    <option key={p.kode} value={p.kode}>
                      {p.nama}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="sim-kab"
                  className="mb-1 block text-[11px] font-semibold text-muted"
                >
                  Filter Kab/Kota
                </label>
                <select
                  id="sim-kab"
                  value={filterKab}
                  onChange={(e) => {
                    const next = e.target.value;
                    setFilterKab(next);
                    setSelectedKopdesIds(
                      kopdesList
                        .filter(
                          (k) =>
                            (!filterProv || k.provinsi_kode === filterProv) &&
                            (!next || k.kab_kota_kode === next),
                        )
                        .map((k) => k.id),
                    );
                  }}
                  className="kopdes-input text-xs"
                >
                  <option value="">Semua Kab/Kota</option>
                  {kabKotas.map((kb) => (
                    <option key={kb.kode} value={kb.kode}>
                      {kb.nama}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {visibleKopdes.map((k) => {
                const checked = selectedKopdesIds.includes(k.id);
                return (
                  <label
                    key={k.id}
                    className={`flex cursor-pointer items-start gap-2.5 rounded-[10px] border p-3 text-xs transition ${
                      checked
                        ? "border-brand bg-brand-soft/45"
                        : "border-line bg-canvas/50 hover:border-line-strong"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleKopdes(k.id)}
                      className="mt-0.5 accent-[#B8432E]"
                    />
                    <span className="min-w-0">
                      <span className="block truncate font-semibold text-ink">{k.nama}</span>
                      <span className="block font-mono text-[10px] text-muted">
                        {k.kode} · {k.kab_kota_nama}, {k.provinsi_nama}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </section>

          {/* Panel 2: Parameter Variasi Acak */}
          <section className="rounded-[12px] border border-line bg-card p-5">
            <h2 className="font-display mb-1 text-xl font-medium text-ink">2. Variasi Data Acak</h2>
            <p className="mb-4 text-xs text-muted">
              Berlaku untuk mode Live Stream maupun Burst Historis. Barang teregulasi (HET) selalu
              terkunci dari override &amp; promo (<code>BR-05/BR-17</code>).
            </p>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              <div>
                <label
                  htmlFor="sim-qris"
                  className="mb-1 block text-[11px] font-semibold text-muted"
                >
                  Rasio QRIS (%)
                </label>
                <input
                  id="sim-qris"
                  type="number"
                  min={0}
                  max={100}
                  value={qrisPct}
                  onChange={(e) => setQrisPct(Math.max(0, Math.min(100, Number(e.target.value))))}
                  className="kopdes-input w-full font-mono text-xs"
                />
              </div>
              <div>
                <label
                  htmlFor="sim-void"
                  className="mb-1 block text-[11px] font-semibold text-muted"
                >
                  Rasio Void (%)
                </label>
                <input
                  id="sim-void"
                  type="number"
                  min={0}
                  max={30}
                  value={voidPct}
                  onChange={(e) => setVoidPct(Math.max(0, Math.min(30, Number(e.target.value))))}
                  className="kopdes-input w-full font-mono text-xs"
                />
              </div>
              <div>
                <label
                  htmlFor="sim-ovr"
                  className="mb-1 block text-[11px] font-semibold text-muted"
                >
                  Override Non-HET (%)
                </label>
                <input
                  id="sim-ovr"
                  type="number"
                  min={0}
                  max={30}
                  value={overridePct}
                  onChange={(e) =>
                    setOverridePct(Math.max(0, Math.min(30, Number(e.target.value))))
                  }
                  className="kopdes-input w-full font-mono text-xs"
                />
              </div>
              <div>
                <label
                  htmlFor="sim-margin"
                  className="mb-1 block text-[11px] font-semibold text-muted"
                >
                  Margin Tipis PO (%)
                </label>
                <input
                  id="sim-margin"
                  type="number"
                  min={0}
                  max={40}
                  value={marginTipisPct}
                  onChange={(e) =>
                    setMarginTipisPct(Math.max(0, Math.min(40, Number(e.target.value))))
                  }
                  className="kopdes-input w-full font-mono text-xs"
                />
              </div>
              <div>
                <label
                  htmlFor="sim-bukti"
                  className="mb-1 block text-[11px] font-semibold text-muted"
                >
                  Tanpa Bukti (%)
                </label>
                <input
                  id="sim-bukti"
                  type="number"
                  min={0}
                  max={50}
                  value={tanpaBuktiPct}
                  onChange={(e) =>
                    setTanpaBuktiPct(Math.max(0, Math.min(50, Number(e.target.value))))
                  }
                  className="kopdes-input w-full font-mono text-xs"
                />
              </div>
            </div>
            <div className="mt-4 flex flex-wrap gap-5 text-xs">
              <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-ink">
                <input
                  type="checkbox"
                  checked={includeRestock}
                  onChange={(e) => setIncludeRestock(e.target.checked)}
                  className="accent-[#B8432E]"
                />
                Auto-restock Pembelian (PO ke pemasok saat stok menipis)
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-ink">
                <input
                  type="checkbox"
                  checked={includeAnomalies}
                  onChange={(e) => setIncludeAnomalies(e.target.checked)}
                  className="accent-[#B8432E]"
                />
                Bangkitkan Anomali realistis (margin tipis, tanpa bukti, override, transaksi besar)
              </label>
            </div>
          </section>

          {/* Panel 3: Dua Mode (Live Stream & Burst Historis) */}
          <div className="grid gap-6 lg:grid-cols-2">
            {/* Mode A: Live Stream Real-Time */}
            <section className="rounded-[12px] border border-line bg-card p-5">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Flame className="h-5 w-5 text-brand" aria-hidden="true" />
                  <h2 className="font-display text-xl font-medium text-ink">
                    Live Stream (1–10 trx/dtk)
                  </h2>
                </div>
                {isRunning ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E3BFB6] bg-[#F5E2DD] px-2.5 py-0.5 font-mono text-[10px] font-bold text-brand">
                    <span className="h-2 w-2 animate-pulse rounded-full bg-brand" />
                    BERJALAN · {simStatus?.stats.actual_tps ?? 0} trx/dtk
                  </span>
                ) : (
                  <span className="rounded-full border border-line bg-elevated px-2.5 py-0.5 font-mono text-[10px] text-muted">
                    IDLE
                  </span>
                )}
              </div>
              <p className="mb-4 text-xs text-muted">
                Cocok untuk demo langsung di dua tab: jalankan stream di sini, lalu pantau grafik
                bergerak dengan Auto-Refresh di halaman Analitik.
              </p>

              <div className="space-y-3">
                <div>
                  <div className="mb-1 flex items-center justify-between text-[11px]">
                    <label htmlFor="sim-rate" className="font-semibold text-muted">
                      Kecepatan Transaksi
                    </label>
                    <span className="font-mono font-bold text-brand">{ratePerSec} trx / detik</span>
                  </div>
                  <input
                    id="sim-rate"
                    type="range"
                    min={1}
                    max={10}
                    value={ratePerSec}
                    disabled={isRunning}
                    onChange={(e) => setRatePerSec(Number(e.target.value))}
                    className="w-full accent-[#B8432E]"
                  />
                  <div className="flex justify-between font-mono text-[10px] text-subtle">
                    <span>1/dtk</span>
                    <span>5/dtk</span>
                    <span>10/dtk</span>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label
                      htmlFor="sim-dur"
                      className="mb-1 block text-[11px] font-semibold text-muted"
                    >
                      Batas Durasi (dtk)
                    </label>
                    <input
                      id="sim-dur"
                      type="number"
                      min={10}
                      max={300}
                      disabled={isRunning}
                      value={maxDurationSec}
                      onChange={(e) =>
                        setMaxDurationSec(Math.max(10, Math.min(300, Number(e.target.value))))
                      }
                      className="kopdes-input w-full font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="sim-max"
                      className="mb-1 block text-[11px] font-semibold text-muted"
                    >
                      Maks Transaksi
                    </label>
                    <input
                      id="sim-max"
                      type="number"
                      min={10}
                      max={5000}
                      disabled={isRunning}
                      value={maxTransactions}
                      onChange={(e) =>
                        setMaxTransactions(Math.max(10, Math.min(5000, Number(e.target.value))))
                      }
                      className="kopdes-input w-full font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="sim-syncint"
                      className="mb-1 block text-[11px] font-semibold text-muted"
                    >
                      Auto-Sync CH (dtk)
                    </label>
                    <input
                      id="sim-syncint"
                      type="number"
                      min={3}
                      max={30}
                      disabled={isRunning}
                      value={syncIntervalSec}
                      onChange={(e) =>
                        setSyncIntervalSec(Math.max(3, Math.min(30, Number(e.target.value))))
                      }
                      className="kopdes-input w-full font-mono text-xs"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 pt-2">
                  {!isRunning ? (
                    <button
                      type="button"
                      disabled={
                        !simEnabled || simBusy || burstBusy || selectedKopdesIds.length === 0
                      }
                      onClick={() => void handleStartLive()}
                      className="kopdes-btn-primary inline-flex items-center gap-1.5 text-xs"
                    >
                      <Play className="h-3.5 w-3.5" aria-hidden="true" />
                      {simBusy ? "Memulai…" : "Mulai Live Stream"}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={simBusy}
                      onClick={() => void handleStopLive()}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] bg-ink px-4 py-2 text-xs font-semibold text-[#FFFDF9] hover:bg-ink-hover"
                    >
                      <Square className="h-3.5 w-3.5" aria-hidden="true" />
                      {simBusy ? "Menghentikan…" : "Hentikan & Sinkron"}
                    </button>
                  )}
                </div>
              </div>

              {/* Statistik Live Stream */}
              {simStatus && (simStatus.running || simStatus.stats.generated_sales > 0) ? (
                <div className="mt-5 space-y-3 border-t border-line-subtle pt-4">
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 text-xs">
                    <div className="rounded-[8px] border border-line bg-canvas p-2.5">
                      <div className="text-[10px] text-muted">Penjualan</div>
                      <div className="font-mono text-base font-bold text-ink">
                        {simStatus.stats.generated_sales.toLocaleString("id-ID")}
                      </div>
                      <div className="font-mono text-[10px] text-subtle">
                        {simStatus.elapsed_sec.toFixed(1)} dtk
                      </div>
                    </div>
                    <div className="rounded-[8px] border border-line bg-canvas p-2.5">
                      <div className="text-[10px] text-muted">Omzet Neto</div>
                      <div className="font-mono text-xs font-bold text-[#2F4F2B]">
                        {formatRupiah(simStatus.stats.total_omzet_neto)}
                      </div>
                      <div className="font-mono text-[10px] text-subtle">
                        Void {simStatus.stats.generated_voids} · Ovr{" "}
                        {simStatus.stats.generated_overrides}
                      </div>
                    </div>
                    <div className="rounded-[8px] border border-line bg-canvas p-2.5">
                      <div className="text-[10px] text-muted">PO / Anomali</div>
                      <div className="font-mono text-base font-bold text-ink">
                        {simStatus.stats.generated_purchases} /{" "}
                        {simStatus.stats.generated_anomalies}
                      </div>
                      <div className="font-mono text-[10px] text-subtle">
                        Sync CH: {simStatus.stats.last_sync_status}
                      </div>
                    </div>
                  </div>
                  {simStatus.stop_reason ? (
                    <p className="text-[11px] text-muted">
                      Status terakhir: <strong className="text-ink">{simStatus.stop_reason}</strong>
                    </p>
                  ) : null}
                  {simStatus.last_error ? (
                    <p className="text-[11px] text-brand">{simStatus.last_error}</p>
                  ) : null}
                </div>
              ) : null}
            </section>

            {/* Mode B: Burst Historis */}
            <section className="rounded-[12px] border border-line bg-card p-5">
              <div className="mb-3 flex items-center gap-2">
                <History className="h-5 w-5 text-[#284958]" aria-hidden="true" />
                <h2 className="font-display text-xl font-medium text-ink">
                  Burst Historis (Mundur 7–180 Hari)
                </h2>
              </div>
              <p className="mb-4 text-xs text-muted">
                Isi data acak mundur secara instan dengan pola jam ramai (pagi &amp; sore), lonjakan
                akhir pekan, produk *slow-moving*, fluktuasi harga beli, RAB bulanan, dan kepatuhan
                BR-19 agar semua grafik tren langsung hidup.
              </p>

              <div className="space-y-4">
                <div>
                  <span className="mb-1.5 block text-[11px] font-semibold text-muted">
                    Rentang Hari Mundur
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {BURST_DAY_PRESETS.map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setBurstDays(d)}
                        className={`cursor-pointer rounded-full border px-3.5 py-1 font-mono text-xs font-semibold transition ${
                          burstDays === d
                            ? "border-[#284958] bg-[#284958] text-[#FFFDF9]"
                            : "border-line bg-canvas text-muted hover:border-line-strong hover:text-ink"
                        }`}
                      >
                        {d} Hari
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between text-[11px]">
                    <label htmlFor="sim-avgday" className="font-semibold text-muted">
                      Rata-rata Penjualan / Hari / Kopdes
                    </label>
                    <span className="font-mono font-bold text-[#284958]">
                      {burstAvgPerDay} trx/hari
                    </span>
                  </div>
                  <input
                    id="sim-avgday"
                    type="range"
                    min={1}
                    max={30}
                    value={burstAvgPerDay}
                    onChange={(e) => setBurstAvgPerDay(Number(e.target.value))}
                    className="w-full accent-[#284958]"
                  />
                </div>

                <div className="space-y-2 text-xs">
                  <label className="flex cursor-pointer items-center gap-2 font-medium text-ink">
                    <input
                      type="checkbox"
                      checked={burstIncludeRab}
                      onChange={(e) => setBurstIncludeRab(e.target.checked)}
                      className="accent-[#284958]"
                    />
                    Buat draf RAB bulanan &amp; pengeluaran operasional (listrik, angkut, honor)
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 font-medium text-ink">
                    <input
                      type="checkbox"
                      checked={burstSyncCh}
                      onChange={(e) => setBurstSyncCh(e.target.checked)}
                      className="accent-[#284958]"
                    />
                    Otomatis sinkron inkremental ke ClickHouse setelah selesai
                  </label>
                </div>

                <div
                  className={`rounded-[10px] border px-3.5 py-2.5 font-mono text-[11px] ${
                    burstTooBig
                      ? "border-[#E3BFB6] bg-[#F5E2DD] text-[#8A2C1C]"
                      : "border-line bg-canvas text-muted"
                  }`}
                >
                  Estimasi:{" "}
                  <strong className="text-ink">
                    ~{estimatedBurstTx.toLocaleString("id-ID")} transaksi
                  </strong>{" "}
                  ({selectedKopdesIds.length} Kopdes × {burstDays} hari × {burstAvgPerDay}/hari)
                  {burstTooBig ? " — melebihi batas aman 12.000 transaksi!" : ""}
                </div>

                <button
                  type="button"
                  disabled={
                    !simEnabled ||
                    burstBusy ||
                    isRunning ||
                    burstTooBig ||
                    selectedKopdesIds.length === 0
                  }
                  onClick={() => setConfirmBurstOpen(true)}
                  className="kopdes-btn-secondary inline-flex items-center gap-1.5 text-xs"
                >
                  <History className="h-3.5 w-3.5" aria-hidden="true" />
                  {burstBusy ? "Membangkitkan Data Historis…" : "Jalankan Burst Historis"}
                </button>
              </div>

              {burstResult ? (
                <div className="mt-5 rounded-[10px] border border-[#C2D3BE] bg-[#E6EDE4]/55 p-3.5 text-xs">
                  <div className="font-semibold text-[#2F4F2B]">
                    Hasil Burst Terakhir ({burstResult.from_date} s.d. {burstResult.to_date})
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-1.5 font-mono text-[11px] text-ink">
                    <span>Penjualan: {burstResult.generated_sales.toLocaleString("id-ID")}</span>
                    <span>
                      PO Restock: {burstResult.generated_purchases.toLocaleString("id-ID")}
                    </span>
                    <span>Omzet: {formatRupiah(burstResult.total_omzet_neto)}</span>
                    <span>Anomali: {burstResult.generated_anomalies.toLocaleString("id-ID")}</span>
                    <span>RAB baru: {burstResult.generated_rab}</span>
                    <span>ClickHouse: {burstResult.clickhouse_sync}</span>
                  </div>
                </div>
              ) : null}
            </section>
          </div>

          {/* Live Event Feed */}
          {simStatus && simStatus.recent_events.length > 0 ? (
            <section className="rounded-[12px] border border-line bg-card p-5">
              <div className="mb-3 flex items-center gap-2">
                <Activity className="h-4 w-4 text-brand" aria-hidden="true" />
                <h2 className="font-display text-lg font-medium text-ink">
                  Aktivitas Simulator Terbaru
                </h2>
              </div>
              <div className="max-h-60 divide-y divide-line-subtle overflow-y-auto font-mono text-[11px]">
                {simStatus.recent_events.map((ev, i) => (
                  <div
                    key={`${ev.waktu}-${i}`}
                    className="flex flex-wrap items-center justify-between gap-2 py-2"
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-subtle">
                        {new Date(ev.waktu).toLocaleTimeString("id-ID")}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                          ev.jenis === "VOID"
                            ? "bg-[#F5E2DD] text-[#8A2C1C]"
                            : ev.jenis === "PEMBELIAN"
                              ? "bg-[#F7ECD9] text-[#714A10]"
                              : ev.jenis === "SYNC"
                                ? "bg-[#E3ECF0] text-[#284958]"
                                : "bg-[#E6EDE4] text-[#2F4F2B]"
                        }`}
                      >
                        {ev.jenis}
                      </span>
                      <span className="font-semibold text-ink">{ev.kopdes_kode}</span>
                      <span className="font-sans text-muted">{ev.ringkasan}</span>
                    </div>
                    {ev.nominal !== undefined ? (
                      <span className="font-semibold text-ink">{formatRupiah(ev.nominal)}</span>
                    ) : null}
                  </div>
                ))}
              </div>
            </section>
          ) : null}
        </div>
      )}

      {/* Modal Konfirmasi Backfill Penuh */}
      <ModalDialog
        open={confirmFullOpen}
        onClose={() => setConfirmFullOpen(false)}
        title="Konfirmasi Backfill Penuh ClickHouse"
        description="Aksi ini akan menjalankan TRUNCATE lalu mengisi ulang seluruh 13 tabel ClickHouse (analytics_public & analytics_internal) dari PostgreSQL."
      >
        <p className="text-xs leading-relaxed text-muted">
          Data sumber kebenaran di <strong>PostgreSQL tidak diubah</strong>. Selama proses berjalan,
          halaman Analitik mungkin sementara menampilkan angka parsial selama beberapa detik.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setConfirmFullOpen(false)}
            className="kopdes-btn-ghost text-xs"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={() => void handleTriggerSync("full")}
            className="kopdes-btn-primary text-xs"
          >
            Ya, Jalankan Backfill Penuh
          </button>
        </div>
      </ModalDialog>

      {/* Modal Konfirmasi Burst Historis */}
      <ModalDialog
        open={confirmBurstOpen}
        onClose={() => setConfirmBurstOpen(false)}
        title="Konfirmasi Burst Data Historis"
        description={`Akan membangkitkan ~${estimatedBurstTx.toLocaleString("id-ID")} transaksi acak pada ${selectedKopdesIds.length} Kopdes (${burstDays} hari mundur).`}
      >
        <p className="text-xs leading-relaxed text-muted">
          Seluruh transaksi simulasi ditulis ke <strong>PostgreSQL</strong> dan bersifat{" "}
          <strong>imutabel (`BR-01`)</strong>. Jika nanti ingin membersihkan data demo, jalankan{" "}
          <code>bun run db:reset</code> lewat terminal.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setConfirmBurstOpen(false)}
            className="kopdes-btn-ghost text-xs"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={() => void handleRunBurst()}
            className="kopdes-btn-primary text-xs"
          >
            Ya, Bangkitkan Data Demo
          </button>
        </div>
      </ModalDialog>
    </AppShell>
  );
}
