"use client";

import { DISCLAIMER_HARGA_INDONESIA } from "@kopdes/shared/constants";
import type { StatusKewajaran } from "@kopdes/shared/enums";
import { formatRupiah, formatTanggalKopdes } from "@kopdes/shared/format";
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Building2,
  LineChart,
  MessageSquare,
  QrCode,
  RefreshCw,
  RotateCcw,
  Search,
  TicketCheck,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import {
  ApiClientError,
  type PublicHargaListData,
  type PublicKopdesDto,
  type PublicWilayahDto,
  formatShortIsoDate,
  publicGet,
} from "../lib/api.ts";
import {
  DisclaimerBanner,
  HetBadge,
  SelisihPill,
  StaleBadge,
  StatusKewajaranBadge,
} from "./PriceBadges.tsx";
import { PublicShell } from "./PublicShell.tsx";

const SORT_OPTIONS = [
  { value: "terbaru", label: "Pembaruan terbaru" },
  { value: "status", label: "Prioritas kewajaran" },
  { value: "selisih_desc", label: "Selisih pasar tertinggi" },
  { value: "selisih_asc", label: "Selisih pasar termurah" },
  { value: "harga_asc", label: "Harga Kopdes termurah" },
  { value: "harga_desc", label: "Harga Kopdes termahal" },
  { value: "nama_asc", label: "Nama barang (A–Z)" },
] as const;

const EDITORIAL_CARDS = [
  {
    title: "Beras & Pangan Pokok",
    desc: "Beras SPHP diawasi ketat dengan HET resmi tanpa toleransi, berdampingan dengan 6 kelas beras BI PIHPS.",
    img: "/images/illus-beras-padi.jpg",
    alt: "Ilustrasi risograph mangkuk beras dan sawah Nusantara",
    href: "/?kategori=Beras+%26+Pangan#daftar-harga",
  },
  {
    title: "Minyak, Gula & Bumbu",
    desc: "Minyak goreng PIHPS otomatis dikonversi dari Rp/kg ke Rp/liter (× 0,90) agar setara dengan HET Minyakita.",
    img: "/images/illus-rempah-sembako.jpg",
    alt: "Ilustrasi risograph rempah, cabai, bawang, dan bahan pokok desa",
    href: "/?kategori=Minyak+%26+Gula#daftar-harga",
  },
  {
    title: "Direktori Gerai Desa",
    desc: "Telusuri profil harga masing-masing Kopdes atau pindai langsung kode QR di bagian bawah struk belanja.",
    img: "/images/illus-balai-kopdes.jpg",
    alt: "Ilustrasi risograph balai Koperasi Desa Merah Putih",
    href: "/kopdes",
  },
  {
    title: "Partisipasi Warga",
    desc: "Sampaikan kritik & saran tanpa login, dapatkan kode tiket KRS, dan pantau balasan pengurus secara transparan.",
    img: "/images/illus-gotong-royong.jpg",
    alt: "Ilustrasi risograph warga desa bergotong royong di koperasi",
    href: "/kritik-saran",
  },
] as const;

