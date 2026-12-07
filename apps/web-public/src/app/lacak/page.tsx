"use client";

import { AlertCircle, ArrowRight, MessageSquare, Search, TicketCheck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { PublicShell } from "../../components/PublicShell.tsx";

const TICKET_REGEX = /^KRS-\d{8}-[A-Z0-9]{4,8}$/;

export default function PublicLacakIndexPage() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const normalized = code.trim().toUpperCase();
    if (!TICKET_REGEX.test(normalized)) {
      setError("Format kode tiket tidak valid. Contoh yang benar: KRS-20261207-A7F2.");
      return;
    }
    setError(null);
    router.push(`/lacak/${encodeURIComponent(normalized)}`);
  };

  return (
    <PublicShell>
      <div className="mx-auto w-full max-w-2xl px-4 py-6 sm:px-6 lg:px-8">
        <div className="rounded-[12px] border border-line bg-card p-7 sm:p-10">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-soft text-brand">
            <TicketCheck className="h-6 w-6" aria-hidden="true" />
          </div>
          <p className="mt-4 font-mono text-[11px] tracking-[0.06em] text-brand uppercase">
            Pelacakan Tiket · FR-KRS-05 &amp; FR-KRS-06
          </p>
          <h1 className="font-display mt-1 text-3xl font-normal text-ink sm:text-4xl">
            Lacak Status Kritik &amp; Saran
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            Masukkan kode tiket yang Anda terima saat mengirim masukan untuk melihat status
            peninjauan dan tanggapan resmi dari pengurus koperasi.
          </p>

          <form noValidate onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label htmlFor="track-code" className="block text-xs font-semibold text-ink">
                Kode Tiket
              </label>
              <p id="track-hint" className="mt-0.5 mb-1.5 text-[11px] text-subtle">
                Format: <code className="font-mono">KRS-YYYYMMDD-XXXX</code> (tidak peka huruf
                besar/kecil).
              </p>
              <div className="relative">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-subtle"
                  aria-hidden="true"
                />
                <input
                  id="track-code"
                  type="text"
                  required
                  value={code}
                  aria-invalid={error ? "true" : "false"}
                  aria-describedby={error ? "track-hint track-err" : "track-hint"}
                  onChange={(e) => {
                    setCode(e.target.value.toUpperCase());
                    if (error) setError(null);
                  }}
                  placeholder="KRS-20261207-A7F2"
                  className="pub-input pl-10 font-mono text-base tracking-[0.06em] uppercase"
                />
              </div>
              {error ? (
                <p
                  id="track-err"
                  role="alert"
                  className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-brand"
                >
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {error}
                </p>
              ) : null}
            </div>

            <button type="submit" className="pub-btn-primary w-full py-3 text-sm">
              Lacak Tiket Sekarang
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </form>

          <div className="mt-7 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5 text-xs text-muted">
            <span>Data pribadi pengirim tidak ditampilkan di halaman pelacakan.</span>
            <Link
              href="/kritik-saran"
              className="inline-flex items-center gap-1 font-semibold text-brand hover:underline"
            >
              <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
              Kirim masukan baru
            </Link>
          </div>
        </div>
      </div>
    </PublicShell>
  );
}
