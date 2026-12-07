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
  code: string;
  label: string;
  href: string;
  icon: ComponentType<{ className?: string }>;
  comingSoon?: string;
}

const NAV_BY_ROLE: Record<Exclude<UserRole, "KASIR">, NavItem[]> = {
  ADMINISTRATOR: [
    { code: "01", label: "Ringkasan Sistem", href: "/admin", icon: LayoutDashboard },
    { code: "02", label: "Manajemen Kopdes", href: "/admin/kopdes", icon: Building2 },
    { code: "03", label: "Manajemen Pengguna", href: "/admin/pengguna", icon: Users },
    {
      code: "04",
      label: "Komoditas & HET",
      href: "/admin/komoditas",
      icon: Package,
      comingSoon: "P2",
    },
    {
      code: "05",
      label: "Job Price Engine",
      href: "/admin/price-engine",
      icon: Activity,
      comingSoon: "P5",
    },
    {
      code: "06",
      label: "Konfigurasi Ambang",
      href: "/admin/konfigurasi",
      icon: SlidersHorizontal,
      comingSoon: "P4",
    },
  ],
  PENGURUS: [
    { code: "01", label: "Dashboard Kopdes", href: "/pengurus", icon: LayoutDashboard },
    { code: "02", label: "Kasir & Perangkat POS", href: "/pengurus/pengguna", icon: Users },
    {
      code: "03",
      label: "Barang & Promo",
      href: "/pengurus/barang",
      icon: Package,
      comingSoon: "P2",
    },
    {
      code: "04",
      label: "Keuangan & Bukti",
      href: "/pengurus/keuangan",
      icon: Wallet,
      comingSoon: "P4",
    },
    {
      code: "05",
      label: "Rencana Anggaran",
      href: "/pengurus/rab",
      icon: FileSpreadsheet,
      comingSoon: "P4",
    },
    {
      code: "06",
      label: "Kritik & Saran",
      href: "/pengurus/kritik-saran",
      icon: MessageSquare,
      comingSoon: "P5",
    },
  ],
  PEMERINTAH: [
    { code: "01", label: "Dashboard Wilayah", href: "/pemerintah", icon: LayoutDashboard },
    {
      code: "02",
      label: "Anggaran & Keuangan",
      href: "/pemerintah/anggaran",
      icon: Wallet,
      comingSoon: "P4",
    },
    {
      code: "03",
      label: "Verifikasi Bukti",
      href: "/pemerintah/verifikasi-bukti",
      icon: FileCheck2,
      comingSoon: "P4",
    },
    {
      code: "04",
      label: "Monitoring Anomali",
      href: "/pemerintah/anomali",
      icon: AlertTriangle,
      comingSoon: "P4",
    },
    {
      code: "05",
      label: "Kepatuhan Koperasi",
      href: "/pemerintah/kepatuhan",
      icon: ShieldCheck,
      comingSoon: "P4",
    },
    {
      code: "06",
      label: "Audit Trail",
      href: "/pemerintah/audit-trail",
      icon: Activity,
      comingSoon: "P4",
    },
    {
      code: "07",
      label: "Konfigurasi Ambang",
      href: "/pemerintah/konfigurasi",
      icon: SlidersHorizontal,
      comingSoon: "P4",
    },
  ],
};

interface AppShellProps {
  title: string;
  eyebrow?: string;
  subtitle?: string;
  bannerImage?: string;
  actions?: ReactNode;
  children: ReactNode;
}

