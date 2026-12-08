"use client";

import type { ScopeLevel } from "@kopdes/shared/enums";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Database,
  Download,
  FileSpreadsheet,
  Minus,
  RefreshCw,
} from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import type {
  AnalyticsGranularityFilter,
  AnalyticsSourceMetaDto,
} from "../../lib/analytics-types.ts";
import type { KopdesDto } from "../../lib/types.ts";

export const CHART_COLORS = {
  brand: "#B8432E",
  brandSoft: "#E3BFB6",
  sage: "#5E7E57",
  sageDark: "#2F4F2B",
  mist: "#284958",
  mistLight: "#5B8292",
  amber: "#C1862A",
  amberDark: "#714A10",
  ink: "#1A2935",
  muted: "#6B7882",
  palette: ["#B8432E", "#5E7E57", "#284958", "#C1862A", "#6F5B8C", "#5B8292", "#A46B49"],
} as const;

export const CHART_TOOLTIP_STYLE = {
  backgroundColor: "#FFFDF9",
  border: "1px solid var(--border-default)",
  borderRadius: "10px",
  fontSize: "12px",
  color: "#1A2935",
  boxShadow: "0 8px 20px rgba(26,41,53,0.08)",
} as const;

export function formatShortRp(val: number): string {
  const abs = Math.abs(val);
  const sign = val < 0 ? "-" : "";
  if (abs >= 1_000_000_000) return `${sign}${(abs / 1_000_000_000).toFixed(1)}M`;
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(1)}jt`;
  if (abs >= 1_000) return `${sign}${Math.round(abs / 1_000)}rb`;
  return String(Math.round(val));
}

export function formatShortDate(iso: string): string {
  if (iso.length === 7) return iso; // YYYY-MM
  const parts = iso.split("-");
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}`;
}

