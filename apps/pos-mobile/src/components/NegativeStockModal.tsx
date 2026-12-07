import { AlertTriangle, X } from "lucide-react-native";
import { useState } from "react";
import { Modal, Pressable, Text, TextInput, View } from "react-native";
import { POPOVER_SHADOW, POS_COLORS } from "../theme";
import type { CartComputedItem } from "../types";
import { formatQty } from "./Common";

/**
 * Konfirmasi darurat penjualan melebihi saldo stok lokal (`BR-07`).
 * Wajib menyertakan alasan >= 5 karakter dan otomatis memicu anomali `STOK_NEGATIF`.
 */
export function NegativeStockModal({
  visible,
  items,
  onCancel,
  onConfirm,
}: {
  visible: boolean;
  items: readonly CartComputedItem[];
  onCancel: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  const handleConfirm = () => {
    const clean = reason.trim();
    if (clean.length < 5) {
      setError("Alasan penyesuaian stok darurat wajib diisi minimal 5 karakter.");
      return;
    }
    setError(null);
    onConfirm(clean);
    setReason("");
  };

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
          <View className="px-5 py-4 bg-status-warning-bg border-b border-status-warning-border flex-row items-center justify-between gap-3">
            <View className="flex-row items-center gap-3 flex-1">
              <View className="w-10 h-10 rounded-xl bg-surface-card border border-status-warning-border items-center justify-center">
                <AlertTriangle size={18} color={POS_COLORS.warning} />
              </View>
              <View className="flex-1">
                <Text className="text-[10px] font-mono-semibold uppercase tracking-widest text-status-warning">
                  Konfirmasi Stok Darurat
                </Text>
                <Text className="text-xl font-display-semibold text-ink leading-6 mt-0.5">
                  Stok lokal tidak mencukupi
                </Text>
              </View>
            </View>
            <Pressable
              onPress={onCancel}
              style={{ width: 34, height: 34 }}
              className="rounded-full bg-surface-card border border-surface-border items-center justify-center active:opacity-75"
            >
              <X size={16} color={POS_COLORS.inkSecondary} />
            </Pressable>
          </View>

          <View className="p-5 gap-3.5">
            <Text className="text-xs font-sans text-ink-secondary leading-4">
              Item berikut melebihi saldo stok tercatat. Jika barang fisik tersedia (mis. belum
              sempat input barang masuk), isi alasan penyesuaian darurat di bawah.
            </Text>

            <View className="bg-surface-bg border border-surface-border rounded-2xl overflow-hidden divide-y divide-surface-hairline">
              {items.map((it) => (
                <View
                  key={it.barang.id}
                  className="flex-row justify-between items-center px-3.5 py-2.5"
                >
                  <Text
                    numberOfLines={1}
                    className="text-xs font-sans-semibold text-ink flex-1 pr-2"
                  >
                    {it.barang.nama}
                  </Text>
                  <Text className="text-xs font-mono-semibold text-status-danger">
                    Jual {formatQty(it.jumlah)} / Stok {formatQty(it.barang.stokSaldoLokal)}{" "}
                    {it.barang.satuan}
                  </Text>
                </View>
              ))}
            </View>

            <View>
              <Text className="text-xs font-sans-semibold text-ink mb-1.5">
                Alasan Wajib <Text className="text-brand">*</Text>
              </Text>
              <TextInput
                value={reason}
                onChangeText={(t) => {
                  setReason(t);
                  setError(null);
                }}
                multiline
                placeholder="Contoh: Barang baru datang fisik di rak, nota belum diinput"
                placeholderTextColor={POS_COLORS.inkMuted}
                className="border border-surface-strong rounded-xl px-3.5 py-2.5 text-sm font-sans text-ink bg-surface-bg"
                style={{ minHeight: 62, textAlignVertical: "top" }}
              />
            </View>

            <View className="bg-status-warning-bg border border-status-warning-border rounded-xl px-3.5 py-2.5">
              <Text className="text-[11px] font-sans text-status-warning leading-4">
                Transaksi tetap tersimpan agar fakta penjualan tidak hilang, dan sistem otomatis
                mencatat anomali <Text className="font-mono-semibold">STOK_NEGATIF</Text>.
              </Text>
            </View>

            {error && (
              <Text className="text-xs font-sans-semibold text-status-danger">{error}</Text>
            )}

            <View className="flex-row gap-2.5 pt-1">
              <Pressable
                onPress={onCancel}
                style={{ minHeight: 46 }}
                className="flex-1 rounded-full border border-surface-strong bg-surface-bg items-center justify-center active:bg-surface-elevated"
              >
                <Text className="text-sm font-sans-semibold text-ink-secondary">Kembali</Text>
              </Pressable>
              <Pressable
                onPress={handleConfirm}
                style={{ minHeight: 46 }}
                className="flex-1 rounded-full bg-brand items-center justify-center active:bg-brand-hover"
              >
                <Text className="text-sm font-sans-bold text-ink-cream">Lanjutkan & Catat</Text>
              </Pressable>
            </View>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
