"use client";

import { Building2, Users } from "lucide-react";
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
      title="Ringkasan Sistem"
      subtitle="Panel Administrator Sistem Kopdes Merah Putih (Phase 1: Manajemen Entitas & Akses)."
    >
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Link
          href="/admin/kopdes"
          className="group rounded-2xl border border-line bg-card p-5 shadow-sm transition hover:border-brand/40"
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-muted">Kopdes Terdaftar</span>
            <Building2 className="h-5 w-5 text-brand" aria-hidden="true" />
          </div>
          <div className="mt-3 text-3xl font-bold tabular-nums text-ink">
            {counts ? counts.kopdes : "…"}
          </div>
          <p className="mt-2 text-xs font-semibold text-brand group-hover:underline">
            Kelola data Kopdes →
          </p>
        </Link>

        <Link
          href="/admin/pengguna"
          className="group rounded-2xl border border-line bg-card p-5 shadow-sm transition hover:border-brand/40"
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-muted">Akun Internal</span>
            <Users className="h-5 w-5 text-brand" aria-hidden="true" />
          </div>
          <div className="mt-3 text-3xl font-bold tabular-nums text-ink">
            {counts ? counts.users : "…"}
          </div>
          <p className="mt-2 text-xs font-semibold text-brand group-hover:underline">
            Kelola akun Pengurus &amp; Pemerintah →
          </p>
        </Link>
      </div>
    </AppShell>
  );
}
