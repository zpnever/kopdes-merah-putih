"use client";

import { ArrowRight, Building2, ShieldCheck, Users } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AppShell } from "../../components/AppShell.tsx";
import { apiRequest } from "../../lib/api.ts";

export default function AdminOverviewPage() {
  const [counts, setCounts] = useState<{ kopdes: number; users: number } | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const [k, u] = await Promise.all([
          apiRequest<unknown[]>("/kopdes?limit=1"),
          apiRequest<unknown[]>("/users?limit=1"),
        ]);
        setCounts({
          kopdes: k.meta.pagination?.total ?? k.data.length,
          users: u.meta.pagination?.total ?? u.data.length,
        });
      } catch {
        setCounts(null);
      }
    })();
  }, []);

  return (
    <AppShell
      eyebrow="Administrator Sistem · Phase 1"
      title="Ringkasan Nasional"
      subtitle="Pusat kendali entitas Koperasi Desa Merah Putih, akun internal berjenjang wilayah, dan integritas akses."
      bannerImage="/images/hero-nusantara-desa.jpg"
    >
      <div className="grid gap-px border border-white/10 bg-white/10 sm:grid-cols-2 lg:grid-cols-3">
        <Link
          href="/admin/kopdes"
          className="group relative flex flex-col justify-between bg-card p-6 transition hover:bg-elevated"
        >
          <span
            className="absolute left-0 top-0 h-[2px] w-0 bg-brand transition-all duration-300 group-hover:w-full"
            aria-hidden="true"
          />
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold tracking-[0.14em] text-muted uppercase">
              01 · Kopdes Terdaftar
            </span>
            <Building2 className="h-4 w-4 text-brand" aria-hidden="true" />
          </div>
          <div className="font-display mt-5 text-6xl font-extrabold tabular-nums text-white">
            {counts ? String(counts.kopdes).padStart(2, "0") : "—"}
          </div>
          <span className="mt-5 inline-flex items-center gap-2 text-[11px] font-bold tracking-[0.14em] text-white/80 uppercase group-hover:text-brand">
            Kelola Data Kopdes
            <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1" />
          </span>
        </Link>

        <Link
          href="/admin/pengguna"
          className="group relative flex flex-col justify-between bg-card p-6 transition hover:bg-elevated"
        >
          <span
            className="absolute left-0 top-0 h-[2px] w-0 bg-brand transition-all duration-300 group-hover:w-full"
            aria-hidden="true"
          />
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold tracking-[0.14em] text-muted uppercase">
              02 · Akun Internal
            </span>
            <Users className="h-4 w-4 text-brand" aria-hidden="true" />
          </div>
          <div className="font-display mt-5 text-6xl font-extrabold tabular-nums text-white">
            {counts ? String(counts.users).padStart(2, "0") : "—"}
          </div>
          <span className="mt-5 inline-flex items-center gap-2 text-[11px] font-bold tracking-[0.14em] text-white/80 uppercase group-hover:text-brand">
            Kelola Akun &amp; Peran
            <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1" />
          </span>
        </Link>

        <div className="flex flex-col justify-between bg-card p-6 sm:col-span-2 lg:col-span-1">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold tracking-[0.14em] text-muted uppercase">
              03 · Status Isolasi
            </span>
            <ShieldCheck className="h-4 w-4 text-[#4ADE80]" aria-hidden="true" />
          </div>
          <div className="font-display mt-5 text-4xl font-extrabold text-[#4ADE80] uppercase">
            BR-10 Aktif
          </div>
          <p className="mt-4 text-xs leading-relaxed text-muted">
            Audit trail <em>append-only</em> &amp; dual DB role aktif. Modul komoditas (P2), anomali
            (P4), &amp; Price Engine (P5) menyusul sesuai roadmap.
          </p>
        </div>
      </div>
    </AppShell>
  );
}
