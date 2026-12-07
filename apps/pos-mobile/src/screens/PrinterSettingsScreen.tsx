import {
  Bluetooth,
  CheckCircle2,
  Printer,
  RefreshCw,
  Server,
  Tablet,
  Unplug,
} from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { EditorialEyebrow } from "../components/Common";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { TopBar } from "../components/TopBar";
import { POS_APP_VERSION, resolvePublicWebBaseUrl } from "../config";
import { usePos } from "../state/PosContext";
import { POS_COLORS, SOFT_CARD_SHADOW } from "../theme";
import type { ThermalPrinterDevice } from "../types";

/**
 * `POS-13` — Layar khusus Printer Bluetooth Thermal 58mm & Koneksi Perangkat (`EI-HW-02`).
 * Dipisah bersih dari Profil/Ganti Kata Sandi (`POS-14`) dan Panduan Kasir (`POS-15`).
 */
export function PrinterSettingsScreen() {
  const {
    session,
    kopdesProfile,
    apiBaseUrl,
    updateApiBaseUrl,
    printer,
    connectedPrinter,
    connectPrinter,
    disconnectPrinter,
    showToast,
  } = usePos();

  const [scanning, setScanning] = useState(false);
  const [devices, setDevices] = useState<ThermalPrinterDevice[]>([]);
  const [testingPrint, setTestingPrint] = useState(false);
  const [urlInput, setUrlInput] = useState(apiBaseUrl);
  const [disconnectConfirmOpen, setDisconnectConfirmOpen] = useState(false);

  const handleScan = async () => {
    setScanning(true);
    try {
      const list = await printer.scanDevices();
      setDevices(list);
      showToast("info", `Ditemukan ${list.length} perangkat printer.`);
    } finally {
      setScanning(false);
    }
  };

  const handleTestPrint = async () => {
    setTestingPrint(true);
    try {
      const res = await printer.printTestPage(
        kopdesProfile?.nama ?? session?.kopdesNama ?? "Kopdes Merah Putih",
        session?.kodePerangkat ?? "TAB01",
        resolvePublicWebBaseUrl(kopdesProfile?.publicWebBaseUrl),
      );
      showToast(res.ok ? "success" : "warning", res.message);
    } finally {
      setTestingPrint(false);
    }
  };

  const handleSaveUrl = async () => {
    const clean = urlInput.trim();
    if (!clean.startsWith("http://") && !clean.startsWith("https://")) {
      showToast("warning", "Alamat API harus diawali http:// atau https://");
      return;
    }
    await updateApiBaseUrl(clean);
    showToast("success", "Alamat server API diperbarui.");
  };

  return (
    <View className="flex-1 bg-surface-bg">
      <TopBar
        eyebrow="Perangkat Keras"
        title="Printer Bluetooth 58mm"
        subtitle="Hubungkan printer struk thermal ESC/POS & kelola koneksi perangkat tablet"
      />

      <ScrollView className="flex-1" contentContainerStyle={{ padding: 20, gap: 16 }}>
        <View className="flex-row gap-4 items-start">
          {/* Kiri (60%): Printer Bluetooth Thermal 58mm */}
          <View
            style={{ flex: 1.35, ...SOFT_CARD_SHADOW }}
            className="bg-surface-card border border-surface-border rounded-2xl p-5 gap-4"
          >
            <View className="flex-row items-start justify-between gap-3">
              <View className="flex-1">
                <EditorialEyebrow label="ESC/POS 58MM" />
                <Text className="text-xl font-display-semibold text-ink mt-1">
                  Printer struk thermal
                </Text>
                <Text className="text-xs font-sans text-ink-secondary mt-0.5 leading-4">
                  Cetak struk 32 karakter otomatis via Bluetooth Classic. Jika printer belum
                  terpasang, transaksi tetap berjalan dengan ekspor PDF / WhatsApp.
                </Text>
              </View>
              <View
                className={`px-3 py-1 rounded-full border ${
                  connectedPrinter
                    ? "bg-status-success-bg border-status-success-border"
                    : "bg-surface-elevated border-surface-border"
                }`}
              >
                <Text
                  className={`text-[10px] font-mono-semibold uppercase ${
                    connectedPrinter ? "text-status-success" : "text-ink-muted"
                  }`}
                >
                  {connectedPrinter ? "Terhubung" : "Belum Terhubung"}
                </Text>
              </View>
            </View>

            {/* Status printer aktif */}
            {connectedPrinter ? (
              <View className="bg-status-success-bg border border-status-success-border rounded-xl p-4 flex-row items-center justify-between gap-3">
                <View className="flex-row items-center gap-3 flex-1">
                  <View className="w-10 h-10 rounded-xl bg-surface-card border border-status-success-border items-center justify-center">
                    <CheckCircle2 size={20} color={POS_COLORS.success} />
                  </View>
                  <View className="flex-1">
                    <Text className="text-sm font-sans-semibold text-status-success">
                      {connectedPrinter.name}
                    </Text>
                    <Text className="text-[11px] font-mono text-status-success/80 mt-0.5">
                      {connectedPrinter.address} •{" "}
                      {connectedPrinter.type === "SIMULATOR"
                        ? "Mode Simulator / Preview"
                        : "Bluetooth Classic"}
                    </Text>
                  </View>
                </View>

                <Pressable
                  onPress={() => setDisconnectConfirmOpen(true)}
                  style={{ minHeight: 40 }}
                  className="px-3.5 py-2 rounded-full bg-surface-card border border-status-danger-border flex-row items-center gap-1.5 active:bg-status-danger-bg"
                >
                  <Unplug size={14} color={POS_COLORS.danger} />
                  <Text className="text-xs font-sans-semibold text-status-danger">Putuskan</Text>
                </Pressable>
              </View>
            ) : (
              <View className="bg-surface-elevated border border-dashed border-surface-strong rounded-xl p-4 flex-row items-center gap-3">
                <View className="w-10 h-10 rounded-xl bg-surface-card border border-surface-border items-center justify-center">
                  <Bluetooth size={18} color={POS_COLORS.inkMuted} />
                </View>
                <View className="flex-1">
                  <Text className="text-xs font-sans-semibold text-ink">
                    Belum ada printer terhubung
                  </Text>
                  <Text className="text-[11px] font-sans text-ink-secondary mt-0.5">
                    Nyalakan printer thermal 58mm, pastikan Bluetooth tablet aktif, lalu ketuk
                    Pindai Printer di bawah.
                  </Text>
                </View>
              </View>
            )}

            {/* Tombol Pindai & Tes Cetak */}
            <View className="flex-row gap-2.5">
              <Pressable
                disabled={scanning}
                onPress={() => void handleScan()}
                style={{ minHeight: 48 }}
                className="flex-1 rounded-full bg-ink flex-row items-center justify-center gap-2 active:bg-ink-hover"
              >
                {scanning ? (
                  <ActivityIndicator size="small" color={POS_COLORS.inkCream} />
                ) : (
                  <RefreshCw size={15} color={POS_COLORS.inkCream} />
                )}
                <Text className="text-sm font-sans-semibold text-ink-cream">
                  {scanning ? "Memindai Bluetooth..." : "Pindai Printer"}
                </Text>
              </Pressable>

              <Pressable
                disabled={!connectedPrinter || testingPrint}
                onPress={() => void handleTestPrint()}
                style={{ minHeight: 48 }}
                className={`px-5 rounded-full border flex-row items-center justify-center gap-2 ${
                  connectedPrinter
                    ? "bg-surface-bg border-surface-strong active:bg-surface-elevated"
                    : "bg-surface-elevated/60 border-surface-border opacity-55"
                }`}
              >
                {testingPrint ? (
                  <ActivityIndicator size="small" color={POS_COLORS.ink} />
                ) : (
                  <Printer size={15} color={POS_COLORS.ink} />
                )}
                <Text className="text-sm font-sans-semibold text-ink">Tes Cetak</Text>
              </Pressable>
            </View>

            {/* Daftar perangkat hasil pindai */}
            {devices.length > 0 && (
              <View className="gap-2 pt-2 border-t border-surface-hairline">
                <Text className="text-[10px] font-mono-medium uppercase tracking-widest text-ink-muted">
                  Perangkat Ditemukan ({devices.length})
                </Text>
                {devices.map((dev) => {
                  const isActive = connectedPrinter?.id === dev.id;
                  return (
                    <View
                      key={dev.id}
                      className="flex-row items-center justify-between bg-surface-bg border border-surface-border rounded-xl px-4 py-3"
                    >
                      <View className="flex-row items-center gap-3 flex-1 pr-3">
                        <Printer size={17} color={isActive ? POS_COLORS.brand : POS_COLORS.ink} />
                        <View className="flex-1">
                          <Text className="text-xs font-sans-semibold text-ink">{dev.name}</Text>
                          <Text className="text-[10px] font-mono text-ink-muted mt-0.5">
                            {dev.address} •{" "}
                            {dev.type === "SIMULATOR" ? "Simulator" : "Bluetooth Classic"}
                          </Text>
                        </View>
                      </View>
                      <Pressable
                        disabled={isActive}
                        onPress={() => void connectPrinter(dev)}
                        style={{ minHeight: 38 }}
                        className={`px-4 rounded-full items-center justify-center border ${
                          isActive
                            ? "bg-status-success-bg border-status-success-border"
                            : "bg-ink border-ink active:bg-ink-hover"
                        }`}
                      >
                        <Text
                          className={`text-xs font-sans-semibold ${
                            isActive ? "text-status-success" : "text-ink-cream"
                          }`}
                        >
                          {isActive ? "Aktif" : "Hubungkan"}
                        </Text>
                      </Pressable>
                    </View>
                  );
                })}
              </View>
            )}

            {/* Spesifikasi ringkas kertas */}
            <View className="flex-row gap-2.5 pt-1">
              <View className="flex-1 bg-surface-bg border border-surface-hairline rounded-xl p-3">
                <Text className="text-[10px] font-mono text-ink-muted uppercase">Lebar Kertas</Text>
                <Text className="text-xs font-sans-semibold text-ink mt-0.5">58 mm (32 kolom)</Text>
              </View>
              <View className="flex-1 bg-surface-bg border border-surface-hairline rounded-xl p-3">
                <Text className="text-[10px] font-mono text-ink-muted uppercase">Protokol</Text>
                <Text className="text-xs font-sans-semibold text-ink mt-0.5">ESC/POS + QR PNG</Text>
              </View>
              <View className="flex-1 bg-surface-bg border border-surface-hairline rounded-xl p-3">
                <Text className="text-[10px] font-mono text-ink-muted uppercase">Cadangan</Text>
                <Text className="text-xs font-sans-semibold text-ink mt-0.5">
                  PDF / Share Sheet
                </Text>
              </View>
            </View>
          </View>

          {/* Kanan (40%): Info Perangkat & Alamat Server API */}
          <View style={{ flex: 0.9 }} className="gap-4">
            <View
              style={SOFT_CARD_SHADOW}
              className="bg-surface-card border border-surface-border rounded-2xl p-5 gap-3.5"
            >
              <View className="flex-row items-center gap-2.5">
                <View className="w-9 h-9 rounded-xl bg-surface-elevated border border-surface-border items-center justify-center">
                  <Tablet size={17} color={POS_COLORS.ink} />
                </View>
                <View>
                  <Text className="text-base font-display-semibold text-ink">Info perangkat</Text>
                  <Text className="text-[11px] font-sans text-ink-muted">
                    Identitas tablet POS terdaftar
                  </Text>
                </View>
              </View>

              <View className="bg-surface-bg border border-surface-hairline rounded-xl divide-y divide-surface-hairline">
                <InfoRow label="Kode Perangkat" value={session?.kodePerangkat ?? "-"} mono />
                <InfoRow label="Nama Tablet" value={session?.perangkatNama ?? "-"} />
                <InfoRow label="Kopdes" value={kopdesProfile?.nama ?? session?.kopdesNama ?? "-"} />
                <InfoRow
                  label="Zona Waktu"
                  value={kopdesProfile?.zonaWaktu ?? session?.zonaWaktu ?? "Asia/Jakarta"}
                  mono
                />
                <InfoRow label="Versi Aplikasi" value={`v${POS_APP_VERSION}`} mono />
              </View>
            </View>

            <View
              style={SOFT_CARD_SHADOW}
              className="bg-surface-card border border-surface-border rounded-2xl p-5 gap-3"
            >
              <View className="flex-row items-center gap-2.5">
                <View className="w-9 h-9 rounded-xl bg-surface-elevated border border-surface-border items-center justify-center">
                  <Server size={17} color={POS_COLORS.ink} />
                </View>
                <View className="flex-1">
                  <Text className="text-base font-display-semibold text-ink">Server API</Text>
                  <Text className="text-[11px] font-sans text-ink-muted">
                    Endpoint sinkronisasi Kopdes
                  </Text>
                </View>
              </View>

              <TextInput
                value={urlInput}
                onChangeText={setUrlInput}
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="http://10.0.2.2:3001"
                placeholderTextColor={POS_COLORS.inkMuted}
                className="border border-surface-strong rounded-xl px-3.5 py-2.5 text-xs font-mono text-ink bg-surface-bg"
              />

              <Pressable
                onPress={() => void handleSaveUrl()}
                style={{ minHeight: 42 }}
                className="rounded-full border border-surface-strong bg-surface-elevated items-center justify-center active:bg-surface-void"
              >
                <Text className="text-xs font-sans-semibold text-ink">Simpan Alamat Server</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </ScrollView>

      <ConfirmDialog
        visible={disconnectConfirmOpen && connectedPrinter !== null}
        tone="warning"
        eyebrow="Perangkat Bluetooth"
        title="Putuskan koneksi printer?"
        icon={<Unplug size={18} color={POS_COLORS.warning} />}
        description={
          connectedPrinter
            ? `Printer "${connectedPrinter.name}" akan diputuskan dari tablet ini. Transaksi tetap dapat diselesaikan dengan ekspor struk PDF.`
            : undefined
        }
        cancelLabel="Batal"
        confirmLabel="Ya, Putuskan"
        confirmTone="brand"
        onCancel={() => setDisconnectConfirmOpen(false)}
        onConfirm={() => {
          setDisconnectConfirmOpen(false);
          void disconnectPrinter();
        }}
      />
    </View>
  );
}

function InfoRow({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <View className="flex-row items-center justify-between px-3.5 py-2.5 gap-3">
      <Text className="text-xs font-sans text-ink-secondary">{label}</Text>
      <Text
        numberOfLines={1}
        className={`text-xs text-ink flex-1 text-right ${
          mono ? "font-mono-medium" : "font-sans-semibold"
        }`}
      >
        {value}
      </Text>
    </View>
  );
}
