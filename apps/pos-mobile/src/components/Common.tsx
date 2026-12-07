import type { StatusBukti, StatusSinkron, StatusVerifikasi } from "@kopdes/shared/enums";
import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import type { PosToast } from "../state/PosContext";
import { POPOVER_SHADOW, POS_COLORS } from "../theme";

export function formatQty(qty: number): string {
  if (Number.isInteger(qty)) return String(qty);
  return Number(qty.toFixed(3)).toString().replace(".", ",");
}

export function EditorialEyebrow({ label }: { label: string }) {
  return (
    <View className="flex-row items-center gap-2">
      <View className="h-[1.5px] w-4 bg-brand rounded-full" />
      <Text className="text-[10px] font-mono-medium uppercase tracking-widest text-ink-muted">
        {label}
      </Text>
    </View>
  );
}

export function SyncBadge({ status }: { status: StatusSinkron }) {
  const styles: Record<
    StatusSinkron,
    { bg: string; border: string; text: string; dot: string; label: string }
  > = {
    TERSINKRON: {
      bg: "bg-status-success-bg",
      border: "border-status-success-border",
      text: "text-status-success",
      dot: POS_COLORS.successDot,
      label: "Tersinkron",
    },
    MENUNGGU_SINKRON: {
      bg: "bg-status-warning-bg",
      border: "border-status-warning-border",
      text: "text-status-warning",
      dot: POS_COLORS.warningDot,
      label: "Menunggu Sinkron",
    },
    SEDANG_SINKRON: {
      bg: "bg-status-info-bg",
      border: "border-status-info-border",
      text: "text-status-info",
      dot: POS_COLORS.infoDot,
      label: "Menyinkronkan...",
    },
    GAGAL_SINKRON: {
      bg: "bg-status-danger-bg",
      border: "border-status-danger-border",
      text: "text-status-danger",
      dot: POS_COLORS.dangerDot,
      label: "Gagal Sinkron",
    },
  };
  const cfg = styles[status];
  return (
    <View
      className={`flex-row items-center gap-1.5 px-2.5 py-1 rounded-full border self-start ${cfg.bg} ${cfg.border}`}
    >
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: cfg.dot }} />
      <Text className={`text-[11px] font-sans-semibold ${cfg.text}`}>{cfg.label}</Text>
    </View>
  );
}

export function VerifikasiBuktiBadge({
  statusBukti,
  statusVerifikasi,
}: {
  statusBukti: StatusBukti;
  statusVerifikasi: StatusVerifikasi | null;
}) {
  if (statusBukti === "TANPA_BUKTI") {
    return (
      <View className="px-2.5 py-1 rounded-full bg-status-danger-bg border border-status-danger-border self-start">
        <Text className="text-[11px] font-sans-semibold text-status-danger">Tanpa Foto Nota</Text>
      </View>
    );
  }
  if (statusBukti === "MENUNGGU_UNGGAH") {
    return (
      <View className="px-2.5 py-1 rounded-full bg-status-warning-bg border border-status-warning-border self-start">
        <Text className="text-[11px] font-sans-semibold text-status-warning">
          Foto Antre Unggah
        </Text>
      </View>
    );
  }
  const map: Record<StatusVerifikasi, { bg: string; border: string; text: string; label: string }> =
    {
      VALID: {
        bg: "bg-status-success-bg",
        border: "border-status-success-border",
        text: "text-status-success",
        label: "Bukti Valid",
      },
      BELUM_DIVERIFIKASI: {
        bg: "bg-status-info-bg",
        border: "border-status-info-border",
        text: "text-status-info",
        label: "Belum Diverifikasi",
      },
      PERLU_KLARIFIKASI: {
        bg: "bg-status-warning-bg",
        border: "border-status-warning-border",
        text: "text-status-warning",
        label: "Perlu Klarifikasi",
      },
      TIDAK_VALID: {
        bg: "bg-status-danger-bg",
        border: "border-status-danger-border",
        text: "text-status-danger",
        label: "Bukti Tidak Valid",
      },
    };
  const cfg = map[statusVerifikasi ?? "BELUM_DIVERIFIKASI"];
  return (
    <View className={`px-2.5 py-1 rounded-full border self-start ${cfg.bg} ${cfg.border}`}>
      <Text className={`text-[11px] font-sans-semibold ${cfg.text}`}>{cfg.label}</Text>
    </View>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  actionLabel,
  onAction,
}: {
  icon?: ReactNode;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <View className="flex-1 items-center justify-center p-8">
      {icon && (
        <View className="w-14 h-14 rounded-2xl bg-surface-elevated border border-surface-border items-center justify-center mb-3.5">
          {icon}
        </View>
      )}
      <Text className="text-lg font-display-semibold text-ink text-center">{title}</Text>
      <Text className="text-sm font-sans text-ink-secondary text-center mt-1 max-w-sm leading-5">
        {description}
      </Text>
      {actionLabel && onAction && (
        <Pressable
          onPress={onAction}
          style={{ minHeight: 44 }}
          className="mt-5 px-6 py-2.5 rounded-full bg-ink items-center justify-center active:bg-ink-hover"
        >
          <Text className="text-sm font-sans-semibold text-ink-cream">{actionLabel}</Text>
        </Pressable>
      )}
    </View>
  );
}

export function SkeletonCardGrid({ count = 6 }: { count?: number }) {
  return (
    <View className="flex-row flex-wrap gap-3 p-1">
      {Array.from({ length: count }).map((_, idx) => (
        <View
          // biome-ignore lint/suspicious/noArrayIndexKey: static skeleton placeholders
          key={idx}
          style={{ width: "31.5%" }}
          className="bg-surface-card border border-surface-border rounded-2xl p-3.5 gap-2.5"
        >
          <View className="h-24 rounded-xl bg-surface-elevated" />
          <View className="h-4 w-3/4 rounded bg-surface-elevated" />
          <View className="h-3 w-1/2 rounded bg-surface-hairline" />
          <View className="h-9 rounded-full bg-surface-elevated mt-1" />
        </View>
      ))}
    </View>
  );
}

export function ToastBanner({ toast }: { toast: PosToast | null }) {
  if (!toast) return null;
  const tones = {
    success: {
      bg: POS_COLORS.success,
      border: "#233C20",
      dot: "#9EC297",
    },
    warning: {
      bg: POS_COLORS.warning,
      border: "#53360B",
      dot: "#E9C07B",
    },
    danger: {
      bg: POS_COLORS.danger,
      border: "#692014",
      dot: "#F1B5A9",
    },
    info: {
      bg: POS_COLORS.ink,
      border: "#101B24",
      dot: POS_COLORS.mist,
    },
  } as const;
  const palette = tones[toast.tone];
  return (
    <View
      pointerEvents="none"
      style={{ position: "absolute", bottom: 20, left: 0, right: 0, zIndex: 999 }}
      className="items-center px-6"
    >
      <View
        style={{
          backgroundColor: palette.bg,
          borderColor: palette.border,
          ...POPOVER_SHADOW,
        }}
        className="flex-row items-center gap-2.5 px-5 py-3 rounded-full border max-w-xl"
      >
        <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: palette.dot }} />
        <Text className="text-sm font-sans-medium text-ink-cream text-center">{toast.message}</Text>
      </View>
    </View>
  );
}
