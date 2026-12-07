"use client";

import { ArrowRight, QrCode, Tablet, Users } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AppShell } from "../../components/AppShell.tsx";
import { apiRequest } from "../../lib/api.ts";
import { useAuth } from "../../lib/auth-context.tsx";

export default function PengurusHomePage() {
  const { user } = useAuth();
  const [counts, setCounts] = useState<{ kasir: number; devices: number } | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const [u, d] = await Promise.all([
          apiRequest<unknown[]>("/users?limit=1"),
          apiRequest<unknown[]>("/perangkat-pos"),
        ]);
        setCounts({
          kasir: u.meta.pagination?.total ?? u.data.length,
          devices: d.data.length,
        });
      } catch {
        setCounts(null);
      }
    })();
  }, []);

  return (
    <AppShell
      eyebrow={`Pengurus Koperasi · ${user?.kopdes?.kode ?? "KOPDES"}`}
      title={user?.kopdes?.nama ?? "Dashboard Pengurus"}
      subtitle="Operasional Phase 1. Master barang/promo/stok aktif di Phase 2, dan keuangan/RAB aktif di Phase 4."
      bannerImage="/images/login-kopdes-dusk.jpg"
    >
      <div className="grid gap-px border border-white/10 bg-white/10 sm:grid-cols-2 lg:grid-cols-3">
        <Link
          href="/pengurus/pengguna"
          className="group relative flex flex-col justify-between bg-card p-6 transition hover:bg-elevated"
        >
          <span
            className="absolute left-0 top-0 h-[2px] w-0 bg-brand transition-all duration-300 group-hover:w-full"
            aria-hidden="true"
          />
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold tracking-[0.14em] text-muted uppercase">
              01 · Akun Kasir
            </span>
            <Users className="h-4 w-4 text-brand" aria-hidden="true" />
          </div>
          <div className="font-display mt-5 text-6xl font-extrabold tabular-nums text-white">
            {counts ? String(counts.kasir).padStart(2, "0") : "—"}
          </div>
          <span className="mt-5 inline-flex items-center gap-2 text-[11px] font-bold tracking-[0.14em] text-white/80 uppercase group-hover:text-brand">
            Kelola Akun Kasir
            <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1" />
          </span>
        </Link>

        <Link
          href="/pengurus/pengguna?tab=perangkat"
          className="group relative flex flex-col justify-between bg-card p-6 transition hover:bg-elevated"
        >
          <span
            className="absolute left-0 top-0 h-[2px] w-0 bg-brand transition-all duration-300 group-hover:w-full"
            aria-hidden="true"
          />
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold tracking-[0.14em] text-muted uppercase">
              02 · Tablet POS
            </span>
            <Tablet className="h-4 w-4 text-brand" aria-hidden="true" />
          </div>
          <div className="font-display mt-5 text-6xl font-extrabold tabular-nums text-white">
            {counts ? String(counts.devices).padStart(2, "0") : "—"}
          </div>
          <span className="mt-5 inline-flex items-center gap-2 text-[11px] font-bold tracking-[0.14em] text-white/80 uppercase group-hover:text-brand">
            Kelola Perangkat POS
            <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1" />
          </span>
        </Link>

        <Link
          href="/pengurus/pengguna?tab=profil"
          className="group relative flex flex-col justify-between bg-card p-6 transition hover:bg-elevated sm:col-span-2 lg:col-span-1"
        >
          <span
            className="absolute left-0 top-0 h-[2px] w-0 bg-brand transition-all duration-300 group-hover:w-full"
            aria-hidden="true"
          />
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold tracking-[0.14em] text-muted uppercase">
              03 · Profil &amp; QRIS
            </span>
            <QrCode className="h-4 w-4 text-brand" aria-hidden="true" />
          </div>
          <div className="font-display mt-5 text-3xl font-bold text-white uppercase">
            /{user?.kopdes?.slug ?? "kopdes"}
          </div>
          <span className="mt-5 inline-flex items-center gap-2 text-[11px] font-bold tracking-[0.14em] text-white/80 uppercase group-hover:text-brand">
            Atur Alamat &amp; NMID
            <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1" />
          </span>
        </Link>
      </div>
    </AppShell>
  );
}
