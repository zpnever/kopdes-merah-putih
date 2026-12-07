"use client";

import { DISCLAIMER_HARGA_INDONESIA } from "@kopdes/shared/constants";
import { Menu, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useEffect, useState } from "react";

// GUARDRAIL EI-UI-06 & BR-10: Nol tautan keuangan, anggaran, saldo, atau panel internal!
const PUBLIC_NAV_ITEMS = [
  { href: "/", label: "Daftar Harga" },
  { href: "/kopdes", label: "Direktori Kopdes" },
  { href: "/kritik-saran", label: "Kritik & Saran" },
  { href: "/lacak", label: "Lacak Tiket" },
  { href: "/panduan", label: "Panduan" },
] as const;

export function PublicBrandWordmark() {
  return (
    <Link
      href="/"
      className="group inline-flex items-center gap-2.5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand"
    >
      <span
        className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand text-[#FFFDF9] shadow-[inset_0_-2px_0_rgba(26,41,53,0.18)]"
        aria-hidden="true"
      >
        <span className="h-2.5 w-2.5 rounded-full bg-[#F6F1E9]" />
      </span>
      <span className="flex flex-col leading-none">
        <span className="text-[12px] tracking-[0.18em] text-ink uppercase">
          <strong className="font-bold">KOPDES</strong>{" "}
          <span className="font-light text-muted">MERAH PUTIH</span>
        </span>
        <span className="mt-0.5 font-mono text-[9px] tracking-[0.06em] text-subtle">
          TRANSPARANSI HARGA PUBLIK
        </span>
      </span>
    </Link>
  );
}

interface PublicShellProps {
  children: ReactNode;
  fullBleedTop?: boolean;
}

export function PublicShell({ children, fullBleedTop = false }: PublicShellProps) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: tutup drawer mobile saat pindah halaman
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileOpen]);

  const isActive = (href: string) => {
    if (href === "/") return pathname === "/" || pathname.startsWith("/harga/");
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  return (
    <div className="flex min-h-dvh flex-col bg-canvas text-ink">
      <div className="scroll-progress-bar" aria-hidden="true" />

      <a
        href="#konten-utama"
        className="visually-hidden fixed top-3 left-3 z-50 rounded-full bg-ink px-4 py-2 text-xs font-semibold text-[#F6F1E9]"
      >
        Langsung ke konten utama
      </a>

      <header className="sticky top-0 z-40 border-b border-line bg-canvas/92 backdrop-blur-md">
        <div className="mx-auto flex h-16 w-full max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <PublicBrandWordmark />

          <nav aria-label="Navigasi publik" className="hidden items-center gap-1 md:flex">
            {PUBLIC_NAV_ITEMS.map((item) => {
              const active = isActive(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`relative rounded-full px-3.5 py-2 text-[13px] transition focus-visible:outline-2 focus-visible:outline-brand ${
                    active
                      ? "bg-card font-semibold text-ink ring-1 ring-line"
                      : "font-medium text-muted hover:bg-card/60 hover:text-ink"
                  }`}
                >
                  {item.label}
                  {active ? (
                    <span
                      className="absolute right-4 bottom-0.5 left-4 h-[2px] rounded-full bg-brand"
                      aria-hidden="true"
                    />
                  ) : null}
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            <Link
              href="/kritik-saran"
              className="pub-btn-primary hidden py-2 text-xs lg:inline-flex"
            >
              Kirim Masukan
            </Link>
            <button
              type="button"
              onClick={() => setMobileOpen((v) => !v)}
              aria-expanded={mobileOpen}
              aria-label={mobileOpen ? "Tutup menu navigasi" : "Buka menu navigasi"}
              className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-line bg-card text-ink md:hidden"
            >
              {mobileOpen ? (
                <X className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Menu className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {mobileOpen ? (
          <nav
            aria-label="Navigasi publik mobile"
            className="border-t border-line bg-sidebar px-4 py-3 md:hidden"
          >
            <ul className="space-y-1">
              {PUBLIC_NAV_ITEMS.map((item) => {
                const active = isActive(item.href);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      className={`block rounded-[8px] px-3.5 py-2.5 text-sm ${
                        active
                          ? "border border-line bg-card font-semibold text-ink"
                          : "font-medium text-muted hover:bg-card/60 hover:text-ink"
                      }`}
                    >
                      {item.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
        ) : null}
      </header>

      <main id="konten-utama" className={fullBleedTop ? "flex-1" : "flex-1 py-8 sm:py-10"}>
        {children}
      </main>

      <footer className="mt-16 border-t border-line bg-void/65">
        <div className="mx-auto w-full max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
          <div className="grid gap-8 md:grid-cols-[1.4fr_1fr_1fr]">
            <div>
              <PublicBrandWordmark />
              <p className="mt-3 max-w-md text-xs leading-relaxed text-muted">
                Portal publik tanpa login untuk memantau kewajaran harga komoditas pangan di
                Koperasi Desa/Kelurahan Merah Putih dibanding rata-rata pasar daerah (PIHPS Bank
                Indonesia) dan Harga Eceran Tertinggi (HET) resmi pemerintah.
              </p>
              <p className="mt-3 max-w-md font-mono text-[10px] leading-relaxed text-subtle">
                Portal ini hanya menyajikan informasi harga komoditas publik dan saluran aspirasi
                warga, terpisah penuh dari catatan internal koperasi.
              </p>
            </div>

            <div>
              <h2 className="font-mono text-[11px] font-medium tracking-[0.08em] text-ink uppercase">
                Layanan Publik
              </h2>
              <ul className="mt-3 space-y-2 text-xs text-muted">
                {PUBLIC_NAV_ITEMS.map((item) => (
                  <li key={item.href}>
                    <Link href={item.href} className="transition hover:text-brand">
                      {item.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <h2 className="font-mono text-[11px] font-medium tracking-[0.08em] text-ink uppercase">
                Sumber Pembanding
              </h2>
              <ul className="mt-3 space-y-2 text-xs text-muted">
                <li>PIHPS Nasional — Bank Indonesia (Pasar Tradisional)</li>
                <li>Badan Pangan Nasional (Bapanas) — HET / HAP</li>
                <li>Kementerian Perdagangan RI — HET Minyakita</li>
                <li className="font-mono text-[10px] text-subtle">
                  *Minyak goreng PIHPS dikonversi Rp/kg → Rp/liter (× 0,90)
                </li>
              </ul>
            </div>
          </div>

          <div className="mt-8 rounded-[10px] border border-line bg-card/75 px-4 py-3 text-[11px] leading-relaxed text-muted">
            <strong className="font-semibold text-ink">Catatan Kewajaran:</strong>{" "}
            {DISCLAIMER_HARGA_INDONESIA}
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-5 font-mono text-[10px] text-subtle">
            <span>© 2026 Koperasi Desa/Kelurahan Merah Putih · Portal Publik</span>
            <span>Diperbarui otomatis pukul 07:00 &amp; 15:00 WIB</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
