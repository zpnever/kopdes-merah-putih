import { formatRupiah } from "@kopdes/shared/format";
import { CameraView, useCameraPermissions } from "expo-camera";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Flashlight,
  FlashlightOff,
  Minus,
  Plus,
  RefreshCcw,
} from "lucide-react-native";
import { useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { CartPanel } from "../components/CartPanel";
import { formatQty } from "../components/Common";
import { TopBar } from "../components/TopBar";
import { usePos } from "../state/PosContext";
import { POS_COLORS, SOFT_CARD_SHADOW } from "../theme";
import type { LocalBarang } from "../types";

/**
 * `POS-03` — Pindai Barcode Barang (`UC-06`, `FR-POS-02`).
 * Kiri 62%: Viewfinder `expo-camera`, Senter & Balik Kamera, item terakhir dipindai,
 * input manual SKU/Barcode. Kanan 38%: Live `CartPanel`.
 */
export function BarcodeScannerScreen() {
  const { cartRaw, findByCode, addToCart, navigate } = usePos();
  const [permission, requestPermission] = useCameraPermissions();

  const [torch, setTorch] = useState(false);
  const [facing, setFacing] = useState<"back" | "front">("back");
  const [manualCode, setManualCode] = useState("");
  const [lastScanned, setLastScanned] = useState<{
    barang: LocalBarang;
    code: string;
    at: number;
  } | null>(null);
  const [notFoundMsg, setNotFoundMsg] = useState<string | null>(null);

  // Cooldown 1.2 detik agar barcode sama tidak terpindai berulang pada continuous scan
  const lastScanRef = useRef<{ code: string; ts: number }>({ code: "", ts: 0 });

  const lastScannedQty = useMemo(() => {
    if (!lastScanned) return 0;
    return cartRaw.find((c) => c.barangId === lastScanned.barang.id)?.jumlah ?? 0;
  }, [cartRaw, lastScanned]);

  const handleCodeDetected = (rawCode: string, fromCamera: boolean) => {
    const code = rawCode.trim();
    if (!code) return;

    if (fromCamera) {
      const now = Date.now();
      if (lastScanRef.current.code === code && now - lastScanRef.current.ts < 1200) {
        return;
      }
      lastScanRef.current = { code, ts: now };
    }

    const found = findByCode(code);
    if (!found) {
      setNotFoundMsg(
        `Kode "${code}" tidak dikenal di katalog Kopdes. Periksa label atau tambahkan lewat Pengurus.`,
      );
      return;
    }

    setNotFoundMsg(null);
    addToCart(found.id, 1);
    setLastScanned({ barang: found, code, at: Date.now() });
  };

  const handleManualAdd = () => {
    if (!manualCode.trim()) return;
    handleCodeDetected(manualCode, false);
    setManualCode("");
  };

  return (
    <View className="flex-1 bg-surface-bg">
      <TopBar
        eyebrow="Pemindai"
        title="Pindai barcode barang"
        subtitle="Arahkan kamera ke EAN-13 / Code128 atau ketik SKU secara manual"
      />

      <View className="flex-1 flex-row">
        {/* Kiri 62%: Kamera + last scanned + input manual */}
        <ScrollView
          style={{ width: "62%" }}
          className="flex-1 px-4 py-3"
          contentContainerStyle={{ gap: 12, paddingBottom: 20 }}
          keyboardShouldPersistTaps="handled"
        >
          <View className="flex-row items-center justify-between">
            <Pressable
              onPress={() => navigate("POS-02")}
              style={{ minHeight: 42 }}
              className="flex-row items-center gap-2 px-4 py-2 rounded-full bg-surface-card border border-surface-border active:bg-surface-elevated"
            >
              <ArrowLeft size={15} color={POS_COLORS.ink} />
              <Text className="text-xs font-sans-semibold text-ink">Kembali ke Katalog</Text>
            </Pressable>

            <View className="flex-row gap-2">
              <Pressable
                onPress={() => setTorch((v) => !v)}
                style={{ minHeight: 42 }}
                className={`flex-row items-center gap-1.5 px-3.5 rounded-full border ${
                  torch
                    ? "bg-status-warning-bg border-status-warning-border"
                    : "bg-surface-card border-surface-border"
                }`}
              >
                {torch ? (
                  <Flashlight size={15} color={POS_COLORS.warning} />
                ) : (
                  <FlashlightOff size={15} color={POS_COLORS.inkSecondary} />
                )}
                <Text
                  className={`text-xs font-sans-semibold ${
                    torch ? "text-status-warning" : "text-ink-secondary"
                  }`}
                >
                  {torch ? "Senter Nyala" : "Senter"}
                </Text>
              </Pressable>

              <Pressable
                onPress={() => setFacing((f) => (f === "back" ? "front" : "back"))}
                style={{ minHeight: 42 }}
                className="flex-row items-center gap-1.5 px-3.5 rounded-full bg-surface-card border border-surface-border active:bg-surface-elevated"
              >
                <RefreshCcw size={15} color={POS_COLORS.inkSecondary} />
                <Text className="text-xs font-sans-semibold text-ink-secondary">Balik Kamera</Text>
              </Pressable>
            </View>
          </View>

          {/* Viewfinder kamera */}
          <View
            style={{ height: 235, backgroundColor: POS_COLORS.ink }}
            className="rounded-2xl overflow-hidden border border-surface-strong relative items-center justify-center"
          >
            {permission?.granted ? (
              <>
                <CameraView
                  style={{ width: "100%", height: "100%" }}
                  facing={facing}
                  enableTorch={torch}
                  barcodeScannerSettings={{
                    barcodeTypes: ["ean13", "ean8", "code128", "code39", "upc_a", "upc_e", "qr"],
                  }}
                  onBarcodeScanned={(event) => {
                    if (event.data) handleCodeDetected(event.data, true);
                  }}
                />
                {/* Reticle panduan pindai */}
                <View
                  pointerEvents="none"
                  style={{
                    position: "absolute",
                    width: "62%",
                    height: 110,
                    borderWidth: 2,
                    borderColor: POS_COLORS.sage,
                    borderRadius: 16,
                  }}
                  className="items-center justify-center"
                >
                  <View style={{ width: "90%", height: 2, backgroundColor: POS_COLORS.brand }} />
                </View>
              </>
            ) : (
              <View className="items-center justify-center px-8 gap-3">
                <Text className="text-base font-display-semibold text-ink-cream text-center">
                  Izin kamera diperlukan untuk pemindaian barcode
                </Text>
                <Text className="text-xs font-sans text-surface-border text-center">
                  Anda tetap dapat menggunakan kolom input manual SKU atau nomor barcode di bawah.
                </Text>
                <Pressable
                  onPress={() => void requestPermission()}
                  style={{ minHeight: 44 }}
                  className="px-5 py-2.5 rounded-full bg-brand items-center justify-center active:bg-brand-hover"
                >
                  <Text className="text-xs font-sans-bold text-ink-cream">Aktifkan Kamera</Text>
                </Pressable>
              </View>
            )}
          </View>

          {/* Banner hasil scan sukses / gagal */}
          {notFoundMsg && (
            <View className="flex-row items-center gap-2.5 bg-status-danger-bg border border-status-danger-border rounded-xl px-4 py-3">
              <AlertCircle size={17} color={POS_COLORS.danger} />
              <Text className="text-xs font-sans-semibold text-status-danger flex-1">
                {notFoundMsg}
              </Text>
            </View>
          )}

          {lastScanned && (
            <View className="bg-status-success-bg border border-status-success-border rounded-2xl p-3.5 flex-row items-center justify-between gap-3">
              <View className="flex-row items-center gap-2.5 flex-1">
                <CheckCircle2 size={21} color={POS_COLORS.success} />
                <View className="flex-1">
                  <Text className="text-[10px] font-mono-semibold text-status-success uppercase">
                    Barcode terbaca • {lastScanned.code}
                  </Text>
                  <Text numberOfLines={1} className="text-sm font-sans-bold text-ink">
                    {lastScanned.barang.nama}
                  </Text>
                  <Text className="text-xs font-mono text-ink-secondary">
                    {formatRupiah(lastScanned.barang.hargaJual)} / {lastScanned.barang.satuan}
                  </Text>
                </View>
              </View>

              <View className="flex-row items-center gap-2">
                <Pressable
                  onPress={() => addToCart(lastScanned.barang.id, -1)}
                  style={{ width: 38, height: 38 }}
                  className="rounded-full bg-surface-card border border-status-success-border items-center justify-center"
                >
                  <Minus size={15} color={POS_COLORS.ink} />
                </Pressable>
                <Text className="w-7 text-center text-sm font-mono-semibold text-ink">
                  {formatQty(lastScannedQty)}
                </Text>
                <Pressable
                  onPress={() => addToCart(lastScanned.barang.id, 1)}
                  style={{ width: 38, height: 38 }}
                  className="rounded-full bg-ink items-center justify-center"
                >
                  <Plus size={15} color={POS_COLORS.inkCream} />
                </Pressable>
                <Pressable
                  onPress={() => {
                    addToCart(lastScanned.barang.id, -1);
                    setLastScanned(null);
                  }}
                  style={{ minHeight: 38 }}
                  className="px-3 rounded-full bg-surface-card border border-status-danger-border items-center justify-center"
                >
                  <Text className="text-xs font-sans-semibold text-status-danger">Batalkan</Text>
                </Pressable>
              </View>
            </View>
          )}

          {/* Input manual SKU / Barcode */}
          <View
            style={SOFT_CARD_SHADOW}
            className="bg-surface-card border border-surface-border rounded-2xl p-4 gap-2"
          >
            <Text className="text-xs font-sans-semibold text-ink">
              Input Manual SKU / Nomor Barcode
            </Text>
            <View className="flex-row gap-2">
              <TextInput
                value={manualCode}
                onChangeText={setManualCode}
                onSubmitEditing={handleManualAdd}
                autoCapitalize="characters"
                placeholder="Contoh: BRS-001 atau 8992761145024"
                placeholderTextColor={POS_COLORS.inkMuted}
                style={{ minHeight: 46 }}
                className="flex-1 border border-surface-strong rounded-xl px-4 text-sm font-mono text-ink bg-surface-bg"
              />
              <Pressable
                onPress={handleManualAdd}
                style={{ minHeight: 46 }}
                className="px-5 rounded-full bg-ink items-center justify-center active:bg-ink-hover"
              >
                <Text className="text-sm font-sans-bold text-ink-cream">+ Tambah</Text>
              </Pressable>
            </View>
          </View>
        </ScrollView>

        {/* Kanan 38%: Sticky live Cart Panel */}
        <View style={{ width: "38%" }}>
          <CartPanel />
        </View>
      </View>
    </View>
  );
}
