import type { EntityStatus, ScopeLevel, UserRole } from "@kopdes/shared/enums";
import { ROLE_LABELS, SCOPE_LEVEL_LABELS, STATUS_LABELS } from "@kopdes/ui/tokens";

export function StatusBadge({ status }: { status: EntityStatus }) {
  const isAktif = status === "AKTIF";
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-[2px] border px-2 py-0.5 text-[10px] font-bold tracking-[0.1em] uppercase ${
        isAktif
          ? "border-[#4ADE80]/30 bg-[#22C55E]/12 text-[#4ADE80]"
          : "border-[#F87171]/30 bg-[#EF4444]/12 text-[#F87171]"
      }`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${isAktif ? "bg-[#4ADE80]" : "bg-[#F87171]"}`}
        aria-hidden="true"
      />
      {STATUS_LABELS[status]}
    </span>
  );
}

export function RoleBadge({ role }: { role: UserRole }) {
  const styles: Record<UserRole, string> = {
    ADMINISTRATOR: "border-brand/40 bg-brand-soft text-[#FCA5A5]",
    PEMERINTAH: "border-[#60A5FA]/35 bg-[#3B82F6]/12 text-[#93C5FD]",
    PENGURUS: "border-[#FBBF24]/35 bg-[#F59E0B]/12 text-[#FCD34D]",
    KASIR: "border-[#4ADE80]/35 bg-[#22C55E]/12 text-[#86EFAC]",
  };
  return (
    <span
      className={`inline-flex items-center rounded-[2px] border px-2 py-0.5 text-[10px] font-bold tracking-[0.08em] uppercase ${styles[role]}`}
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
  if (!level) return <span className="text-subtle">—</span>;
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

/**
 * Logo minimalis editorial (titik merah vermilion menyala + wordmark kapital berjarak lebar,
 * mengikuti gaya header referensi _ (32).jpeg).
 */
export function KopdesLogo({ subtitle = "Panel Internal" }: { subtitle?: string | null }) {
  return (
    <div className="flex items-center gap-3">
      <span
        className="h-2.5 w-2.5 shrink-0 rounded-full bg-brand shadow-[0_0_12px_rgba(220,47,36,0.8)]"
        aria-hidden="true"
      />
      <div className="leading-none">
        <div className="text-xs font-bold tracking-[0.22em] text-white uppercase">
          KOPDES <span className="text-white/55">ID</span>
        </div>
        {subtitle ? (
          <div className="mt-1 text-[10px] font-medium tracking-[0.14em] text-muted uppercase">
            {subtitle}
          </div>
        ) : null}
      </div>
    </div>
  );
}
