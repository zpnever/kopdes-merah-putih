"use client";

import type { UserRole } from "@kopdes/shared/enums";
import { ROLE_LABELS, SCOPE_LEVEL_LABELS } from "@kopdes/ui/tokens";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bell,
  Boxes,
  Building2,
  ChevronDown,
  CloudDownload,
  Database,
  FileCheck2,
  FileDown,
  FileSpreadsheet,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Package,
  Receipt,
  Scale,
  ShieldCheck,
  SlidersHorizontal,
  Truck,
  Users,
  Wallet,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ComponentType, type ReactNode, useEffect, useRef, useState } from "react";
import { apiRequest } from "../lib/api.ts";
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
    { label: "Komoditas & HET", href: "/admin/komoditas", icon: Package },
    { label: "Konfigurasi Ambang", href: "/admin/konfigurasi", icon: SlidersHorizontal },
    { label: "Log Sistem", href: "/admin/log-sistem", icon: Activity },
    { label: "Job Price Engine", href: "/admin/price-engine", icon: CloudDownload },
    { label: "OLAP & Simulasi", href: "/admin/olap", icon: Database },
  ],
  PENGURUS: [
    { label: "Dashboard Kopdes", href: "/pengurus", icon: LayoutDashboard },
    { label: "Analitik Kopdes", href: "/pengurus/analitik", icon: BarChart3 },
    { label: "Transaksi POS", href: "/pengurus/transaksi", icon: Receipt },
    { label: "Keuangan & Bukti", href: "/pengurus/keuangan", icon: Wallet },
    { label: "Rencana Anggaran", href: "/pengurus/rab", icon: FileSpreadsheet },
    { label: "Daftar Anomali", href: "/pengurus/anomali", icon: AlertTriangle },
    { label: "Barang & Promo", href: "/pengurus/barang", icon: Package },
    { label: "Master Pemasok", href: "/pengurus/pemasok", icon: Truck },
    { label: "Stok & Opname", href: "/pengurus/stok", icon: Boxes },
    { label: "Kasir, POS & QRIS", href: "/pengurus/pengguna", icon: Users },
    { label: "Kritik & Saran", href: "/pengurus/kritik-saran", icon: MessageSquare },
  ],
  PEMERINTAH: [
    { label: "Dashboard Wilayah", href: "/pemerintah", icon: LayoutDashboard },
    { label: "Analitik Wilayah", href: "/pemerintah/analitik", icon: BarChart3 },
    { label: "Anggaran & Keuangan", href: "/pemerintah/anggaran", icon: Wallet },
    { label: "Monitoring Transaksi", href: "/pemerintah/transaksi", icon: Receipt },
    { label: "Verifikasi Bukti", href: "/pemerintah/verifikasi-bukti", icon: FileCheck2 },
    { label: "Monitoring Anomali", href: "/pemerintah/anomali", icon: AlertTriangle },
    { label: "Kepatuhan Koperasi", href: "/pemerintah/kepatuhan", icon: ShieldCheck },
    { label: "Audit Trail", href: "/pemerintah/audit-trail", icon: Activity },
    { label: "Unduh Laporan", href: "/pemerintah/laporan", icon: FileDown },
    { label: "Konfigurasi Ambang", href: "/pemerintah/konfigurasi", icon: SlidersHorizontal },
    { label: "Harga Acuan HET", href: "/pemerintah/het", icon: Scale },
    { label: "Kritik & Saran", href: "/pemerintah/kritik-saran", icon: MessageSquare },
  ],
};

