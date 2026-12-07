"use client";

import { createPublicClient } from "@kopdes/api-client/public";
import { DISCLAIMER_HARGA_INDONESIA } from "@kopdes/shared/constants";
import {
  ArrowRight,
  Compass,
  MessageSquareText,
  Play,
  QrCode,
  Scale,
  Search,
  X,
} from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

const publicClient = createPublicClient({ baseUrl: "" });

const HERO_PILLARS = [
  {
    index: "01",
    icon: Scale,
    title: "Harga Pasar & HET",
    text: "Bandingkan harga jual koperasi secara terbuka terhadap pasar PIHPS dan batas resmi HET pemerintah.",
    cta: "Lihat Komoditas",
    href: "#komoditas",
  },
  {
    index: "02",
    icon: QrCode,
    title: "QR Struk Terverifikasi",
    text: "Pindai kode QR di setiap struk belanja Kopdes untuk mengecek kewajaran harga komoditas setempat.",
    cta: "Cara Membaca Status",
    href: "#panduan",
  },
  {
    index: "03",
    icon: MessageSquareText,
    title: "Aspirasi & Kode Tiket",
    text: "Sampaikan kritik atau saran tanpa login dan pantau tanggapan pengurus lewat kode tiket anonim.",
    cta: "Info Kanal Publik",
    href: "#inspirasi",
  },
] as const;

const EDITORIAL_CARDS = [
  {
    id: "beras",
    code: "01",
    title: "BERAS & PANGAN",
    subtitle: "Beras SPHP · HET Rp12.500/kg",
    tag: "HET RESMI",
    image: "/images/card-panen-padi.jpg",
    alt: "Terasering sawah padi Indonesia saat senja berkabut",
  },
  {
    id: "minyak",
    code: "02",
    title: "PASAR RAKYAT",
    subtitle: "Minyakita · HET Rp15.700/L",
    tag: "TEREGULASI",
    image: "/images/card-pasar-rakyat.jpg",
    alt: "Suasana lorong pasar pangan tradisional desa di pagi hari berkabut",
  },
  {
    id: "rempah",
    code: "03",
    title: "REMPAH & GULA",
    subtitle: "Gula, Bawang & Cabai Rawit",
    tag: "ACUAN PIHPS",
    image: "/images/card-rempah-komoditas.jpg",
    alt: "Komoditas pangan Indonesia beras, bawang merah, cabai, dan minyak di atas batu gelap",
  },
  {
    id: "distribusi",
    code: "04",
    title: "GOTONG ROYONG",
    subtitle: "Jaringan Kopdes Nusantara",
    tag: "PILOT AKTIF",
    image: "/images/card-gotong-royong.jpg",
    alt: "Petani desa Indonesia melintasi jalan sawah berkabut saat fajar dengan aksen payung merah",
  },
] as const;

const STORY_TILES = [
  {
    title: "Metodologi Klasifikasi Kewajaran",
    caption: "Normal ≤10% · Perhatian 10–20% · Anomali >20%",
    image: "/images/card-panen-padi.jpg",
    detail:
      "Harga jual Kopdes dikonversi ke satuan baku (kg/liter) lalu dibandingkan dengan data harga pasar wilayah terdekat (Kab/Kota → Provinsi → Nasional) serta HET resmi pemerintah. Untuk komoditas bersubsidi/teregulasi, selisih >0% di atas HET langsung ditandai sebagai indikasi anomali.",
  },
  {
    title: "Standar Data Terbuka & Privasi",
    caption: "PIHPS Bank Indonesia · Bapanas · UU PDP",
    image: "/images/card-pasar-rakyat.jpg",
    detail:
      "Portal publik ini terisolasi total dari sistem keuangan internal koperasi (BR-10). Masyarakat dapat memantau harga & mengirim masukan anonim dengan kode tiket (KRS-YYYYMMDD-XXXX) tanpa menampilkan data pribadi pengirim kepada pihak lain.",
  },
] as const;

const RAIL_NUMBERS = ["01", "02", "03", "04", "05"] as const;

