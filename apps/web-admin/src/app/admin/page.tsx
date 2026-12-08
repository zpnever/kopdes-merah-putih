"use client";

import { formatTanggalKopdes } from "@kopdes/shared/format";
import { RefreshCw } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { AppShell } from "../../components/AppShell.tsx";
import { apiRequest } from "../../lib/api.ts";

interface AdminSummaryDto {
  kopdes_aktif: number;
  pengguna_aktif: number;
  komoditas_aktif: number;
  anomali_terbuka_sistem: number;
  wilayah_terdaftar: number;
  kritik_terbuka_sistem: number;
  latest_price_job: {
    id: string;
    adapter_name: string | null;
    status: "RUNNING" | "SUCCESS" | "PARTIAL" | "FAILED";
    records_fetched: number;
    records_saved: number;
    records_failed: number;
    started_at: string;
    finished_at: string | null;
    error_message: string | null;
  } | null;
}

interface ReadyResponse {
  status: string;
  analytics_driver?: "postgres" | "clickhouse";
  checks: {
    postgres_internal_rw: string;
    postgres_public_ro: string;
    redis: string;
    price_engine?: string;
    clickhouse?: "ok" | "unavailable" | "disabled";
  };
  timestamp: string;
}

function HealthPill({ label, state }: { label: string; state: "ok" | "warn" | "error" | "muted" }) {
  const styles = {
    ok: "border-[#C2D3BE] bg-[#E6EDE4] text-[#2F4F2B]",
    warn: "border-[#DFC9A1] bg-[#F7ECD9] text-[#714A10]",
    error: "border-[#E3BFB6] bg-[#F5E2DD] text-[#8A2C1C]",
    muted: "border-line bg-elevated text-muted",
  }[state];
  const dot = {
    ok: "bg-[#5E7E57]",
    warn: "bg-[#C1862A]",
    error: "bg-[#B8432E]",
    muted: "bg-subtle",
  }[state];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${styles}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dot}`} aria-hidden="true" />
      {label}
    </span>
  );
}

function ServiceRow({
  name,
  detail,
  children,
}: { name: string; detail: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 px-5 py-3">
      <dt>
        <div className="text-sm text-ink">{name}</div>
        <div className="text-xs text-subtle">{detail}</div>
      </dt>
      <dd className="shrink-0">{children}</dd>
    </div>
  );
}

export default function AdminOverviewPage() {
  const [summary, setSummary] = useState<AdminSummaryDto | null>(null);
  const [ready, setReady] = useState<ReadyResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const [sumRes, readyRes] = await Promise.all([
        apiRequest<AdminSummaryDto>("/dashboard/ringkasan"),
        fetch("/api/ready", { cache: "no-store" })
          .then((r) => r.json() as Promise<ReadyResponse>)
          .catch(() => null),
      ]);
      setSummary(sumRes.data);
      setReady(readyRes);
    } catch {
      setSummary(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const jobBadge = (() => {
    const st = summary?.latest_price_job?.status;
    if (!st) return <HealthPill label="Belum pernah berjalan" state="muted" />;
    if (st === "SUCCESS") return <HealthPill label="Berhasil" state="ok" />;
    if (st === "PARTIAL") return <HealthPill label="Sebagian berhasil" state="warn" />;
    if (st === "RUNNING") return <HealthPill label="Sedang berjalan" state="warn" />;
    return <HealthPill label="Gagal" state="error" />;
  })();

  const job = summary?.latest_price_job ?? null;
  const fmt = (n: number | undefined) => (n === undefined ? "—" : n.toLocaleString("id-ID"));

  const counts = [
    {
      label: "Kopdes aktif",
      value: summary?.kopdes_aktif,
      href: "/admin/kopdes",
      cta: "Kelola kopdes",
    },
    {
      label: "Akun aktif",
      value: summary?.pengguna_aktif,
      href: "/admin/pengguna",
      cta: "Kelola pengguna",
    },
    {
      label: "Komoditas referensi",
      value: summary?.komoditas_aktif,
      href: "/admin/komoditas",
      cta: "Kelola komoditas & HET",
    },
    { label: "Wilayah PIHPS", value: summary?.wilayah_terdaftar, href: null, cta: null },
  ];

  return (
    <AppShell
      bannerImage="/images/banner-desa-horizon.jpg"
      title="Ringkasan Sistem"
      subtitle="Kesehatan layanan, jumlah data master, dan hasil penarikan harga PIHPS terakhir."
      actions={
        <button
          type="button"
          onClick={() => void loadOverview()}
          disabled={loading}
          className="kopdes-btn-ghost bg-card text-xs"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
            aria-hidden="true"
          />
          Segarkan Status
        </button>
      }
    >
      {/* Hitungan data master: satu panel, empat sel */}
      <dl className="grid gap-px overflow-hidden rounded-[12px] border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
        {counts.map((c) => (
          <div key={c.label} className="flex flex-col bg-card p-6">
            <dt className="text-xs text-muted">{c.label}</dt>
            <dd className="font-display mt-3 text-5xl font-normal text-ink tabular-nums">
              {fmt(c.value)}
            </dd>
            {c.href ? (
              <Link
                href={c.href}
                className="mt-4 self-start text-xs font-semibold text-ink underline decoration-line-strong underline-offset-4 transition hover:text-brand hover:decoration-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              >
                {c.cta}
              </Link>
            ) : (
              <p className="mt-4 text-xs text-muted">Provinsi, kab/kota BI, dan wilayah pilot</p>
            )}
          </div>
        ))}
      </dl>

      {summary ? (
        <p className="mt-3 text-xs text-muted">
          Di seluruh sistem saat ini ada{" "}
          <span className="font-semibold text-ink">
            {fmt(summary.anomali_terbuka_sistem)} anomali terbuka
          </span>{" "}
          dan {fmt(summary.kritik_terbuka_sistem)} kritik & saran yang belum ditanggapi.
        </p>
      ) : null}

      <div className="mt-8 grid gap-8 lg:grid-cols-2 lg:gap-6">
        {/* Kesiapan layanan */}
        <section aria-labelledby="ready-title">
          <div className="mb-3 flex items-baseline justify-between gap-4">
            <h2 id="ready-title" className="font-display text-xl font-medium text-ink">
              Kesiapan layanan
            </h2>
            {ready ? (
              <HealthPill
                label={
                  ready.status === "ready" ? "Semua layanan inti siap" : "Ada layanan terganggu"
                }
                state={ready.status === "ready" ? "ok" : "error"}
              />
            ) : (
              <HealthPill label={loading ? "Memeriksa…" : "Tidak terjangkau"} state="muted" />
            )}
          </div>
          <dl className="divide-y divide-line overflow-hidden rounded-[12px] border border-line bg-card">
            <ServiceRow name="Basis data internal" detail="PostgreSQL 16, baca-tulis">
              <HealthPill
                label={ready?.checks.postgres_internal_rw === "ok" ? "Sehat" : "Gangguan"}
                state={
                  !ready ? "muted" : ready.checks.postgres_internal_rw === "ok" ? "ok" : "error"
                }
              />
            </ServiceRow>
            <ServiceRow name="Basis data publik" detail="PostgreSQL 16, hanya-baca dan terisolasi">
              <HealthPill
                label={ready?.checks.postgres_public_ro === "ok" ? "Terisolasi" : "Gangguan"}
                state={!ready ? "muted" : ready.checks.postgres_public_ro === "ok" ? "ok" : "error"}
              />
            </ServiceRow>
            <ServiceRow name="Cache & antrean" detail="Redis 7: cache, rate limit, BullMQ">
              <HealthPill
                label={ready?.checks.redis === "ok" ? "Sehat" : "Gangguan"}
                state={!ready ? "muted" : ready.checks.redis === "ok" ? "ok" : "error"}
              />
            </ServiceRow>
            <ServiceRow name="Price Engine" detail="Layanan FastAPI penarik harga PIHPS">
              <HealthPill
                label={
                  ready?.checks.price_engine === "ok" ? "Terhubung" : "Tidak aktif, API tetap jalan"
                }
                state={!ready ? "muted" : ready.checks.price_engine === "ok" ? "ok" : "warn"}
              />
            </ServiceRow>
            <ServiceRow
              name="ClickHouse OLAP"
              detail={`Driver: ${(ready?.analytics_driver ?? "postgres").toUpperCase()} · Analitik historis & simulasi`}
            >
              <div className="flex items-center gap-2">
                <HealthPill
                  label={
                    !ready
                      ? "Memeriksa…"
                      : ready.checks.clickhouse === "ok"
                        ? "Terhubung"
                        : ready.checks.clickhouse === "disabled"
                          ? "Nonaktif (driver PG)"
                          : "Offline (fallback PG)"
                  }
                  state={
                    !ready
                      ? "muted"
                      : ready.checks.clickhouse === "ok"
                        ? "ok"
                        : ready.checks.clickhouse === "disabled"
                          ? "muted"
                          : "warn"
                  }
                />
                <Link
                  href="/admin/olap"
                  className="text-xs font-semibold text-brand hover:underline"
                >
                  Kelola →
                </Link>
              </div>
            </ServiceRow>
          </dl>
        </section>

        {/* Penarikan harga PIHPS terakhir */}
        <section aria-labelledby="job-title">
          <div className="mb-3 flex items-baseline justify-between gap-4">
            <h2 id="job-title" className="font-display text-xl font-medium text-ink">
              Penarikan harga PIHPS terakhir
            </h2>
            {jobBadge}
          </div>
          <div className="rounded-[12px] border border-line bg-card">
            {job ? (
              <>
                <dl className="grid grid-cols-3 gap-px border-b border-line bg-line">
                  {[
                    { label: "Diambil", value: job.records_fetched, cls: "text-ink" },
                    { label: "Tersimpan", value: job.records_saved, cls: "text-[#2F4F2B]" },
                    {
                      label: "Gagal",
                      value: job.records_failed,
                      cls: job.records_failed > 0 ? "text-[#8A2C1C]" : "text-ink",
                    },
                  ].map((m) => (
                    <div key={m.label} className="bg-card px-5 py-4">
                      <dt className="text-xs text-muted">{m.label}</dt>
                      <dd className={`font-display mt-1 text-2xl tabular-nums ${m.cls}`}>
                        {m.value.toLocaleString("id-ID")}
                      </dd>
                    </div>
                  ))}
                </dl>
                <div className="space-y-3 px-5 py-4 text-xs text-muted">
                  <p>
                    Dimulai {formatTanggalKopdes(job.started_at)} lewat adapter{" "}
                    <span className="font-medium text-ink">
                      {job.adapter_name ?? "tidak diketahui"}
                    </span>
                    .
                  </p>
                  {job.error_message ? (
                    <p className="kopdes-alert-warning px-3 py-2 text-xs">{job.error_message}</p>
                  ) : null}
                </div>
              </>
            ) : (
              <p className="px-5 py-5 text-sm leading-relaxed text-muted">
                Harga PIHPS belum pernah ditarik. Penarikan otomatis berjalan pukul 07.00 dan 15.00
                WIB, atau jalankan sekarang dari halaman Job Price Engine.
              </p>
            )}
            <div className="flex justify-end border-t border-line px-5 py-3">
              <Link href="/admin/price-engine" className="kopdes-btn-primary text-xs">
                Buka Job Price Engine
              </Link>
            </div>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