export function formatRelativeTimeId(iso: string | null): string {
  if (!iso) return "belum pernah";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "—";
  const diffSec = Math.max(0, Math.floor((Date.now() - dt.getTime()) / 1000));
  if (diffSec < 15) return "baru saja";
  if (diffSec < 60) return `${diffSec} dtk lalu`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} mnt lalu`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} jam lalu`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay} hari lalu`;
}

export type DatePresetKey = "7d" | "30d" | "90d" | "6m" | "12m" | "custom";

export const DATE_PRESETS: ReadonlyArray<{
  key: Exclude<DatePresetKey, "custom">;
  label: string;
  days: number;
}> = [
  { key: "7d", label: "7H", days: 7 },
  { key: "30d", label: "30H", days: 30 },
  { key: "90d", label: "90H", days: 90 },
  { key: "6m", label: "6B", days: 180 },
  { key: "12m", label: "12B", days: 365 },
];

export function computePresetRangeWib(days: number): { from: string; to: string } {
  const wibNow = new Date(Date.now() + 7 * 60 * 60 * 1000);
  const to = wibNow.toISOString().slice(0, 10);
  const fromDt = new Date(wibNow.getTime() - (days - 1) * 86_400_000);
  return { from: fromDt.toISOString().slice(0, 10), to };
}

export function useAutoRefresh(intervalSec: number, onTick: () => void) {
  useEffect(() => {
    if (intervalSec <= 0) return undefined;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        onTick();
      }
    }, intervalSec * 1000);
    return () => window.clearInterval(id);
  }, [intervalSec, onTick]);
}

export async function downloadAnalyticsExport(
  queryString: string,
  fallbackFilename: string,
): Promise<void> {
  const res = await fetch(`/api/v1/internal/analitik/export?${queryString}`, {
    method: "GET",
    credentials: "include",
  });
  if (!res.ok) {
    let msg = `Gagal mengunduh ekspor (HTTP ${res.status}).`;
    try {
      const json = (await res.json()) as { error?: { message?: string } };
      if (json.error?.message) msg = json.error.message;
    } catch {
      // Abaikan body non-JSON
    }
    throw new Error(msg);
  }
  const blob = await res.blob();
  const cd = res.headers.get("content-disposition") ?? "";
  const match = /filename="([^"]+)"/.exec(cd);
  const filename = match?.[1] ?? fallbackFilename;

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function AnalyticsSourceBadge({
  meta,
}: {
  meta: AnalyticsSourceMetaDto | null;
}) {
  if (!meta) return null;

  if (meta.fallback) {
    return (
      <span
        title={meta.fallback_reason ?? "ClickHouse tidak terjangkau"}
        className="inline-flex items-center gap-1.5 rounded-full border border-[#DFC9A1] bg-[#F7ECD9] px-2.5 py-1 text-[11px] font-semibold text-[#714A10]"
      >
        <AlertTriangle className="h-3 w-3 shrink-0 text-[#C1862A]" aria-hidden="true" />
        <span>Fallback: PostgreSQL</span>
        <span className="hidden text-[10px] font-normal sm:inline">(ClickHouse offline)</span>
      </span>
    );
  }

  if (meta.source === "clickhouse") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#C2D3BE] bg-[#E6EDE4] px-2.5 py-1 text-[11px] font-semibold text-[#2F4F2B]">
        <span className="h-1.5 w-1.5 rounded-full bg-[#5E7E57]" aria-hidden="true" />
        <Database className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>ClickHouse OLAP</span>
        {meta.last_synced_at ? (
          <span className="font-mono text-[10px] font-normal text-[#2F4F2B]/80">
            · sinkron {formatRelativeTimeId(meta.last_synced_at)}
          </span>
        ) : null}
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-elevated px-2.5 py-1 text-[11px] font-medium text-muted">
      <Database className="h-3 w-3 shrink-0 text-subtle" aria-hidden="true" />
      <span>Sumber: PostgreSQL</span>
    </span>
  );
}

export function DeltaPill({
  delta,
  currentValue,
  prevValue,
  invertColor = false,
  suffix = "%",
  label = "vs periode lalu",
}: {
  delta: number | null;
  currentValue?: number;
  prevValue?: number;
  invertColor?: boolean;
  suffix?: string;
  label?: string;
}) {
  if (delta === null) {
    if (currentValue !== undefined && currentValue > 0 && (prevValue ?? 0) === 0) {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-[#BDD0D9] bg-[#E3ECF0] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#284958]">
          Baru {label}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 font-mono text-[10px] text-subtle">
        <Minus className="h-2.5 w-2.5" aria-hidden="true" /> 0% {label}
      </span>
    );
  }

  const isUp = delta > 0;
  const isFlat = delta === 0;
  const isGood = isFlat ? null : invertColor ? !isUp : isUp;

  const cls =
    isGood === null
      ? "border-line bg-elevated text-muted"
      : isGood
        ? "border-[#C2D3BE] bg-[#E6EDE4] text-[#2F4F2B]"
        : "border-[#E3BFB6] bg-[#F5E2DD] text-[#8A2C1C]";

  const Icon = isFlat ? Minus : isUp ? ArrowUpRight : ArrowDownRight;
  const formatted = `${isUp ? "+" : ""}${delta.toFixed(1).replace(".", ",")}${suffix}`;

  return (
    <span
      className={`inline-flex items-center gap-0.5 rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${cls}`}
      title={`${formatted} ${label}`}
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      {formatted}
    </span>
  );
}

export function AnalyticsKpiCard({
  label,
  value,
  subtext,
  icon,
  delta,
  currentValue,
  prevValue,
  invertDelta = false,
  deltaSuffix = "%",
  tone = "default",
}: {
  label: string;
  value: string;
  subtext?: string;
  icon?: ReactNode;
  delta?: number | null;
  currentValue?: number;
  prevValue?: number;
  invertDelta?: boolean;
  deltaSuffix?: string;
  tone?: "default" | "alert" | "positive" | "info";
}) {
  const toneCls = {
    default: "border-line bg-card",
    alert: "border-[#E3BFB6] bg-[#F5E2DD]/45",
    positive: "border-[#C2D3BE] bg-[#E6EDE4]/45",
    info: "border-[#BDD0D9] bg-[#E3ECF0]/45",
  }[tone];

  return (
    <div className={`rounded-[12px] border p-4 sm:p-5 ${toneCls}`}>
      <div className="flex items-center justify-between gap-2 text-[11px] text-muted">
        <span className="truncate font-mono">{label}</span>
        {icon ? <span className="shrink-0">{icon}</span> : null}
      </div>
      <div className="font-display mt-2 text-2xl font-normal tracking-[-0.01em] text-ink tabular-nums sm:text-[1.75rem]">
        {value}
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        {delta !== undefined ? (
          <DeltaPill
            delta={delta}
            currentValue={currentValue}
            prevValue={prevValue}
            invertColor={invertDelta}
            suffix={deltaSuffix}
          />
        ) : (
          <span />
        )}
        {subtext ? <span className="font-mono text-[11px] text-subtle">{subtext}</span> : null}
      </div>
    </div>
  );
}

export function ChartCard({
  title,
  subtitle,
  action,
  children,
  className = "",
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`rounded-[12px] border border-line bg-card p-5 ${className}`}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-medium text-ink sm:text-xl">{title}</h2>
          {subtitle ? <p className="mt-0.5 text-xs text-muted">{subtitle}</p> : null}
        </div>
        {action ? <div className="shrink-0">{action}</div> : null}
      </div>
      {children}
    </section>
  );
}

export function EmptyChartState({
  message = "Belum ada data pada rentang tanggal dan filter ini.",
  hint,
  heightClass = "h-56",
}: {
  message?: string;
  hint?: string;
  heightClass?: string;
}) {
  return (
    <div
      className={`flex ${heightClass} flex-col items-center justify-center rounded-[10px] border border-dashed border-line bg-canvas/55 px-4 text-center`}
    >
      <p className="text-xs font-medium text-muted">{message}</p>
      {hint ? <p className="mt-1 max-w-md text-[11px] text-subtle">{hint}</p> : null}
    </div>
  );
}

export function AnalyticsLoadingGrid() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Memuat data analitik">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="h-28 animate-pulse rounded-[12px] border border-line bg-card/70 p-5"
          />
        ))}
      </div>
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="h-72 animate-pulse rounded-[12px] border border-line bg-card/70 lg:col-span-2" />
        <div className="h-72 animate-pulse rounded-[12px] border border-line bg-card/70" />
      </div>
    </div>
  );
}

interface AnalyticsFilterBarProps {
  preset: DatePresetKey;
  fromDate: string;
  toDate: string;
  granularity: AnalyticsGranularityFilter;
  showGranularity?: boolean;
  onSelectPreset: (key: Exclude<DatePresetKey, "custom">, days: number) => void;
  onChangeFrom: (val: string) => void;
  onChangeTo: (val: string) => void;
  onChangeGranularity: (g: AnalyticsGranularityFilter) => void;
  // Filter wilayah opsional (khusus PEMERINTAH)
  isPemerintah?: boolean;
  scopeLevel?: ScopeLevel | null;
  kopdesList?: KopdesDto[];
  provinsiKode?: string;
  kabKotaKode?: string;
  kopdesId?: string;
  onChangeProvinsi?: (val: string) => void;
  onChangeKabKota?: (val: string) => void;
  onChangeKopdes?: (val: string) => void;
  // Refresh & ekspor
  autoRefreshSec: number;
  onChangeAutoRefresh: (sec: number) => void;
  loading: boolean;
  onManualRefresh: () => void;
  onExport: (format: "csv" | "xlsx") => Promise<void>;
  sourceMeta: AnalyticsSourceMetaDto | null;
  lastUpdatedAt: string | null;
}

export function AnalyticsFilterBar({
  preset,
  fromDate,
  toDate,
  granularity,
  showGranularity = true,
  onSelectPreset,
  onChangeFrom,
  onChangeTo,
  onChangeGranularity,
  isPemerintah = false,
  scopeLevel = null,
  kopdesList = [],
  provinsiKode = "",
  kabKotaKode = "",
  kopdesId = "",
  onChangeProvinsi,
  onChangeKabKota,
  onChangeKopdes,
  autoRefreshSec,
  onChangeAutoRefresh,
  loading,
  onManualRefresh,
  onExport,
  sourceMeta,
  lastUpdatedAt,
}: AnalyticsFilterBarProps) {
  const [exporting, setExporting] = useState<"csv" | "xlsx" | null>(null);
  const [exportErr, setExportErr] = useState<string | null>(null);

  const provinces = isPemerintah
    ? [
        ...new Map(
          kopdesList.map((k) => [
            k.provinsi_kode,
            { kode: k.provinsi_kode, nama: k.provinsi_nama },
          ]),
        ).values(),
      ].sort((a, b) => a.nama.localeCompare(b.nama))
    : [];

  const kabKotas = isPemerintah
    ? [
        ...new Map(
          kopdesList
            .filter((k) => !provinsiKode || k.provinsi_kode === provinsiKode)
            .map((k) => [k.kab_kota_kode, { kode: k.kab_kota_kode, nama: k.kab_kota_nama }]),
        ).values(),
      ].sort((a, b) => a.nama.localeCompare(b.nama))
    : [];

  const filteredKopdes = isPemerintah
    ? kopdesList
        .filter((k) => {
          if (provinsiKode && k.provinsi_kode !== provinsiKode) return false;
          if (kabKotaKode && k.kab_kota_kode !== kabKotaKode) return false;
          return true;
        })
        .sort((a, b) => a.nama.localeCompare(b.nama))
    : [];

  const handleExport = async (fmt: "csv" | "xlsx") => {
    setExporting(fmt);
    setExportErr(null);
    try {
      await onExport(fmt);
    } catch (e) {
      setExportErr(e instanceof Error ? e.message : "Gagal mengunduh file.");
    } finally {
      setExporting(null);
    }
  };

  return (
    <div className="mb-5 space-y-3 rounded-[12px] border border-line bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Preset cepat */}
        <fieldset className="m-0 flex flex-wrap items-center gap-1.5 border-0 p-0">
          <legend className="visually-hidden">Preset rentang tanggal</legend>
          {DATE_PRESETS.map((p) => {
            const active = preset === p.key;
            return (
              <button
                key={p.key}
                type="button"
                aria-pressed={active}
                onClick={() => onSelectPreset(p.key, p.days)}
                className={`cursor-pointer rounded-full border px-3 py-1 font-mono text-xs font-semibold transition ${
                  active
                    ? "border-brand bg-brand text-[#FFFDF9]"
                    : "border-line bg-canvas text-muted hover:border-line-strong hover:text-ink"
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </fieldset>

        {/* Badge sumber data + auto-refresh + muat ulang */}
        <div className="flex flex-wrap items-center gap-2">
          <AnalyticsSourceBadge meta={sourceMeta} />
          <label className="sr-only" htmlFor="an-autorefresh">
            Interval muat ulang otomatis
          </label>
          <select
            id="an-autorefresh"
            value={String(autoRefreshSec)}
            onChange={(e) => onChangeAutoRefresh(Number(e.target.value))}
            className="kopdes-input h-8 py-0 font-mono text-[11px]"
            title="Auto-refresh otomatis berhenti sementara saat tab tidak aktif"
          >
            <option value="0">Auto: Mati</option>
            <option value="5">Auto: 5 dtk</option>
            <option value="10">Auto: 10 dtk</option>
            <option value="30">Auto: 30 dtk</option>
          </select>
          <button
            type="button"
            onClick={onManualRefresh}
            disabled={loading}
            className="kopdes-btn-ghost inline-flex h-8 items-center gap-1.5 px-3 text-[11px]"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            Muat Ulang
          </button>
        </div>
      </div>

      {/* Baris filter kustom, wilayah & ekspor */}
      <div className="flex flex-wrap items-end justify-between gap-3 border-t border-line-subtle pt-3">
        <div className="flex flex-wrap items-end gap-2.5">
          <div>
            <label htmlFor="an-from" className="mb-1 block text-[11px] font-semibold text-muted">
              Dari Tanggal
            </label>
            <input
              id="an-from"
              type="date"
              value={fromDate}
              max={toDate}
              onChange={(e) => onChangeFrom(e.target.value)}
              className="kopdes-input font-mono text-xs"
            />
          </div>
          <div>
            <label htmlFor="an-to" className="mb-1 block text-[11px] font-semibold text-muted">
              Sampai Tanggal
            </label>
            <input
              id="an-to"
              type="date"
              value={toDate}
              min={fromDate}
              onChange={(e) => onChangeTo(e.target.value)}
              className="kopdes-input font-mono text-xs"
            />
          </div>

          {showGranularity ? (
            <div>
              <label htmlFor="an-gran" className="mb-1 block text-[11px] font-semibold text-muted">
                Granularitas
              </label>
              <select
                id="an-gran"
                value={granularity}
                onChange={(e) => onChangeGranularity(e.target.value as AnalyticsGranularityFilter)}
                className="kopdes-input text-xs"
              >
                <option value="auto">Otomatis</option>
                <option value="harian">Harian</option>
                <option value="mingguan">Mingguan</option>
                <option value="bulanan">Bulanan</option>
              </select>
            </div>
          ) : null}

          {isPemerintah && scopeLevel === "NASIONAL" && onChangeProvinsi ? (
            <div>
              <label htmlFor="an-prov" className="mb-1 block text-[11px] font-semibold text-muted">
                Provinsi
              </label>
              <select
                id="an-prov"
                value={provinsiKode}
                onChange={(e) => onChangeProvinsi(e.target.value)}
                className="kopdes-input max-w-[180px] text-xs"
              >
                <option value="">Semua Provinsi</option>
                {provinces.map((p) => (
                  <option key={p.kode} value={p.kode}>
                    {p.nama}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          {isPemerintah && scopeLevel !== "KAB_KOTA" && onChangeKabKota ? (
            <div>
              <label htmlFor="an-kab" className="mb-1 block text-[11px] font-semibold text-muted">
                Kab / Kota
              </label>
              <select
                id="an-kab"
                value={kabKotaKode}
                onChange={(e) => onChangeKabKota(e.target.value)}
                className="kopdes-input max-w-[190px] text-xs"
              >
                <option value="">Semua Kab/Kota</option>
                {kabKotas.map((k) => (
                  <option key={k.kode} value={k.kode}>
                    {k.nama}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          {isPemerintah && onChangeKopdes ? (
            <div>
              <label
                htmlFor="an-kopdes"
                className="mb-1 block text-[11px] font-semibold text-muted"
              >
                Unit Kopdes
              </label>
              <select
                id="an-kopdes"
                value={kopdesId}
                onChange={(e) => onChangeKopdes(e.target.value)}
                className="kopdes-input max-w-[220px] text-xs"
              >
                <option value="">Semua Kopdes ({filteredKopdes.length})</option>
                {filteredKopdes.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.kode} — {k.nama}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {lastUpdatedAt ? (
            <span className="hidden font-mono text-[10px] text-subtle xl:inline">
              Diperbarui {new Date(lastUpdatedAt).toLocaleTimeString("id-ID")}
            </span>
          ) : null}
          <button
            type="button"
            disabled={exporting !== null}
            onClick={() => void handleExport("csv")}
            className="kopdes-btn-secondary inline-flex items-center gap-1.5 text-xs"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            {exporting === "csv" ? "Mengunduh…" : "CSV"}
          </button>
          <button
            type="button"
            disabled={exporting !== null}
            onClick={() => void handleExport("xlsx")}
            className="kopdes-btn-secondary inline-flex items-center gap-1.5 text-xs"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
            {exporting === "xlsx" ? "Menyiapkan…" : "Excel (.xlsx)"}
          </button>
        </div>
      </div>

      {exportErr ? (
        <p role="alert" className="text-xs font-medium text-brand">
          {exportErr}
        </p>
      ) : null}
    </div>
  );
}
