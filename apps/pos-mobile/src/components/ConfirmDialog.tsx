import { X } from "lucide-react-native";
import type { ReactNode } from "react";
import { Modal, Pressable, Text, View } from "react-native";
import { POPOVER_SHADOW, POS_COLORS } from "../theme";

export interface ConfirmDialogMetric {
  label: string;
  value: string;
  tone?: "default" | "success" | "warning" | "danger" | "brand";
}

export interface ConfirmDialogProps {
  visible: boolean;
  tone?: "default" | "warning" | "danger" | "success";
  eyebrow?: string;
  title: string;
  description?: string;
  icon?: ReactNode;
  metrics?: readonly ConfirmDialogMetric[];
  notice?: {
    tone: "info" | "warning" | "danger" | "success";
    text: string;
  };
  cancelLabel?: string;
  secondaryLabel?: string;
  confirmLabel: string;
  confirmTone?: "ink" | "brand";
  onCancel: () => void;
  onSecondary?: () => void;
  onConfirm: () => void;
}

/**
 * Dialog konfirmasi kustom bergaya *Fieldnote Nusantara* — menggantikan seluruh native `Alert.alert`
 * agar seragam dengan palet krem kertas hangat, font `Newsreader` + `Plus Jakarta Sans` + `IBM Plex Mono`,
 * serta tombol pill sentuh >= 46 dp.
 */
