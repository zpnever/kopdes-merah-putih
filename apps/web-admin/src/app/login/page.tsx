"use client";

import { AlertCircle, Clock, Eye, EyeOff, Lock, ShieldCheck } from "lucide-react";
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
    <div className="grid min-h-dvh lg:grid-cols-2">
      {/* Kiri: Formulir Login */}
      <div className="flex flex-col justify-center bg-card px-6 py-12 sm:px-12 lg:px-16">
        <div className="mx-auto w-full max-w-md">
          <KopdesLogo />

          <div className="mt-8">
            <h1 className="text-2xl font-bold tracking-tight text-ink">Masuk ke Panel Internal</h1>
            <p className="mt-1.5 text-sm text-muted">
              Portal khusus <strong>Pengurus Koperasi</strong>, <strong>Pemerintah / Dinas</strong>,
              dan <strong>Administrator Sistem</strong>.
            </p>
          </div>

          {errorMessage ? (
            <div
              role="alert"
              className={`mt-6 flex items-start gap-2.5 rounded-xl border p-3.5 text-sm ${
                lockSeconds > 0
                  ? "border-amber-200 bg-amber-50 text-amber-900"
                  : "border-red-200 bg-red-50 text-red-800"
              }`}
            >
              {lockSeconds > 0 ? (
                <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
              )}
              <div className="space-y-1">
                <p>
                  <span className="sr-only">Galat: </span>
                  {errorMessage}
                </p>
                {lockSeconds > 0 ? (
                  <p className="font-mono text-xs font-semibold tabular-nums">
                    Coba lagi dalam {formatCountdown(lockSeconds)}
                  </p>
                ) : null}
              </div>
            </div>
          ) : null}

          <form onSubmit={handleSubmit} className="mt-6 space-y-5">
            <div>
              <label htmlFor="username" className="mb-1.5 block text-sm font-semibold text-ink">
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
                className="mb-1.5 block text-sm font-semibold text-ink"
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
                  className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-[0.625rem] text-muted transition hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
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
              className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
            >
              {submitting ? (
                <>
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                  Memverifikasi…
                </>
              ) : lockSeconds > 0 ? (
                `Terkunci (${formatCountdown(lockSeconds)})`
              ) : (
                "Masuk"
              )}
            </button>
          </form>

          <p className="mt-6 text-center text-xs text-muted">
            Lupa kata sandi? Hubungi <strong>Administrator Sistem</strong> (atau{" "}
            <strong>Pengurus Kopdes</strong> untuk akun Kasir).
          </p>
        </div>
      </div>

      {/* Kanan: Panel Identitas Merah Putih */}
      <div className="relative hidden flex-col justify-between overflow-hidden bg-gradient-to-br from-[#B91C1C] via-[#C81E1E] to-[#7F1D1D] p-12 text-white lg:flex">
        <div
          className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-white/10 blur-2xl"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -bottom-24 -left-24 h-96 w-96 rounded-full bg-black/15 blur-2xl"
          aria-hidden="true"
        />

        <div className="relative z-10 inline-flex w-fit items-center gap-2 rounded-full border border-white/25 bg-white/10 px-3.5 py-1.5 text-xs font-semibold backdrop-blur-sm">
          <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          Isolasi Data Keuangan Terverifikasi (BR-10)
        </div>

        <div className="relative z-10 max-w-lg space-y-4">
          <h2 className="text-3xl font-bold leading-tight tracking-tight">
            Pengelolaan Koperasi &amp; Pengawasan Anggaran Real-Time
          </h2>
          <p className="text-sm leading-relaxed text-red-100">
            Seluruh aktivitas pada portal ini dilindungi autentikasi JWT berbasis peran (RBAC),
            pembatasan cakupan wilayah otomatis, dan pencatatan jejak audit <em>append-only</em>{" "}
            sesuai UU No. 25/1992 &amp; UU PDP No. 27/2022.
          </p>

          <div className="grid grid-cols-2 gap-3 pt-4 text-xs">
            <div className="rounded-xl border border-white/15 bg-white/10 p-3.5 backdrop-blur-sm">
              <div className="flex items-center gap-1.5 font-semibold">
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                Khusus Pihak Berwenang
              </div>
              <p className="mt-1 text-red-100/90">
                Terpisah penuh dari Dashboard Publik Transparansi Harga.
              </p>
            </div>
            <div className="rounded-xl border border-white/15 bg-white/10 p-3.5 backdrop-blur-sm">
              <div className="flex items-center gap-1.5 font-semibold">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                Audit Fail-Closed
              </div>
              <p className="mt-1 text-red-100/90">
                Setiap perubahan &amp; percobaan akses tak sah dicatat permanen.
              </p>
            </div>
          </div>
        </div>

        <div className="relative z-10 text-xs text-red-100/80">
          Koperasi Desa / Kelurahan Merah Putih · Kelompok 2 ProPL PTIK FT UNJ
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-canvas text-sm text-muted">
          Memuat halaman login…
        </div>
      }
    >
      <LoginFormContent />
    </Suspense>
  );
}
