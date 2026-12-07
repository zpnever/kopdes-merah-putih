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
      // Pengguna dapat menyalin manual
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
        <div className="rounded-[2px] border border-[#FBBF24]/30 bg-[#F59E0B]/10 p-3.5 text-xs leading-relaxed text-[#FDE68A]">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#FBBF24]" aria-hidden="true" />
            <p>
              Seluruh sesi aktif sebelumnya telah dicabut secara instan. Pengguna{" "}
              <strong className="text-white">wajib</strong> mengganti kata sandi saat login
              berikutnya.
            </p>
          </div>
        </div>

        <div className="space-y-2.5 rounded-[2px] border border-white/10 bg-[#0c1218] p-4">
          <div className="text-[10px] font-bold tracking-[0.14em] text-muted uppercase">
            Username
          </div>
          <div className="font-mono text-sm font-semibold text-white">@{username}</div>

          <div className="pt-2 text-[10px] font-bold tracking-[0.14em] text-muted uppercase">
            Kata Sandi Sementara
          </div>
          <div className="flex items-center justify-between gap-3 rounded-[2px] border border-white/14 bg-card px-3.5 py-2.5">
            <code className="select-all font-mono text-base font-bold tracking-[0.14em] text-[#FCA5A5]">
              {temporaryPassword}
            </code>
            <button type="button" onClick={handleCopy} className="kopdes-btn-ghost shrink-0">
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#4ADE80]" aria-hidden="true" />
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
          <button type="button" onClick={onClose} className="kopdes-btn-primary">
            Saya Sudah Menyalin
          </button>
        </div>
      </div>
    </ModalDialog>
  );
}
