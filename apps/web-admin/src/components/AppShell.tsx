"use client";

import type { UserRole } from "@kopdes/shared/enums";
import { ROLE_LABELS, SCOPE_LEVEL_LABELS } from "@kopdes/ui/tokens";
import {
  Activity,
  AlertTriangle,
  Building2,
  FileCheck2,
  FileSpreadsheet,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Package,
  ShieldCheck,
  SlidersHorizontal,
  Users,
  Wallet,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ComponentType, type ReactNode, useState } from "react";
import { useAuth } from "../lib/auth-context.tsx";
import { KopdesLogo } from "./Badges.tsx";

interface NavItem {
  label: string;
  href: string;
  icon: ComponentType<{ className?: string }>;
  comingSoon?: string;
}

const NAV_BY_ROLE: Record<Exclude<UserRole, "KASIR">, NavItem[]> = {
  ADMINISTRATOR: [
    { label: "Ringkasan Sistem", href: "/admin", icon: LayoutDashboard },
    { label: "Manajemen Kopdes", href: "/admin/kopdes", icon: Building2 },
    { label: "Manajemen Pengguna", href: "/admin/pengguna", icon: Users },
    { label: "Komoditas & HET", href: "/admin/komoditas", icon: Package, comingSoon: "P2" },
    { label: "Job Price Engine", href: "/admin/price-engine", icon: Activity, comingSoon: "P5" },
    {
      label: "Konfigurasi Ambang",
      href: "/admin/konfigurasi",
      icon: SlidersHorizontal,
      comingSoon: "P4",
    },
  ],
  PENGURUS: [
    { label: "Dashboard Kopdes", href: "/pengurus", icon: LayoutDashboard },
    { label: "Kasir & Perangkat POS", href: "/pengurus/pengguna", icon: Users },
    { label: "Barang & Promo", href: "/pengurus/barang", icon: Package, comingSoon: "P2" },
    { label: "Keuangan & Bukti", href: "/pengurus/keuangan", icon: Wallet, comingSoon: "P4" },
    { label: "Rencana Anggaran", href: "/pengurus/rab", icon: FileSpreadsheet, comingSoon: "P4" },
    {
      label: "Kritik & Saran",
      href: "/pengurus/kritik-saran",
      icon: MessageSquare,
      comingSoon: "P5",
    },
  ],
  PEMERINTAH: [
    { label: "Dashboard Wilayah", href: "/pemerintah", icon: LayoutDashboard },
    { label: "Anggaran & Keuangan", href: "/pemerintah/anggaran", icon: Wallet, comingSoon: "P4" },
    {
      label: "Verifikasi Bukti",
      href: "/pemerintah/verifikasi-bukti",
      icon: FileCheck2,
      comingSoon: "P4",
    },
    {
      label: "Monitoring Anomali",
      href: "/pemerintah/anomali",
      icon: AlertTriangle,
      comingSoon: "P4",
    },
    {
      label: "Kepatuhan Koperasi",
      href: "/pemerintah/kepatuhan",
      icon: ShieldCheck,
      comingSoon: "P4",
    },
    { label: "Audit Trail", href: "/pemerintah/audit-trail", icon: Activity, comingSoon: "P4" },
    {
      label: "Konfigurasi Ambang",
      href: "/pemerintah/konfigurasi",
      icon: SlidersHorizontal,
      comingSoon: "P4",
    },
  ],
};

interface AppShellProps {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
}

