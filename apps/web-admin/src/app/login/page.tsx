"use client";

import { AlertCircle, ArrowRight, Clock, Eye, EyeOff, Lock, ShieldCheck } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, Suspense, useEffect, useRef, useState } from "react";
import { KopdesLogo } from "../../components/Badges.tsx";
import { ApiClientError, apiRequest } from "../../lib/api.ts";
import { useAuth } from "../../lib/auth-context.tsx";
import { type UserDto, getHomePathForRole } from "../../lib/types.ts";

interface LoginResponse {
  access_token: string;
  expires_in: number;
  user: UserDto;
}

function formatCountdown(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function LoginFormContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { setUser } = useAuth();

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(
    searchParams.get("error") === "kasir_pos_only"
      ? "Akun peran Kasir hanya digunakan pada aplikasi POS Tablet Android."
      : null,
  );
  const [lockSeconds, setLockSeconds] = useState(0);
  const usernameRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (lockSeconds <= 0) return;
    const timer = setInterval(() => {
      setLockSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [lockSeconds]);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submitting || lockSeconds > 0) return;

    const form = e.currentTarget;
    if (!form.checkValidity()) {
      form.reportValidity();
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);

    try {
      const res = await apiRequest<LoginResponse>("/auth/login", {
        method: "POST",
        skipAuthRefresh: true,
        body: {
          username: username.trim().toLowerCase(),
          password,
          client_type: "WEB",
        },
      });

      const loggedUser = res.data.user;
      if (loggedUser.peran === "KASIR") {
        await apiRequest("/auth/logout", {
          method: "POST",
          body: {},
          skipAuthRefresh: true,
        }).catch(() => {});
        setErrorMessage(
          "Akun peran Kasir digunakan pada aplikasi POS Tablet Android, bukan portal web ini.",
        );
        return;
      }

      setUser(loggedUser);

      if (loggedUser.wajib_ganti_sandi) {
        router.replace("/akun/sandi?required=1");
        return;
      }

      const nextParam = searchParams.get("next");
      if (nextParam?.startsWith("/") && !nextParam.startsWith("//") && nextParam !== "/login") {
        router.replace(nextParam);
      } else {
        router.replace(getHomePathForRole(loggedUser.peran));
      }
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.status === 429) {
          const retryRaw =
            err.details && typeof err.details === "object" && "retry_after_seconds" in err.details
              ? Number((err.details as { retry_after_seconds?: number }).retry_after_seconds ?? 900)
              : 900;
          setLockSeconds(Math.max(1, Math.floor(retryRaw)));
        }
        setErrorMessage(err.message);
      } else {
        setErrorMessage("Tidak dapat terhubung ke server. Periksa koneksi Anda dan coba lagi.");
      }
      usernameRef.current?.focus();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid min-h-dvh bg-canvas text-ink lg:grid-cols-12">
      {/* Kolom Kiri — Ilustrasi Risograph Balai Kopdes */}
      <aside className="relative hidden flex-col justify-between overflow-hidden border-r border-line bg-sidebar lg:col-span-6 lg:flex xl:col-span-7">
        <div className="relative z-10 flex items-center justify-between px-10 pt-8">
          <KopdesLogo subtitle="Panel Internal & Pengawasan" />
          <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-card/80 px-3 py-1 font-mono text-[11px] text-muted backdrop-blur-xs">
            <ShieldCheck className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
            Akses Terkendali
          </span>
        </div>

        <div className="relative mx-auto flex w-full max-w-2xl flex-1 items-center justify-center px-10 py-6">
          <div className="relative aspect-[3/4] max-h-[68vh] w-full overflow-hidden rounded-[10px] border border-line bg-canvas shadow-[0_20px_50px_-30px_rgba(26,41,53,0.22)]">
            <img
              src="/images/login-balai-kopdes.jpg"
              alt="Ilustrasi risograph balai Joglo Koperasi Desa Merah Putih di tengah sawah terasering saat matahari terbit"
              fetchPriority="high"
              className="h-full w-full object-cover object-center"
            />
          </div>
        </div>

        <div className="relative z-10 flex items-end justify-between gap-6 border-t border-line/70 px-10 py-6">
          <div>
            <span className="mb-2.5 block h-[1.5px] w-8 bg-brand" aria-hidden="true" />
            <p className="font-mono text-xs text-ink/85">Transparansi pangan dari desa.</p>
          </div>
          <p className="font-mono text-[11px] text-subtle">Pengurus · Pemerintah · Administrator</p>
        </div>
      </aside>

      {/* Kolom Kanan — Form Login Bersih & Tenang */}
      <main className="flex flex-col justify-between px-6 py-8 sm:px-12 lg:col-span-6 lg:px-14 xl:col-span-5">
        <div className="flex items-center justify-between lg:justify-end">
          <div className="lg:hidden">
            <KopdesLogo subtitle="Panel Internal" />
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-card px-3 py-1 font-mono text-[10px] text-muted lg:hidden">
            <ShieldCheck className="h-3 w-3 text-brand" aria-hidden="true" />
            Terkendali
          </span>
          <span className="hidden font-mono text-[11px] text-subtle lg:inline">
            Akses pihak berwenang
          </span>
        </div>

        <div className="mx-auto my-auto w-full max-w-sm py-10">
          <p className="mb-3 flex items-center gap-2 font-mono text-xs text-brand">
            <span className="h-[1.5px] w-5 bg-brand" aria-hidden="true" />
            Masuk portal
          </p>
          <h1 className="font-display text-4xl font-normal leading-[1.1] tracking-[-0.02em] text-ink sm:text-[2.75rem]">
            Selamat datang kembali.
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-muted">
            Masuk sebagai <strong className="font-semibold text-ink">Pengurus Koperasi</strong>,{" "}
            <strong className="font-semibold text-ink">Pemerintah / Dinas</strong>, atau{" "}
            <strong className="font-semibold text-ink">Administrator Sistem</strong>.
          </p>

          {errorMessage ? (
            <div
              role="alert"
              className={`mt-6 flex items-start gap-2.5 p-3.5 text-xs leading-relaxed ${
                lockSeconds > 0 ? "kopdes-alert-warning" : "kopdes-alert-error"
              }`}
            >
              {lockSeconds > 0 ? (
                <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[#B87B28]" aria-hidden="true" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
              )}
              <div className="space-y-1">
                <p>
                  <span className="sr-only">Galat: </span>
                  {errorMessage}
                </p>
                {lockSeconds > 0 ? (
                  <p className="font-mono text-xs font-semibold tabular-nums text-ink">
                    Coba lagi dalam {formatCountdown(lockSeconds)}
                  </p>
                ) : null}
              </div>
            </div>
          ) : null}

          <form onSubmit={handleSubmit} className="mt-7 space-y-5">
            <div>
              <label htmlFor="username" className="mb-1.5 block text-xs font-semibold text-ink">
                Username
              </label>
              <input
                ref={usernameRef}
                id="username"
                name="username"
                type="text"
                required
                autoComplete="username"
                spellCheck={false}
                autoCorrect="off"
                autoCapitalize="none"
                enterKeyHint="next"
                disabled={submitting || lockSeconds > 0}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="mis. pengurus_sukamaju"
                className="kopdes-input"
              />
            </div>

            <div>
              <label
                htmlFor="current-password"
                className="mb-1.5 block text-xs font-semibold text-ink"
              >
                Kata Sandi
              </label>
              <div className="relative">
                <input
                  id="current-password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  required
                  autoComplete="current-password"
                  enterKeyHint="done"
                  disabled={submitting || lockSeconds > 0}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Masukkan kata sandi Anda"
                  className="kopdes-input pr-11"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-pressed={showPassword}
                  aria-label={showPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
                  className="absolute inset-y-0 right-0 flex w-11 cursor-pointer items-center justify-center text-muted transition hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting || lockSeconds > 0}
              className="kopdes-btn-primary h-11 w-full justify-between px-6"
            >
              <span>
                {submitting
                  ? "Memverifikasi sesi…"
                  : lockSeconds > 0
                    ? `Terkunci (${formatCountdown(lockSeconds)})`
                    : "Masuk ke Portal"}
              </span>
              {submitting ? (
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#F6F1E9]/40 border-t-[#F6F1E9]" />
              ) : (
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </form>

          <p className="mt-6 flex items-start gap-2 text-xs leading-relaxed text-muted">
            <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-subtle" aria-hidden="true" />
            <span>
              Lupa sandi? Hubungi{" "}
              <strong className="font-semibold text-ink">Administrator Sistem</strong> (Kasir
              hubungi <strong className="font-semibold text-ink">Pengurus</strong>).
            </span>
          </p>
        </div>

        <footer className="border-t border-line pt-4 text-[11px] leading-relaxed text-subtle">
          <p>
            Audit trail <em>append-only</em> aktif · JWT rotasi &amp; pembatasan wilayah otomatis.
          </p>
          <p className="mt-0.5 font-mono text-[10px]">Kelompok 2 ProPL · PTIK FT UNJ · 2026</p>
        </footer>
      </main>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-canvas font-mono text-xs text-muted">
          Memuat halaman login…
        </div>
      }
    >
      <LoginFormContent />
    </Suspense>
  );
}
