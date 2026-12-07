import { formatRupiah } from "@kopdes/shared/format";
import { AlertTriangle, HardDrive, Printer } from "lucide-react-native";
import { Pressable, Text, View } from "react-native";
import { usePos } from "../state/PosContext";
import { POS_COLORS } from "../theme";
import { SyncStatusPill } from "./SyncStatusPill";

export function TopBar({
  title,
  subtitle,
  eyebrow,
}: {
  title?: string;
  subtitle?: string;
  eyebrow?: string;
}) {
  const {
    session,
    kopdesProfile,
    activeShift,
    setOpenShiftModalOpen,
    syncStatus,
    diskStatus,
    connectedPrinter,
    route,
    navigate,
  } = usePos();

  const kopdesNama = kopdesProfile?.nama ?? session?.kopdesNama ?? "Kopdeskel Merah Putih";
  const zona = kopdesProfile?.zonaWaktu ?? session?.zonaWaktu ?? "Asia/Jakarta";
  const isPrinterRoute = route === "POS-13";

  return (
    <View className="bg-surface-card border-b border-surface-border">
      <View
        style={{ paddingLeft: 24, paddingRight: 20, minHeight: 70 }}
        className="flex-row items-center justify-between py-2.5 gap-3"
      >
        {/* Kiri: Eyebrow terracotta + judul editorial Newsreader + subtitle */}
        <View className="flex-1">
          {eyebrow ? (
            <View className="flex-row items-center gap-1.5 mb-0.5">
              <View className="h-[1.5px] w-3.5 bg-brand rounded-full" />
              <Text className="text-[10px] font-mono-medium uppercase tracking-widest text-ink-muted">
                {eyebrow}
              </Text>
            </View>
          ) : null}
          <Text
            numberOfLines={1}
            className="text-[19px] font-display-semibold text-ink leading-6 tracking-tight"
          >
            {title ?? kopdesNama}
          </Text>
          <View className="flex-row items-center gap-2 flex-wrap mt-0.5">
            <Text numberOfLines={1} className="text-xs font-sans text-ink-secondary">
              {subtitle ??
                `${session?.nama ?? "Kasir"} • Perangkat ${session?.kodePerangkat ?? "TAB01"}`}
            </Text>
            {session?.isOfflineLogin && (
              <View className="px-2 py-0.5 rounded-full bg-status-warning-bg border border-status-warning-border">
                <Text className="text-[10px] font-mono-medium text-status-warning">
                  SESI OFFLINE
                </Text>
              </View>
            )}
          </View>
        </View>

        {/* Kanan: Shift badge + Printer 58mm + Sync Status Pill (EI-UI-05) */}
        <View className="flex-row items-center gap-2">
          {activeShift ? (
            <Pressable
              onPress={() => navigate("POS-12")}
              style={{ minHeight: 38 }}
              className="px-3.5 py-1.5 rounded-full bg-surface-elevated border border-surface-border flex-row items-center gap-1.5 active:opacity-80"
            >
              <View
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: 4,
                  backgroundColor: POS_COLORS.successDot,
                }}
              />
              <Text className="text-xs font-sans-semibold text-ink">
                Kas: {formatRupiah(activeShift.kasEkspektasi)}
              </Text>
            </Pressable>
          ) : (
            <Pressable
              onPress={() => setOpenShiftModalOpen(true)}
              style={{ minHeight: 38 }}
              className="px-3.5 py-1.5 rounded-full bg-status-warning-bg border border-status-warning-border flex-row items-center gap-1.5 active:opacity-80"
            >
              <AlertTriangle size={14} color={POS_COLORS.warning} />
              <Text className="text-xs font-sans-semibold text-status-warning">Buka Shift</Text>
            </Pressable>
          )}

          <Pressable
            onPress={() => navigate("POS-13")}
            style={{ minHeight: 38 }}
            className={`px-3 py-1.5 rounded-full border flex-row items-center gap-1.5 active:opacity-80 ${
              isPrinterRoute
                ? "bg-ink border-ink"
                : connectedPrinter
                  ? "bg-status-success-bg border-status-success-border"
                  : "bg-surface-bg border-surface-border"
            }`}
          >
            <Printer
              size={14}
              color={
                isPrinterRoute
                  ? POS_COLORS.inkCream
                  : connectedPrinter
                    ? POS_COLORS.success
                    : POS_COLORS.inkSecondary
              }
            />
            <Text
              className={`text-xs font-sans-semibold ${
                isPrinterRoute
                  ? "text-ink-cream"
                  : connectedPrinter
                    ? "text-status-success"
                    : "text-ink-secondary"
              }`}
            >
              {connectedPrinter ? "58mm Siap" : "Printer"}
            </Text>
          </Pressable>

          <SyncStatusPill status={syncStatus} zonaWaktu={zona} onPress={() => navigate("POS-11")} />
        </View>
      </View>

      {/* Banner peringatan kapasitas penyimpanan tablet (<200MB kuning / <100MB merah blokir) */}
      {diskStatus.level !== "OK" && diskStatus.message && (
        <Pressable
          onPress={() => navigate("POS-11")}
          className={`flex-row items-center justify-between px-5 py-2 border-t ${
            diskStatus.level === "BLOCKED"
              ? "bg-status-danger-bg border-status-danger-border"
              : "bg-status-warning-bg border-status-warning-border"
          }`}
        >
          <View className="flex-row items-center gap-2 flex-1">
            <HardDrive
              size={15}
              color={diskStatus.level === "BLOCKED" ? POS_COLORS.danger : POS_COLORS.warning}
            />
            <Text
              className={`text-xs font-sans-medium flex-1 ${
                diskStatus.level === "BLOCKED" ? "text-status-danger" : "text-status-warning"
              }`}
            >
              {diskStatus.message}
            </Text>
          </View>
          <Text
            className={`text-xs font-sans-bold ml-3 underline ${
              diskStatus.level === "BLOCKED" ? "text-status-danger" : "text-status-warning"
            }`}
          >
            Kelola Ruang
          </Text>
        </Pressable>
      )}
    </View>
  );
}
