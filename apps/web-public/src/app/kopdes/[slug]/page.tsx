"use client";

import type { StatusKewajaran } from "@kopdes/shared/enums";
import { formatRupiah, formatTanggalKopdes } from "@kopdes/shared/format";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  MapPin,
  MessageSquare,
  QrCode,
  RefreshCw,
  Search,
} from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  DisclaimerBanner,
  HetBadge,
  SelisihPill,
  StaleBadge,
  StatusKewajaranBadge,
} from "../../../components/PriceBadges.tsx";
import { PublicShell } from "../../../components/PublicShell.tsx";
import {
  ApiClientError,
  type PublicKopdesDetailData,
  formatShortIsoDate,
  publicGet,
} from "../../../lib/api.ts";

/**
 * Halaman Profil Harga 1 Kopdes (`/kopdes/[slug]`) — Target resmi QR Code pada struk POS 58mm!
 * Contoh: `https://kopdesmerahputih.id/kopdes/sukamaju`
 */
export default function PublicKopdesDetailPage() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug ?? "";

  const [data, setData] = useState<PublicKopdesDetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [kategori, setKategori] = useState("");
  const [status, setStatus] = useState<"" | StatusKewajaran>("");
  const [searchText, setSearchText] = useState("");

  const loadProfile = useCallback(async () => {
    if (!slug) return;
    setLoading(true);
    setError(null);
    try {
      const res = await publicGet<PublicKopdesDetailData>(`/kopdes/${encodeURIComponent(slug)}`);
      setData(res.data);
    } catch (ex) {
      setError(ex instanceof ApiClientError ? ex.message : "Gagal memuat profil harga koperasi.");
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  const filteredItems = (data?.items ?? []).filter((item) => {
    if (kategori && item.kategori !== kategori) return false;
    if (status && item.status_kewajaran !== status) return false;
    if (searchText.trim()) {
      const q = searchText.trim().toLowerCase();
      return (
        item.nama_barang.toLowerCase().includes(q) ||
        item.kode_sku.toLowerCase().includes(q) ||
        item.kategori.toLowerCase().includes(q) ||
        (item.komoditas_nama?.toLowerCase().includes(q) ?? false)
      );
    }
    return true;
  });

  return (
    <PublicShell fullBleedTop>
      {loading ? (
        <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
          <div className="h-44 animate-pulse rounded-[12px] border border-line bg-card" />
          <div className="mt-6 h-64 animate-pulse rounded-[12px] border border-line bg-card" />
        </div>
      ) : error || !data ? (
        <div className="mx-auto max-w-2xl px-4 py-20 text-center">
          <div className="rounded-[12px] border border-line bg-card p-10">
            <AlertCircle className="mx-auto h-8 w-8 text-brand" aria-hidden="true" />
            <h1 className="font-display mt-3 text-3xl text-ink">Koperasi tidak ditemukan</h1>
            <p className="mt-2 text-xs leading-relaxed text-muted">
              {error ?? `Alamat /kopdes/${slug} tidak terdaftar atau koperasi sedang nonaktif.`}
            </p>
            <div className="mt-6 flex justify-center gap-3">
              <Link href="/kopdes" className="pub-btn-primary text-xs">
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Direktori Kopdes
              </Link>
              <button
                type="button"
                onClick={() => void loadProfile()}
                className="pub-btn-ghost text-xs"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Coba Lagi
              </button>
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* Banner Profil Kopdes */}
          <section className="relative overflow-hidden border-b border-line bg-canvas">
            <img
              src="/images/banner-desa-horizon.jpg"
              alt=""
              aria-hidden="true"
              className="banner-art-mask pointer-events-none absolute inset-0 h-full w-full object-cover object-right opacity-65"
            />
            <div className="relative z-10 mx-auto w-full max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
              <nav
                aria-label="Breadcrumb"
                className="mb-4 flex items-center gap-1.5 text-xs text-muted"
              >
                <Link href="/" className="hover:text-brand">
                  Beranda
                </Link>
                <ChevronRight className="h-3.5 w-3.5 text-subtle" aria-hidden="true" />
                <Link href="/kopdes" className="hover:text-brand">
                  Direktori Kopdes
                </Link>
                <ChevronRight className="h-3.5 w-3.5 text-subtle" aria-hidden="true" />
                <span className="font-semibold text-ink">{data.kopdes.kode}</span>
              </nav>

              <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
                <div className="max-w-2xl">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E3BFB6] bg-brand-soft px-3 py-0.5 font-mono text-[11px] font-semibold text-[#8A2C1C]">
                      <QrCode className="h-3 w-3" aria-hidden="true" />
                      Terverifikasi · {data.kopdes.kode}
                    </span>
                    {data.terakhir_diperbarui ? (
                      <span className="font-mono text-[11px] text-subtle">
                        Diperbarui{" "}
                        {formatTanggalKopdes(data.terakhir_diperbarui, data.kopdes.zona_waktu)}
                      </span>
                    ) : null}
                  </div>
                  <h1 className="font-display mt-3 text-4xl font-normal leading-tight text-ink sm:text-[2.85rem]">
                    {data.kopdes.nama}
                  </h1>
                  <p className="mt-2.5 flex items-start gap-2 text-sm text-muted">
                    <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
                    <span>
                      {data.kopdes.alamat ? `${data.kopdes.alamat}, ` : ""}
                      Desa/Kel. {data.kopdes.desa_kelurahan}, Kec. {data.kopdes.kecamatan},{" "}
                      {data.kopdes.kab_kota_nama}, {data.kopdes.provinsi_nama}
                    </span>
                  </p>
                </div>

                <Link
                  href={`/kritik-saran?kopdes_id=${encodeURIComponent(data.kopdes.id)}`}
                  className="pub-btn-brand shrink-0 text-xs"
                >
                  <MessageSquare className="h-4 w-4" aria-hidden="true" />
                  Kirim Kritik &amp; Saran untuk Kopdes ini
                </Link>
              </div>
            </div>
          </section>

          <div className="mx-auto w-full max-w-7xl space-y-6 px-4 pt-8 sm:px-6 lg:px-8">
            {/* Ringkasan status harga khusus Kopdes */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-[12px] border border-line bg-card p-4">
                <div className="font-mono text-[10px] text-subtle uppercase">Total Produk</div>
                <div className="font-display mt-1 text-3xl tabular-nums text-ink">
                  {data.ringkasan_harga.total}
                </div>
              </div>
              <div className="rounded-[12px] border border-[#C2D3BE] bg-[#E6EDE4]/65 p-4">
                <div className="font-mono text-[10px] text-[#2F4F2B] uppercase">Harga Normal</div>
                <div className="font-display mt-1 text-3xl tabular-nums text-[#2F4F2B]">
                  {data.ringkasan_harga.normal}
                </div>
              </div>
              <div className="rounded-[12px] border border-[#DFC9A1] bg-[#F7ECD9]/65 p-4">
                <div className="font-mono text-[10px] text-[#714A10] uppercase">
                  Perlu Perhatian
                </div>
                <div className="font-display mt-1 text-3xl tabular-nums text-[#714A10]">
                  {data.ringkasan_harga.perhatian}
                </div>
              </div>
              <div className="rounded-[12px] border border-[#E3BFB6] bg-[#F5E2DD]/65 p-4">
                <div className="font-mono text-[10px] text-[#8A2C1C] uppercase">Anomali Harga</div>
                <div className="font-display mt-1 text-3xl tabular-nums text-[#8A2C1C]">
                  {data.ringkasan_harga.anomali}
                </div>
              </div>
            </div>

            <DisclaimerBanner text={data.disclaimer} />

            {/* Filter katalog Kopdes */}
            <search className="rounded-[12px] border border-line bg-card p-4">
              <div className="grid gap-3 sm:grid-cols-[1fr_200px_200px]">
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-subtle"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    aria-label="Cari barang di Kopdes ini"
                    placeholder="Cari nama barang atau SKU di gerai ini…"
                    className="pub-input pl-9 text-xs"
                  />
                </div>
                <select
                  aria-label="Filter kategori barang"
                  value={kategori}
                  onChange={(e) => setKategori(e.target.value)}
                  className="pub-input text-xs"
                >
                  <option value="">Semua kategori</option>
                  {data.kategori_tersedia.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filter status kewajaran"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as "" | StatusKewajaran)}
                  className="pub-input text-xs"
                >
                  <option value="">Semua status</option>
                  <option value="NORMAL">Normal</option>
                  <option value="PERLU_PERHATIAN">Perlu Perhatian</option>
                  <option value="ANOMALI">Anomali</option>
                  <option value="BELUM_ADA_PEMBANDING">Belum Ada Pembanding</option>
                </select>
              </div>
            </search>

            {/* Tabel harga Kopdes */}
            <section
              // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard-scrollable table region
              tabIndex={0}
              aria-labelledby="kopdes-harga-caption"
              className="pub-table-region"
            >
              <table className="pub-table pub-table-stack">
                <caption id="kopdes-harga-caption" className="visually-hidden">
                  Daftar perbandingan harga barang di {data.kopdes.nama}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Barang</th>
                    <th scope="col">Harga Kopdes</th>
                    <th scope="col">Pasar Wilayah (PIHPS)</th>
                    <th scope="col">HET Resmi</th>
                    <th scope="col">Selisih Pasar</th>
                    <th scope="col">Status Kewajaran</th>
                    <th scope="col" className="text-right">
                      Detail &amp; Tren
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filteredItems.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="pub-td-empty py-12 text-center text-xs text-muted">
                        {data.items.length === 0
                          ? "Kopdes ini belum memublikasikan katalog barang aktif."
                          : "Tidak ada barang yang cocok dengan filter pencarian."}
                      </td>
                    </tr>
                  ) : (
                    filteredItems.map((item) => (
                      <tr key={item.barang_id}>
                        <th scope="row" className="font-normal">
                          <Link
                            href={`/harga/${item.barang_id}`}
                            className="font-semibold text-ink transition hover:text-brand"
                          >
                            {item.nama_barang}
                          </Link>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-[10px] text-subtle">
                              {item.kode_sku}
                            </span>
                            <span className="rounded-full bg-elevated px-2 py-0.5 text-[10px] text-muted">
                              {item.kategori}
                            </span>
                            {item.teregulasi ? <HetBadge /> : null}
                          </div>
                        </th>
                        <td data-label="Harga Kopdes" className="font-mono tabular-nums">
                          <div className="text-sm font-bold text-ink">
                            {formatRupiah(item.harga_kopdes_asli)}
                            <span className="text-[11px] font-normal text-subtle">
                              /{item.satuan}
                            </span>
                          </div>
                          {item.faktor_konversi_satuan !== 1 || item.satuan !== item.satuan_baku ? (
                            <div className="text-[10px] text-muted">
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
                              <div className="text-[10px] text-subtle">
                                {formatShortIsoDate(item.tanggal_pasar)}
                              </div>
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
                                <div className="text-[10px] text-subtle">{item.no_regulasi}</div>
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
                        </td>
                        <td data-label="Status">
                          <div className="flex flex-col items-end gap-1 sm:items-start">
                            <StatusKewajaranBadge status={item.status_kewajaran} />
                            {item.is_stale ? (
                              <StaleBadge tanggalPasar={item.tanggal_pasar} />
                            ) : null}
                          </div>
                        </td>
                        <td data-label="Aksi" className="text-right">
                          <Link
                            href={`/harga/${item.barang_id}`}
                            className="inline-flex items-center gap-1 rounded-full border border-line bg-canvas px-3 py-1.5 text-[11px] font-semibold text-ink hover:border-brand hover:text-brand"
                          >
                            Grafik
                            <ArrowRight className="h-3 w-3" aria-hidden="true" />
                          </Link>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </section>
          </div>
        </>
      )}
    </PublicShell>
  );
}