export function AppShell({
  title,
  eyebrow,
  subtitle,
  bannerImage,
  actions,
  children,
}: AppShellProps) {
  const { user, loading, logout } = useAuth();
  const pathname = usePathname();
  const [drawerOpen, setDrawerOpen] = useState(false);

  if (loading || !user) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-canvas p-6">
        <div className="flex flex-col items-center gap-3 text-xs tracking-[0.14em] text-muted uppercase">
          <div className="h-7 w-7 animate-spin rounded-full border-2 border-white/15 border-t-brand" />
          Memuat sesi…
        </div>
      </div>
    );
  }

  if (user.peran === "KASIR") {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-canvas p-6">
        <div className="w-full max-w-md rounded-[2px] border border-white/12 bg-card p-8 text-center">
          <p className="text-[10px] font-bold tracking-[0.2em] text-brand uppercase">
            Akses Terbatas
          </p>
          <h1 className="font-display mt-2 text-3xl font-bold text-white uppercase">
            Khusus POS Tablet Android
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-muted">
            Akun peran <strong className="text-white">Kasir</strong> digunakan pada aplikasi POS
            Tablet Android. Keluar dan gunakan akun Pengurus, Pemerintah, atau Administrator untuk
            portal web.
          </p>
          <button type="button" onClick={() => void logout()} className="kopdes-btn-primary mt-6">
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
        ? `${SCOPE_LEVEL_LABELS[user.scope_level]}${user.scope_level === "NASIONAL" ? "" : ` · ${user.scope_region_code}`}`
        : "Nasional · Sistem";

  const renderNav = (onSelect?: () => void) => (
    <nav aria-label="Navigasi utama" className="flex-1 overflow-y-auto py-5">
      <div className="px-5 pb-2.5 text-[10px] font-bold tracking-[0.18em] text-subtle uppercase">
        Menu Utama
      </div>
      <div className="space-y-0.5 px-2">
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
                className="flex cursor-not-allowed items-center justify-between border-l-2 border-transparent px-3 py-2.5 text-xs font-medium text-slate-600"
                title={`Akan aktif pada Phase ${item.comingSoon.slice(1)}`}
              >
                <span className="flex items-center gap-3">
                  <span className="font-mono text-[10px] tabular-nums text-slate-700">
                    {item.code}
                  </span>
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  {item.label}
                </span>
                <span className="rounded-[2px] border border-white/6 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-slate-600">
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
              className={`group flex items-center gap-3 border-l-2 px-3 py-2.5 text-xs font-semibold tracking-[0.02em] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                active
                  ? "border-brand bg-white/[0.05] text-white"
                  : "border-transparent text-muted hover:bg-white/[0.03] hover:text-white"
              }`}
            >
              <span
                className={`font-mono text-[10px] tabular-nums ${
                  active ? "text-brand" : "text-subtle group-hover:text-muted"
                }`}
              >
                {item.code}
              </span>
              <Icon
                className={`h-3.5 w-3.5 shrink-0 ${
                  active ? "text-brand" : "text-subtle group-hover:text-white/80"
                }`}
              />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );

  const renderFooter = (onSelect?: () => void) => (
    <div className="border-t border-white/10 p-3 space-y-1">
      <Link
        href="/akun/sandi"
        onClick={onSelect}
        aria-current={pathname === "/akun/sandi" ? "page" : undefined}
        className={`flex items-center gap-2.5 rounded-[2px] border-l-2 px-3 py-2 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
          pathname === "/akun/sandi"
            ? "border-brand bg-white/[0.05] font-semibold text-white"
            : "border-transparent text-muted hover:bg-white/[0.03] hover:text-white"
        }`}
      >
        <KeyRound className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        Ganti Kata Sandi
      </Link>
      <button
        type="button"
        onClick={() => void logout()}
        className="flex w-full items-center gap-2.5 rounded-[2px] border-l-2 border-transparent px-3 py-2 text-xs font-medium text-[#FCA5A5] transition hover:bg-[#EF4444]/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
      >
        <LogOut className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        Keluar Sesi
      </button>
    </div>
  );

  return (
    <div className="flex min-h-dvh bg-canvas text-ink">
      {/* Sidebar Desktop */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-white/10 bg-[#10161d] lg:flex">
        <div className="flex h-16 items-center border-b border-white/10 px-5">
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
            className="fixed inset-0 bg-black/70 backdrop-blur-[2px]"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className="relative z-10 flex w-72 max-w-[85vw] flex-col border-r border-white/10 bg-[#10161d] shadow-2xl">
            <div className="flex h-16 items-center justify-between border-b border-white/10 px-5">
              <KopdesLogo />
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Tutup menu"
                className="inline-flex h-8 w-8 items-center justify-center rounded-[2px] text-muted hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            {renderNav(() => setDrawerOpen(false))}
            {renderFooter(() => setDrawerOpen(false))}
          </aside>
        </dialog>
      ) : null}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-white/10 bg-[#0e141a]/90 px-4 backdrop-blur-md sm:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Buka menu navigasi"
              className="inline-flex h-9 w-9 items-center justify-center rounded-[2px] border border-white/14 text-white hover:bg-white/10 lg:hidden"
            >
              <Menu className="h-4 w-4" aria-hidden="true" />
            </button>
            <div className="hidden min-w-0 items-center gap-3 sm:flex">
              <span className="rounded-[2px] border border-brand/40 bg-brand-soft px-2 py-0.5 text-[10px] font-bold tracking-[0.14em] text-[#FCA5A5] uppercase">
                {ROLE_LABELS[user.peran]}
              </span>
              <span className="h-3 w-[1px] bg-white/15" aria-hidden="true" />
              <span className="truncate text-[11px] font-medium tracking-[0.06em] text-muted uppercase">
                {scopeBadgeText}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="text-right leading-tight">
              <div className="text-xs font-semibold text-white">{user.nama}</div>
              <div className="font-mono text-[11px] text-subtle">@{user.username}</div>
            </div>
            <div
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[2px] border border-brand/50 bg-brand-soft font-display text-sm font-bold tracking-wider text-white"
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

        {/* Optional cinematic editorial hero strip untuk halaman ringkasan peran */}
        {bannerImage ? (
          <div className="relative overflow-hidden border-b border-white/10">
            <img
              src={bannerImage}
              alt=""
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center opacity-50"
            />
            <div
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  "linear-gradient(90deg, rgba(14,20,26,0.94) 0%, rgba(14,20,26,0.72) 55%, rgba(14,20,26,0.52) 100%)",
              }}
              aria-hidden="true"
            />
            <div
              className="pointer-events-none absolute inset-0"
              style={{
                background: "linear-gradient(180deg, rgba(14,20,26,0.18) 0%, #0E141A 100%)",
              }}
              aria-hidden="true"
            />
            <div className="relative z-10 mx-auto flex w-full max-w-7xl flex-col gap-4 px-4 py-10 sm:flex-row sm:items-end sm:justify-between sm:px-8">
              <div>
                {eyebrow ? (
                  <p className="mb-2 flex items-center gap-2.5 text-[10px] font-bold tracking-[0.22em] text-white/75 uppercase">
                    <span className="h-[1px] w-6 bg-brand" aria-hidden="true" />
                    {eyebrow}
                  </p>
                ) : null}
                <h1 className="font-display text-4xl font-extrabold tracking-[0.02em] text-white uppercase sm:text-5xl">
                  {title}
                </h1>
                {subtitle ? (
                  <p className="mt-2 max-w-2xl text-sm text-slate-300/85">{subtitle}</p>
                ) : null}
              </div>
              {actions ? (
                <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
              ) : null}
            </div>
          </div>
        ) : null}

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-7 sm:px-8">
          {!bannerImage ? (
            <div className="mb-7 flex flex-col gap-4 border-b border-white/10 pb-5 sm:flex-row sm:items-end sm:justify-between">
              <div>
                {eyebrow ? (
                  <p className="mb-1.5 flex items-center gap-2 text-[10px] font-bold tracking-[0.22em] text-muted uppercase">
                    <span className="h-[1px] w-5 bg-brand" aria-hidden="true" />
                    {eyebrow}
                  </p>
                ) : null}
                <h1 className="font-display text-3xl font-extrabold tracking-[0.03em] text-white uppercase sm:text-4xl">
                  {title}
                </h1>
                {subtitle ? <p className="mt-1.5 text-sm text-muted">{subtitle}</p> : null}
              </div>
              {actions ? (
                <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
              ) : null}
            </div>
          ) : null}

          {children}
        </main>
      </div>
    </div>
  );
}