export function PublicHomeClient() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const provinsiKode = searchParams.get("provinsi_kode") ?? "";
  const kabKotaKode = searchParams.get("kab_kota_kode") ?? "";
  const kopdesId = searchParams.get("kopdes_id") ?? "";
  const kategori = searchParams.get("kategori") ?? "";
  const status = (searchParams.get("status") ?? "") as "" | StatusKewajaran;
  const queryQ = searchParams.get("q") ?? "";
  const sort = searchParams.get("sort") ?? "terbaru";
  const page = Math.max(1, Number(searchParams.get("page") ?? "1") || 1);

  const [searchInput, setSearchInput] = useState(queryQ);
  const [provinces, setProvinces] = useState<PublicWilayahDto[]>([]);
  const [regencies, setRegencies] = useState<PublicWilayahDto[]>([]);
  const [kopdesOptions, setKopdesOptions] = useState<PublicKopdesDto[]>([]);

  const [data, setData] = useState<PublicHargaListData | null>(null);
  const [totalRows, setTotalRows] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setSearchInput(queryQ);
  }, [queryQ]);

  const updateParams = useCallback(
    (patch: Record<string, string | null>, options?: { scrollToTable?: boolean }) => {
      const next = new URLSearchParams(searchParams.toString());
      for (const [k, v] of Object.entries(patch)) {
        if (!v || v.trim() === "") next.delete(k);
        else next.set(k, v.trim());
      }
      if (!("page" in patch)) {
        next.delete("page");
      }
      const qs = next.toString();
      router.replace(qs ? `/?${qs}` : "/", { scroll: false });
      if (options?.scrollToTable) {
        document.getElementById("daftar-harga")?.scrollIntoView({ behavior: "smooth" });
      }
    },
    [router, searchParams],
  );

  // Load provinsi sekali
  useEffect(() => {
    void (async () => {
      try {
        const res = await publicGet<PublicWilayahDto[]>("/wilayah?level=PROVINSI");
        setProvinces(res.data);
      } catch {
        // abaikan
      }
    })();
  }, []);

  // Load kab/kota sesuai provinsi
  useEffect(() => {
    if (!provinsiKode) {
      setRegencies([]);
      return;
    }
    let active = true;
    void (async () => {
      try {
        const res = await publicGet<PublicWilayahDto[]>(
          `/wilayah?level=KAB_KOTA&parent_kode=${encodeURIComponent(provinsiKode)}`,
        );
        if (active) setRegencies(res.data);
      } catch {
        if (active) setRegencies([]);
      }
    })();
    return () => {
      active = false;
    };
  }, [provinsiKode]);

  // Load opsi Kopdes sesuai filter wilayah
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const qs = new URLSearchParams({ limit: "100" });
        if (provinsiKode) qs.set("provinsi_kode", provinsiKode);
        if (kabKotaKode) qs.set("kab_kota_kode", kabKotaKode);
        const res = await publicGet<PublicKopdesDto[]>(`/kopdes?${qs.toString()}`);
        if (active) setKopdesOptions(res.data);
      } catch {
        if (active) setKopdesOptions([]);
      }
    })();
    return () => {
      active = false;
    };
  }, [provinsiKode, kabKotaKode]);

  const loadHarga = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ page: String(page), limit: "15", sort });
      if (provinsiKode) qs.set("provinsi_kode", provinsiKode);
      if (kabKotaKode) qs.set("kab_kota_kode", kabKotaKode);
      if (kopdesId) qs.set("kopdes_id", kopdesId);
      if (kategori) qs.set("kategori", kategori);
      if (status) qs.set("status", status);
      if (queryQ) qs.set("q", queryQ);

      const res = await publicGet<PublicHargaListData>(`/harga?${qs.toString()}`);
      setData(res.data);
      const pag = res.meta.pagination;
      setTotalRows(pag?.total ?? res.data.items.length);
      setTotalPages(Math.max(1, pag?.total_pages ?? 1));
    } catch (ex) {
      setError(
        ex instanceof ApiClientError
          ? ex.message
          : "Tidak dapat memuat data harga saat ini. Periksa koneksi lalu coba lagi.",
      );
    } finally {
      setLoading(false);
    }
  }, [page, sort, provinsiKode, kabKotaKode, kopdesId, kategori, status, queryQ]);

  useEffect(() => {
    void loadHarga();
  }, [loadHarga]);

  const handleHeroSearch = (e: FormEvent) => {
    e.preventDefault();
    updateParams({ q: searchInput }, { scrollToTable: true });
  };

  const hasActiveFilter = Boolean(
    provinsiKode || kabKotaKode || kopdesId || kategori || status || queryQ || sort !== "terbaru",
  );

  const stats = data?.ringkasan;

  return (
    <PublicShell fullBleedTop>
      {/* Hero Warm Risograph Editorial */}
      <section className="hero-stage relative overflow-hidden border-b border-line bg-canvas">
        <div
          className="pointer-events-none absolute inset-x-0 top-0 bottom-0 mx-auto max-w-[1440px] opacity-85"
          aria-hidden="true"
        >
          <img
            src="/images/hero-sawah-nusantara.jpg"
            alt=""
            className="hero-art-mask hero-bg-layer h-full w-full object-cover object-center opacity-35 sm:opacity-45"
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                "linear-gradient(180deg, rgba(246,241,233,0.78) 0%, rgba(246,241,233,0.58) 45%, #F6F1E9 100%)",
            }}
          />
        </div>

        <div className="relative z-10 mx-auto w-full max-w-7xl px-4 pt-12 pb-12 sm:px-6 sm:pt-16 sm:pb-16 lg:px-8">
          <div className="hero-enter max-w-3xl">
            <p className="inline-flex items-center gap-2 font-mono text-[11px] tracking-[0.08em] text-brand uppercase">
              <span className="h-[1.5px] w-6 bg-brand" aria-hidden="true" />
              Portal Publik · Tanpa Login · 38 Provinsi
            </p>
            <h1 className="font-display mt-3 text-4xl font-normal leading-[1.08] tracking-[-0.025em] text-ink sm:text-5xl lg:text-[3.5rem]">
              Transparansi harga pangan di{" "}
              <span className="italic text-brand">Kopdes Merah Putih</span>
            </h1>
            <p className="mt-4 max-w-2xl text-sm leading-relaxed text-muted sm:text-base">
              Bandingkan langsung harga jual di gerai Koperasi Desa/Kelurahan terhadap rata-rata
              pasar tradisional PIHPS Bank Indonesia dan Harga Eceran Tertinggi (HET) resmi
              pemerintah.
            </p>
          </div>

          {/* Pencarian cepat */}
          <form
            onSubmit={handleHeroSearch}
            className="hero-enter mt-7 flex max-w-2xl flex-col gap-2.5 sm:flex-row"
            style={{ "--enter-delay": "90ms" } as React.CSSProperties}
          >
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-subtle"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                aria-label="Cari komoditas, nama barang, atau koperasi desa"
                placeholder="Cari beras SPHP, minyakita, telur, atau nama Kopdes…"
                className="w-full rounded-full border border-line-strong bg-card py-3 pr-4 pl-11 text-sm text-ink shadow-[0_8px_24px_-18px_rgba(26,41,53,0.3)] placeholder:text-subtle focus-visible:border-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/15"
              />
            </div>
            <button type="submit" className="pub-btn-primary px-6 py-3 text-sm">
              Cek Harga
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </form>

          {/* 3 KPI Harga Saja (BR-10: NOL data keuangan!) */}
          <div
            className="hero-enter mt-8 grid gap-4 sm:grid-cols-3"
            style={{ "--enter-delay": "160ms" } as React.CSSProperties}
          >
            <div className="rounded-[12px] border border-line bg-card/92 p-5 backdrop-blur-sm">
              <div className="flex items-center justify-between font-mono text-[11px] text-muted">
                <span>01 · Kopdes Aktif</span>
                <Building2 className="h-4 w-4 text-brand" aria-hidden="true" />
              </div>
              <div className="font-display mt-2 text-4xl font-normal tabular-nums text-ink">
                {stats ? stats.total_kopdes_aktif.toLocaleString("id-ID") : "—"}
              </div>
              <p className="mt-1 text-xs text-subtle">Gerai terdaftar pada direktori harga</p>
            </div>

            <div className="rounded-[12px] border border-line bg-card/92 p-5 backdrop-blur-sm">
              <div className="flex items-center justify-between font-mono text-[11px] text-muted">
                <span>02 · Komoditas Dipantau</span>
                <LineChart className="h-4 w-4 text-brand" aria-hidden="true" />
              </div>
              <div className="font-display mt-2 text-4xl font-normal tabular-nums text-ink">
                {stats ? stats.total_komoditas_dipantau.toLocaleString("id-ID") : "—"}
              </div>
              <p className="mt-1 text-xs text-subtle">Acuan PIHPS Bank Indonesia &amp; HET resmi</p>
            </div>

            <div className="rounded-[12px] border border-[#C2D3BE] bg-[#E6EDE4]/80 p-5 backdrop-blur-sm">
              <div className="flex items-center justify-between font-mono text-[11px] text-[#2F4F2B]">
                <span>03 · Harga Berstatus Normal</span>
                <QrCode className="h-4 w-4 text-[#2F4F2B]" aria-hidden="true" />
              </div>
              <div className="font-display mt-2 text-4xl font-normal tabular-nums text-[#2F4F2B]">
                {stats?.persen_normal !== null && stats?.persen_normal !== undefined
                  ? `${stats.persen_normal.toFixed(1).replace(".", ",")}%`
                  : "—"}
              </div>
              <p className="mt-1 text-xs text-[#385334]">
                {stats
                  ? `${stats.normal} normal · ${stats.perhatian} perhatian · ${stats.anomali} anomali`
                  : "Memuat ringkasan status harga…"}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Bagian Daftar Harga Publik */}
      <section
        id="daftar-harga"
        aria-labelledby="heading-daftar-harga"
        className="mx-auto w-full max-w-7xl px-4 pt-10 sm:px-6 lg:px-8"
      >
        <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="font-mono text-[11px] tracking-[0.06em] text-brand uppercase">
              Perbandingan Harga Terkini · UC-01 &amp; UC-02
            </p>
            <h2
              id="heading-daftar-harga"
              className="font-display mt-1 text-3xl font-normal text-ink"
            >
              Daftar Harga Komoditas Kopdes
            </h2>
          </div>
          <div className="text-right font-mono text-[11px] text-subtle">
            <div>
              Sumber: <span className="text-muted">PIHPS BI &amp; Bapanas/Kemendag</span>
            </div>
            <div>
              Pembaruan:{" "}
              <span className="text-muted">
                {data?.terakhir_diperbarui ? formatTanggalKopdes(data.terakhir_diperbarui) : "—"}
              </span>
            </div>
          </div>
        </div>

        {/* Disclaimer wajib NFR-SAF-03 */}
        <DisclaimerBanner text={data?.disclaimer ?? DISCLAIMER_HARGA_INDONESIA} className="mb-5" />

        {/* Panel Filter Tersinkron URL (FR-HRG-08) */}
        <search className="mb-5 rounded-[12px] border border-line bg-card p-4 sm:p-5">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <div>
              <label
                htmlFor="f-provinsi"
                className="mb-1 block font-mono text-[10px] text-muted uppercase"
              >
                Provinsi
              </label>
              <select
                id="f-provinsi"
                value={provinsiKode}
                onChange={(e) =>
                  updateParams({
                    provinsi_kode: e.target.value,
                    kab_kota_kode: null,
                    kopdes_id: null,
                  })
                }
                className="pub-input text-xs"
              >
                <option value="">Semua provinsi</option>
                {provinces.map((p) => (
                  <option key={p.kode} value={p.kode}>
                    {p.nama}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="f-kabkota"
                className="mb-1 block font-mono text-[10px] text-muted uppercase"
              >
                Kab / Kota
              </label>
              <select
                id="f-kabkota"
                value={kabKotaKode}
                disabled={!provinsiKode}
                onChange={(e) => updateParams({ kab_kota_kode: e.target.value, kopdes_id: null })}
                className="pub-input text-xs disabled:bg-elevated disabled:text-subtle"
              >
                <option value="">{provinsiKode ? "Semua kab/kota" : "Pilih provinsi dulu"}</option>
                {regencies.map((r) => (
                  <option key={r.kode} value={r.kode}>
                    {r.nama}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="f-kopdes"
                className="mb-1 block font-mono text-[10px] text-muted uppercase"
              >
                Kopdes
              </label>
              <select
                id="f-kopdes"
                value={kopdesId}
                onChange={(e) => updateParams({ kopdes_id: e.target.value })}
                className="pub-input text-xs"
              >
                <option value="">Semua Kopdes</option>
                {kopdesOptions.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.nama}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="f-kategori"
                className="mb-1 block font-mono text-[10px] text-muted uppercase"
              >
                Kategori
              </label>
              <select
                id="f-kategori"
                value={kategori}
                onChange={(e) => updateParams({ kategori: e.target.value })}
                className="pub-input text-xs"
              >
                <option value="">Semua kategori</option>
                {(data?.kategori_tersedia ?? []).map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="f-status"
                className="mb-1 block font-mono text-[10px] text-muted uppercase"
              >
                Status Kewajaran
              </label>
              <select
                id="f-status"
                value={status}
                onChange={(e) => updateParams({ status: e.target.value })}
                className="pub-input text-xs"
              >
                <option value="">Semua status</option>
                <option value="NORMAL">Normal</option>
                <option value="PERLU_PERHATIAN">Perlu Perhatian</option>
                <option value="ANOMALI">Anomali</option>
                <option value="BELUM_ADA_PEMBANDING">Belum Ada Pembanding</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="f-sort"
                className="mb-1 block font-mono text-[10px] text-muted uppercase"
              >
                Urutkan
              </label>
              <select
                id="f-sort"
                value={sort}
                onChange={(e) => updateParams({ sort: e.target.value })}
                className="pub-input text-xs"
              >
                {SORT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line-subtle pt-3 text-xs text-muted">
            <span className="font-mono text-[11px]">
              Menampilkan <strong className="text-ink">{data?.items.length ?? 0}</strong> dari{" "}
              <strong className="text-ink">{totalRows.toLocaleString("id-ID")}</strong> komoditas
              {queryQ ? (
                <>
                  {" "}
                  untuk kata kunci &ldquo;<span className="text-ink">{queryQ}</span>&rdquo;
                </>
              ) : null}
            </span>
            {hasActiveFilter ? (
              <button
                type="button"
                onClick={() => {
                  setSearchInput("");
                  router.replace("/", { scroll: false });
                }}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-line px-3 py-1 text-[11px] font-semibold text-ink hover:bg-elevated"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                Reset Filter
              </button>
            ) : null}
          </div>
        </search>

        {/* Error state */}
        {error ? (
          <div
            role="alert"
            className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[#E3BFB6] bg-[#F5E2DD] px-4 py-3.5 text-xs text-[#8A2C1C]"
          >
            <span className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              {error}
            </span>
            <button
              type="button"
              onClick={() => void loadHarga()}
              className="pub-btn-ghost py-1.5 text-xs"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Coba Lagi
            </button>
          </div>
        ) : null}

        {/* Tabel Harga Responsif (@container stack di mobile) */}
        <section
          // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard scroll container sesuai Modern Web Guidance responsive-table
          tabIndex={0}
          aria-labelledby="public-harga-caption"
          className="pub-table-region"
        >
          <table className="pub-table pub-table-stack">
            <caption id="public-harga-caption" className="visually-hidden">
              Tabel perbandingan harga jual Koperasi Desa Merah Putih terhadap harga pasar PIHPS dan
              HET resmi pemerintah
            </caption>
            <thead>
              <tr>
                <th scope="col">Barang &amp; Kategori</th>
                <th scope="col">Kopdes &amp; Wilayah</th>
                <th scope="col">Harga Kopdes</th>
                <th scope="col">Pasar (PIHPS)</th>
                <th scope="col">HET Resmi</th>
                <th scope="col">Selisih Pasar</th>
                <th scope="col">Status Kewajaran</th>
                <th scope="col" className="text-right">
                  Tren
                </th>
              </tr>
            </thead>
            <tbody>
              {loading && !data ? (
                ["sk-1", "sk-2", "sk-3", "sk-4", "sk-5"].map((sk) => (
                  <tr key={sk}>
                    <td colSpan={8} className="pub-td-empty">
                      <div className="h-5 w-full animate-pulse rounded bg-elevated" />
                    </td>
                  </tr>
                ))
              ) : !data || data.items.length === 0 ? (
                <tr>
                  <td colSpan={8} className="pub-td-empty py-12 text-center">
                    <p className="text-sm font-semibold text-ink">
                      Tidak ada data harga yang sesuai filter
                    </p>
                    <p className="mt-1 text-xs text-muted">
                      Coba ubah wilayah, kategori, atau reset filter untuk melihat seluruh katalog
                      harga publik.
                    </p>
                    {hasActiveFilter ? (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchInput("");
                          router.replace("/", { scroll: false });
                        }}
                        className="pub-btn-ghost mt-4 text-xs"
                      >
                        Tampilkan Semua Harga
                      </button>
                    ) : null}
                  </td>
                </tr>
              ) : (
                data.items.map((item) => {
                  const showConversion =
                    item.faktor_konversi_satuan !== 1 || item.satuan !== item.satuan_baku;
                  return (
                    <tr key={item.barang_id}>
                      <th scope="row" className="font-normal">
                        <div className="flex items-start gap-3">
                          {item.foto_url ? (
                            <img
                              src={item.foto_url}
                              alt={item.nama_barang}
                              className="h-10 w-10 shrink-0 rounded-[8px] border border-line object-cover"
                            />
                          ) : null}
                          <div className="min-w-0">
                            <Link
                              href={`/harga/${item.barang_id}`}
                              className="font-semibold text-ink transition hover:text-brand"
                            >
                              {item.nama_barang}
                            </Link>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5">
                              <span className="rounded-full bg-elevated px-2 py-0.5 text-[10px] font-medium text-muted">
                                {item.kategori}
                              </span>
                              {item.teregulasi ? <HetBadge /> : null}
                            </div>
                          </div>
                        </div>
                      </th>

                      <td data-label="Kopdes">
                        <Link
                          href={`/kopdes/${item.kopdes.slug}`}
                          className="font-medium text-ink transition hover:text-brand"
                        >
                          {item.kopdes.nama}
                        </Link>
                        <div className="mt-0.5 text-[11px] text-subtle">
                          {item.kopdes.kab_kota_nama}, {item.kopdes.provinsi_nama}
                        </div>
                      </td>

                      <td data-label="Harga Kopdes" className="font-mono tabular-nums">
                        <div className="text-sm font-bold text-ink">
                          {formatRupiah(item.harga_kopdes_asli)}
                          <span className="text-[11px] font-normal text-subtle">
                            /{item.satuan}
                          </span>
                        </div>
                        {showConversion ? (
                          <div className="mt-0.5 text-[10px] text-muted">
                            = {formatRupiah(item.harga_kopdes_baku)}/{item.satuan_baku}
                          </div>
                        ) : null}
                      </td>

                      <td data-label="Pasar (PIHPS)" className="font-mono tabular-nums">
                        {item.harga_pasar !== null ? (
                          <>
                            <div className="text-xs font-semibold text-ink">
                              {formatRupiah(item.harga_pasar)}/{item.satuan_baku}
                            </div>
                            <div className="mt-0.5 text-[10px] text-subtle">
                              {formatShortIsoDate(item.tanggal_pasar)}
                            </div>
                            {item.sumber_pasar ? (
                              <div
                                className="max-w-[165px] truncate text-[10px] text-subtle"
                                title={item.sumber_pasar}
                              >
                                {item.sumber_pasar}
                              </div>
                            ) : null}
                          </>
                        ) : (
                          <span className="text-xs text-subtle">Belum ada</span>
                        )}
                      </td>

                      <td data-label="HET Resmi" className="font-mono tabular-nums">
                        {item.harga_acuan !== null ? (
                          <>
                            <div className="text-xs font-semibold text-[#284958]">
                              {formatRupiah(item.harga_acuan)}/{item.satuan_baku}
                            </div>
                            {item.no_regulasi ? (
                              <div className="mt-0.5 text-[10px] text-subtle">
                                {item.no_regulasi}
                              </div>
                            ) : null}
                          </>
                        ) : (
                          <span className="text-xs text-subtle">—</span>
                        )}
                      </td>

                      <td data-label="Selisih Pasar">
                        <SelisihPill
                          nominal={item.selisih_pasar_nominal}
                          persen={item.selisih_pasar_persen}
                        />
                        {item.teregulasi && item.selisih_acuan_nominal !== null ? (
                          <div className="mt-1 font-mono text-[10px] text-[#284958]">
                            vs HET: {item.selisih_acuan_nominal > 0 ? "+" : ""}
                            {formatRupiah(item.selisih_acuan_nominal)}
                          </div>
                        ) : null}
                      </td>

                      <td data-label="Status">
                        <div className="flex flex-col items-end gap-1 sm:items-start">
                          <StatusKewajaranBadge status={item.status_kewajaran} />
                          {item.is_stale ? <StaleBadge tanggalPasar={item.tanggal_pasar} /> : null}
                          <span className="font-mono text-[10px] text-subtle">
                            Update{" "}
                            {formatTanggalKopdes(item.waktu_pembaruan, "Asia/Jakarta", false)}
                          </span>
                        </div>
                      </td>

                      <td data-label="Aksi" className="text-right">
                        <Link
                          href={`/harga/${item.barang_id}`}
                          className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-line bg-canvas px-3 py-1.5 text-[11px] font-semibold text-ink transition hover:border-brand hover:text-brand"
                        >
                          Detail
                          <ArrowRight className="h-3 w-3" aria-hidden="true" />
                        </Link>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </section>

        {/* Pagination */}
        {totalPages > 1 ? (
          <div className="mt-4 flex items-center justify-between text-xs text-muted">
            <span className="font-mono">
              Halaman {page} dari {totalPages}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => updateParams({ page: String(page - 1) }, { scrollToTable: true })}
                className="pub-btn-ghost py-1.5 text-xs disabled:opacity-40"
              >
                Sebelumnya
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => updateParams({ page: String(page + 1) }, { scrollToTable: true })}
                className="pub-btn-ghost py-1.5 text-xs disabled:opacity-40"
              >
                Berikutnya
              </button>
            </div>
          </div>
        ) : null}
      </section>

      {/* Editorial Risograph Quick Guides */}
      <section className="mx-auto mt-16 w-full max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4 border-t border-line pt-12">
          <div>
            <p className="font-mono text-[11px] tracking-[0.06em] text-brand uppercase">
              Jelajahi Ekosistem Transparansi
            </p>
            <h2 className="font-display mt-1 text-3xl font-normal text-ink">
              Keterbukaan harga dari desa untuk warga
            </h2>
          </div>
          <Link
            href="/panduan"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink transition hover:text-brand"
          >
            <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
            Baca Panduan &amp; Metodologi
          </Link>
        </div>

        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {EDITORIAL_CARDS.map((card) => (
            <Link
              key={card.title}
              href={card.href}
              className="group flex flex-col overflow-hidden rounded-[12px] border border-line bg-card transition hover:border-line-strong hover:shadow-[0_14px_30px_-22px_rgba(26,41,53,0.3)]"
            >
              <div className="aspect-[16/10] overflow-hidden border-b border-line bg-elevated">
                <img
                  src={card.img}
                  alt={card.alt}
                  className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.03]"
                />
              </div>
              <div className="flex flex-1 flex-col justify-between p-5">
                <div>
                  <h3 className="font-display text-xl font-medium text-ink transition group-hover:text-brand">
                    {card.title}
                  </h3>
                  <p className="mt-2 text-xs leading-relaxed text-muted">{card.desc}</p>
                </div>
                <span className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-ink group-hover:text-brand">
                  Buka
                  <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                </span>
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* CTA Aspirasi & Lacak Tiket */}
      <section className="mx-auto mt-14 w-full max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="relative overflow-hidden rounded-[12px] border border-line bg-sidebar p-6 sm:p-10">
          <img
            src="/images/banner-desa-horizon.jpg"
            alt=""
            aria-hidden="true"
            className="banner-art-mask pointer-events-none absolute inset-0 h-full w-full object-cover object-right opacity-55"
          />
          <div className="relative z-10 flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-xl">
              <p className="font-mono text-[11px] text-brand uppercase">Saluran Aspirasi Warga</p>
              <h2 className="font-display mt-1 text-3xl font-normal text-ink">
                Temukan selisih harga atau saran layanan?
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                Kirim kritik &amp; saran langsung ke pengurus koperasi terkait tanpa login.
                Identitas Anda terlindungi dan tidak ditampilkan ke publik.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Link href="/kritik-saran" className="pub-btn-brand">
                <MessageSquare className="h-4 w-4" aria-hidden="true" />
                Kirim Kritik &amp; Saran
              </Link>
              <Link href="/lacak" className="pub-btn-ghost bg-card">
                <TicketCheck className="h-4 w-4" aria-hidden="true" />
                Lacak Kode Tiket
              </Link>
            </div>
          </div>
        </div>
      </section>
    </PublicShell>
  );
}
