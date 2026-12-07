"use client";

import { formatTanggalKopdes } from "@kopdes/shared/format";
import { ArrowRight, Building2, MapPin, MessageSquare, RotateCcw, Search } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { PublicShell } from "../../components/PublicShell.tsx";
import { type PublicKopdesDto, type PublicWilayahDto, publicGet } from "../../lib/api.ts";

function KopdesDirectoryContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const provinsiKode = searchParams.get("provinsi_kode") ?? "";
  const kabKotaKode = searchParams.get("kab_kota_kode") ?? "";
  const queryQ = searchParams.get("q") ?? "";

  const [searchInput, setSearchInput] = useState(queryQ);
  const [provinces, setProvinces] = useState<PublicWilayahDto[]>([]);
  const [regencies, setRegencies] = useState<PublicWilayahDto[]>([]);
  const [items, setItems] = useState<PublicKopdesDto[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  const updateParams = useCallback(
    (patch: Record<string, string | null>) => {
      const next = new URLSearchParams(searchParams.toString());
      for (const [k, v] of Object.entries(patch)) {
        if (!v || !v.trim()) next.delete(k);
        else next.set(k, v.trim());
      }
      const qs = next.toString();
      router.replace(qs ? `/kopdes?${qs}` : "/kopdes", { scroll: false });
    },
    [router, searchParams],
  );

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

  useEffect(() => {
    if (!provinsiKode) {
      setRegencies([]);
      return;
    }
    void (async () => {
      try {
        const res = await publicGet<PublicWilayahDto[]>(
          `/wilayah?level=KAB_KOTA&parent_kode=${encodeURIComponent(provinsiKode)}`,
        );
        setRegencies(res.data);
      } catch {
        setRegencies([]);
      }
    })();
  }, [provinsiKode]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void (async () => {
      try {
        const qs = new URLSearchParams({ limit: "60" });
        if (provinsiKode) qs.set("provinsi_kode", provinsiKode);
        if (kabKotaKode) qs.set("kab_kota_kode", kabKotaKode);
        if (queryQ) qs.set("q", queryQ);
        const res = await publicGet<PublicKopdesDto[]>(`/kopdes?${qs.toString()}`);
        if (active) {
          setItems(res.data);
          setTotal(res.meta.pagination?.total ?? res.data.length);
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [provinsiKode, kabKotaKode, queryQ]);

  return (
    <PublicShell>
      <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mb-7 border-b border-line pb-5">
          <p className="font-mono text-[11px] tracking-[0.06em] text-brand uppercase">
            Direktori Koperasi · FR-HRG-08
          </p>
          <h1 className="font-display mt-1 text-3xl font-normal text-ink sm:text-4xl">
            Direktori Kopdes Merah Putih Aktif
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-muted">
            Pilih koperasi desa/kelurahan untuk melihat katalog harga jual terkini beserta status
            kewajarannya terhadap harga pasar wilayah dan HET resmi.
          </p>
        </div>

        <search className="mb-6 rounded-[12px] border border-line bg-card p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              updateParams({ q: searchInput });
            }}
            className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_210px_210px_auto]"
          >
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-subtle"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                aria-label="Cari nama koperasi, desa, atau kecamatan"
                placeholder="Cari nama Kopdes, desa, kecamatan, atau kode…"
                className="pub-input pl-9 text-xs"
              />
            </div>

            <select
              aria-label="Filter provinsi"
              value={provinsiKode}
              onChange={(e) => updateParams({ provinsi_kode: e.target.value, kab_kota_kode: null })}
              className="pub-input text-xs"
            >
              <option value="">Semua provinsi</option>
              {provinces.map((p) => (
                <option key={p.kode} value={p.kode}>
                  {p.nama}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter kabupaten atau kota"
              value={kabKotaKode}
              disabled={!provinsiKode}
              onChange={(e) => updateParams({ kab_kota_kode: e.target.value })}
              className="pub-input text-xs disabled:bg-elevated"
            >
              <option value="">{provinsiKode ? "Semua kab/kota" : "Pilih provinsi dulu"}</option>
              {regencies.map((r) => (
                <option key={r.kode} value={r.kode}>
                  {r.nama}
                </option>
              ))}
            </select>

            <div className="flex gap-2">
              <button type="submit" className="pub-btn-primary text-xs">
                Cari
              </button>
              {provinsiKode || kabKotaKode || queryQ ? (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput("");
                    router.replace("/kopdes", { scroll: false });
                  }}
                  aria-label="Reset filter"
                  className="pub-btn-ghost px-3 text-xs"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          </form>
        </search>

        <p className="mb-4 font-mono text-[11px] text-subtle">
          Ditemukan <strong className="text-ink">{total}</strong> koperasi aktif
        </p>

        {loading ? (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {["k1", "k2", "k3", "k4", "k5", "k6"].map((sk) => (
              <div
                key={sk}
                className="h-52 animate-pulse rounded-[12px] border border-line bg-card"
              />
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-[12px] border border-line bg-card p-12 text-center">
            <Building2 className="mx-auto h-8 w-8 text-subtle" aria-hidden="true" />
            <p className="mt-3 text-sm font-semibold text-ink">Tidak ada koperasi ditemukan</p>
            <p className="mt-1 text-xs text-muted">
              Coba perluas filter provinsi atau kata kunci pencarian.
            </p>
          </div>
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((k) => (
              <article
                key={k.id}
                className="flex flex-col justify-between rounded-[12px] border border-line bg-card p-6 transition hover:border-line-strong hover:shadow-[0_12px_28px_-22px_rgba(26,41,53,0.28)]"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-full border border-line bg-elevated px-2.5 py-0.5 font-mono text-[10px] font-semibold text-muted">
                      {k.kode}
                    </span>
                    <span className="font-mono text-[10px] text-subtle">
                      {k.ringkasan_harga.total} produk
                    </span>
                  </div>
                  <h2 className="font-display mt-3 text-2xl font-medium leading-snug text-ink">
                    <Link href={`/kopdes/${k.slug}`} className="transition hover:text-brand">
                      {k.nama}
                    </Link>
                  </h2>
                  <p className="mt-2 flex items-start gap-1.5 text-xs text-muted">
                    <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand" aria-hidden="true" />
                    <span>
                      Desa/Kel. {k.desa_kelurahan}, Kec. {k.kecamatan}, {k.kab_kota_nama},{" "}
                      {k.provinsi_nama}
                    </span>
                  </p>

                  {/* Ringkasan status harga SAJA (tanpa metrik keuangan/kepatuhan!) */}
                  <div className="mt-4 grid grid-cols-3 gap-2 rounded-[10px] border border-line bg-canvas p-2.5 text-center font-mono">
                    <div>
                      <div className="text-[9px] text-[#2F4F2B] uppercase">Normal</div>
                      <div className="mt-0.5 text-base font-bold tabular-nums text-[#2F4F2B]">
                        {k.ringkasan_harga.normal}
                      </div>
                    </div>
                    <div className="border-x border-line">
                      <div className="text-[9px] text-[#714A10] uppercase">Perhatian</div>
                      <div className="mt-0.5 text-base font-bold tabular-nums text-[#714A10]">
                        {k.ringkasan_harga.perhatian}
                      </div>
                    </div>
                    <div>
                      <div className="text-[9px] text-[#8A2C1C] uppercase">Anomali</div>
                      <div className="mt-0.5 text-base font-bold tabular-nums text-[#8A2C1C]">
                        {k.ringkasan_harga.anomali}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="mt-5 flex items-center justify-between gap-2 border-t border-line-subtle pt-4">
                  <Link
                    href={`/kritik-saran?kopdes_id=${encodeURIComponent(k.id)}`}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-muted hover:text-brand"
                  >
                    <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                    Beri Saran
                  </Link>
                  <Link
                    href={`/kopdes/${k.slug}`}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-ink hover:text-brand"
                  >
                    Lihat Harga
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </div>
                {k.terakhir_diperbarui ? (
                  <p className="mt-2 font-mono text-[10px] text-subtle">
                    Update: {formatTanggalKopdes(k.terakhir_diperbarui, k.zona_waktu, false)}
                  </p>
                ) : null}
              </article>
            ))}
          </div>
        )}
      </div>
    </PublicShell>
  );
}

export default function PublicKopdesPage() {
  return (
    <Suspense
      fallback={
        <PublicShell>
          <div className="mx-auto max-w-7xl px-4 py-16 text-center font-mono text-xs text-muted">
            Memuat direktori Kopdes…
          </div>
        </PublicShell>
      }
    >
      <KopdesDirectoryContent />
    </Suspense>
  );
}
