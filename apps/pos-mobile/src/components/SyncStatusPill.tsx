import type { ZonaWaktu } from "@kopdes/shared/enums";
import { AlertCircle, CloudOff, RefreshCw, Wifi } from "lucide-react-native";
import { Pressable, Text, View } from "react-native";
import { POS_COLORS } from "../theme";
import type { SyncStatusSnapshot } from "../types";

function formatShortTime(iso: string | null, zona: ZonaWaktu): string {
  if (!iso) return "";
  try {
    const d = new Date(iso);
    const t = new Intl.DateTimeFormat("id-ID", {
      timeZone: zona,
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    })
      .format(d)
      .replace(".", ":");
    return ` • ${t}`;
  } catch {
    return "";
  }
}

/**
 * Komponen global wajib `EI-UI-05` (`UI_SCREENS.md` §1) bergaya *Fieldnote Nusantara*:
 * - Online • Siap Sinkron / Tersinkron • HH:mm
 * - Offline • N antre
 * - Menyinkronkan (x/N)...
 * - N gagal sinkron
 */
export function SyncStatusPill({
  status,
  zonaWaktu = "Asia/Jakarta",
  onPress,
}: {
  status: SyncStatusSnapshot;
  zonaWaktu?: ZonaWaktu;
  onPress?: () => void;
}) {
  const totalPending = status.pendingOutboxCount + status.pendingPhotoCount;
  const totalFailed = status.failedOutboxCount + status.failedPhotoCount;

  let containerClass = "bg-status-success-bg border-status-success-border";
  let textClass = "text-status-success";
  let dotColor: string = POS_COLORS.successDot;
  let label = status.lastSyncAt
    ? `Tersinkron${formatShortTime(status.lastSyncAt, zonaWaktu)}`
    : "Online • Siap Sinkron";
  let icon = <Wifi size={14} color={POS_COLORS.success} />;

  if (status.isSyncing) {
    containerClass = "bg-status-info-bg border-status-info-border";
    textClass = "text-status-info";
    dotColor = POS_COLORS.infoDot;
    label =
      status.progressTotal > 0
        ? `Menyinkronkan (${status.progressCurrent}/${status.progressTotal})...`
        : "Menyinkronkan...";
    icon = <RefreshCw size={14} color={POS_COLORS.info} />;
  } else if (status.requiresRelogin) {
    containerClass = "bg-status-danger-bg border-status-danger-border";
    textClass = "text-status-danger";
    dotColor = POS_COLORS.dangerDot;
    label = "Login Ulang Diperlukan";
    icon = <AlertCircle size={14} color={POS_COLORS.danger} />;
  } else if (totalFailed > 0) {
    containerClass = "bg-status-danger-bg border-status-danger-border";
    textClass = "text-status-danger";
    dotColor = POS_COLORS.dangerDot;
    label = `${totalFailed} gagal sinkron`;
    icon = <AlertCircle size={14} color={POS_COLORS.danger} />;
  } else if (!status.isOnline) {
    containerClass = "bg-status-warning-bg border-status-warning-border";
    textClass = "text-status-warning";
    dotColor = POS_COLORS.warningDot;
    label = totalPending > 0 ? `Offline • ${totalPending} antre` : "Offline • Mode Lokal";
    icon = <CloudOff size={14} color={POS_COLORS.warning} />;
  } else if (totalPending > 0) {
    containerClass = "bg-status-warning-bg border-status-warning-border";
    textClass = "text-status-warning";
    dotColor = POS_COLORS.warningDot;
    label = `Online • ${totalPending} menunggu`;
    icon = <RefreshCw size={14} color={POS_COLORS.warning} />;
  }

  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      style={{ minHeight: 38 }}
      className={`flex-row items-center gap-2 px-3.5 py-1.5 rounded-full border active:opacity-80 ${containerClass}`}
    >
      <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: dotColor }} />
      {icon}
      <Text className={`text-xs font-sans-semibold ${textClass}`}>{label}</Text>
    </Pressable>
  );
}
