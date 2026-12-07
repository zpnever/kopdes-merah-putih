import type { EntityStatus, ScopeLevel, UserRole } from "@kopdes/shared/enums";
import { ROLE_LABELS, SCOPE_LEVEL_LABELS, STATUS_LABELS } from "@kopdes/ui/tokens";

export function StatusBadge({ status }: { status: EntityStatus }) {
  const isAktif = status === "AKTIF";
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
        isAktif ? "bg-[#DCFCE7] text-[#15803D]" : "bg-[#FEE2E2] text-[#B91C1C]"
      }`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${isAktif ? "bg-[#16A34A]" : "bg-[#DC2626]"}`}
        aria-hidden="true"
      />
      {STATUS_LABELS[status]}
    </span>
  );
}

export function RoleBadge({ role }: { role: UserRole }) {
  const styles: Record<UserRole, string> = {
    ADMINISTRATOR: "bg-brand-soft text-brand border border-red-200",
    PEMERINTAH: "bg-[#DBEAFE] text-[#1D4ED8] border border-blue-200",
    PENGURUS: "bg-[#FEF3C7] text-[#B45309] border border-amber-200",
    KASIR: "bg-[#DCFCE7] text-[#15803D] border border-emerald-200",
  };
  return (
    <span
      className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-semibold ${styles[role]}`}
    >
      {ROLE_LABELS[role]}
    </span>
  );
}

export function ScopeLabel({
  level,
  regionCode,
  regionName,
}: {
  level: ScopeLevel | null;
  regionCode: string | null;
  regionName?: string;
}) {
  if (!level) return <span className="text-muted">—</span>;
  if (level === "NASIONAL") {
    return <span className="font-medium text-ink">Nasional (Seluruh Indonesia)</span>;
  }
  return (
    <span>
      <span className="font-medium text-ink">{SCOPE_LEVEL_LABELS[level]}</span>
      <span className="text-muted"> · {regionName ?? regionCode}</span>
    </span>
  );
}

export function KopdesLogo({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <div
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand text-white shadow-sm"
        aria-hidden="true"
      >
        <svg
          viewBox="0 0 24 24"
          className="h-5 w-5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
        >
          <title>Logo Kopdes Merah Putih</title>
          <path d="M3 10.5L12 4l9 6.5" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M5 9.5V20h14V9.5" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M9.5 20v-6h5v6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
      {!compact ? (
        <div className="leading-tight">
          <div className="text-sm font-bold tracking-tight text-ink">KOPDES MERAH PUTIH</div>
          <div className="text-[11px] font-medium text-muted">Transparansi &amp; Pengawasan</div>
        </div>
      ) : null}
    </div>
  );
}
