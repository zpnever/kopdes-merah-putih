"use client";

import { formatRupiah, formatTanggalKopdes } from "@kopdes/shared/format";
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  ChevronRight,
  MessageSquare,
  RefreshCw,
  Scale,
  Store,
} from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  DisclaimerBanner,
  HetBadge,
  OilConversionNotice,
  SelisihPill,
  StaleBadge,
  StatusKewajaranBadge,
} from "../../../components/PriceBadges.tsx";
import { PriceTrendChart } from "../../../components/PriceTrendChart.tsx";
import { PublicShell } from "../../../components/PublicShell.tsx";
import {
  ApiClientError,
  type PublicHargaDetailDto,
  type PublicTrenData,
  formatShortIsoDate,
  publicGet,
} from "../../../lib/api.ts";

const RANGES = [
  { key: "7d", label: "7H" },
  { key: "30d", label: "30H" },
  { key: "90d", label: "90H" },
  { key: "1y", label: "1T" },
] as const;

type RangeKey = (typeof RANGES)[number]["key"];

export default function PublicHargaDetailPage() {
  const params = useParams<{ barangId: string }>();
  const barangId = params.barangId ?? "";

  const [detail, setDetail] = useState<PublicHargaDetailDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [range, setRange] = useState<RangeKey>("30d");
  const [tren, setTren] = useState<PublicTrenData | null>(null);
  const [loadingTren, setLoadingTren] = useState(true);

  const loadDetail = useCallback(async () => {
    if (!barangId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await publicGet<PublicHargaDetailDto>(`/harga/${encodeURIComponent(barangId)}`);
      setDetail(res.data);
    } catch (ex) {
      setError(
        ex instanceof ApiClientError
          ? ex.message
          : "Gagal memuat detail perbandingan harga barang.",
      );
    } finally {
      setLoading(false);
    }
  }, [barangId]);

  const loadTren = useCallback(async () => {
    if (!barangId) return;
    setLoadingTren(true);
    try {
      const res = await publicGet<PublicTrenData>(
        `/harga/tren?barang_id=${encodeURIComponent(barangId)}&range=${range}`,
      );
      setTren(res.data);
    } catch {
      setTren(null);
    } finally {
      setLoadingTren(false);
    }
  }, [barangId, range]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  useEffect(() => {
    void loadTren();
  }, [loadTren]);

  const isOilConverted = Boolean(
    detail?.sumber_pasar?.includes("konv.") ||
      detail?.komoditas_kode?.startsWith("MINYAK") ||
      detail?.komoditas_kode === "MINYAKITA",
  );

  return (
    <PublicShell>
      <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
        {/* Breadcrumb */}
        <nav
          aria-label="Breadcrumb"
          className="mb-5 flex flex-wrap items-center gap-1.5 text-xs text-muted"
        >
          <Link href="/" className="transition hover:text-brand">
            Daftar Harga
          </Link>
          <ChevronRight className="h-3.5 w-3.5 text-subtle" aria-hidden="true" />
          {detail ? (
            <>
              <Link href={`/kopdes/${detail.kopdes.slug}`} className="transition hover:text-brand">
                {detail.kopdes.nama}
              </Link>
              <ChevronRight className="h-3.5 w-3.5 text-subtle" aria-hidden="true" />
              <span className="font-semibold text-ink">{detail.nama_barang}</span>
            </>
          ) : (
            <span>Detail Harga</span>
          )}
        </nav>

        {loading ? (
          <div className="space-y-4">
            <div className="h-24 animate-pulse rounded-[12px] border border-line bg-card" />
            <div className="grid gap-4 md:grid-cols-3">
              <div className="h-36 animate-pulse rounded-[12px] border border-line bg-card" />
              <div className="h-36 animate-pulse rounded-[12px] border border-line bg-card" />
              <div className="h-36 animate-pulse rounded-[12px] border border-line bg-card" />
            </div>
            <div className="h-80 animate-pulse rounded-[12px] border border-line bg-card" />
          </div>
        ) : error || !detail ? (
          <div className="rounded-[12px] border border-line bg-card p-10 text-center">
            <AlertCircle className="mx-auto h-8 w-8 text-brand" aria-hidden="true" />
            <h1 className="font-display mt-3 text-2xl text-ink">
              Data harga barang tidak tersedia
            </h1>
            <p className="mx-auto mt-2 max-w-md text-xs text-muted">
              {error ?? "Barang yang Anda cari tidak ditemukan atau tidak aktif."}
            </p>
            <div className="mt-6 flex justify-center gap-3">
              <Link href="/" className="pub-btn-primary text-xs">
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Kembali ke Daftar Harga
              </Link>
              <button
                type="button"
                onClick={() => void loadDetail()}
                className="pub-btn-ghost text-xs"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Coba Lagi
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Header barang */}
            <header className="flex flex-col gap-5 rounded-[12px] border border-line bg-card p-6 lg:flex-row lg:items-start lg:justify-between">
              <div className="flex items-start gap-4">
                {detail.foto_url ? (
                  <img
                    src={detail.foto_url}
                    alt={detail.nama_barang}
                    className="h-20 w-20 shrink-0 rounded-[10px] border border-line object-cover"
                  />
                ) : null}
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-elevated px-2.5 py-0.5 text-[11px] font-medium text-muted">
                      {detail.kategori}
                    </span>
                    {detail.teregulasi ? <HetBadge /> : null}
                    <StatusKewajaranBadge status={detail.status_kewajaran} />
                    {detail.is_stale ? <StaleBadge tanggalPasar={detail.tanggal_pasar} /> : null}
                  </div>
                  <h1 className="font-display mt-2.5 text-3xl font-normal text-ink sm:text-4xl">
                    {detail.nama_barang}
                  </h1>
                  <p className="mt-1.5 text-xs text-muted">
                    <Link
                      href={`/kopdes/${detail.kopdes.slug}`}
                      className="font-semibold text-ink underline-offset-2 hover:text-brand hover:underline"
                    >
                      {detail.kopdes.nama}
                    </Link>{" "}
                    · {detail.kopdes.kab_kota_nama}, {detail.kopdes.provinsi_nama} · SKU{" "}
                    <code className="font-mono">{detail.kode_sku}</code>
                  </p>
                  <p className="mt-1 font-mono text-[11px] text-subtle">
                    Terakhir diperbarui:{" "}
                    {formatTanggalKopdes(
                      detail.waktu_pembaruan,
                      detail.kopdes.zona_waktu ?? "Asia/Jakarta",
                    )}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <Link href={`/kopdes/${detail.kopdes.slug}`} className="pub-btn-ghost text-xs">
                  <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Profil Kopdes
                </Link>
                <Link
                  href={`/kritik-saran?kopdes_id=${encodeURIComponent(detail.kopdes.id)}`}
                  className="pub-btn-primary text-xs"
                >
                  <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                  Kirim Kritik &amp; Saran
                </Link>
              </div>
            </header>

            {/* Kartu Komparasi 3 Kolom */}
            <div className="grid gap-4 md:grid-cols-3">
              <div className="rounded-[12px] border border-line bg-card p-6">
                <div className="flex items-center justify-between font-mono text-[11px] text-muted uppercase">
                  <span>Harga Kopdes</span>
                  <Store className="h-4 w-4 text-ink" aria-hidden="true" />
                </div>
                <div className="font-display mt-3 text-4xl font-normal tabular-nums text-ink">
                  {formatRupiah(detail.harga_kopdes_asli)}
                  <span className="font-sans text-sm text-subtle">/{detail.satuan}</span>
                </div>
                <p className="mt-2 font-mono text-xs text-muted">
                  Setara baku:{" "}
                  <strong className="text-ink">
                    {formatRupiah(detail.harga_kopdes_baku)}/{detail.satuan_baku}
                  </strong>
                  {detail.faktor_konversi_satuan !== 1
                    ? ` (faktor ${detail.faktor_konversi_satuan} ${detail.satuan_baku}/${detail.satuan})`
                    : ""}
                </p>
              </div>

              <div className="rounded-[12px] border border-line bg-card p-6">
                <div className="flex items-center justify-between font-mono text-[11px] text-muted uppercase">
                  <span>Harga Pasar Wilayah</span>
                  <span className="font-mono text-[10px] text-subtle">PIHPS</span>
                </div>
                <div className="font-display mt-3 text-4xl font-normal tabular-nums text-[#284958]">
                  {detail.harga_pasar !== null ? (
                    <>
                      {formatRupiah(detail.harga_pasar)}
                      <span className="font-sans text-sm text-subtle">/{detail.satuan_baku}</span>
                    </>
                  ) : (
                    <span className="text-2xl text-subtle">Belum tersedia</span>
                  )}
                </div>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-muted">Selisih:</span>
                  <SelisihPill
                    nominal={detail.selisih_pasar_nominal}
                    persen={detail.selisih_pasar_persen}
                    compact
                  />
                </div>
                <p className="mt-2 text-[11px] text-subtle">
                  {detail.sumber_pasar ?? "Belum ada data pasar"}{" "}
                  {detail.tanggal_pasar ? `· ${formatShortIsoDate(detail.tanggal_pasar)}` : ""}
                </p>
              </div>

              <div className="rounded-[12px] border border-[#BDD0D9] bg-[#E3ECF0]/35 p-6">
                <div className="flex items-center justify-between font-mono text-[11px] text-[#284958] uppercase">
                  <span>HET / Acuan Resmi</span>
                  <Scale className="h-4 w-4 text-[#284958]" aria-hidden="true" />
                </div>
                <div className="font-display mt-3 text-4xl font-normal tabular-nums text-[#284958]">
                  {detail.harga_acuan !== null ? (
                    <>
                      {formatRupiah(detail.harga_acuan)}
                      <span className="font-sans text-sm text-[#4C6875]">
                        /{detail.satuan_baku}
                      </span>
                    </>
                  ) : (
                    <span className="text-2xl text-subtle">Non-HET</span>
                  )}
                </div>
                {detail.harga_acuan !== null ? (
                  <>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-[#284958]">Selisih vs HET:</span>
                      <SelisihPill
                        nominal={detail.selisih_acuan_nominal}
                        persen={detail.selisih_acuan_persen}
                        compact
                      />
                    </div>
                    <p className="mt-2 text-[11px] text-[#3B5966]">
                      {detail.sumber_acuan ?? "Regulasi Pemerintah"}
                      {detail.no_regulasi ? ` · ${detail.no_regulasi}` : ""}
                    </p>
                  </>
                ) : (
                  <p className="mt-2 text-[11px] text-subtle">
                    Komoditas ini tidak dikenakan batas HET terkunci; evaluasi menggunakan rata-rata
                    pasar wilayah.
                  </p>
                )}
              </div>
            </div>

            {isOilConverted ? <OilConversionNotice /> : null}

            {/* Grafik Tren Harga Multi-Series (Recharts — UC-03) */}
            <section className="rounded-[12px] border border-line bg-card p-6">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
                <div>
                  <h2 className="font-display text-2xl font-medium text-ink">
                    Grafik Tren Harga (per {detail.satuan_baku})
                  </h2>
                  <p className="mt-0.5 text-xs text-muted">
                    Perbandingan historis harga jual Kopdes terhadap pasar PIHPS &amp; HET resmi.
                  </p>
                </div>

                <fieldset
                  aria-label="Pilih rentang waktu grafik"
                  className="inline-flex rounded-full border border-line bg-elevated p-1"
                >
                  {RANGES.map((r) => (
                    <button
                      key={r.key}
                      type="button"
                      onClick={() => setRange(r.key)}
                      aria-pressed={range === r.key}
                      className={`cursor-pointer rounded-full px-3.5 py-1 font-mono text-xs font-semibold transition ${
                        range === r.key ? "bg-ink text-[#F6F1E9]" : "text-muted hover:text-ink"
                      }`}
                    >
                      {r.label}
                    </button>
                  ))}
                </fieldset>
              </div>

              <PriceTrendChart
                series={tren?.series ?? []}
                satuanBaku={detail.satuan_baku}
                loading={loadingTren}
              />

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line-subtle pt-3 font-mono text-[10px] text-subtle">
                <span>
                  Sumber:{" "}
                  {tren?.sumber && tren.sumber.length > 0
                    ? tren.sumber.join(" · ")
                    : (detail.sumber_pasar ?? detail.sumber_acuan ?? "Katalog Kopdes")}
                </span>
                {tren ? (
                  <span>
                    Periode: {formatShortIsoDate(tren.from)} – {formatShortIsoDate(tren.to)}
                  </span>
                ) : null}
              </div>
            </section>

            {/* Penjelasan Aturan Kewajaran & Riwayat */}
            <div className="grid gap-6 lg:grid-cols-[1fr_1.4fr]">
              <section className="rounded-[12px] border border-line bg-card p-6">
                <h2 className="font-display text-xl font-medium text-ink">
                  Penjelasan Aturan Kewajaran
                </h2>
                <ul className="mt-4 space-y-3 text-xs leading-relaxed text-muted">
                  <li className="flex items-start gap-2.5">
                    <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-[#5E7E57]" />
                    <span>
                      <strong className="text-ink">Normal:</strong> Harga Kopdes lebih murah atau
                      paling tinggi{" "}
                      <code className="font-mono">
                        +{detail.aturan_ambang_default.perhatian_persen}%
                      </code>{" "}
                      dari rata-rata pasar wilayah (dan tidak melampaui HET bila teregulasi).
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-[#C1862A]" />
                    <span>
                      <strong className="text-ink">Perlu Perhatian:</strong> Selisih di atas{" "}
                      <code className="font-mono">
                        {detail.aturan_ambang_default.perhatian_persen}%
                      </code>{" "}
                      hingga{" "}
                      <code className="font-mono">
                        {detail.aturan_ambang_default.anomali_persen}%
                      </code>{" "}
                      di atas harga pasar.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-[#B8432E]" />
                    <span>
                      <strong className="text-ink">Anomali:</strong> Selisih melebihi{" "}
                      <code className="font-mono">
                        {detail.aturan_ambang_default.anomali_persen}%
                      </code>{" "}
                      dari harga pasar, atau barang teregulasi melebihi HET resmi (toleransi{" "}
                      <code className="font-mono">
                        {detail.aturan_ambang_default.toleransi_het_persen}%
                      </code>
                      ).
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-subtle" />
                    <span>
                      <strong className="text-ink">Data Usang:</strong> Ditandai otomatis bila
                      tanggal observasi pasar PIHPS lebih dari{" "}
                      <code className="font-mono">
                        {detail.aturan_ambang_default.batas_usang_hari} hari
                      </code>{" "}
                      kalender (akhir pekan Jumat → Senin tetap dianggap segar).
                    </span>
                  </li>
                </ul>
                <Link
                  href="/panduan"
                  className="mt-5 inline-flex items-center gap-1 text-xs font-semibold text-brand hover:underline"
                >
                  Pelajari metodologi lengkap →
                </Link>
              </section>

              <section className="rounded-[12px] border border-line bg-card p-6">
                <h2 className="font-display text-xl font-medium text-ink">
                  Riwayat Snapshot Harga Publik
                </h2>
                <section
                  // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable table region
                  tabIndex={0}
                  aria-label="Riwayat pembaruan harga jual publik"
                  className="mt-4 max-h-72 overflow-y-auto rounded-[10px] border border-line"
                >
                  <table className="pub-table">
                    <thead>
                      <tr>
                        <th scope="col">Tanggal</th>
                        <th scope="col">Kopdes</th>
                        <th scope="col">Pasar</th>
                        <th scope="col">HET</th>
                        <th scope="col">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.riwayat_harga.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-6 text-center text-xs text-subtle">
                            Belum ada riwayat snapshot pembandingan.
                          </td>
                        </tr>
                      ) : (
                        detail.riwayat_harga.map((h) => (
                          <tr key={h.tanggal}>
                            <th scope="row" className="font-mono text-xs font-medium text-ink">
                              {formatShortIsoDate(h.tanggal)}
                            </th>
                            <td className="font-mono text-xs font-semibold tabular-nums text-ink">
                              {formatRupiah(h.harga_kopdes_baku)}
                            </td>
                            <td className="font-mono text-xs tabular-nums text-muted">
                              {h.harga_pasar !== null ? formatRupiah(h.harga_pasar) : "—"}
                            </td>
                            <td className="font-mono text-xs tabular-nums text-[#284958]">
                              {h.harga_acuan !== null ? formatRupiah(h.harga_acuan) : "—"}
                            </td>
                            <td>
                              <StatusKewajaranBadge status={h.status_kewajaran} />
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </section>
              </section>
            </div>

            <DisclaimerBanner text={detail.disclaimer} />
          </div>
        )}
      </div>
    </PublicShell>
  );
}
