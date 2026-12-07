import { Eye, EyeOff, Lock, ShieldCheck } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, Modal, Pressable, Text, TextInput, View } from "react-native";
import { POPOVER_SHADOW, POS_COLORS } from "../theme";

/**
 * Modal Login Ulang saat token kedaluwarsa (`HTTP 401` — `ARCHITECTURE.md` §5, `FR-POS-11`).
 * Menjamin `expo-sqlite` dan `sync_outbox` TIDAK dihapus; setelah sukses antrean langsung lanjut.
 */
export function ReloginModal({
  visible,
  username,
  pendingCount,
  onSubmit,
  onDismiss,
}: {
  visible: boolean;
  username: string;
  pendingCount: number;
  onSubmit: (password: string) => Promise<{ ok: boolean; message?: string }>;
  onDismiss: () => void;
}) {
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLogin = async () => {
    if (!password) {
      setError("Masukkan kata sandi kasir Anda.");
      return;
    }
    setLoading(true);
    setError(null);
    const res = await onSubmit(password);
    setLoading(false);
    if (res.ok) {
      setPassword("");
    } else {
      setError(res.message ?? "Kata sandi salah atau gagal terhubung ke server.");
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onDismiss}>
      <View
        style={{ backgroundColor: "rgba(26, 41, 53, 0.52)" }}
        className="flex-1 items-center justify-center p-6"
      >
        <View
          style={POPOVER_SHADOW}
          className="bg-surface-card rounded-2xl w-full max-w-md border border-surface-border overflow-hidden"
        >
          <View className="px-6 py-4 bg-status-danger-bg border-b border-status-danger-border flex-row items-center gap-3">
            <View className="w-10 h-10 rounded-xl bg-brand items-center justify-center">
              <Lock size={18} color={POS_COLORS.inkCream} />
            </View>
            <View className="flex-1">
              <Text className="text-lg font-display-semibold text-ink">
                Sesi kedaluwarsa — login ulang
              </Text>
              <Text className="text-xs font-sans text-status-danger">
                Token akses perlu diperbarui untuk sinkronisasi
              </Text>
            </View>
          </View>

          <View className="p-6 gap-4">
            <View className="flex-row items-start gap-2.5 bg-status-success-bg border border-status-success-border rounded-xl p-3.5">
              <ShieldCheck size={17} color={POS_COLORS.success} style={{ marginTop: 1 }} />
              <Text className="text-xs font-sans text-status-success flex-1 leading-4">
                <Text className="font-sans-bold">Data offline Anda aman dan tidak dihapus.</Text>{" "}
                {pendingCount > 0
                  ? `${pendingCount} item dalam antrean akan otomatis dikirim segera setelah Anda login ulang.`
                  : "Silakan masukkan kembali kata sandi untuk melanjutkan sinkronisasi."}
              </Text>
            </View>

            <View>
              <Text className="text-xs font-sans-semibold text-ink mb-1">Username Kasir</Text>
              <View className="border border-surface-border bg-surface-elevated rounded-xl px-4 py-3">
                <Text className="text-sm font-mono-medium text-ink">{username}</Text>
              </View>
            </View>

            <View>
              <Text className="text-xs font-sans-semibold text-ink mb-1">Kata Sandi</Text>
              <View className="flex-row items-center border border-surface-strong rounded-xl bg-surface-bg pr-2">
                <TextInput
                  value={password}
                  onChangeText={(t) => {
                    setPassword(t);
                    setError(null);
                  }}
                  secureTextEntry={!showPw}
                  placeholder="Masukkan kata sandi"
                  placeholderTextColor={POS_COLORS.inkMuted}
                  onSubmitEditing={() => void handleLogin()}
                  className="flex-1 px-4 py-3 text-sm font-sans text-ink"
                />
                <Pressable
                  onPress={() => setShowPw((v) => !v)}
                  style={{ width: 40, height: 40 }}
                  className="items-center justify-center"
                >
                  {showPw ? (
                    <EyeOff size={17} color={POS_COLORS.inkMuted} />
                  ) : (
                    <Eye size={17} color={POS_COLORS.inkMuted} />
                  )}
                </Pressable>
              </View>
            </View>

            {error && (
              <Text className="text-xs font-sans-semibold text-status-danger">{error}</Text>
            )}

            <View className="flex-row gap-3 pt-1">
              <Pressable
                onPress={onDismiss}
                style={{ minHeight: 48 }}
                className="px-4 rounded-full border border-surface-strong bg-surface-bg items-center justify-center"
              >
                <Text className="text-sm font-sans-semibold text-ink-secondary">
                  Lanjut Offline
                </Text>
              </Pressable>
              <Pressable
                disabled={loading}
                onPress={() => void handleLogin()}
                style={{ minHeight: 48 }}
                className="flex-1 rounded-full bg-ink items-center justify-center flex-row gap-2 active:bg-ink-hover"
              >
                {loading && <ActivityIndicator size="small" color={POS_COLORS.inkCream} />}
                <Text className="text-sm font-sans-bold text-ink-cream">
                  {loading ? "Memverifikasi..." : "Login & Sinkronkan"}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}
