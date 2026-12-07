"use client";

import type { KategoriKritik } from "@kopdes/shared/enums";
import { KATEGORI_KRITIK_VALUES } from "@kopdes/shared/enums";
import { formatTanggalKopdes } from "@kopdes/shared/format";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Lock,
  MessageSquare,
  Send,
  ShieldCheck,
  TicketCheck,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { type FormEvent, Suspense, useEffect, useId, useRef, useState } from "react";
import { CopyTicketButton } from "../../components/PriceBadges.tsx";
import { PublicShell } from "../../components/PublicShell.tsx";
import {
  ApiClientError,
  KATEGORI_KRITIK_LABELS,
  type PublicKopdesDto,
  type PublicKritikSubmitResult,
  publicGet,
  publicPost,
} from "../../lib/api.ts";

const TURNSTILE_SITE_KEY = (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "").trim();

function KritikSaranFormContent() {
  const searchParams = useSearchParams();
  const preselectedKopdesId = searchParams.get("kopdes_id") ?? "";

  const ticketCodeId = useId();
  const kopdesRef = useRef<HTMLSelectElement | null>(null);
  const pesanRef = useRef<HTMLTextAreaElement | null>(null);
  const turnstileBoxRef = useRef<HTMLDivElement | null>(null);

  const [kopdesList, setKopdesList] = useState<PublicKopdesDto[]>([]);
  const [loadingKopdes, setLoadingKopdes] = useState(true);

  const [kopdesId, setKopdesId] = useState(preselectedKopdesId);
  const [kategori, setKategori] = useState<KategoriKritik>("HARGA");
  const [pesan, setPesan] = useState("");
  const [nama, setNama] = useState("");
  const [kontak, setKontak] = useState("");
  const [websiteHp, setWebsiteHp] = useState(""); // honeypot anti-spam tersembunyi
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);

  // Validasi setelah interaksi (Modern Web Guidance `validate-input-after-interaction`)
  const [touched, setTouched] = useState<{ kopdes: boolean; pesan: boolean }>({
    kopdes: false,
    pesan: false,
  });
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [retryMinutes, setRetryMinutes] = useState<number | null>(null);
  const [submitted, setSubmitted] = useState<PublicKritikSubmitResult | null>(null);

  useEffect(() => {
    if (preselectedKopdesId) setKopdesId(preselectedKopdesId);
  }, [preselectedKopdesId]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const res = await publicGet<PublicKopdesDto[]>("/kopdes?limit=100");
        if (active) setKopdesList(res.data);
      } finally {
        if (active) setLoadingKopdes(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Muat Cloudflare Turnstile HANYA jika NEXT_PUBLIC_TURNSTILE_SITE_KEY dikonfigurasi
  useEffect(() => {
    if (!TURNSTILE_SITE_KEY || submitted) return;
    const w = window as unknown as {
      turnstile?: {
        render: (
          el: HTMLElement,
          opts: { sitekey: string; callback: (token: string) => void },
        ) => string;
        remove: (id: string) => void;
      };
    };
    let widgetId: string | null = null;

    const mountWidget = () => {
      if (w.turnstile && turnstileBoxRef.current) {
        widgetId = w.turnstile.render(turnstileBoxRef.current, {
          sitekey: TURNSTILE_SITE_KEY,
          callback: (token: string) => setTurnstileToken(token),
        });
      }
    };

    if (w.turnstile) {
      mountWidget();
    } else {
      const script = document.createElement("script");
      script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      script.async = true;
      script.defer = true;
      script.onload = mountWidget;
      document.head.append(script);
    }

    return () => {
      if (widgetId && w.turnstile) {
        try {
          w.turnstile.remove(widgetId);
        } catch {
          // abaikan
        }
      }
    };
  }, [submitted]);

  const trimmedPesanLen = pesan.trim().length;
  const kopdesInvalid = touched.kopdes && !kopdesId;
  const pesanInvalid = touched.pesan && (trimmedPesanLen < 10 || trimmedPesanLen > 2000);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setServerError(null);
    setRetryMinutes(null);
    setTouched({ kopdes: true, pesan: true });

    if (!kopdesId) {
      kopdesRef.current?.focus();
      return;
    }
    if (trimmedPesanLen < 10 || trimmedPesanLen > 2000) {
      pesanRef.current?.focus();
      return;
    }

    setSubmitting(true);
    try {
      const res = await publicPost<PublicKritikSubmitResult>("/kritik-saran", {
        kopdes_id: kopdesId,
        kategori,
        pesan: pesan.trim(),
        nama: nama.trim() || null,
        kontak: kontak.trim() || null,
        website_hp: websiteHp,
        ...(TURNSTILE_SITE_KEY ? { turnstile_token: turnstileToken } : {}),
      });
      setSubmitted(res.data);
    } catch (ex) {
      if (ex instanceof ApiClientError) {
        if (ex.status === 429) {
          const det = ex.details as { retry_after_seconds?: number } | undefined;
          if (det?.retry_after_seconds) {
            setRetryMinutes(Math.max(1, Math.ceil(det.retry_after_seconds / 60)));
          }
        }
        setServerError(ex.message);
      } else {
        setServerError("Gagal mengirim kritik & saran. Periksa koneksi lalu coba lagi.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PublicShell>
      <div className="mx-auto w-full max-w-3xl px-4 sm:px-6 lg:px-8">
        <div className="mb-7 border-b border-line pb-5">
          <p className="font-mono text-[11px] tracking-[0.06em] text-brand uppercase">
            Saluran Aspirasi Masyarakat · UC-04
          </p>
          <h1 className="font-display mt-1 text-3xl font-normal text-ink sm:text-4xl">
            Kirim Kritik &amp; Saran
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            Sampaikan masukan terkait harga, kualitas barang, ketersediaan stok, atau pelayanan
            gerai Kopdes Merah Putih tanpa perlu login. Anda akan memperoleh kode tiket untuk
            melacak tanggapan pengurus.
          </p>
        </div>

        {submitted ? (
          <section
            aria-labelledby="ticket-success-heading"
            className="rounded-[12px] border border-[#C2D3BE] bg-card p-7 sm:p-10"
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#E6EDE4] text-[#2F4F2B]">
              <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
            </div>
            <h2
              id="ticket-success-heading"
              className="font-display mt-4 text-3xl font-normal text-ink"
            >
              Terima kasih! Masukan Anda telah tercatat.
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              Simpan kode tiket di bawah ini untuk memantau status peninjauan dan membaca tanggapan
              resmi dari pengurus <strong className="text-ink">{submitted.kopdes_nama}</strong>.
            </p>

            <div className="mt-6 rounded-[12px] border border-line-strong bg-canvas p-6 text-center">
              <div className="font-mono text-[11px] tracking-[0.08em] text-subtle uppercase">
                Kode Tiket Pelacakan Anda
              </div>
              <div
                id={ticketCodeId}
                className="mt-2 font-mono text-2xl font-bold tracking-[0.08em] text-ink sm:text-3xl"
              >
                {submitted.tracking_code}
              </div>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
                <CopyTicketButton targetId={ticketCodeId} label="Salin Kode Tiket" />
                <Link
                  href={`/lacak/${encodeURIComponent(submitted.tracking_code)}`}
                  className="pub-btn-primary text-xs"
                >
                  <TicketCheck className="h-4 w-4" aria-hidden="true" />
                  Lacak Status Tiket
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            </div>

            <dl className="mt-6 grid gap-3 rounded-[10px] border border-line bg-elevated/55 p-4 text-xs sm:grid-cols-3">
              <div>
                <dt className="font-mono text-[10px] text-subtle uppercase">Kategori</dt>
                <dd className="mt-0.5 font-semibold text-ink">
                  {KATEGORI_KRITIK_LABELS[submitted.kategori]}
                </dd>
              </div>
              <div>
                <dt className="font-mono text-[10px] text-subtle uppercase">Status Awal</dt>
                <dd className="mt-0.5 font-semibold text-[#8A2C1C]">{submitted.status}</dd>
              </div>
              <div>
                <dt className="font-mono text-[10px] text-subtle uppercase">Waktu Kirim</dt>
                <dd className="mt-0.5 font-mono text-ink">
                  {formatTanggalKopdes(submitted.created_at)}
                </dd>
              </div>
            </dl>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
              <span className="inline-flex items-center gap-1.5 text-[11px] text-[#2F4F2B]">
                <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                Nama &amp; kontak opsional Anda tidak pernah ditampilkan di halaman pelacakan.
              </span>
              <button
                type="button"
                onClick={() => {
                  setSubmitted(null);
                  setPesan("");
                  setNama("");
                  setKontak("");
                  setTouched({ kopdes: false, pesan: false });
                }}
                className="pub-btn-ghost text-xs"
              >
                <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                Kirim Masukan Lain
              </button>
            </div>
          </section>
        ) : (
          <form
            noValidate
            onSubmit={handleSubmit}
            className="space-y-5 rounded-[12px] border border-line bg-card p-6 sm:p-8"
          >
            {serverError ? (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-[10px] border border-[#E3BFB6] bg-[#F5E2DD] px-4 py-3 text-xs leading-relaxed text-[#8A2C1C]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <div>
                  <p className="font-semibold">{serverError}</p>
                  {retryMinutes ? (
                    <p className="mt-0.5 font-mono text-[11px]">
                      Silakan coba lagi sekitar {retryMinutes} menit lagi.
                    </p>
                  ) : null}
                </div>
              </div>
            ) : null}

            {/* Honeypot tersembunyi untuk menyaring bot otomatis */}
            <div className="visually-hidden" aria-hidden="true">
              <label htmlFor="website_hp">Biarkan kolom ini kosong</label>
              <input
                id="website_hp"
                name="website_hp"
                type="text"
                tabIndex={-1}
                autoComplete="off"
                value={websiteHp}
                onChange={(e) => setWebsiteHp(e.target.value)}
              />
            </div>

            <div>
              <label htmlFor="ks-kopdes" className="block text-xs font-semibold text-ink">
                Koperasi Tujuan <span className="text-brand">*</span>
              </label>
              <p id="ks-kopdes-hint" className="mt-0.5 mb-1.5 text-[11px] text-subtle">
                Pilih gerai Kopdes Merah Putih yang ingin Anda beri masukan.
              </p>
              <select
                ref={kopdesRef}
                id="ks-kopdes"
                required
                disabled={loadingKopdes}
                value={kopdesId}
                aria-invalid={kopdesInvalid ? "true" : "false"}
                aria-describedby={kopdesInvalid ? "ks-kopdes-hint ks-kopdes-err" : "ks-kopdes-hint"}
                onBlur={() => setTouched((t) => ({ ...t, kopdes: true }))}
                onChange={(e) => {
                  setKopdesId(e.target.value);
                  setTouched((t) => ({ ...t, kopdes: true }));
                }}
                className="pub-input"
              >
                <option value="">
                  {loadingKopdes ? "Memuat daftar koperasi…" : "— Pilih Kopdes tujuan —"}
                </option>
                {kopdesList.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.nama} — {k.kab_kota_nama}, {k.provinsi_nama}
                  </option>
                ))}
              </select>
              {kopdesInvalid ? (
                <p
                  id="ks-kopdes-err"
                  className="mt-1.5 flex items-center gap-1 text-xs font-medium text-brand"
                >
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  Pilih koperasi tujuan terlebih dahulu.
                </p>
              ) : null}
            </div>

            <div>
              <span className="block text-xs font-semibold text-ink">
                Kategori Masukan <span className="text-brand">*</span>
              </span>
              <div className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label="Kategori">
                {KATEGORI_KRITIK_VALUES.map((kat) => {
                  const active = kategori === kat;
                  return (
                    <label
                      key={kat}
                      className={`cursor-pointer rounded-full border px-3.5 py-2 text-xs font-medium transition ${
                        active
                          ? "border-brand bg-brand-soft font-semibold text-[#8A2C1C]"
                          : "border-line bg-canvas text-muted hover:border-line-strong hover:text-ink"
                      }`}
                    >
                      <input
                        type="radio"
                        name="kategori"
                        value={kat}
                        checked={active}
                        onChange={() => setKategori(kat)}
                        className="sr-only"
                      />
                      {KATEGORI_KRITIK_LABELS[kat]}
                    </label>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="ks-pesan" className="text-xs font-semibold text-ink">
                  Isi Kritik atau Saran <span className="text-brand">*</span>
                </label>
                <span
                  className={`font-mono text-[11px] tabular-nums ${
                    trimmedPesanLen > 2000 || (touched.pesan && trimmedPesanLen < 10)
                      ? "font-semibold text-brand"
                      : "text-subtle"
                  }`}
                >
                  {trimmedPesanLen} / 2.000
                </span>
              </div>
              <p id="ks-pesan-hint" className="mt-0.5 mb-1.5 text-[11px] text-subtle">
                Minimal 10 karakter, maksimal 2.000 karakter. Sertakan nama barang atau tanggal
                kunjungan agar pengurus lebih cepat menindaklanjuti.
              </p>
              <textarea
                ref={pesanRef}
                id="ks-pesan"
                rows={5}
                required
                minLength={10}
                maxLength={2000}
                value={pesan}
                aria-invalid={pesanInvalid ? "true" : "false"}
                aria-describedby={pesanInvalid ? "ks-pesan-hint ks-pesan-err" : "ks-pesan-hint"}
                onBlur={() => setTouched((t) => ({ ...t, pesan: true }))}
                onChange={(e) => setPesan(e.target.value)}
                placeholder="Contoh: Harga minyak goreng Minyakita di gerai sudah sesuai HET, namun stok pouch 1L sering habis pada siang hari…"
                className="pub-input min-h-[130px] resize-y leading-relaxed"
              />
              {pesanInvalid ? (
                <p
                  id="ks-pesan-err"
                  className="mt-1.5 flex items-center gap-1 text-xs font-medium text-brand"
                >
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {trimmedPesanLen < 10
                    ? `Pesan masih terlalu singkat (${trimmedPesanLen}/10 karakter minimal).`
                    : "Pesan melebihi batas maksimal 2.000 karakter."}
                </p>
              ) : null}
            </div>

            <div className="grid gap-4 border-t border-line-subtle pt-5 sm:grid-cols-2">
              <div>
                <label htmlFor="ks-nama" className="block text-xs font-semibold text-ink">
                  Nama Anda <span className="font-normal text-subtle">(opsional)</span>
                </label>
                <p id="ks-nama-hint" className="mt-0.5 mb-1.5 text-[11px] text-subtle">
                  Boleh dikosongkan untuk melapor secara anonim.
                </p>
                <input
                  id="ks-nama"
                  type="text"
                  maxLength={120}
                  autoComplete="name"
                  aria-describedby="ks-nama-hint"
                  value={nama}
                  onChange={(e) => setNama(e.target.value)}
                  placeholder="Contoh: Siti Aminah"
                  className="pub-input"
                />
              </div>

              <div>
                <label htmlFor="ks-kontak" className="block text-xs font-semibold text-ink">
                  No. HP / Email <span className="font-normal text-subtle">(opsional)</span>
                </label>
                <p id="ks-kontak-hint" className="mt-0.5 mb-1.5 text-[11px] text-subtle">
                  Hanya untuk klarifikasi internal pengurus koperasi.
                </p>
                <input
                  id="ks-kontak"
                  type="text"
                  maxLength={120}
                  aria-describedby="ks-kontak-hint"
                  value={kontak}
                  onChange={(e) => setKontak(e.target.value)}
                  placeholder="0812xxxx atau email@contoh.id"
                  className="pub-input"
                />
              </div>
            </div>

            {TURNSTILE_SITE_KEY ? (
              <div>
                <div ref={turnstileBoxRef} />
              </div>
            ) : null}

            {/* Catatan privasi UU PDP */}
            <div className="flex items-start gap-2.5 rounded-[10px] border border-[#C2D3BE] bg-[#E6EDE4]/55 px-4 py-3 text-xs leading-relaxed text-[#2F4F2B]">
              <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p>
                <strong>Perlindungan Privasi (UU PDP):</strong> Data pribadi Anda (nama dan kontak)
                tidak akan ditampilkan ke publik maupun pada halaman pelacakan kode tiket. Batas
                pengiriman maksimal 5 masukan per jam per alamat IP untuk mencegah spam.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <Link
                href="/lacak"
                className="text-xs font-medium text-muted underline-offset-2 hover:text-brand hover:underline"
              >
                Sudah punya kode tiket? Lacak di sini →
              </Link>
              <button
                type="submit"
                disabled={submitting}
                className="pub-btn-brand px-6 py-2.5 text-sm disabled:opacity-50"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                {submitting ? "Mengirim…" : "Kirim Kritik & Saran"}
              </button>
            </div>
          </form>
        )}
      </div>
    </PublicShell>
  );
}

export default function PublicKritikSaranPage() {
  return (
    <Suspense
      fallback={
        <PublicShell>
          <div className="mx-auto max-w-3xl px-4 py-16 text-center font-mono text-xs text-muted">
            Memuat formulir kritik &amp; saran…
          </div>
        </PublicShell>
      }
    >
      <KritikSaranFormContent />
    </Suspense>
  );
}
