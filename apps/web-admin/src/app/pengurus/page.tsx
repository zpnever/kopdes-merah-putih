"use client";

import { Tablet, Users } from "lucide-react";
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
      title={user?.kopdes?.nama ?? "Dashboard Pengurus"}
      subtitle="Ringkasan operasional Phase 1. Modul Barang/Promo masuk Phase 2 dan Keuangan/RAB masuk Phase 4."
    >
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Link
          href="/pengurus/pengguna"
          className="group rounded-2xl border border-line bg-card p-5 shadow-sm transition hover:border-brand/40"
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-muted">Akun Kasir Aktif/Terdaftar</span>
            <Users className="h-5 w-5 text-brand" aria-hidden="true" />
          </div>
          <div className="mt-3 text-3xl font-bold tabular-nums text-ink">
            {counts ? counts.kasir : "…"}
          </div>
          <p className="mt-2 text-xs font-semibold text-brand group-hover:underline">
            Kelola akun kasir →
          </p>
        </Link>

        <Link
          href="/pengurus/pengguna?tab=perangkat"
          className="group rounded-2xl border border-line bg-card p-5 shadow-sm transition hover:border-brand/40"
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-muted">Perangkat Tablet POS</span>
            <Tablet className="h-5 w-5 text-brand" aria-hidden="true" />
          </div>
          <div className="mt-3 text-3xl font-bold tabular-nums text-ink">
            {counts ? counts.devices : "…"}
          </div>
          <p className="mt-2 text-xs font-semibold text-brand group-hover:underline">
            Kelola perangkat POS →
          </p>
        </Link>
      </div>
    </AppShell>
  );
}
