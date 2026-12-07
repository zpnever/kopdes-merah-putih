import { formatTanggalKopdes } from "@kopdes/shared/format";
import {
  CheckCircle2,
  CloudOff,
  Database,
  HardDrive,
  ImageIcon,
  RefreshCw,
  RotateCcw,
  Trash2,
  Wifi,
} from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";
import { EmptyState, SyncBadge } from "../components/Common";
import { TopBar } from "../components/TopBar";
import { usePos } from "../state/PosContext";
import { POS_COLORS, SOFT_CARD_SHADOW } from "../theme";

const ENTITY_LABELS: Record<string, string> = {
  SESI_BUKA: "Buka Shift",
  SESI_TUTUP: "Tutup Shift",
  PENJUALAN: "Penjualan POS",
  VOID: "Void Penjualan",
  PEMBELIAN: "Barang Masuk",
  OPNAME: "Stok Opname",
};

/**
 * `POS-11` — Status & Antrean Sinkronisasi (`UC-09`, `FR-POS-11`).
 */
export function SyncQueueScreen() {
  const {
    syncStatus,
    diskStatus,
    outboxList,
    photoQueueList,
    kopdesProfile,
    session,
    triggerSync,
    retryOutboxSeq,
    retryAllFailed,
    retryPhotoId,
    cleanPhotoCache,
  } = usePos();

  const [tab, setTab] = useState<"OUTBOX" | "PHOTO">("OUTBOX");
  const [cleaning, setCleaning] = useState(false);

  const zona = kopdesProfile?.zonaWaktu ?? session?.zonaWaktu ?? "Asia/Jakarta";

  const handleCleanCache = async () => {
    setCleaning(true);
    try {
      await cleanPhotoCache();
    } finally {
      setCleaning(false);
    }
  };

  return (
    <View className="flex-1 bg-surface-bg">
      <TopBar
        eyebrow="Offline-First"
        title="Status & antrean sinkronisasi"
        subtitle="Pengiriman berurutan (FIFO) & idempoten — 0% transaksi ganda"
      />

      <View className="flex-1 p-5 gap-4">
        {/* Ringkasan 4 kartu status */}
        <View className="flex-row gap-3">
          <View
            className={`flex-1 rounded-2xl border p-4 ${
              syncStatus.isOnline
                ? "bg-status-success-bg border-status-success-border"
                : "bg-status-warning-bg border-status-warning-border"
            }`}
          >
            <View className="flex-row items-center gap-1.5">
              {syncStatus.isOnline ? (
                <Wifi size={15} color={POS_COLORS.success} />
              ) : (
                <CloudOff size={15} color={POS_COLORS.warning} />
              )}
              <Text className="text-[10px] font-mono uppercase tracking-wider text-ink-secondary">
                Koneksi
              </Text>
            </View>
            <Text
              className={`text-xl font-display-semibold mt-1 ${
                syncStatus.isOnline ? "text-status-success" : "text-status-warning"
              }`}
            >
              {syncStatus.isOnline ? "Online" : "Offline (Lokal)"}
            </Text>
            <Text className="text-[10px] font-mono text-ink-muted mt-1">
              {syncStatus.lastSyncAt
                ? formatTanggalKopdes(syncStatus.lastSyncAt, zona, true)
                : "Belum pernah sinkron"}
            </Text>
          </View>

          <View
            style={SOFT_CARD_SHADOW}
            className="flex-1 bg-surface-card border border-surface-border rounded-2xl p-4"
          >
            <Text className="text-[10px] font-mono uppercase tracking-wider text-ink-muted">
              Antrean Transaksi
            </Text>
            <Text className="text-3xl font-display-semibold text-ink mt-1">
              {syncStatus.pendingOutboxCount}
            </Text>
            <Text className="text-[10px] font-mono-medium text-status-danger mt-0.5">
              {syncStatus.failedOutboxCount} gagal sinkron
            </Text>
          </View>

          <View
            style={SOFT_CARD_SHADOW}
            className="flex-1 bg-surface-card border border-surface-border rounded-2xl p-4"
          >
            <Text className="text-[10px] font-mono uppercase tracking-wider text-ink-muted">
              Antrean Foto Nota
            </Text>
            <Text className="text-3xl font-display-semibold text-ink mt-1">
              {syncStatus.pendingPhotoCount}
            </Text>
            <Text className="text-[10px] font-mono-medium text-status-danger mt-0.5">
              {syncStatus.failedPhotoCount} gagal unggah
            </Text>
          </View>

          <View
            style={diskStatus.level === "OK" ? SOFT_CARD_SHADOW : undefined}
            className={`flex-1 rounded-2xl border p-4 ${
              diskStatus.level === "BLOCKED"
                ? "bg-status-danger-bg border-status-danger-border"
                : diskStatus.level === "WARNING"
                  ? "bg-status-warning-bg border-status-warning-border"
                  : "bg-surface-card border-surface-border"
            }`}
          >
            <View className="flex-row items-center gap-1.5">
              <HardDrive
                size={14}
                color={
                  diskStatus.level === "BLOCKED"
                    ? POS_COLORS.danger
                    : diskStatus.level === "WARNING"
                      ? POS_COLORS.warning
                      : POS_COLORS.inkSecondary
                }
              />
              <Text className="text-[10px] font-mono uppercase tracking-wider text-ink-muted">
                Ruang Tablet
              </Text>
            </View>
            <Text className="text-2xl font-display-semibold text-ink mt-1">
              {diskStatus.freeMb !== null
                ? `${diskStatus.freeMb.toLocaleString("id-ID")} MB`
                : "Aman"}
            </Text>
            <Text className="text-[10px] font-sans text-ink-muted mt-0.5">
              {diskStatus.level === "BLOCKED"
                ? "Diblokir (<100 MB)"
                : diskStatus.level === "WARNING"
                  ? "Hampir penuh (<200 MB)"
                  : "Peringatan <200 MB • Blokir <100 MB"}
            </Text>
          </View>
        </View>

        {/* Tombol aksi sinkronisasi */}
        <View className="flex-row items-center justify-between flex-wrap gap-2.5">
          <View className="flex-row gap-2.5 flex-wrap">
            <Pressable
              disabled={syncStatus.isSyncing}
              onPress={() => void triggerSync()}
              style={{ minHeight: 46 }}
              className={`px-5 rounded-full flex-row items-center gap-2 ${
                syncStatus.isSyncing ? "bg-surface-strong" : "bg-ink active:bg-ink-hover"
              }`}
            >
              {syncStatus.isSyncing ? (
                <ActivityIndicator size="small" color={POS_COLORS.inkCream} />
              ) : (
                <RefreshCw size={15} color={POS_COLORS.inkCream} />
              )}
              <Text className="text-xs font-sans-bold text-ink-cream">
                {syncStatus.isSyncing ? "Menyinkronkan..." : "Sinkronkan Sekarang"}
              </Text>
            </Pressable>

            <Pressable
              disabled={syncStatus.isSyncing}
              onPress={() => void triggerSync({ forceFullMaster: true })}
              style={{ minHeight: 46 }}
              className="px-4 rounded-full bg-surface-card border border-surface-strong flex-row items-center gap-2 active:bg-surface-elevated"
            >
              <Database size={14} color={POS_COLORS.ink} />
              <Text className="text-xs font-sans-semibold text-ink">Muat Ulang Data Master</Text>
            </Pressable>

            {syncStatus.failedOutboxCount > 0 && (
              <Pressable
                disabled={syncStatus.isSyncing}
                onPress={() => void retryAllFailed()}
                style={{ minHeight: 46 }}
                className="px-4 rounded-full bg-status-danger-bg border border-status-danger-border flex-row items-center gap-1.5 active:opacity-80"
              >
                <RotateCcw size={14} color={POS_COLORS.danger} />
                <Text className="text-xs font-sans-semibold text-status-danger">
                  Kirim Ulang Gagal ({syncStatus.failedOutboxCount})
                </Text>
              </Pressable>
            )}
          </View>

          <Pressable
            disabled={cleaning}
            onPress={() => void handleCleanCache()}
            style={{ minHeight: 42 }}
            className="px-3.5 rounded-full bg-surface-elevated border border-surface-border flex-row items-center gap-1.5 active:bg-surface-void"
          >
            <Trash2 size={13} color={POS_COLORS.inkSecondary} />
            <Text className="text-xs font-sans-medium text-ink-secondary">
              {cleaning ? "Membersihkan..." : "Bersihkan Cache Foto"}
            </Text>
          </Pressable>
        </View>

        {syncStatus.lastError && (
          <View className="bg-status-danger-bg border border-status-danger-border rounded-xl px-4 py-2.5">
            <Text className="text-xs font-sans-semibold text-status-danger">
              {syncStatus.lastError}
            </Text>
          </View>
        )}

        {/* Tab switcher */}
        <View className="flex-row bg-surface-card border border-surface-border rounded-full p-1 gap-1 self-start">
          <Pressable
            onPress={() => setTab("OUTBOX")}
            style={{ minHeight: 36 }}
            className={`px-4 rounded-full items-center justify-center ${
              tab === "OUTBOX" ? "bg-ink" : ""
            }`}
          >
            <Text
              className={`text-xs font-sans-semibold ${
                tab === "OUTBOX" ? "text-ink-cream" : "text-ink-secondary"
              }`}
            >
              Antrean Transaksi ({outboxList.length})
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setTab("PHOTO")}
            style={{ minHeight: 36 }}
            className={`px-4 rounded-full items-center justify-center ${
              tab === "PHOTO" ? "bg-ink" : ""
            }`}
          >
            <Text
              className={`text-xs font-sans-semibold ${
                tab === "PHOTO" ? "text-ink-cream" : "text-ink-secondary"
              }`}
            >
              Antrean Foto Nota ({photoQueueList.length})
            </Text>
          </Pressable>
        </View>

        {/* List Outbox / Photo Queue */}
        <View
          style={SOFT_CARD_SHADOW}
          className="flex-1 bg-surface-card border border-surface-border rounded-2xl overflow-hidden"
        >
          {tab === "OUTBOX" ? (
            outboxList.length === 0 ? (
              <EmptyState
                icon={<CheckCircle2 size={26} color={POS_COLORS.success} />}
                title="Antrean transaksi kosong"
                description="Semua transaksi penjualan, barang masuk, opname, dan sesi kasir sudah bersih."
              />
            ) : (
              <ScrollView className="flex-1 p-4" contentContainerStyle={{ gap: 8 }}>
                {outboxList.map((row) => (
                  <View
                    key={row.seq}
                    className="border border-surface-border bg-surface-bg/70 rounded-xl p-3.5 flex-row items-center justify-between gap-3"
                  >
                    <View className="flex-1 gap-1">
                      <View className="flex-row items-center gap-2 flex-wrap">
                        <Text className="text-[11px] font-mono-semibold text-ink-muted">
                          #{row.seq}
                        </Text>
                        <Text className="text-xs font-sans-semibold text-ink">
                          {ENTITY_LABELS[row.entityType] ?? row.entityType}
                        </Text>
                        <SyncBadge status={row.status} />
                        {row.retryCount > 0 && (
                          <Text className="text-[10px] font-mono text-ink-muted">
                            Percobaan: {row.retryCount}×
                          </Text>
                        )}
                      </View>
                      <Text className="text-xs font-mono text-ink-secondary">
                        {row.idempotencyKey}
                      </Text>
                      <Text className="text-[10px] font-sans text-ink-muted">
                        Dibuat: {formatTanggalKopdes(new Date(row.createdAt), zona, true)}
                      </Text>
                      {row.lastError && (
                        <Text className="text-xs font-sans-semibold text-status-danger mt-0.5">
                          {row.lastError}
                        </Text>
                      )}
                    </View>

                    {row.status !== "TERSINKRON" && (
                      <Pressable
                        disabled={syncStatus.isSyncing}
                        onPress={() => void retryOutboxSeq(row.seq)}
                        style={{ minHeight: 38 }}
                        className="px-3.5 rounded-full bg-brand-soft border border-brand-border flex-row items-center gap-1.5 active:opacity-80"
                      >
                        <RotateCcw size={12} color={POS_COLORS.brand} />
                        <Text className="text-xs font-sans-semibold text-brand">Kirim Ulang</Text>
                      </Pressable>
                    )}
                  </View>
                ))}
              </ScrollView>
            )
          ) : photoQueueList.length === 0 ? (
            <EmptyState
              icon={<ImageIcon size={26} color={POS_COLORS.success} />}
              title="Antrean foto nota kosong"
              description="Foto nota barang masuk yang Anda potret akan antre dan terunggah otomatis di sini."
            />
          ) : (
            <ScrollView className="flex-1 p-4" contentContainerStyle={{ gap: 8 }}>
              {photoQueueList.map((row) => (
                <View
                  key={row.id}
                  className="border border-surface-border bg-surface-bg/70 rounded-xl p-3.5 flex-row items-center justify-between gap-3"
                >
                  <View className="flex-1 gap-1">
                    <View className="flex-row items-center gap-2 flex-wrap">
                      <Text className="text-xs font-sans-semibold text-ink">
                        {row.originalFilename}
                      </Text>
                      <SyncBadge status={row.status} />
                      {row.sizeBytes > 0 && (
                        <Text className="text-[10px] font-mono text-ink-muted">
                          {Math.max(1, Math.round(row.sizeBytes / 1024))} KB
                        </Text>
                      )}
                      {row.retryCount > 0 && (
                        <Text className="text-[10px] font-mono text-ink-muted">
                          Percobaan: {row.retryCount}×
                        </Text>
                      )}
                    </View>
                    <Text className="text-[11px] font-mono text-ink-secondary">
                      Pembelian ID: {row.pembelianId}
                    </Text>
                    {row.lastError && (
                      <Text className="text-xs font-sans-semibold text-status-danger">
                        {row.lastError}
                      </Text>
                    )}
                  </View>

                  {row.status !== "TERSINKRON" && (
                    <Pressable
                      disabled={syncStatus.isSyncing}
                      onPress={() => void retryPhotoId(row.id)}
                      style={{ minHeight: 38 }}
                      className="px-3.5 rounded-full bg-brand-soft border border-brand-border flex-row items-center gap-1.5"
                    >
                      <RotateCcw size={12} color={POS_COLORS.brand} />
                      <Text className="text-xs font-sans-semibold text-brand">Kirim Ulang</Text>
                    </Pressable>
                  )}
                </View>
              ))}
            </ScrollView>
          )}
        </View>
      </View>
    </View>
  );
}