function UserMenu({
  nama,
  username,
  roleLabel,
  onLogout,
}: {
  nama: string;
  username: string;
  roleLabel: string;
  onLogout: () => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const pathname = usePathname();

  // biome-ignore lint/correctness/useExhaustiveDependencies: tutup menu saat rute berubah
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const initials = nama
    .split(" ")
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="true"
        aria-label="Menu akun"
        className="flex cursor-pointer items-center gap-3 rounded-full py-1 pr-1.5 pl-3 transition hover:bg-card/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
      >
        <span className="hidden text-right leading-tight sm:block">
          <span className="block text-xs font-semibold text-ink">{nama}</span>
          <span className="block font-mono text-[11px] text-subtle">@{username}</span>
        </span>
        <span
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ink text-xs font-semibold text-[#F6F1E9]"
          aria-hidden="true"
        >
          {initials}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 text-subtle transition-transform ${open ? "rotate-180" : ""}`}
          aria-hidden="true"
        />
      </button>

      {open ? (
        <div className="absolute right-0 z-40 mt-2 w-64 overflow-hidden rounded-[12px] border border-line bg-card shadow-[0_8px_24px_rgba(26,41,53,0.12)]">
          <div className="border-b border-line px-4 py-3">
            <div className="truncate text-sm font-semibold text-ink">{nama}</div>
            <div className="truncate font-mono text-[11px] text-subtle">@{username}</div>
            <span className="mt-2 inline-block rounded-full border border-[#E3BFB6] bg-brand-soft px-2 py-0.5 text-[10px] font-semibold text-[#8A2C1C]">
              {roleLabel}
            </span>
          </div>
          <div className="p-1.5">
            <Link
              href="/akun/sandi"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2.5 rounded-[8px] px-3 py-2 text-[13px] font-medium text-muted transition hover:bg-canvas hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              <KeyRound className="h-4 w-4 shrink-0" aria-hidden="true" />
              Ganti Kata Sandi
            </Link>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onLogout();
              }}
              className="flex w-full cursor-pointer items-center gap-2.5 rounded-[8px] px-3 py-2 text-[13px] font-medium text-brand transition hover:bg-brand-soft/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
              Keluar Sesi
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

interface AppShellProps {
  title: string;
  subtitle?: string;
  bannerImage?: string;
  actions?: ReactNode;
  children: ReactNode;
}

export function AppShell({ title, subtitle, bannerImage, actions, children }: AppShellProps) {
  const { user, loading, logout } = useAuth();
  const pathname = usePathname();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [unreadNotif, setUnreadNotif] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: perbarui badge notifikasi saat rute berubah
  useEffect(() => {
    if (!user || user.peran === "KASIR") return;
    let active = true;
    void (async () => {
      try {
        const res = await apiRequest<unknown[]>("/notifikasi?unread_only=true&limit=1");
        const meta = res.meta as { unread_count?: number };
        if (active && typeof meta.unread_count === "number") {
          setUnreadNotif(meta.unread_count);
        }
      } catch {
        // Abaikan jika gagal memuat badge
      }
    })();
    return () => {
      active = false;
    };
  }, [user, pathname]);

  if (loading || !user) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-canvas p-6">
        <div className="flex flex-col items-center gap-3 text-xs text-muted">
          <div className="h-7 w-7 animate-spin rounded-full border-2 border-line border-t-brand" />
          Memuat sesi…
        </div>
      </div>
    );
  }

  if (user.peran === "KASIR") {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-canvas p-6">
        <div className="w-full max-w-md rounded-[12px] border border-line bg-card p-8 text-center">
          <h1 className="font-display text-3xl font-medium text-ink">Khusus POS Tablet Android</h1>
          <p className="mt-3 text-sm leading-relaxed text-muted">
            Akun peran <strong className="font-semibold text-ink">Kasir</strong> digunakan pada
            aplikasi POS Tablet Android. Keluar dan gunakan akun Pengurus, Pemerintah, atau
            Administrator untuk portal web.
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

  const scopeText =
    user.peran === "PENGURUS"
      ? (user.kopdes?.nama ?? "Kopdes Penugasan")
      : user.peran === "PEMERINTAH" && user.scope_level && user.scope_level !== "NASIONAL"
        ? `${SCOPE_LEVEL_LABELS[user.scope_level]} ${user.scope_region_code}`
        : "Nasional";

  const renderNav = (onSelect?: () => void) => (
    <nav aria-label="Navigasi utama" className="flex-1 overflow-y-auto px-3 py-5">
      <div className="space-y-1">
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
                className="flex cursor-not-allowed items-center justify-between rounded-[8px] px-3 py-2 text-[13px] font-medium text-subtle/65"
                title={`Akan aktif pada Phase ${item.comingSoon.slice(1)}`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-3.5 w-3.5 shrink-0 opacity-60" />
                  {item.label}
                </span>
                <span className="rounded-full border border-line px-2 py-0.5 text-[10px] text-subtle/70">
                  Segera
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
              className={`group relative flex items-center gap-2.5 rounded-[8px] px-3 py-2.5 text-[13px] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                active
                  ? "border border-line bg-card font-semibold text-ink shadow-[0_1px_2px_rgba(26,41,53,0.04)]"
                  : "border border-transparent font-medium text-muted hover:bg-card/55 hover:text-ink"
              }`}
            >
              {active ? (
                <span
                  className="absolute top-2 bottom-2 left-0 w-[2.5px] rounded-r-full bg-brand"
                  aria-hidden="true"
                />
              ) : null}
              <Icon
                className={`h-3.5 w-3.5 shrink-0 ${
                  active ? "text-brand" : "text-subtle group-hover:text-ink"
                }`}
              />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );

  const pageHeading = (large: boolean) => (
    <div className={large ? "max-w-2xl" : undefined}>
      <h1
        className={
          large
            ? "font-display text-4xl font-normal leading-[1.1] tracking-[-0.02em] text-ink sm:text-[2.85rem]"
            : "font-display text-3xl font-normal tracking-[-0.02em] text-ink sm:text-4xl"
        }
      >
        {title}
      </h1>
      {subtitle ? (
        <p
          className={`${large ? "mt-2.5 max-w-xl" : "mt-1.5 max-w-2xl"} text-sm leading-relaxed text-muted`}
        >
          {subtitle}
        </p>
      ) : null}
    </div>
  );

  return (
    <div className="flex min-h-dvh bg-canvas text-ink">
      {/* Sidebar Desktop — Krem lembut #EFE8DC */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-line bg-sidebar lg:flex">
        <div className="flex h-16 items-center border-b border-line px-5">
          <KopdesLogo />
        </div>
        {renderNav()}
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
            className="fixed inset-0 bg-[#1A2935]/35 backdrop-blur-[2px]"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className="relative z-10 flex w-72 max-w-[85vw] flex-col border-r border-line bg-sidebar shadow-xl">
            <div className="flex h-16 items-center justify-between border-b border-line px-5">
              <KopdesLogo />
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Tutup menu"
                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-muted hover:bg-card hover:text-ink"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            {renderNav(() => setDrawerOpen(false))}
          </aside>
        </dialog>
      ) : null}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-line bg-canvas/90 px-4 backdrop-blur-md sm:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Buka menu navigasi"
              className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-line bg-card text-ink hover:border-line-strong lg:hidden"
            >
              <Menu className="h-4 w-4" aria-hidden="true" />
            </button>
            <div className="hidden min-w-0 items-center gap-3 sm:flex">
              <span className="rounded-full border border-[#E3BFB6] bg-brand-soft px-2.5 py-0.5 text-[11px] font-semibold text-[#8A2C1C]">
                {ROLE_LABELS[user.peran]}
              </span>
              <span className="h-3.5 w-[1px] bg-line" aria-hidden="true" />
              <span className="truncate text-xs text-muted">
                Cakupan: <span className="font-semibold text-ink">{scopeText}</span>
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/notifikasi"
              aria-label={`Notifikasi${unreadNotif > 0 ? ` (${unreadNotif} belum dibaca)` : ""}`}
              className={`relative inline-flex h-9 w-9 items-center justify-center rounded-full border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                pathname === "/notifikasi"
                  ? "border-brand bg-brand-soft text-brand"
                  : "border-line bg-card text-muted hover:border-line-strong hover:text-ink"
              }`}
            >
              <Bell className="h-4 w-4" aria-hidden="true" />
              {unreadNotif > 0 ? (
                <span className="absolute -top-1 -right-1 flex min-w-[18px] items-center justify-center rounded-full bg-brand px-1 text-[10px] font-bold text-[#FFFDF9] tabular-nums">
                  {unreadNotif > 99 ? "99+" : unreadNotif}
                </span>
              ) : null}
            </Link>
            <UserMenu
              nama={user.nama}
              username={user.username}
              roleLabel={ROLE_LABELS[user.peran]}
              onLogout={() => void logout()}
            />
          </div>
        </header>

        {/* Banner ilustrasi risograph lembut untuk halaman ringkasan peran */}
        {bannerImage ? (
          <div className="relative overflow-hidden border-b border-line bg-canvas">
            <img
              src={bannerImage}
              alt=""
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 h-full w-full object-cover object-right opacity-90"
            />
            <div
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  "linear-gradient(90deg, #F5F0E5 0%, #F5F0E5 45%, rgba(245,240,229,0.72) 72%, rgba(245,240,229,0.12) 100%)",
              }}
              aria-hidden="true"
            />
            <div
              className="pointer-events-none absolute inset-0"
              style={{
                background: "linear-gradient(180deg, rgba(245,240,229,0.1) 0%, #F5F0E5 100%)",
              }}
              aria-hidden="true"
            />
            <div className="relative z-10 mx-auto flex w-full max-w-7xl flex-col gap-4 px-4 py-10 sm:flex-row sm:items-end sm:justify-between sm:px-8">
              {pageHeading(true)}
              {actions ? (
                <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
              ) : null}
            </div>
          </div>
        ) : null}

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-7 sm:px-8">
          {!bannerImage ? (
            <div className="mb-7 flex flex-col gap-4 border-b border-line pb-5 sm:flex-row sm:items-end sm:justify-between">
              {pageHeading(false)}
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