export function EditorialLanding() {
  const [activePillar, setActivePillar] = useState(0);
  const [activeKopdesCount, setActiveKopdesCount] = useState<number | null>(null);
  const [activeSectionIdx, setActiveSectionIdx] = useState(0);
  const [infoModal, setInfoModal] = useState<{ title: string; body: string; tag: string } | null>(
    null,
  );
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  const searchDialogRef = useRef<HTMLDialogElement | null>(null);
  const infoDialogRef = useRef<HTMLDialogElement | null>(null);
  const searchTitleId = useId();
  const infoTitleId = useId();

  useEffect(() => {
    void (async () => {
      try {
        const res = await publicClient.get<{ active_kopdes_count: number }>("/ping");
        if (res.success && typeof res.data.active_kopdes_count === "number") {
          setActiveKopdesCount(res.data.active_kopdes_count);
        }
      } catch {
        setActiveKopdesCount(null);
      }
    })();
  }, []);

  useEffect(() => {
    const dialog = searchDialogRef.current;
    if (!dialog) return;
    if (searchOpen && !dialog.open) dialog.showModal();
    if (!searchOpen && dialog.open) dialog.close();
  }, [searchOpen]);

  useEffect(() => {
    const dialog = infoDialogRef.current;
    if (!dialog) return;
    if (infoModal && !dialog.open) dialog.showModal();
    if (!infoModal && dialog.open) dialog.close();
  }, [infoModal]);

  // Safari fallback light-dismiss untuk native <dialog closedby="any">
  useEffect(() => {
    if ("closedBy" in HTMLDialogElement.prototype) return;
    const attach = (dialog: HTMLDialogElement | null) => {
      if (!dialog) return () => {};
      const handler = (event: MouseEvent) => {
        if (event.target !== dialog) return;
        const rect = dialog.getBoundingClientRect();
        const inside =
          rect.top <= event.clientY &&
          event.clientY <= rect.top + rect.height &&
          rect.left <= event.clientX &&
          event.clientX <= rect.left + rect.width;
        if (!inside) dialog.close();
      };
      dialog.addEventListener("click", handler);
      return () => dialog.removeEventListener("click", handler);
    };
    const c1 = attach(searchDialogRef.current);
    const c2 = attach(infoDialogRef.current);
    return () => {
      c1();
      c2();
    };
  }, []);

  const filteredCards = searchQuery.trim()
    ? EDITORIAL_CARDS.filter(
        (c) =>
          c.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
          c.subtitle.toLowerCase().includes(searchQuery.toLowerCase()),
      )
    : EDITORIAL_CARDS;

  const dialogExtraProps = { closedby: "any" } as Record<string, unknown>;

  return (
    <div className="min-h-dvh bg-canvas text-ink selection:bg-brand selection:text-white">
      {/* ================================================================= */}
      {/* 1. HERO FULL-BLEED (Referensi bagian atas _ (32).jpeg)             */}
      {/* ================================================================= */}
      <section
        id="beranda"
        className="relative flex min-h-[96svh] flex-col justify-between overflow-hidden"
      >
        {/* Background photography + moody atmospheric vignette */}
        <img
          src="/images/hero-nusantara-desa.jpg"
          alt="Gapura kayu desa Nusantara dan terasering sawah berkabut saat fajar"
          fetchPriority="high"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center scale-[1.01]"
        />
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "linear-gradient(180deg, rgba(9,13,18,0.62) 0%, rgba(14,20,26,0.22) 38%, rgba(14,20,26,0.68) 76%, #0E141A 100%)",
          }}
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "linear-gradient(90deg, rgba(9,13,18,0.72) 0%, rgba(14,20,26,0.25) 52%, rgba(9,13,18,0.45) 100%)",
          }}
          aria-hidden="true"
        />

        {/* Minimal Floating Header (NO admin/keuangan links — BR-10 & EI-UI-06) */}
        <header className="relative z-20 mx-auto flex w-full max-w-6xl items-center justify-between border-b border-white/10 px-6 py-5 lg:px-10">
          <a
            href="#beranda"
            className="inline-flex items-center gap-2.5 text-xs font-bold tracking-[0.22em] text-white uppercase focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            <span
              className="h-2.5 w-2.5 rounded-full bg-brand shadow-[0_0_12px_rgba(220,47,36,0.75)]"
              aria-hidden="true"
            />
            KOPDES
          </a>

          <nav
            aria-label="Navigasi publik"
            className="hidden items-center gap-7 text-[11px] font-medium tracking-[0.16em] text-white/75 uppercase md:flex"
          >
            {[
              { label: "Beranda", href: "#beranda", active: true },
              { label: "Komoditas", href: "#komoditas", active: false },
              { label: "Panduan", href: "#panduan", active: false },
              { label: "Sumber Data", href: "#inspirasi", active: false },
            ].map((item) => (
              <a
                key={item.href}
                href={item.href}
                className={`relative py-1 transition hover:text-white ${
                  item.active ? "text-white font-semibold" : ""
                }`}
              >
                {item.label}
                {item.active ? (
                  <span
                    className="absolute -bottom-[21px] left-0 h-[2px] w-full bg-brand"
                    aria-hidden="true"
                  />
                ) : null}
              </a>
            ))}
          </nav>

          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            aria-label="Cari komoditas"
            className="inline-flex h-9 w-9 items-center justify-center rounded-[2px] text-white/80 transition hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            <Search className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        {/* Center Dramatic Display Headline + Right Vertical Rail (01–05) */}
        <div className="relative z-10 mx-auto flex w-full max-w-6xl flex-1 items-center justify-between px-6 py-16 lg:px-10">
          <div className="max-w-2xl">
            <p className="mb-4 flex items-center gap-3 text-[11px] font-semibold tracking-[0.26em] text-white/75 uppercase">
              <span className="h-[1px] w-8 bg-brand" aria-hidden="true" />
              Portal Publik · Tanpa Login
              {activeKopdesCount !== null ? (
                <span className="tabular-nums text-white/95">
                  · {activeKopdesCount} Kopdes Aktif
                </span>
              ) : null}
            </p>
            <h1 className="font-display text-[4.25rem] font-extrabold uppercase leading-[0.88] tracking-[-0.01em] text-white sm:text-[6rem] lg:text-[7.75rem]">
              KOPDES
              <br />
              MERAH PUTIH
            </h1>
            <p className="mt-6 max-w-md text-sm leading-relaxed text-slate-200/85">
              Pantau kewajaran harga pangan pokok desa secara terbuka — terhubung langsung dengan
              acuan resmi <strong>PIHPS</strong> dan <strong>HET Pemerintah</strong>.
            </p>
          </div>

          {/* Right Vertical Index Rail (ala 01 02 [03—] 04 05 di referensi) */}
          <aside
            aria-label="Indikator bagian halaman"
            className="hidden flex-col items-end gap-3.5 text-right sm:flex"
          >
            {RAIL_NUMBERS.map((num, idx) => {
              const isCurrent = idx === activeSectionIdx;
              const targetHref =
                idx <= 1
                  ? "#beranda"
                  : idx === 2
                    ? "#komoditas"
                    : idx === 3
                      ? "#panduan"
                      : "#inspirasi";
              return (
                <a
                  key={num}
                  href={targetHref}
                  onClick={() => setActiveSectionIdx(idx)}
                  className={`group flex items-center gap-3 font-display tabular-nums transition ${
                    isCurrent
                      ? "text-2xl font-bold text-white"
                      : "text-xs font-medium text-white/35 hover:text-white/75"
                  }`}
                >
                  <span>{num}</span>
                  {isCurrent ? (
                    <span className="h-[1px] w-10 bg-white/85" aria-hidden="true" />
                  ) : null}
                </a>
              );
            })}
          </aside>
        </div>

        {/* Bottom 3 Pillars + Sharp Red Progress Bar */}
        <div className="relative z-10 mx-auto w-full max-w-6xl px-6 pb-10 lg:px-10">
          <div className="grid gap-8 md:grid-cols-3">
            {HERO_PILLARS.map((pillar, idx) => {
              const Icon = pillar.icon;
              const isActive = activePillar === idx;
              return (
                <div
                  key={pillar.index}
                  onMouseEnter={() => setActivePillar(idx)}
                  className="group space-y-2.5"
                >
                  <Icon
                    className={`h-4 w-4 transition ${
                      isActive ? "text-brand" : "text-white/55 group-hover:text-white/85"
                    }`}
                    aria-hidden="true"
                  />
                  <p className="max-w-xs text-xs leading-relaxed text-slate-300/80">
                    {pillar.text}
                  </p>
                  <a
                    href={pillar.href}
                    className="inline-flex items-center gap-2 pt-1 text-[11px] font-bold tracking-[0.14em] text-white uppercase transition hover:text-brand"
                  >
                    {pillar.cta}
                    <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1" />
                  </a>
                </div>
              );
            })}
          </div>

          {/* Hairline progress bar dengan segmen aktif merah */}
          <div className="relative mt-8 h-[1px] w-full bg-white/15" aria-hidden="true">
            <div
              className="absolute top-[-0.5px] h-[2px] w-1/3 bg-brand transition-transform duration-300 ease-out"
              style={{ transform: `translateX(${activePillar * 100}%)` }}
            />
          </div>
        </div>
      </section>

      {/* ================================================================= */}
      {/* 2. 4 KARTU VERTIKAL EDITORIAL (Referensi ПОПУЛЯРНЫЕ ТУРЫ)          */}
      {/* ================================================================= */}
      <section id="komoditas" className="mx-auto max-w-6xl px-6 py-20 lg:px-10 lg:py-24">
        <div className="mb-12 text-center">
          <p className="text-xs tracking-[0.18em] text-muted uppercase">
            pantau kewajaran harga pangan pokok
          </p>
          <h2 className="font-display mt-2 text-3xl font-bold tracking-[0.06em] text-white uppercase sm:text-4xl">
            Komoditas &amp; Pilar Desa
          </h2>
        </div>

        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {EDITORIAL_CARDS.map((card) => (
            <button
              key={card.id}
              type="button"
              onClick={() =>
                setInfoModal({
                  tag: card.tag,
                  title: card.title,
                  body: `${card.subtitle}. Tabel perbandingan harga langsung, filter Provinsi/Kab-Kota, serta grafik tren multi-series PIHPS vs HET untuk kategori ini akan terhubung penuh pada Phase 5 (Price Engine & Web Publik).`,
                })
              }
              className="group relative aspect-[3/4] w-full cursor-pointer overflow-hidden rounded-[2px] border border-white/10 bg-card text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              <img
                src={card.image}
                alt={card.alt}
                loading="lazy"
                className="h-full w-full object-cover object-center transition duration-700 ease-out group-hover:scale-105"
              />
              <div
                className="absolute inset-0 transition duration-500 group-hover:opacity-90"
                style={{
                  background:
                    "linear-gradient(180deg, rgba(14,20,26,0.12) 0%, rgba(14,20,26,0.22) 48%, rgba(9,13,18,0.92) 100%)",
                }}
                aria-hidden="true"
              />
              <span className="absolute left-3.5 top-3.5 rounded-[2px] border border-white/20 bg-black/45 px-2 py-0.5 text-[10px] font-semibold tracking-[0.14em] text-white/90 uppercase backdrop-blur-xs">
                {card.tag}
              </span>
              <div className="absolute inset-x-0 bottom-0 p-5">
                <h3 className="font-display text-2xl font-bold tracking-[0.04em] text-white uppercase">
                  {card.title}
                </h3>
                <p className="mt-1 text-xs text-slate-300/85 tabular-nums">{card.subtitle}</p>
                <span className="mx-auto mt-3 block h-[2px] w-0 bg-brand transition-all duration-300 group-hover:w-10" />
              </div>
            </button>
          ))}
        </div>

        {/* Hairline strip status kewajaran (Panduan ringkas NFR-SAF-03) */}
        <div
          id="panduan"
          className="mt-16 grid gap-px border border-white/10 bg-white/10 md:grid-cols-4"
        >
          {[
            {
              label: "NORMAL",
              range: "≤ 10% dari pasar",
              dot: "bg-[#4ADE80]",
              desc: "Harga sesuai atau lebih rendah dari rata-rata pasar setempat.",
            },
            {
              label: "PERLU PERHATIAN",
              range: "> 10% – 20%",
              dot: "bg-[#FBBF24]",
              desc: "Terdapat kenaikan moderat yang perlu dipantau berkala.",
            },
            {
              label: "ANOMALI PASAR",
              range: "> 20% dari pasar",
              dot: "bg-[#F87171]",
              desc: "Indikasi penyimpangan harga berdasarkan pembanding terbaru.",
            },
            {
              label: "HET TEREGULASI",
              range: "Toleransi 0%",
              dot: "bg-[#60A5FA]",
              desc: "Beras SPHP, Minyakita, Pupuk & LPG 3kg dikunci sesuai HET.",
            },
          ].map((rule) => (
            <div key={rule.label} className="bg-card p-5">
              <div className="flex items-center gap-2 text-[11px] font-bold tracking-[0.14em] text-white uppercase">
                <span className={`h-2 w-2 rounded-full ${rule.dot}`} aria-hidden="true" />
                {rule.label}
              </div>
              <div className="font-display mt-2 text-xl font-bold text-white tabular-nums">
                {rule.range}
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-muted">{rule.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ================================================================= */}
      {/* 3. BAND MALAM NUSANTARA (Referensi TRAVEL AND INSPIRE YOUR LIFE)   */}
      {/* ================================================================= */}
      <section
        id="inspirasi"
        className="relative flex min-h-[78svh] flex-col justify-between overflow-hidden py-20 lg:py-28"
      >
        <img
          src="/images/hero-malam-bromo.jpg"
          alt="Langit malam berbintang di atas pegunungan Bromo Nusantara"
          loading="lazy"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center"
        />
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "linear-gradient(180deg, #0E141A 0%, rgba(14,20,26,0.28) 28%, rgba(9,13,18,0.52) 72%, #090D12 100%)",
          }}
          aria-hidden="true"
        />

        <div className="relative z-10 mx-auto w-full max-w-6xl px-6 lg:px-10">
          <div className="max-w-lg">
            <h2 className="font-display text-5xl font-extrabold uppercase leading-[0.92] tracking-[-0.01em] text-white sm:text-6xl lg:text-7xl">
              HARGA TERBUKA
              <br />
              EKONOMI DESA
              <br />
              MAKIN KUAT
            </h2>

            <button
              type="button"
              onClick={() =>
                setInfoModal({
                  tag: "ROADMAP PUBLIK · PHASE 5",
                  title: "Integrasi Langsung Price Engine",
                  body: "Pada Phase 5, portal ini terhubung dengan layanan Python FastAPI Price Engine untuk pengambilan harga pasar PIHPS terjadwal, pembandingan HET otomatis, profil Kopdes per QR struk (/kopdes/[slug]), serta formulir & pelacak kode tiket Kritik & Saran (KRS-YYYYMMDD-XXXX).",
                })
              }
              className="group mt-7 inline-flex cursor-pointer items-center gap-3 text-xs font-semibold tracking-[0.14em] text-white/90 uppercase transition hover:text-white"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-full border border-white/40 bg-black/30 backdrop-blur-xs transition group-hover:border-brand group-hover:bg-brand">
                <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
              </span>
              Tentang Sumber Data
            </button>
          </div>
        </div>

        <div className="relative z-10 mx-auto mt-16 grid w-full max-w-6xl items-end gap-8 px-6 lg:grid-cols-12 lg:px-10">
          <div className="lg:col-span-5">
            <p className="max-w-sm text-xs leading-relaxed text-slate-200/85">
              Dibangun dengan prinsip keterbukaan informasi harga bagi warga desa dan pemisahan
              ketat dari data keuangan internal koperasi (<code>BR-10</code>). Landasan hukum UU No.
              25 Tahun 1992 tentang Perkoperasian &amp; UU PDP No. 27 Tahun 2022.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:col-span-7">
            {STORY_TILES.map((tile) => (
              <button
                key={tile.title}
                type="button"
                onClick={() =>
                  setInfoModal({
                    tag: "DOKUMENTASI TRANSPARANSI",
                    title: tile.title,
                    body: tile.detail,
                  })
                }
                className="group relative aspect-video cursor-pointer overflow-hidden rounded-[2px] border border-white/15 bg-card text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              >
                <img
                  src={tile.image}
                  alt={tile.title}
                  loading="lazy"
                  className="h-full w-full object-cover object-center transition duration-500 group-hover:scale-105"
                />
                <div
                  className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-black/20 transition group-hover:via-black/20"
                  aria-hidden="true"
                />
                <span className="absolute left-1/2 top-1/2 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-white/50 bg-black/40 text-white backdrop-blur-xs transition group-hover:border-brand group-hover:bg-brand">
                  <Compass className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="absolute inset-x-0 bottom-0 p-3">
                  <div className="text-xs font-semibold text-white">{tile.title}</div>
                  <div className="text-[11px] text-slate-300/80">{tile.caption}</div>
                </div>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* ================================================================= */}
      {/* 4. FOOTER MINIMALIS (Tanpa link admin/keuangan — EI-UI-06)         */}
      {/* ================================================================= */}
      <footer className="border-t border-white/10 bg-void px-6 py-10 lg:px-10">
        <div className="mx-auto flex max-w-6xl flex-col gap-5 md:flex-row md:items-start md:justify-between">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 text-xs font-bold tracking-[0.2em] text-white uppercase">
              <span className="h-2 w-2 rounded-full bg-brand" aria-hidden="true" />
              KOPDES MERAH PUTIH · PORTAL PUBLIK
            </div>
            <p className="max-w-xl text-xs leading-relaxed text-subtle">
              {DISCLAIMER_HARGA_INDONESIA}
            </p>
          </div>
          <div className="shrink-0 text-xs text-subtle">Kelompok 2 ProPL · PTIK FT UNJ · 2026</div>
        </div>
      </footer>

      {/* Native <dialog closedby="any"> — Pencarian cepat komoditas */}
      <dialog
        ref={searchDialogRef}
        {...dialogExtraProps}
        aria-labelledby={searchTitleId}
        onClose={() => setSearchOpen(false)}
        className="editorial-dialog"
      >
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <h2 id={searchTitleId} className="font-display text-xl font-bold tracking-wide uppercase">
            Cari Kategori Komoditas
          </h2>
          <button
            type="button"
            onClick={() => searchDialogRef.current?.close()}
            aria-label="Tutup pencarian"
            className="inline-flex h-8 w-8 items-center justify-center rounded-[2px] text-muted hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="p-5 space-y-4">
          <input
            type="search"
            aria-label="Cari kategori komoditas"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Ketik beras, minyak, gula, bawang…"
            className="w-full rounded-[2px] border border-white/15 bg-canvas px-3.5 py-2.5 text-sm text-white placeholder:text-subtle focus:border-brand focus:outline-none"
          />
          <ul className="divide-y divide-white/10 border border-white/10">
            {filteredCards.map((c) => (
              <li key={c.id} className="flex items-center justify-between px-4 py-3 text-sm">
                <div>
                  <div className="font-display text-lg font-bold tracking-wide uppercase">
                    {c.title}
                  </div>
                  <div className="text-xs text-muted">{c.subtitle}</div>
                </div>
                <span className="rounded-[2px] border border-white/15 px-2 py-0.5 text-[10px] font-semibold tracking-widest text-white/80 uppercase">
                  {c.tag}
                </span>
              </li>
            ))}
            {filteredCards.length === 0 ? (
              <li className="px-4 py-6 text-center text-xs text-muted">
                Tidak ada kategori yang cocok. Pencarian penuh lintas Kopdes hadir di Phase 5.
              </li>
            ) : null}
          </ul>
        </div>
      </dialog>

      {/* Native <dialog closedby="any"> — Info modal editorial */}
      <dialog
        ref={infoDialogRef}
        {...dialogExtraProps}
        aria-labelledby={infoTitleId}
        onClose={() => setInfoModal(null)}
        className="editorial-dialog"
      >
        <div className="flex items-start justify-between gap-4 border-b border-white/10 px-6 py-4">
          <div>
            <p className="text-[10px] font-bold tracking-[0.2em] text-brand uppercase">
              {infoModal?.tag}
            </p>
            <h2
              id={infoTitleId}
              className="font-display mt-0.5 text-2xl font-bold tracking-wide text-white uppercase"
            >
              {infoModal?.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => infoDialogRef.current?.close()}
            aria-label="Tutup dialog"
            className="inline-flex h-8 w-8 items-center justify-center rounded-[2px] text-muted hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="p-6 space-y-5">
          <p className="text-sm leading-relaxed text-slate-300">{infoModal?.body}</p>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => infoDialogRef.current?.close()}
              className="rounded-[2px] bg-brand px-5 py-2 text-xs font-bold tracking-[0.14em] text-white uppercase transition hover:bg-brand-hover"
            >
              Mengerti
            </button>
          </div>
        </div>
      </dialog>
    </div>
  );
}
