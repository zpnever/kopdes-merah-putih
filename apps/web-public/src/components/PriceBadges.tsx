"use client";

import { DISCLAIMER_HARGA_INDONESIA } from "@kopdes/shared/constants";
import type { StatusKewajaran } from "@kopdes/shared/enums";
import { formatRupiah } from "@kopdes/shared/format";
import { AlertTriangle, Check, Clock, Copy, Info, Scale } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { formatShortIsoDate } from "../lib/api.ts";

export function StatusKewajaranBadge({ status }: { status: StatusKewajaran }) {
  const cfg = {
    NORMAL: {
      label: "Normal",
      cls: "border-[#C2D3BE] bg-[#E6EDE4] text-[#2F4F2B]",
      dot: "bg-[#5E7E57]",
    },
    PERLU_PERHATIAN: {
      label: "Perlu Perhatian",
      cls: "border-[#DFC9A1] bg-[#F7ECD9] text-[#714A10]",
      dot: "bg-[#C1862A]",
    },
    ANOMALI: {
      label: "Anomali",
      cls: "border-[#E3BFB6] bg-[#F5E2DD] text-[#8A2C1C]",
      dot: "bg-[#B8432E]",
    },
    BELUM_ADA_PEMBANDING: {
      label: "Belum Ada Pembanding",
      cls: "border-line bg-elevated text-muted",
      dot: "bg-subtle",
    },
  }[status];

  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${cfg.cls}`}
    >
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${cfg.dot}`} aria-hidden="true" />
      {cfg.label}
    </span>
  );
}

export function HetBadge() {
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-[#BDD0D9] bg-[#E3ECF0] px-2 py-0.5 font-mono text-[10px] font-medium text-[#284958]">
      <Scale className="h-2.5 w-2.5" aria-hidden="true" />
      HET Resmi
    </span>
  );
}

export function StaleBadge({ tanggalPasar }: { tanggalPasar: string | null }) {
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full border border-[#DFC9A1] bg-[#F7ECD9] px-2 py-0.5 font-mono text-[10px] font-medium text-[#714A10]"
      title="Data pembanding PIHPS berusia lebih dari 3 hari kalender dari tanggal observasi (BR-06)"
    >
      <Clock className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
      Data pembanding &gt;3 hari{tanggalPasar ? ` (${formatShortIsoDate(tanggalPasar)})` : ""}
    </span>
  );
}

export function SelisihPill({
  nominal,
  persen,
  compact = false,
}: {
  nominal: number | null;
  persen: number | null;
  compact?: boolean;
}) {
  if (nominal === null || persen === null) {
    return <span className="font-mono text-xs text-subtle">—</span>;
  }
  const sign = nominal > 0 ? "+" : "";
  const pctStr = `${persen > 0 ? "+" : ""}${persen.toFixed(1).replace(".", ",")}%`;
  const tone =
    persen > 20
      ? "text-[#8A2C1C] font-semibold"
      : persen > 10
        ? "text-[#714A10] font-semibold"
        : persen < 0
          ? "text-[#2F4F2B] font-medium"
          : "text-ink";

  if (compact) {
    return (
      <span className={`font-mono text-xs tabular-nums ${tone}`}>
        {sign}
        {formatRupiah(nominal)} ({pctStr})
      </span>
    );
  }
  return (
    <div className={`font-mono tabular-nums ${tone}`}>
      <div className="text-xs">
        {sign}
        {formatRupiah(nominal)}
      </div>
      <div className="text-[10px] opacity-85">{pctStr}</div>
    </div>
  );
}

export function DisclaimerBanner({
  text = DISCLAIMER_HARGA_INDONESIA,
  className = "",
}: {
  text?: string;
  className?: string;
}) {
  return (
    <aside
      aria-label="Catatan kewajaran harga"
      className={`flex items-start gap-3 rounded-[12px] border border-[#DFC9A1] bg-[#F7ECD9]/65 px-4 py-3.5 text-xs leading-relaxed text-[#5C3D0E] ${className}`}
    >
      <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#9B6919]" aria-hidden="true" />
      <p>
        <strong className="font-semibold text-[#472E08]">Disclaimer Indikasi Otomatis:</strong>{" "}
        {text}
      </p>
    </aside>
  );
}

