import { CloudOff, Eye, EyeOff, Server, ShieldCheck, Tablet, Wifi } from "lucide-react-native";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import mascotScene from "../../assets/mascot_pos_scene.jpg";
import { EditorialEyebrow } from "../components/Common";
import { KopdesWordmark } from "../components/KopdesLogo";
import { usePos } from "../state/PosContext";
import { POS_COLORS, SOFT_CARD_SHADOW } from "../theme";

/**
 * `POS-01` — Login (Mulai Sesi Kasir) bergaya *Fieldnote Nusantara* (Warm Risograph Editorial).
 * Split 48/52: Kiri form login krem gading + kode perangkat + offline grace 72 jam;
 * Kanan bingkai ilustrasi risograph kasir Kopdes (`mascot_pos_scene.jpg`) + pil status koneksi.
 */
export function LoginScreen() {
  const { login, syncStatus, apiBaseUrl, savedKodePerangkat, cachedOfflineInfo } = usePos();

  const [username, setUsername] = useState(cachedOfflineInfo?.username ?? "");
  const [password, setPassword] = useState("");
  const [kodePerangkat, setKodePerangkat] = useState(savedKodePerangkat || "TAB01");
  const [serverUrl, setServerUrl] = useState(apiBaseUrl);
  const [showServerConfig, setShowServerConfig] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lockCountdown, setLockCountdown] = useState<number>(0);

  useEffect(() => {
    if (savedKodePerangkat) setKodePerangkat(savedKodePerangkat);
  }, [savedKodePerangkat]);

  useEffect(() => {
    setServerUrl(apiBaseUrl);
  }, [apiBaseUrl]);

  useEffect(() => {
    if (lockCountdown <= 0) return;
    const t = setInterval(() => {
      setLockCountdown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [lockCountdown]);

  const handleSubmit = async () => {
    if (!username.trim()) {
      setError("Masukkan ID / username kasir Anda.");
      return;
    }
    if (!password) {
      setError("Masukkan kata sandi kasir Anda.");
      return;
    }
    if (kodePerangkat.trim().length < 2) {
      setError("Kode perangkat POS minimal 2 karakter (contoh: TAB01).");
      return;
    }

    setLoading(true);
    setError(null);
    const res = await login({
      username: username.trim(),
      password,
      kodePerangkat: kodePerangkat.trim().toUpperCase(),
      apiBaseUrl: showServerConfig ? serverUrl.trim() : undefined,
    });
    setLoading(false);

    if (!res.ok) {
      setError(res.message ?? "Username atau kata sandi salah.");
      if (res.retryAfterSeconds && res.retryAfterSeconds > 0) {
        setLockCountdown(res.retryAfterSeconds);
      }
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      className="flex-1 bg-surface-bg flex-row"
    >
      {/* Kiri 48%: Form Login Editorial */}
      <ScrollView
        style={{ flex: 0.96 }}
        className="bg-surface-card border-r border-surface-border"
        contentContainerStyle={{
          flexGrow: 1,
          justifyContent: "center",
          paddingHorizontal: 44,
          paddingVertical: 28,
        }}
        keyboardShouldPersistTaps="handled"
      >
        <View style={{ maxWidth: 420, width: "100%", alignSelf: "center" }} className="gap-4">
          <KopdesWordmark />

          <View className="mt-2 gap-1.5">
            <EditorialEyebrow label="Portal Kasir Gerai" />
            <Text className="text-[30px] font-display-semibold text-ink leading-9 tracking-tight">
              Mulai sesi kasir hari ini
            </Text>
            <Text className="text-sm font-sans text-ink-secondary leading-5">
              Masuk dengan akun kasir yang didaftarkan oleh Pengurus Koperasi.
            </Text>
          </View>

          {/* Info Offline Grace Period (72 jam) */}
          {!syncStatus.isOnline && cachedOfflineInfo && (
            <View
              className={`rounded-xl border p-3.5 flex-row items-start gap-2.5 ${
                cachedOfflineInfo.isValid
                  ? "bg-status-warning-bg border-status-warning-border"
                  : "bg-status-danger-bg border-status-danger-border"
              }`}
            >
              <ShieldCheck
                size={17}
                color={cachedOfflineInfo.isValid ? POS_COLORS.warning : POS_COLORS.danger}
                style={{ marginTop: 1 }}
              />
              <Text
                className={`text-xs font-sans flex-1 leading-4 ${
                  cachedOfflineInfo.isValid ? "text-status-warning" : "text-status-danger"
                }`}
              >
                {cachedOfflineInfo.isValid
                  ? `Mode offline aktif untuk '${cachedOfflineInfo.username}' (${cachedOfflineInfo.kopdesNama}). Sisa masa tenggang: ${cachedOfflineInfo.remainingHours} jam.`
                  : "Masa tenggang offline 72 jam telah habis. Sambungkan internet untuk login ulang."}
              </Text>
            </View>
          )}

          {/* Input Username */}
          <View className="gap-1.5">
            <Text className="text-xs font-sans-semibold text-ink">ID / Username Kasir</Text>
            <TextInput
              value={username}
              onChangeText={(t) => {
                setUsername(t);
                setError(null);
              }}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="Contoh: kasir_siti"
              placeholderTextColor={POS_COLORS.inkMuted}
              style={{ minHeight: 48 }}
              className="border border-surface-strong rounded-xl px-4 text-sm font-sans text-ink bg-surface-bg"
            />
          </View>

          {/* Input Kata Sandi */}
          <View className="gap-1.5">
            <Text className="text-xs font-sans-semibold text-ink">Kata Sandi</Text>
            <View
              style={{ minHeight: 48 }}
              className="flex-row items-center border border-surface-strong rounded-xl bg-surface-bg pr-1.5"
            >
              <TextInput
                value={password}
                onChangeText={(t) => {
                  setPassword(t);
                  setError(null);
                }}
                secureTextEntry={!showPw}
                placeholder="Masukkan kata sandi"
                placeholderTextColor={POS_COLORS.inkMuted}
                onSubmitEditing={() => void handleSubmit()}
                className="flex-1 px-4 text-sm font-sans text-ink"
              />
              <Pressable
                onPress={() => setShowPw((v) => !v)}
                style={{ width: 42, height: 42 }}
                accessibilityLabel="Tampilkan atau sembunyikan kata sandi"
                className="items-center justify-center"
              >
                {showPw ? (
                  <EyeOff size={18} color={POS_COLORS.inkMuted} />
                ) : (
                  <Eye size={18} color={POS_COLORS.inkMuted} />
                )}
              </Pressable>
            </View>
          </View>

          {/* Input Kode Perangkat Tablet (BR-16) */}
          <View className="gap-1.5">
            <View className="flex-row items-center justify-between">
              <Text className="text-xs font-sans-semibold text-ink">Kode Perangkat POS</Text>
              <Text className="text-[10px] font-mono text-ink-muted">Prefix nomor struk</Text>
            </View>
            <View
              style={{ minHeight: 48 }}
              className="flex-row items-center border border-surface-strong rounded-xl bg-surface-bg px-3.5 gap-2"
            >
              <Tablet size={16} color={POS_COLORS.inkMuted} />
              <TextInput
                value={kodePerangkat}
                onChangeText={(t) => setKodePerangkat(t.toUpperCase())}
                autoCapitalize="characters"
                maxLength={12}
                placeholder="TAB01"
                placeholderTextColor={POS_COLORS.inkMuted}
                className="flex-1 text-sm font-mono-semibold text-ink"
              />
              <View className="flex-row gap-1.5">
                {["TAB01", "TAB02"].map((k) => {
                  const selected = kodePerangkat === k;
                  return (
                    <Pressable
                      key={k}
                      onPress={() => setKodePerangkat(k)}
                      className={`px-2.5 py-1 rounded-full border ${
                        selected
                          ? "bg-brand-soft border-brand-border"
                          : "bg-surface-card border-surface-border"
                      }`}
                    >
                      <Text
                        className={`text-[10px] font-mono-semibold ${
                          selected ? "text-brand" : "text-ink-secondary"
                        }`}
                      >
                        {k}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </View>

          {/* Pesan Galat Inline (EI-UI-08) */}
          {error && (
            <View className="bg-status-danger-bg border border-status-danger-border rounded-xl px-4 py-3">
              <Text className="text-xs font-sans-semibold text-status-danger">{error}</Text>
              {lockCountdown > 0 && (
                <Text className="text-[11px] font-mono text-status-danger mt-1">
                  Coba lagi dalam {Math.floor(lockCountdown / 60)}m {lockCountdown % 60}d.
                </Text>
              )}
            </View>
          )}

          {/* CTA Pill Utama deep slate-navy #1A2935 (>= 56dp) */}
          <Pressable
            disabled={loading || lockCountdown > 0}
            onPress={() => void handleSubmit()}
            style={{ minHeight: 56 }}
            className={`mt-1 rounded-full flex-row items-center justify-center gap-2 ${
              loading || lockCountdown > 0 ? "bg-surface-strong" : "bg-ink active:bg-ink-hover"
            }`}
          >
            {loading && <ActivityIndicator size="small" color={POS_COLORS.inkCream} />}
            <Text
              className={`text-sm font-sans-bold ${
                loading || lockCountdown > 0 ? "text-ink-muted" : "text-ink-cream"
              }`}
            >
              {loading
                ? "Memeriksa Sesi..."
                : syncStatus.isOnline
                  ? "Masuk ke Kasir"
                  : "Masuk Mode Offline"}
            </Text>
          </Pressable>

          {/* Info & Konfigurasi Server Opsional */}
          <View className="flex-row items-center justify-between pt-1">
            <Text className="text-xs font-sans text-ink-secondary">
              Lupa kata sandi? <Text className="font-sans-semibold text-ink">Hubungi Pengurus</Text>
            </Text>
            <Pressable
              onPress={() => setShowServerConfig((v) => !v)}
              className="flex-row items-center gap-1.5 py-1 px-2.5 rounded-full bg-surface-elevated border border-surface-border"
            >
              <Server size={12} color={POS_COLORS.inkSecondary} />
              <Text className="text-[11px] font-mono-medium text-ink-secondary">Server API</Text>
            </Pressable>
          </View>

          {showServerConfig && (
            <View className="bg-surface-elevated border border-surface-border rounded-xl p-3 gap-1.5">
              <Text className="text-[10px] font-mono-medium uppercase tracking-wider text-ink-secondary">
                Alamat API Backend
              </Text>
              <TextInput
                value={serverUrl}
                onChangeText={setServerUrl}
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="http://10.0.2.2:3001"
                placeholderTextColor={POS_COLORS.inkMuted}
                className="border border-surface-strong bg-surface-card rounded-lg px-3 py-2 text-xs text-ink font-mono"
              />
            </View>
          )}
        </View>
      </ScrollView>

      {/* Kanan 52%: Kanvas Kertas Hangat + Ilustrasi Risograph Maskot Kasir */}
      <View
        style={{ flex: 1.04 }}
        className="bg-surface-sidebar relative items-center justify-center p-8"
      >
        {/* Pil status koneksi kanan atas */}
        <View
          style={{ position: "absolute", top: 20, right: 24, zIndex: 10 }}
          className={`flex-row items-center gap-2 px-3.5 py-1.5 rounded-full border ${
            syncStatus.isOnline
              ? "bg-surface-card border-status-success-border"
              : "bg-status-warning-bg border-status-warning-border"
          }`}
        >
          <View
            style={{
              width: 7,
              height: 7,
              borderRadius: 4,
              backgroundColor: syncStatus.isOnline ? POS_COLORS.successDot : POS_COLORS.warningDot,
            }}
          />
          {syncStatus.isOnline ? (
            <Wifi size={14} color={POS_COLORS.success} />
          ) : (
            <CloudOff size={14} color={POS_COLORS.warning} />
          )}
          <Text
            className={`text-[11px] font-sans-semibold ${
              syncStatus.isOnline ? "text-status-success" : "text-status-warning"
            }`}
          >
            {syncStatus.isOnline ? "Online • Siap Sinkronisasi" : "Offline • Mode Lokal 72 Jam"}
          </Text>
        </View>

        <View
          style={{ maxWidth: 460, width: "100%", ...SOFT_CARD_SHADOW }}
          className="rounded-3xl overflow-hidden border border-surface-border bg-surface-card p-3"
        >
          <View className="rounded-2xl overflow-hidden border border-surface-hairline bg-surface-bg">
            <Image
              source={mascotScene}
              style={{ width: "100%", height: 330 }}
              resizeMode="cover"
              accessibilityLabel="Ilustrasi Kasir Gerai Kopdeskel Merah Putih"
            />
          </View>
          <View className="px-3 pt-4 pb-2">
            <EditorialEyebrow label="Fieldnote Nusantara • Gerai Desa" />
            <Text className="text-xl font-display-semibold text-ink mt-1 leading-6">
              Transaksi cepat, harga transparan
            </Text>
            <Text className="text-xs font-sans text-ink-secondary mt-1.5 leading-5">
              Tetap berjalan lancar hingga 3×24 jam tanpa internet. Barang HET terkunci resmi, promo
              & grosir otomatis, serta struk dilengkapi QR transparansi publik.
            </Text>

            {(syncStatus.pendingOutboxCount > 0 || syncStatus.pendingPhotoCount > 0) && (
              <View className="mt-3 px-3 py-1.5 rounded-full bg-status-warning-bg border border-status-warning-border self-start">
                <Text className="text-[11px] font-mono-medium text-status-warning">
                  {syncStatus.pendingOutboxCount} transaksi & {syncStatus.pendingPhotoCount} foto
                  antre sinkron
                </Text>
              </View>
            )}
          </View>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}
