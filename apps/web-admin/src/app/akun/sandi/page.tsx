"use client";

import { AlertCircle, AlertTriangle, CheckCircle2, Eye, EyeOff } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, Suspense, useState } from "react";
import { AppShell } from "../../../components/AppShell.tsx";
import { ApiClientError, apiRequest } from "../../../lib/api.ts";
import { useAuth } from "../../../lib/auth-context.tsx";
import { extractFieldErrors, getHomePathForRole } from "../../../lib/types.ts";

function ChangePasswordContent() {
  const { user, refreshUser } = useAuth();
  const searchParams = useSearchParams();
  const router = useRouter();

  const isForced = Boolean(user?.wajib_ganti_sandi || searchParams.get("required") === "1");
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [showOld, setShowOld] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const hasMinLen = newPassword.length >= 8;
  const hasLetter = /[A-Za-z]/.test(newPassword);
  const hasDigit = /[0-9]/.test(newPassword);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBannerError(null);
    setSuccessMsg(null);
    setFieldErrors({});

    if (!hasMinLen || !hasLetter || !hasDigit) {
      setFieldErrors({
        password_baru: "Kata sandi baru harus minimal 8 karakter serta memuat huruf dan angka.",
      });
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiRequest<{ ok: boolean; revoked_other_sessions: number }>(
        "/auth/password",
        {
          method: "PATCH",
          body: {
            password_lama: oldPassword,
            password_baru: newPassword,
          },
        },
      );

      setOldPassword("");
      setNewPassword("");
      const updated = await refreshUser();

      setSuccessMsg(
        `Kata sandi berhasil diperbarui.${
          res.data.revoked_other_sessions > 0
            ? ` ${res.data.revoked_other_sessions} sesi perangkat lain telah dicabut.`
            : ""
        }`,
      );

      if (isForced && updated) {
        setTimeout(() => {
          router.replace(getHomePathForRole(updated.peran));
        }, 1200);
      }
    } catch (err) {
      if (err instanceof ApiClientError) {
        setFieldErrors(extractFieldErrors(err.details));
        setBannerError(err.message);
      } else {
        setBannerError("Gagal memperbarui kata sandi. Silakan coba lagi.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppShell
      title="Ganti Kata Sandi"
      subtitle="Mengganti kata sandi otomatis mencabut seluruh refresh token aktif pada perangkat lain."
    >
      <div className="relative max-w-lg overflow-hidden rounded-[12px] border border-line bg-card p-6 sm:p-7">
        <span className="absolute top-0 left-0 h-[2px] w-16 bg-brand" aria-hidden="true" />

        {isForced ? (
          <output className="kopdes-alert-warning mb-5 flex items-start gap-2.5 p-3.5 text-xs leading-relaxed">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B87B28]" aria-hidden="true" />
            <p>
              Anda menggunakan{" "}
              <strong className="font-semibold text-ink">kata sandi sementara</strong>. Wajib ganti
              kata sandi terlebih dahulu sebelum mengakses menu lainnya.
            </p>
          </output>
        ) : null}

        {bannerError ? (
          <div
            role="alert"
            className="kopdes-alert-error mb-5 flex items-start gap-2.5 p-3.5 text-xs"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
            <p>
              <span className="sr-only">Galat: </span>
              {bannerError}
            </p>
          </div>
        ) : null}

        {successMsg ? (
          <output className="kopdes-alert-success mb-5 flex items-start gap-2.5 p-3.5 text-xs">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#2F4F2B]" aria-hidden="true" />
            <p>{successMsg}</p>
          </output>
        ) : null}

        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label htmlFor="old-password" className="mb-1.5 block text-xs font-semibold text-ink">
              Kata Sandi Lama
            </label>
            <div className="relative">
              <input
                id="old-password"
                name="password_lama"
                type={showOld ? "text" : "password"}
                required
                autoComplete="current-password"
                enterKeyHint="next"
                aria-invalid={fieldErrors.password_lama ? "true" : "false"}
                aria-describedby={fieldErrors.password_lama ? "old-password-error" : undefined}
                value={oldPassword}
                onChange={(e) => setOldPassword(e.target.value)}
                className="kopdes-input pr-11"
              />
              <button
                type="button"
                onClick={() => setShowOld((p) => !p)}
                aria-pressed={showOld}
                aria-label={showOld ? "Sembunyikan kata sandi lama" : "Tampilkan kata sandi lama"}
                className="absolute inset-y-0 right-0 flex w-11 cursor-pointer items-center justify-center text-muted hover:text-ink"
              >
                {showOld ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {fieldErrors.password_lama ? (
              <p id="old-password-error" className="mt-1.5 text-xs font-medium text-brand">
                <span className="sr-only">Galat: </span>
                {fieldErrors.password_lama}
              </p>
            ) : null}
          </div>

          <div>
            <label htmlFor="new-password" className="mb-1.5 block text-xs font-semibold text-ink">
              Kata Sandi Baru
            </label>
            {/* Aturan diletakkan DI ATAS input sesuai Modern Web Guidance */}
            <ul id="password-rules" className="mb-2.5 flex flex-wrap gap-x-4 gap-y-1 text-xs">
              <li className={hasMinLen ? "font-semibold text-[#2F4F2B]" : "text-muted"}>
                {hasMinLen ? "✓" : "•"} Minimal 8 karakter
              </li>
              <li className={hasLetter ? "font-semibold text-[#2F4F2B]" : "text-muted"}>
                {hasLetter ? "✓" : "•"} Mengandung huruf
              </li>
              <li className={hasDigit ? "font-semibold text-[#2F4F2B]" : "text-muted"}>
                {hasDigit ? "✓" : "•"} Mengandung angka
              </li>
            </ul>
            <div className="relative">
              <input
                id="new-password"
                name="password_baru"
                type={showNew ? "text" : "password"}
                required
                minLength={8}
                pattern="(?=.*[A-Za-z])(?=.*[0-9]).{8,}"
                autoComplete="new-password"
                enterKeyHint="done"
                aria-invalid={fieldErrors.password_baru ? "true" : "false"}
                aria-describedby={
                  fieldErrors.password_baru ? "password-rules new-password-error" : "password-rules"
                }
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="kopdes-input pr-11"
              />
              <button
                type="button"
                onClick={() => setShowNew((p) => !p)}
                aria-pressed={showNew}
                aria-label={showNew ? "Sembunyikan kata sandi baru" : "Tampilkan kata sandi baru"}
                className="absolute inset-y-0 right-0 flex w-11 cursor-pointer items-center justify-center text-muted hover:text-ink"
              >
                {showNew ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {fieldErrors.password_baru ? (
              <p id="new-password-error" className="mt-1.5 text-xs font-medium text-brand">
                <span className="sr-only">Galat: </span>
                {fieldErrors.password_baru}
              </p>
            ) : null}
          </div>

          <div className="flex justify-end border-t border-line pt-4">
            <button type="submit" disabled={submitting} className="kopdes-btn-primary">
              {submitting ? "Menyimpan…" : "Simpan Kata Sandi Baru"}
            </button>
          </div>
        </form>
      </div>
    </AppShell>
  );
}

export default function ChangePasswordPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-canvas font-mono text-xs text-muted">
          Memuat…
        </div>
      }
    >
      <ChangePasswordContent />
    </Suspense>
  );
}