export function OilConversionNotice() {
  return (
    <div className="flex items-start gap-2.5 rounded-[10px] border border-[#BDD0D9] bg-[#E3ECF0]/60 px-3.5 py-2.5 text-[11px] leading-relaxed text-[#284958]">
      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>
        Data PIHPS Bank Indonesia melaporkan minyak goreng dalam <strong>Rp/kg</strong>. Sistem
        mengonversi otomatis ke <strong>Rp/liter</strong> menggunakan faktor massa jenis{" "}
        <code className="font-mono">× 0,90 kg/L</code> agar setara dengan satuan jual gerai dan HET
        Minyakita.
      </span>
    </div>
  );
}

let lastAnnouncedCopyMsg = "";

/**
 * Tombol salin kode tiket aksesibel mengikuti Modern Web Guidance (`copy-button`):
 * - Menggunakan Invoker Commands (`command="--copy"` + `commandfor`) dengan fallback klik
 *   progresif bila browser belum mendukung `CommandEvent`.
 * - Menggunakan Async Clipboard API + live region `role="status"` terpisah di luar tombol.
 * - Tidak menonaktifkan tombol saat feedback tampil (menjaga fokus keyboard & retry).
 */
export function CopyTicketButton({
  targetId,
  label = "Salin Kode",
  className = "",
}: {
  targetId: string;
  label?: string;
  className?: string;
}) {
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const [liveMessage, setLiveMessage] = useState("");

  const performCopy = useCallback(async () => {
    const target = document.getElementById(targetId);
    const text = target
      ? target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement
        ? target.value.trim()
        : (target.innerText || target.textContent || "").trim()
      : "";
    if (!text) return;

    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch {
      ok = false;
    }

    if (!ok) {
      // Fallback terakhir saat konteks non-HTTPS lokal
      const prev = document.activeElement as HTMLElement | null;
      const area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.cssText = "position:fixed;inset-block-start:0;opacity:0";
      document.body.append(area);
      area.select();
      try {
        ok = document.execCommand("copy");
      } catch {
        ok = false;
      } finally {
        area.remove();
        prev?.focus({ preventScroll: true });
      }
    }

    if (timerRef.current) clearTimeout(timerRef.current);
    setState(ok ? "copied" : "failed");

    let msg = ok ? "Kode tiket tersalin" : "Gagal menyalin";
    if (msg === lastAnnouncedCopyMsg) {
      msg += "\u00A0"; // VoiceOver announcement refresh
    }
    lastAnnouncedCopyMsg = msg;
    setLiveMessage(msg);

    timerRef.current = setTimeout(() => {
      setState("idle");
      setLiveMessage("");
    }, 2200);
  }, [targetId]);

  useEffect(() => {
    const supportsCommand = typeof window !== "undefined" && "CommandEvent" in window;
    if (!supportsCommand) return;

    const handleCommand = (event: Event) => {
      const cmdEv = event as Event & { command?: string; source?: EventTarget | null };
      if (cmdEv.command === "--copy" && cmdEv.source === buttonRef.current) {
        void performCopy();
      }
    };
    document.addEventListener("command", handleCommand, true);
    return () => document.removeEventListener("command", handleCommand, true);
  }, [performCopy]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const invokerProps = {
    command: "--copy",
    commandfor: targetId,
  } as Record<string, string>;

  return (
    <span className="relative inline-flex items-center gap-2">
      <button
        ref={buttonRef}
        type="button"
        {...invokerProps}
        onClick={() => {
          if (typeof window !== "undefined" && !("CommandEvent" in window)) {
            void performCopy();
          }
        }}
        data-copied={state === "copied" ? "" : undefined}
        data-failed={state === "failed" ? "" : undefined}
        className={`pub-btn-ghost min-h-[38px] min-w-[38px] text-xs ${className}`}
      >
        {state === "copied" ? (
          <Check className="h-3.5 w-3.5 text-[#2F4F2B]" aria-hidden="true" />
        ) : (
          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
        )}
        <span>{state === "copied" ? "Tersalin" : label}</span>
      </button>
      <output
        data-visible={liveMessage ? "true" : "false"}
        className={`copy-tip rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-medium ${
          state === "failed"
            ? "border-[#E3BFB6] bg-[#F5E2DD] text-[#8A2C1C]"
            : "border-[#C2D3BE] bg-[#E6EDE4] text-[#2F4F2B]"
        }`}
      >
        {liveMessage}
      </output>
    </span>
  );
}
