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
    <div className="relative flex min-h-dvh flex-col justify-between overflow-hidden bg-canvas text-ink">
      {/* Full-bleed Moody Indonesian Cooperative Pavilion Photograph */}
      <img
        src="/images/login-kopdes-dusk.jpg"
        alt="Paviliun Joglo Koperasi Desa Merah Putih di pegunungan berkabut saat senja"
        fetchPriority="high"
        className="pointer-events-none absolute inset-0 h-full w-full object-cover object-[70%_center]"
      />
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "linear-gradient(95deg, rgba(9,13,18,0.96) 0%, rgba(14,20,26,0.88) 42%, rgba(14,20,26,0.34) 76%, rgba(9,13,18,0.58) 100%)",
        }}
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "linear-gradient(180deg, rgba(9,13,18,0.62) 0%, rgba(14,20,26,0.08) 40%, rgba(9,13,18,0.86) 100%)",
        }}
        aria-hidden="true"
      />

      {/* Top Editorial Header */}
      <header className="relative z-10 mx-auto flex w-full max-w-6xl items-center justify-between border-b border-white/10 px-6 py-5 lg:px-10">
        <KopdesLogo subtitle="Command Center" />
        <div className="inline-flex items-center gap-2 rounded-[2px] border border-white/15 bg-black/35 px-3 py-1.5 text-[10px] font-bold tracking-[0.16em] text-white/85 uppercase backdrop-blur-xs">
          <ShieldCheck className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
          Isolasi RBAC · BR-10
        </div>
      </header>

      {/* Main Split Content */}
      <main className="relative z-10 mx-auto grid w-full max-w-6xl flex-1 items-center gap-12 px-6 py-12 lg:grid-cols-12 lg:px-10">
        {/* Left: Editorial Display + Clean Form */}
        <div className="w-full max-w-md lg:col-span-6">
          <p className="mb-3 flex items-center gap-3 text-[10px] font-bold tracking-[0.24em] text-white/70 uppercase">
            <span className="h-[1px] w-7 bg-brand" aria-hidden="true" />
            Akses Pihak Berwenang
          </p>
          <h1 className="font-display text-6xl font-extrabold uppercase leading-[0.88] tracking-[-0.01em] text-white sm:text-7xl">
            PANEL
            <br />
            PENGAWASAN
          </h1>
          <p className="mt-4 max-w-sm text-xs leading-relaxed text-slate-300/85">
            Masuk sebagai <strong className="text-white">Pengurus Koperasi</strong>,{" "}
            <strong className="text-white">Pemerintah / Dinas</strong>, atau{" "}
            <strong className="text-white">Administrator Sistem</strong>.
          </p>

          {errorMessage ? (
            <div
              role="alert"
              className={`mt-6 flex items-start gap-2.5 rounded-[2px] border p-3.5 text-xs leading-relaxed ${
                lockSeconds > 0
                  ? "border-[#FBBF24]/35 bg-[#F59E0B]/12 text-[#FDE68A]"
                  : "border-[#F87171]/35 bg-[#EF4444]/12 text-[#FECACA]"
              }`}
            >
              {lockSeconds > 0 ? (
                <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[#FBBF24]" aria-hidden="true" />
              ) : (
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0 text-[#F87171]"
                  aria-hidden="true"
                />
              )}
              <div className="space-y-1">
                <p>
                  <span className="sr-only">Galat: </span>
                  {errorMessage}
                </p>
                {lockSeconds > 0 ? (
                  <p className="font-mono text-xs font-bold tabular-nums text-white">
                    Coba lagi dalam {formatCountdown(lockSeconds)}
                  </p>
                ) : null}
              </div>
            </div>
          ) : null}

          <form onSubmit={handleSubmit} className="mt-7 space-y-5">
            <div>
              <label
                htmlFor="username"
                className="mb-2 block text-[11px] font-bold tracking-[0.14em] text-white/80 uppercase"
              >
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
                className="kopdes-input bg-[#090d12]/80 backdrop-blur-xs"
              />
            </div>

            <div>
              <label
                htmlFor="current-password"
                className="mb-2 block text-[11px] font-bold tracking-[0.14em] text-white/80 uppercase"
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
                  className="kopdes-input bg-[#090d12]/80 pr-11 backdrop-blur-xs"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-pressed={showPassword}
                  aria-label={showPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
                  className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-muted transition hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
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
              className="kopdes-btn-primary h-12 w-full justify-between px-5"
            >
              <span>
                {submitting
                  ? "Memverifikasi Sesi…"
                  : lockSeconds > 0
                    ? `Terkunci (${formatCountdown(lockSeconds)})`
                    : "Masuk Portal"}
              </span>
              {submitting ? (
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
              ) : (
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </form>

          <p className="mt-6 flex items-center gap-2 text-xs text-slate-400">
            <Lock className="h-3.5 w-3.5 shrink-0 text-subtle" aria-hidden="true" />
            <span>
              Lupa sandi? Hubungi <strong className="text-slate-200">Administrator Sistem</strong>{" "}
              (Kasir hubungi <strong className="text-slate-200">Pengurus</strong>).
            </span>
          </p>
        </div>

        {/* Right: Minimal Vertical Role Rail (membiarkan foto Joglo & Merah Putih bernapas) */}
        <div className="hidden flex-col items-end justify-end self-end pb-4 text-right lg:col-span-6 lg:flex">
          <div className="space-y-3">
            {[
              { code: "01", label: "PENGURUS KOPERASI", active: false },
              { code: "02", label: "PEMERINTAH & DINAS", active: true },
              { code: "03", label: "ADMINISTRATOR SISTEM", active: false },
            ].map((item) => (
              <div
                key={item.code}
                className={`flex items-center justify-end gap-3 ${
                  item.active ? "text-white" : "text-white/40"
                }`}
              >
                <span className="text-[10px] font-semibold tracking-[0.18em] uppercase">
                  {item.label}
                </span>
                <span
                  className={`font-display tabular-nums ${
                    item.active ? "text-2xl font-bold" : "text-xs font-medium"
                  }`}
                >
                  {item.code}
                </span>
                {item.active ? <span className="h-[1px] w-10 bg-brand" aria-hidden="true" /> : null}
              </div>
            ))}
          </div>
        </div>
      </main>

      {/* Bottom Hairline Bar */}
      <footer className="relative z-10 mx-auto w-full max-w-6xl px-6 pb-6 lg:px-10">
        <div className="relative mb-4 h-[1px] w-full bg-white/15" aria-hidden="true">
          <div className="h-[2px] w-32 bg-brand" />
        </div>
        <div className="flex flex-col justify-between gap-2 text-[11px] text-slate-400 sm:flex-row">
          <span>
            Audit trail <em>append-only</em> aktif · JWT rotasi &amp; pembatasan wilayah otomatis
          </span>
          <span>Kopdes Merah Putih · Kelompok 2 ProPL PTIK FT UNJ</span>
        </div>
      </footer>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-canvas text-xs tracking-[0.14em] text-muted uppercase">
          Memuat halaman login…
        </div>
      }
    >
      <LoginFormContent />
    </Suspense>
  );
}
