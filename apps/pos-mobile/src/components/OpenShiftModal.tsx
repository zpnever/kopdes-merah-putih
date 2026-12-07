import { formatRupiah } from "@kopdes/shared/format";
import { Wallet } from "lucide-react-native";
import { useState } from "react";
import { Modal, Pressable, Text, TextInput, View } from "react-native";
import { QUICK_SHIFT_MODALS } from "../config";
import { POPOVER_SHADOW, POS_COLORS } from "../theme";

/**
 * Modal Buka Shift Kasir (`FR-POS-12`, `POS-01` -> `POS-02`).
 * Kasir dapat memasukkan `modal_awal` laci (atau pilih cepat `Rp0`).
 */
export function OpenShiftModal({
  visible,
  kasirNama,
  kodePerangkat,
  onOpenShift,
  onDismiss,
}: {
  visible: boolean;
  kasirNama: string;
  kodePerangkat: string;
  onOpenShift: (modalAwal: number, catatan?: string) => void;
  onDismiss: () => void;
}) {
  const [modalText, setModalText] = useState("200000");
  const [catatan, setCatatan] = useState("");

  const numericModal = Number(modalText.replace(/[^0-9]/g, "")) || 0;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onDismiss}>
      <View
        style={{ backgroundColor: "rgba(26, 41, 53, 0.45)" }}
        className="flex-1 items-center justify-center p-6"
      >
        <View
          style={POPOVER_SHADOW}
          className="bg-surface-card rounded-2xl w-full max-w-md border border-surface-border overflow-hidden"
        >
          <View className="px-6 py-4 bg-surface-elevated border-b border-surface-border flex-row items-center gap-3">
            <View className="w-10 h-10 rounded-xl bg-brand-soft border border-brand-border items-center justify-center">
              <Wallet size={19} color={POS_COLORS.brand} />
            </View>
            <View className="flex-1">
              <Text className="text-lg font-display-semibold text-ink">Buka shift kasir</Text>
              <Text className="text-xs font-mono text-ink-secondary">
                {kasirNama} • Perangkat {kodePerangkat}
              </Text>
            </View>
          </View>

          <View className="p-6 gap-4">
            <View>
              <Text className="text-xs font-sans-semibold text-ink mb-1.5">
                Modal Awal Laci Kasir (Tunai)
              </Text>
              <TextInput
                value={modalText}
                onChangeText={(t) => setModalText(t.replace(/[^0-9]/g, ""))}
                keyboardType="numeric"
                placeholder="0"
                placeholderTextColor={POS_COLORS.inkMuted}
                className="border border-surface-strong rounded-xl px-4 py-3 text-xl font-mono-semibold text-ink bg-surface-bg"
              />
              <Text className="text-xs font-sans text-ink-secondary mt-1.5">
                Terbaca:{" "}
                <Text className="font-mono-semibold text-brand">{formatRupiah(numericModal)}</Text>
              </Text>

              <View className="flex-row flex-wrap gap-2 mt-2.5">
                {QUICK_SHIFT_MODALS.map((amt) => {
                  const active = numericModal === amt;
                  return (
                    <Pressable
                      key={amt}
                      onPress={() => setModalText(String(amt))}
                      style={{ minHeight: 36 }}
                      className={`px-3 py-1.5 rounded-full border items-center justify-center ${
                        active
                          ? "bg-ink border-ink"
                          : "bg-surface-bg border-surface-border active:bg-surface-elevated"
                      }`}
                    >
                      <Text
                        className={`text-xs font-mono-medium ${
                          active ? "text-ink-cream" : "text-ink"
                        }`}
                      >
                        {amt === 0 ? "Rp0 (Cepat)" : formatRupiah(amt)}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View>
              <Text className="text-xs font-sans-semibold text-ink mb-1.5">
                Catatan Shift (Opsional)
              </Text>
              <TextInput
                value={catatan}
                onChangeText={setCatatan}
                placeholder="Misal: Shift Pagi, uang receh lengkap"
                placeholderTextColor={POS_COLORS.inkMuted}
                className="border border-surface-strong rounded-xl px-4 py-2.5 text-sm font-sans text-ink bg-surface-bg"
              />
            </View>

            <View className="flex-row gap-3 pt-1">
              <Pressable
                onPress={onDismiss}
                style={{ minHeight: 48 }}
                className="px-5 rounded-full border border-surface-strong bg-surface-bg items-center justify-center active:bg-surface-elevated"
              >
                <Text className="text-sm font-sans-semibold text-ink-secondary">Nanti</Text>
              </Pressable>
              <Pressable
                onPress={() => onOpenShift(numericModal, catatan.trim() || undefined)}
                style={{ minHeight: 48 }}
                className="flex-1 rounded-full bg-ink items-center justify-center active:bg-ink-hover"
              >
                <Text className="text-sm font-sans-bold text-ink-cream">Mulai Shift Sekarang</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}