export function AppShell({ title, subtitle, actions, children }: AppShellProps) {
  const { user, loading, logout } = useAuth();
  const pathname = usePathname();
  const [drawerOpen, setDrawerOpen] = useState(false);

  if (loading || !user) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-canvas p-6">
        <div className="flex flex-col items-center gap-3 text-sm text-muted">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-line border-t-brand" />
          Memuat sesi pengguna…
        </div>
      </div>
    );
  }

  if (user.peran === "KASIR") {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-canvas p-6">
        <div className="w-full max-w-md rounded-2xl border border-line bg-card p-6 text-center shadow-sm">
          <h1 className="text-lg font-bold text-ink">Akses Khusus POS Tablet</h1>
          <p className="mt-2 text-sm text-muted">
            Akun peran <strong>Kasir</strong> digunakan pada aplikasi POS Tablet Android. Silakan
            keluar dan gunakan akun Pengurus, Pemerintah, atau Administrator untuk portal web.
          </p>
          <button
            type="button"
            onClick={() => void logout()}
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-hover"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            Keluar
          </button>
        </div>
      </div>
    );
  }

  const navItems = NAV_BY_ROLE[user.peran];

  const scopeBadgeText =
    user.peran === "PENGURUS"
      ? (user.kopdes?.nama ?? "Kopdes Penugasan")
      : user.peran === "PEMERINTAH" && user.scope_level
        ? `${SCOPE_LEVEL_LABELS[user.scope_level]}${user.scope_level === "NASIONAL" ? "" : ` (${user.scope_region_code})`}`
        : "Global · Sistem";

  const renderNav = (onSelect?: () => void) => (
    <nav aria-label="Navigasi utama" className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
      {navItems.map((item) => {
        const Icon = item.icon;
        const active =
          pathname === item.href ||
          (item.href !== "/admin" &&
            item.href !== "/pengurus" &&
            item.href !== "/pemerintah" &&
            pathname.startsWith(`${item.href}/`));

        if (item.comingSoon) {
          return (
            <div
              key={item.href}
              aria-disabled="true"
              className="flex cursor-not-allowed items-center justify-between rounded-xl px-3 py-2.5 text-sm font-medium text-slate-400"
              title={`Akan tersedia pada Phase ${item.comingSoon.slice(1)}`}
            >
              <span className="flex items-center gap-2.5">
                <Icon className="h-4 w-4 shrink-0" />
                {item.label}
              </span>
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">
                {item.comingSoon}
              </span>
            </div>
          );
        }

        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onSelect}
            aria-current={active ? "page" : undefined}
            className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
              active
                ? "bg-brand text-white shadow-sm"
                : "text-slate-700 hover:bg-slate-100 hover:text-ink"
            }`}
          >
            <Icon className="h-4 w-4 shrink-0" />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );

  const renderFooter = (onSelect?: () => void) => (
    <div className="border-t border-line p-3 space-y-1">
      <Link
        href="/akun/sandi"
        onClick={onSelect}
        aria-current={pathname === "/akun/sandi" ? "page" : undefined}
        className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
          pathname === "/akun/sandi"
            ? "bg-brand-soft text-brand font-semibold"
            : "text-slate-700 hover:bg-slate-100"
        }`}
      >
        <KeyRound className="h-4 w-4 shrink-0" aria-hidden="true" />
        Ganti Kata Sandi
      </Link>
      <button
        type="button"
        onClick={() => void logout()}
        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-red-700 transition hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
      >
        <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
        Keluar
      </button>
    </div>
  );

  return (
    <div className="flex min-h-dvh bg-canvas">
      {/* Sidebar Desktop */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-line bg-card lg:flex">
        <div className="flex h-16 items-center border-b border-line px-4">
          <KopdesLogo />
        </div>
        {renderNav()}
        {renderFooter()}
      </aside>

      {/* Drawer Mobile */}
      {drawerOpen ? (
        <dialog
          open
          aria-modal="true"
          aria-label="Menu navigasi"
          className="fixed inset-0 z-50 m-0 flex h-full w-full max-w-none border-0 bg-transparent p-0 lg:hidden"
        >
          <button
            type="button"
            aria-label="Tutup menu"
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px]"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className="relative z-10 flex w-72 max-w-[85vw] flex-col bg-card shadow-xl">
            <div className="flex h-16 items-center justify-between border-b border-line px-4">
              <KopdesLogo />
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Tutup menu"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted hover:bg-slate-100"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            {renderNav(() => setDrawerOpen(false))}
            {renderFooter(() => setDrawerOpen(false))}
          </aside>
        </dialog>
      ) : null}

      {/* Konten Utama */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-line bg-card/95 px-4 backdrop-blur sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Buka menu navigasi"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-line text-ink hover:bg-slate-100 lg:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <div className="hidden items-center gap-2 sm:flex min-w-0">
              <span className="rounded-md bg-brand-soft px-2 py-0.5 text-xs font-semibold text-brand">
                {ROLE_LABELS[user.peran]}
              </span>
              <span className="truncate text-xs font-medium text-muted">{scopeBadgeText}</span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="text-right leading-tight">
              <div className="text-sm font-semibold text-ink">{user.nama}</div>
              <div className="text-xs text-muted">@{user.username}</div>
            </div>
            <div
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand text-xs font-bold text-white"
              aria-hidden="true"
            >
              {user.nama
                .split(" ")
                .slice(0, 2)
                .map((w) => w[0]?.toUpperCase() ?? "")
                .join("")}
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">
          <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-xl font-bold tracking-tight text-ink sm:text-2xl">{title}</h1>
              {subtitle ? <p className="mt-1 text-sm text-muted">{subtitle}</p> : null}
            </div>
            {actions ? (
              <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
            ) : null}
          </div>
          {children}
        </main>
      </div>
    </div>
  );
}
