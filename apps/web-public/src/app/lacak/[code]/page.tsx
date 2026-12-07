"use client";

import type { StatusKritik } from "@kopdes/shared/enums";
import { formatTanggalKopdes } from "@kopdes/shared/format";
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  Check,
  Clock,
  MessageSquare,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useId, useState } from "react";
import { CopyTicketButton } from "../../../components/PriceBadges.tsx";
import { PublicShell } from "../../../components/PublicShell.tsx";
import {
  ApiClientError,
  KATEGORI_KRITIK_LABELS,
  type PublicKritikTrackDto,
  publicGet,
} from "../../../lib/api.ts";

const STEPS: Array<{ status: StatusKritik; title: string; desc: string }> = [
  { status: "BARU", title: "Baru Diterima", desc: "Masukan tercatat di sistem koperasi" },
  { status: "DITINJAU", title: "Sedang Ditinjau", desc: "Pengurus memeriksa & menindaklanjuti" },
  { status: "SELESAI", title: "Selesai", desc: "Tanggapan resmi telah diberikan" },
];

function stepIndex(status: StatusKritik): number {
  if (status === "BARU") return 0;
  if (status === "DITINJAU") return 1;
  return 2;
}

export default function PublicLacakDetailPage() {
  const params = useParams<{ code: string }>();
  const rawCode = decodeURIComponent(params.code ?? "")
    .trim()
    .toUpperCase();
  const ticketDomId = useId();

  const [ticket, setTicket] = useState<PublicKritikTrackDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadTicket = useCallback(async () => {
    if (!rawCode) return;
    setLoading(true);
    setError(null);
    try {
      const res = await publicGet<PublicKritikTrackDto>(
        `/kritik-saran/track/${encodeURIComponent(rawCode)}`,
      );
      setTicket(res.data);
    } catch (ex) {
      setTicket(null);
      setError(
        ex instanceof ApiClientError
          ? ex.message
          : "Tidak dapat melacak kode tiket saat ini. Silakan coba lagi.",
      );
    } finally {
      setLoading(false);
    }
  }, [rawCode]);

  useEffect(() => {
    void loadTicket();
  }, [loadTicket]);

  const activeStep = ticket ? stepIndex(ticket.status) : 0;

  return (
    <PublicShell>
      <div className="mx-auto w-full max-w-3xl px-4 sm:px-6 lg:px-8">
        <div className="mb-5">
          <Link
            href="/lacak"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted transition hover:text-brand"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Cari kode tiket lain
          </Link>
        </div>

        {loading ? (
          <div className="h-72 animate-pulse rounded-[12px] border border-line bg-card" />
        ) : error || !ticket ? (
          <div className="rounded-[12px] border border-line bg-card p-10 text-center">
            <AlertCircle className="mx-auto h-8 w-8 text-brand" aria-hidden="true" />
            <h1 className="font-display mt-3 text-3xl text-ink">Tiket tidak ditemukan</h1>
            <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-muted">
              {error ?? `Kode tiket ${rawCode} tidak ditemukan.`}
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Link href="/lacak" className="pub-btn-primary text-xs">
                Masukkan Kode Lain
              </Link>
              <button
                type="button"
                onClick={() => void loadTicket()}
                className="pub-btn-ghost text-xs"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Coba Lagi
              </button>
            </div>
          </div>
        ) : (
          <article className="space-y-6 rounded-[12px] border border-line bg-card p-6 sm:p-8">
            <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line pb-5">
              <div>
                <p className="font-mono text-[10px] tracking-[0.08em] text-brand uppercase">
                  Tiket Aspirasi Publik
                </p>
                <h1
                  id={ticketDomId}
                  className="mt-1 font-mono text-2xl font-bold tracking-[0.05em] text-ink sm:text-3xl"
                >
                  {ticket.tracking_code}
                </h1>
                <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted">
                  <Link
                    href={`/kopdes/${ticket.kopdes_slug}`}
                    className="inline-flex items-center gap-1 font-semibold text-ink hover:text-brand"
                  >
                    <Building2 className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
                    {ticket.kopdes_nama}
                  </Link>
                  <span>·</span>
                  <span className="rounded-full bg-elevated px-2.5 py-0.5 font-medium text-muted">
                    {KATEGORI_KRITIK_LABELS[ticket.kategori]}
                  </span>
                </p>
              </div>
              <CopyTicketButton targetId={ticketDomId} label="Salin" />
            </header>

            {/* Stepper Status: Baru -> Ditinjau -> Selesai */}
            <section aria-label="Tahapan status tiket">
              <ol className="grid gap-3 sm:grid-cols-3">
                {STEPS.map((st, idx) => {
                  const done = idx <= activeStep;
                  const isCurrent = idx === activeStep;
                  return (
                    <li
                      key={st.status}
                      aria-current={isCurrent ? "step" : undefined}
                      className={`rounded-[10px] border p-4 transition ${
                        done
                          ? idx === 2
                            ? "border-[#C2D3BE] bg-[#E6EDE4]/75 text-[#2F4F2B]"
                            : idx === 1
                              ? "border-[#BDD0D9] bg-[#E3ECF0]/75 text-[#284958]"
                              : "border-[#E3BFB6] bg-brand-soft/65 text-[#8A2C1C]"
                          : "border-line bg-canvas text-subtle"
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-mono text-[11px] font-bold ${
                            done
                              ? "bg-ink text-[#F6F1E9]"
                              : "border border-line-strong bg-card text-subtle"
                          }`}
                        >
                          {idx < activeStep || (idx === 2 && done) ? (
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            idx + 1
                          )}
                        </span>
                        <span className="text-xs font-semibold">{st.title}</span>
                      </div>
                      <p className="mt-2 text-[11px] leading-relaxed opacity-85">{st.desc}</p>
                    </li>
                  );
                })}
              </ol>
            </section>

            {/* Isi pesan warga (TANPA nama_pelapor / kontak_pelapor!) */}
            <section className="rounded-[10px] border border-line bg-canvas p-5">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-subtle uppercase">
                <span>Pesan Masukan</span>
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3 w-3" aria-hidden="true" />
                  Dikirim {formatTanggalKopdes(ticket.created_at)}
                </span>
              </div>
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink">{ticket.pesan}</p>
            </section>

            {/* Tanggapan Pengurus */}
            <section
              className={`rounded-[10px] border p-5 ${
                ticket.tanggapan
                  ? "border-[#C2D3BE] bg-[#E6EDE4]/50"
                  : "border-dashed border-line bg-elevated/45"
              }`}
            >
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-subtle uppercase">
                <span className="font-semibold text-ink">Tanggapan Resmi Pengurus</span>
                {ticket.waktu_tanggapan ? (
                  <span>Dibalas {formatTanggalKopdes(ticket.waktu_tanggapan)}</span>
                ) : null}
              </div>
              {ticket.tanggapan ? (
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink">
                  {ticket.tanggapan}
                </p>
              ) : (
                <p className="text-xs leading-relaxed text-muted">
                  Belum ada tanggapan resmi. Pengurus {ticket.kopdes_nama} akan meninjau masukan
                  Anda dan balasan akan tampil di halaman ini.
                </p>
              )}
            </section>

            <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4 text-[11px] text-subtle">
              <span className="inline-flex items-center gap-1.5 text-[#2F4F2B]">
                <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                Identitas &amp; kontak pelapor dilindungi dan tidak ditampilkan ke publik.
              </span>
              <Link
                href={`/kritik-saran?kopdes_id=${encodeURIComponent(ticket.kopdes_id)}`}
                className="inline-flex items-center gap-1 font-semibold text-brand hover:underline"
              >
                <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                Kirim masukan lain
              </Link>
            </footer>
          </article>
        )}
      </div>
    </PublicShell>
  );
}
