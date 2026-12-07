import { formatRupiah } from "@kopdes/shared/format";
import { AlertTriangle, X } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Modal, Pressable, Text, TextInput, View } from "react-native";
import { POPOVER_SHADOW, POS_COLORS } from "../theme";
import type { CartComputedItem } from "../types";

/**
 * `POS-02M` — Modal Override Harga Manual (KHUSUS barang NON-HET `teregulasi = false`).
 * `FR-POS-05`, `BR-03`: wajib `alasan_override` minimal 5 karakter & peringatan audit trail.
 */
export function OverridePriceModal({
  item,
  visible,
  onClose,
  onSave,
  onReset,
}: {
  item: CartComputedItem | null;
  visible: boolean;
  onClose: () => void;
  onSave: (barangId: string, hargaBaru: number, alasan: string) => void;
  onReset: (barangId: string) => void;
}) {
  const [hargaText, setHargaText] = useState("");
  const [alasan, setAlasan] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (item && visible) {
      setHargaText(String(item.hargaFinalSatuan));
      setAlasan(item.alasanOverride ?? "");
      setError(null);
    }
  }, [item, visible]);

  if (!item || item.barang.teregulasi) return null;

  const parsedHarga = Number(hargaText.replace(/[^0-9]/g, ""));
  const handleConfirm = () => {
    if (!hargaText.trim() || !Number.isFinite(parsedHarga) || parsedHarga < 0) {
      setError("Masukkan harga baru yang valid (angka Rupiah bulat >= 0).");
      return;
    }
    if (alasan.trim().length < 5) {
      setError("Alasan override wajib diisi minimal 5 karakter agar dapat diaudit.");
      return;
    }
    onSave(item.barang.id, parsedHarga, alasan.trim());
    onClose();
  };

  const quickPrices = [
    { label: "-Rp500", val: Math.max(0, item.hargaStandar - 500) },
    { label: "-Rp1.000", val: Math.max(0, item.hargaStandar - 1000) },
    { label: "-5%", val: Math.max(0, Math.round(item.hargaStandar * 0.95)) },
    { label: "-10%", val: Math.max(0, Math.round(item.hargaStandar * 0.9)) },
  ];

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View
        style={{ backgroundColor: "rgba(26, 41, 53, 0.45)" }}
        className="flex-1 items-center justify-center p-6"
      >
        <View
          style={POPOVER_SHADOW}
          className="bg-surface-card rounded-2xl w-full max-w-md border border-surface-border overflow-hidden"
        >
          <View className="flex-row items-center justify-between px-5 py-4 border-b border-surface-border bg-surface-elevated">
            <View className="flex-1 pr-3">
              <Text className="text-lg font-display-semibold text-ink">
                Override harga (Non-HET)
              </Text>
              <Text numberOfLines={1} className="text-xs font-mono text-ink-secondary mt-0.5">
                {item.barang.nama} ({item.barang.kodeSku})
              </Text>
            </View>
            <Pressable
              onPress={onClose}
              style={{ width: 38, height: 38 }}
              className="rounded-full bg-surface-card border border-surface-border items-center justify-center"
            >
              <X size={17} color={POS_COLORS.inkSecondary} />
            </Pressable>
          </View>

          <View className="p-5 gap-4">
            <View className="flex-row items-center justify-between bg-surface-bg border border-surface-border rounded-xl px-4 py-3">
              <Text className="text-xs font-sans-medium text-ink-secondary">
                Harga Standar Master
              </Text>
              <Text className="text-sm font-mono-semibold text-ink">
                {formatRupiah(item.hargaStandar)} / {item.barang.satuan}
              </Text>
            </View>

            <View>
              <Text className="text-xs font-sans-semibold text-ink mb-1.5">
                Harga Satuan Baru (Rp)
              </Text>
              <TextInput
                value={hargaText}
                onChangeText={(t) => {
                  setHargaText(t.replace(/[^0-9]/g, ""));
                  setError(null);
                }}
                keyboardType="numeric"
                placeholder="Contoh: 16500"
                placeholderTextColor={POS_COLORS.inkMuted}
                className="border border-surface-strong rounded-xl px-4 py-3 text-lg font-mono-semibold text-ink bg-surface-bg"
              />
              <View className="flex-row flex-wrap gap-2 mt-2">
                {quickPrices.map((q) => (
                  <Pressable
                    key={q.label}
                    onPress={() => {
                      setHargaText(String(q.val));
                      setError(null);
                    }}
                    className="px-3 py-1.5 rounded-full bg-surface-elevated border border-surface-border active:bg-surface-void"
                  >
                    <Text className="text-xs font-mono-medium text-ink">
                      {q.label} ({formatRupiah(q.val)})
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>

            <View>
              <Text className="text-xs font-sans-semibold text-ink mb-1.5">
                Alasan Override <Text className="text-brand">* (min. 5 karakter)</Text>
              </Text>
              <TextInput
                value={alasan}
                onChangeText={(t) => {
                  setAlasan(t);
                  setError(null);
                }}
                multiline
                numberOfLines={2}
                placeholder="Misal: Kemasan sedikit penyok / diskon pembelian rusak ringan"
                placeholderTextColor={POS_COLORS.inkMuted}
                className="border border-surface-strong rounded-xl px-4 py-2.5 text-sm font-sans text-ink bg-surface-bg"
                style={{ minHeight: 64, textAlignVertical: "top" }}
              />
            </View>

            <View className="flex-row items-start gap-2 bg-status-warning-bg border border-status-warning-border rounded-xl p-3">
              <AlertTriangle size={15} color={POS_COLORS.warning} style={{ marginTop: 1 }} />
              <Text className="text-xs font-sans text-status-warning flex-1 leading-4">
                Tercatat di <Text className="font-sans-bold">audit trail</Text>. Override ≥ 3× per
                hari atau ≥ 5× dalam 7 hari otomatis ditandai untuk evaluasi pengawasan.
              </Text>
            </View>

            {error && (
              <Text className="text-xs font-sans-semibold text-status-danger">{error}</Text>
            )}

            <View className="flex-row items-center gap-2.5 pt-1">
              {item.isOverride && (
                <Pressable
                  onPress={() => {
                    onReset(item.barang.id);
                    onClose();
                  }}
                  style={{ minHeight: 46 }}
                  className="px-4 py-2.5 rounded-full border border-surface-strong bg-surface-bg items-center justify-center"
                >
                  <Text className="text-xs font-sans-semibold text-ink-secondary">Reset</Text>
                </Pressable>
              )}
              <Pressable
                onPress={onClose}
                style={{ minHeight: 46 }}
                className="flex-1 py-2.5 rounded-full border border-surface-strong bg-surface-bg items-center justify-center"
              >
                <Text className="text-sm font-sans-semibold text-ink">Batal</Text>
              </Pressable>
              <Pressable
                onPress={handleConfirm}
                style={{ minHeight: 46 }}
                className="flex-1 py-2.5 rounded-full bg-ink items-center justify-center active:bg-ink-hover"
              >
                <Text className="text-sm font-sans-bold text-ink-cream">Terapkan Harga</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}
