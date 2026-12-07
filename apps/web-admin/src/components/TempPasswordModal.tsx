"use client";

import { AlertTriangle, Check, Copy } from "lucide-react";
import { useState } from "react";
import { ModalDialog } from "./ModalDialog.tsx";

interface TempPasswordModalProps {
  open: boolean;
  onClose: () => void;
  username: string;
  temporaryPassword: string;
  title?: string;
}

export function TempPasswordModal({
  open,
  onClose,
  username,
  temporaryPassword,
  title = "Kata Sandi Sementara",
}: TempPasswordModalProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(temporaryPassword);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Pengguna dapat menyalin manual dari kotak teks
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title={title}
      description="Salin dan berikan kepada pemilik akun secara langsung. Kata sandi ini hanya ditampilkan satu kali."
    >
      <div className="space-y-4">
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-900">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
            <p>
              Seluruh sesi aktif sebelumnya telah dicabut. Pengguna <strong>wajib</strong> mengganti
              kata sandi saat login berikutnya.
            </p>
          </div>
        </div>

        <div className="space-y-2 rounded-xl border border-line bg-slate-50 p-4">
          <div className="text-xs font-medium text-muted">Username</div>
          <div className="font-mono text-sm font-semibold text-ink">{username}</div>

          <div className="pt-2 text-xs font-medium text-muted">Kata Sandi Sementara</div>
          <div className="flex items-center justify-between gap-3 rounded-lg border border-line bg-white px-3.5 py-2.5">
            <code className="select-all font-mono text-base font-bold tracking-wider text-brand">
              {temporaryPassword}
            </code>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-line bg-slate-50 px-3 py-1.5 text-xs font-semibold text-ink transition hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#16A34A]" aria-hidden="true" />
                  Tersalin
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  Salin
                </>
              )}
            </button>
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center justify-center rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
          >
            Saya Sudah Menyalin
          </button>
        </div>
      </div>
    </ModalDialog>
  );
}