export function ConfirmDialog({
  visible,
  tone = "default",
  eyebrow,
  title,
  description,
  icon,
  metrics,
  notice,
  cancelLabel = "Batal",
  secondaryLabel,
  confirmLabel,
  confirmTone = "ink",
  onCancel,
  onSecondary,
  onConfirm,
}: ConfirmDialogProps) {
  const headerTone = {
    default: {
      bg: POS_COLORS.elevated,
      border: POS_COLORS.border,
      iconBg: POS_COLORS.card,
      iconBorder: POS_COLORS.borderStrong,
      eyebrow: POS_COLORS.inkMuted,
    },
    warning: {
      bg: POS_COLORS.warningBg,
      border: POS_COLORS.warningBorder,
      iconBg: POS_COLORS.card,
      iconBorder: POS_COLORS.warningBorder,
      eyebrow: POS_COLORS.warning,
    },
    danger: {
      bg: POS_COLORS.dangerBg,
      border: POS_COLORS.dangerBorder,
      iconBg: POS_COLORS.card,
      iconBorder: POS_COLORS.dangerBorder,
      eyebrow: POS_COLORS.danger,
    },
    success: {
      bg: POS_COLORS.successBg,
      border: POS_COLORS.successBorder,
      iconBg: POS_COLORS.card,
      iconBorder: POS_COLORS.successBorder,
      eyebrow: POS_COLORS.success,
    },
  }[tone];

  const metricColor = (t: ConfirmDialogMetric["tone"]) => {
    switch (t) {
      case "success":
        return "text-status-success";
      case "warning":
        return "text-status-warning";
      case "danger":
        return "text-status-danger";
      case "brand":
        return "text-brand";
      default:
        return "text-ink";
    }
  };

  const noticeStyle = notice
    ? {
        info: "bg-status-info-bg border-status-info-border text-status-info",
        warning: "bg-status-warning-bg border-status-warning-border text-status-warning",
        danger: "bg-status-danger-bg border-status-danger-border text-status-danger",
        success: "bg-status-success-bg border-status-success-border text-status-success",
      }[notice.tone]
    : "";

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <Pressable
        onPress={onCancel}
        style={{
          flex: 1,
          backgroundColor: "rgba(26, 41, 53, 0.48)",
          alignItems: "center",
          justifyContent: "center",
          padding: 24,
        }}
      >
        <Pressable
          onPress={(e) => e.stopPropagation()}
          style={{
            width: "100%",
            maxWidth: 460,
            borderRadius: 24,
            borderWidth: 1,
            borderColor: POS_COLORS.border,
            backgroundColor: POS_COLORS.card,
            overflow: "hidden",
            ...POPOVER_SHADOW,
          }}
        >
          {/* Header Editorial */}
          <View
            style={{
              backgroundColor: headerTone.bg,
              borderBottomWidth: 1,
              borderBottomColor: headerTone.border,
              paddingHorizontal: 22,
              paddingVertical: 16,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12, flex: 1 }}>
              {icon ? (
                <View
                  style={{
                    width: 42,
                    height: 42,
                    borderRadius: 14,
                    backgroundColor: headerTone.iconBg,
                    borderWidth: 1,
                    borderColor: headerTone.iconBorder,
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0,
                  }}
                >
                  {icon}
                </View>
              ) : null}
              <View style={{ flex: 1, minWidth: 0 }}>
                {eyebrow ? (
                  <Text
                    numberOfLines={1}
                    style={{ color: headerTone.eyebrow }}
                    className="text-[10px] font-mono-semibold uppercase tracking-widest"
                  >
                    {eyebrow}
                  </Text>
                ) : null}
                <Text
                  numberOfLines={2}
                  className="text-xl font-display-semibold text-ink leading-6 mt-0.5"
                >
                  {title}
                </Text>
              </View>
            </View>

            <Pressable
              onPress={onCancel}
              accessibilityLabel="Tutup dialog"
              style={{
                width: 34,
                height: 34,
                borderRadius: 17,
                backgroundColor: POS_COLORS.card,
                borderWidth: 1,
                borderColor: POS_COLORS.border,
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
              }}
              className="active:opacity-75"
            >
              <X size={16} color={POS_COLORS.inkSecondary} />
            </Pressable>
          </View>

          {/* Body */}
          <View style={{ padding: 22, gap: 14 }}>
            {metrics && metrics.length > 0 ? (
              <View className="bg-surface-bg border border-surface-border rounded-2xl overflow-hidden divide-y divide-surface-hairline">
                {metrics.map((m) => (
                  <View
                    key={m.label}
                    className="flex-row items-center justify-between px-4 py-3 gap-3"
                  >
                    <Text className="text-xs font-sans text-ink-secondary">{m.label}</Text>
                    <Text className={`text-sm font-mono-semibold ${metricColor(m.tone)}`}>
                      {m.value}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}

            {description ? (
              <Text className="text-sm font-sans text-ink-secondary leading-5">{description}</Text>
            ) : null}

            {notice ? (
              <View className={`rounded-xl border px-3.5 py-2.5 ${noticeStyle}`}>
                <Text className="text-xs font-sans-medium leading-4">{notice.text}</Text>
              </View>
            ) : null}

            {/* Aksi Pill */}
            <View className="flex-row items-center gap-2.5 pt-1">
              <Pressable
                onPress={onCancel}
                style={{ minHeight: 46, paddingHorizontal: 18 }}
                className={`${secondaryLabel ? "" : "flex-1"} rounded-full border border-surface-strong bg-surface-bg items-center justify-center active:bg-surface-elevated`}
              >
                <Text className="text-sm font-sans-semibold text-ink-secondary">{cancelLabel}</Text>
              </Pressable>

              {secondaryLabel && onSecondary ? (
                <Pressable
                  onPress={onSecondary}
                  style={{ minHeight: 46, paddingHorizontal: 16 }}
                  className="flex-1 rounded-full border border-surface-strong bg-surface-elevated items-center justify-center active:bg-surface-void"
                >
                  <Text numberOfLines={1} className="text-xs font-sans-semibold text-ink">
                    {secondaryLabel}
                  </Text>
                </Pressable>
              ) : null}

              <Pressable
                onPress={onConfirm}
                style={{ minHeight: 46, paddingHorizontal: 18 }}
                className={`flex-1 rounded-full items-center justify-center ${
                  confirmTone === "brand"
                    ? "bg-brand active:bg-brand-hover"
                    : "bg-ink active:bg-ink-hover"
                }`}
              >
                <Text numberOfLines={1} className="text-sm font-sans-bold text-ink-cream">
                  {confirmLabel}
                </Text>
              </Pressable>
            </View>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
