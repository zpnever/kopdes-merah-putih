import {
  AlertTriangle,
  CheckCircle2,
  CloudOff,
  Eye,
  EyeOff,
  KeyRound,
  ShieldCheck,
  UserRound,
} from "lucide-react-native";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { EditorialEyebrow } from "../components/Common";
import { TopBar } from "../components/TopBar";
import { usePos } from "../state/PosContext";
import { POS_COLORS, SOFT_CARD_SHADOW, getInitials } from "../theme";

/**
 * `POS-14` — Layar Profil Kasir & Ganti Kata Sandi (`PATCH /auth/me` & `PATCH /auth/password`).
 * Diakses melalui popover avatar di pojok kiri bawah (`Profil`).
 */
export function ProfileScreen() {
  const { session, kopdesProfile, syncStatus, updateProfile, refreshProfile, changePassword } =
    usePos();

  const [nama, setNama] = useState(session?.nama ?? "");
  const [noHp, setNoHp] = useState(session?.noHp ?? "");
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSaved, setProfileSaved] = useState(false);
  const [profileLoading, setProfileLoading] = useState(false);

  const [pwLama, setPwLama] = useState("");
  const [pwBaru, setPwBaru] = useState("");
  const [pwKonfirm, setPwKonfirm] = useState("");
  const [showLama, setShowLama] = useState(false);
  const [showBaru, setShowBaru] = useState(false);
  const [showKonfirm, setShowKonfirm] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSaved, setPwSaved] = useState(false);
  const [pwLoading, setPwLoading] = useState(false);

  const isOnline = syncStatus.isOnline;

  useEffect(() => {
    if (isOnline) {
      void refreshProfile();
    }
  }, [isOnline, refreshProfile]);

  useEffect(() => {
    if (session) {
      setNama(session.nama);
      setNoHp(session.noHp ?? "");
    }
  }, [session?.nama, session?.noHp, session]);

  const handleSaveProfile = async () => {
    setProfileError(null);
    setProfileSaved(false);
    const cleanNama = nama.trim();
    const cleanHp = noHp.trim();

    if (cleanNama.length < 2) {
      setProfileError("Nama lengkap minimal 2 karakter.");
      return;
    }
    if (cleanHp.length > 0 && !/^[0-9+\-\s()]{6,32}$/.test(cleanHp)) {
      setProfileError("Format nomor HP tidak valid (gunakan angka, +, -, atau spasi).");
      return;
    }

    setProfileLoading(true);
    try {
      await updateProfile({ nama: cleanNama, noHp: cleanHp.length > 0 ? cleanHp : null });
      setProfileSaved(true);
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : "Gagal menyimpan perubahan profil.");
    } finally {
      setProfileLoading(false);
    }
  };

  const handleChangePassword = async () => {
    setPwError(null);
    setPwSaved(false);
    if (!pwLama) {
      setPwError("Kata sandi lama wajib diisi.");
      return;
    }
    if (pwBaru.length < 8 || !/[A-Za-z]/.test(pwBaru) || !/[0-9]/.test(pwBaru)) {
      setPwError("Kata sandi baru minimal 8 karakter serta mengandung huruf dan angka.");
      return;
    }
    if (pwBaru === pwLama) {
      setPwError("Kata sandi baru tidak boleh sama dengan kata sandi lama.");
      return;
    }
    if (pwBaru !== pwKonfirm) {
      setPwError("Konfirmasi kata sandi baru tidak cocok.");
      return;
    }

    setPwLoading(true);
    try {
      await changePassword(pwLama, pwBaru);
      setPwLama("");
      setPwBaru("");
      setPwKonfirm("");
      setPwSaved(true);
    } catch (err) {
      setPwError(err instanceof Error ? err.message : "Gagal mengganti kata sandi.");
    } finally {
      setPwLoading(false);
    }
  };

  const displayName = session?.nama ?? "Kasir";
  const initials = getInitials(displayName);
  const kopdesNama = kopdesProfile?.nama ?? session?.kopdesNama ?? "Kopdes Merah Putih";
  const profileDirty =
    nama.trim() !== (session?.nama ?? "").trim() || noHp.trim() !== (session?.noHp ?? "").trim();

  return (
    <View className="flex-1 bg-surface-bg">
      <TopBar
        eyebrow="Akun Kasir"
        title="Profil & kata sandi"
        subtitle="Perbarui informasi pribadi kasir serta keamanan kata sandi akun Anda"
      />

      <ScrollView className="flex-1" contentContainerStyle={{ padding: 20, gap: 16 }}>
        {/* Banner offline jika perangkat sedang terputus */}
        {!isOnline && (
          <View className="flex-row items-center gap-3 bg-status-warning-bg border border-status-warning-border rounded-2xl px-4 py-3">
            <CloudOff size={18} color={POS_COLORS.warning} />
            <Text className="text-xs font-sans-medium text-status-warning flex-1 leading-4">
              Perangkat sedang dalam mode offline. Perubahan profil dan kata sandi memerlukan
              koneksi internet agar tercatat langsung di server & audit trail.
            </Text>
          </View>
        )}

        {/* Banner wajib ganti kata sandi */}
        {session?.wajibGantiSandi && (
          <View className="flex-row items-center gap-3 bg-brand-soft border border-brand-border rounded-2xl px-4 py-3">
            <AlertTriangle size={18} color={POS_COLORS.brand} />
            <Text className="text-xs font-sans-semibold text-status-danger flex-1 leading-4">
              Akun Anda ditandai wajib mengganti kata sandi awal. Segera perbarui kata sandi pada
              panel di sebelah kanan.
            </Text>
          </View>
        )}

        <View className="flex-row gap-4 items-start">
          {/* Kolom Kiri: Kartu Ringkas & Form Edit Profil */}
          <View
            style={{ flex: 1, ...SOFT_CARD_SHADOW }}
            className="bg-surface-card border border-surface-border rounded-2xl p-5 gap-4"
          >
            <View className="flex-row items-center gap-3.5 pb-4 border-b border-surface-hairline">
              <View
                style={{
                  width: 54,
                  height: 54,
                  borderRadius: 27,
                  backgroundColor: POS_COLORS.ink,
                }}
                className="items-center justify-center"
              >
                <Text className="text-lg font-display-semibold text-ink-cream">{initials}</Text>
              </View>
              <View className="flex-1 min-w-0">
                <EditorialEyebrow label="Identitas Akun" />
                <Text numberOfLines={1} className="text-xl font-display-semibold text-ink mt-0.5">
                  {displayName}
                </Text>
                <View className="flex-row items-center gap-2 mt-1 flex-wrap">
                  <Text className="text-xs font-mono text-ink-muted">
                    @{session?.username ?? "-"}
                  </Text>
                  <View className="px-2 py-0.5 rounded-full bg-surface-elevated border border-surface-border">
                    <Text className="text-[10px] font-mono-semibold text-ink-secondary">KASIR</Text>
                  </View>
                </View>
              </View>
            </View>

            <View className="flex-row items-center gap-2">
              <UserRound size={16} color={POS_COLORS.brand} />
              <Text className="text-base font-display-semibold text-ink">Edit profil</Text>
            </View>

            <View className="gap-3">
              <View>
                <Text className="text-xs font-sans-semibold text-ink mb-1.5">
                  Nama Lengkap <Text className="text-brand">*</Text>
                </Text>
                <TextInput
                  value={nama}
                  onChangeText={(t) => {
                    setNama(t);
                    setProfileError(null);
                    setProfileSaved(false);
                  }}
                  editable={isOnline && !profileLoading}
                  placeholder="Nama lengkap kasir"
                  placeholderTextColor={POS_COLORS.inkMuted}
                  className={`border rounded-xl px-4 py-3 text-sm font-sans text-ink ${
                    isOnline
                      ? "bg-surface-bg border-surface-strong"
                      : "bg-surface-elevated border-surface-border text-ink-muted"
                  }`}
                />
              </View>

              <View>
                <Text className="text-xs font-sans-semibold text-ink mb-1.5">
                  Nomor HP / WhatsApp (Opsional)
                </Text>
                <TextInput
                  value={noHp}
                  onChangeText={(t) => {
                    setNoHp(t);
                    setProfileError(null);
                    setProfileSaved(false);
                  }}
                  editable={isOnline && !profileLoading}
                  keyboardType="phone-pad"
                  placeholder="Contoh: 081234567890"
                  placeholderTextColor={POS_COLORS.inkMuted}
                  className={`border rounded-xl px-4 py-3 text-sm font-mono text-ink ${
                    isOnline
                      ? "bg-surface-bg border-surface-strong"
                      : "bg-surface-elevated border-surface-border text-ink-muted"
                  }`}
                />
              </View>

              {/* Field read-only yang dikelola Pengurus/Admin */}
              <View className="flex-row gap-2.5 pt-1">
                <View className="flex-1 bg-surface-elevated/70 border border-surface-hairline rounded-xl px-3.5 py-2.5">
                  <Text className="text-[10px] font-mono uppercase text-ink-muted">Username</Text>
                  <Text numberOfLines={1} className="text-xs font-mono-medium text-ink mt-0.5">
                    @{session?.username ?? "-"}
                  </Text>
                </View>
                <View className="flex-1 bg-surface-elevated/70 border border-surface-hairline rounded-xl px-3.5 py-2.5">
                  <Text className="text-[10px] font-mono uppercase text-ink-muted">Perangkat</Text>
                  <Text numberOfLines={1} className="text-xs font-mono-medium text-ink mt-0.5">
                    {session?.kodePerangkat ?? "-"}
                  </Text>
                </View>
              </View>

              <View className="bg-surface-elevated/70 border border-surface-hairline rounded-xl px-3.5 py-2.5">
                <Text className="text-[10px] font-mono uppercase text-ink-muted">
                  Kopdes Penugasan
                </Text>
                <Text numberOfLines={1} className="text-xs font-sans-semibold text-ink mt-0.5">
                  {kopdesNama}
                </Text>
                <Text className="text-[10px] font-sans text-ink-muted mt-0.5">
                  Username, peran, dan penugasan Kopdes dikelola oleh Pengurus / Administrator.
                </Text>
              </View>
            </View>

            {profileError && (
              <Text className="text-xs font-sans-semibold text-status-danger">{profileError}</Text>
            )}

            {profileSaved && !profileError && (
              <View className="flex-row items-center gap-2 bg-status-success-bg border border-status-success-border rounded-xl px-3.5 py-2.5">
                <CheckCircle2 size={15} color={POS_COLORS.success} />
                <Text className="text-xs font-sans-semibold text-status-success">
                  Perubahan profil tersimpan & tercatat di audit trail.
                </Text>
              </View>
            )}

            <Pressable
              disabled={!isOnline || profileLoading || !profileDirty}
              onPress={() => void handleSaveProfile()}
              style={{ minHeight: 48 }}
              className={`rounded-full flex-row items-center justify-center gap-2 ${
                !isOnline || profileLoading || !profileDirty
                  ? "bg-surface-strong"
                  : "bg-ink active:bg-ink-hover"
              }`}
            >
              {profileLoading && <ActivityIndicator size="small" color={POS_COLORS.inkCream} />}
              <Text
                className={`text-sm font-sans-semibold ${
                  !isOnline || profileLoading || !profileDirty ? "text-ink-muted" : "text-ink-cream"
                }`}
              >
                {profileLoading ? "Menyimpan..." : "Simpan Perubahan Profil"}
              </Text>
            </Pressable>
          </View>

          {/* Kolom Kanan: Ganti Kata Sandi (FR-AUT-08) */}
          <View
            style={{ flex: 1, ...SOFT_CARD_SHADOW }}
            className="bg-surface-card border border-surface-border rounded-2xl p-5 gap-4"
          >
            <View className="pb-4 border-b border-surface-hairline">
              <EditorialEyebrow label="Keamanan Akun" />
              <View className="flex-row items-center gap-2 mt-1">
                <KeyRound size={17} color={POS_COLORS.brand} />
                <Text className="text-xl font-display-semibold text-ink">Ganti kata sandi</Text>
              </View>
              <Text className="text-xs font-sans text-ink-secondary mt-1 leading-4">
                Sandi baru langsung memperbarui verifikasi offline 72 jam di tablet ini dan mencabut
                sesi perangkat lain secara otomatis.
              </Text>
            </View>

            <View className="gap-3">
              <PasswordField
                label="Kata Sandi Lama"
                value={pwLama}
                visible={showLama}
                editable={isOnline && !pwLoading}
                placeholder="Masukkan kata sandi saat ini"
                onToggleVisible={() => setShowLama((v) => !v)}
                onChangeText={(t) => {
                  setPwLama(t);
                  setPwError(null);
                  setPwSaved(false);
                }}
              />

              <PasswordField
                label="Kata Sandi Baru"
                value={pwBaru}
                visible={showBaru}
                editable={isOnline && !pwLoading}
                placeholder="Minimal 8 karakter, huruf & angka"
                onToggleVisible={() => setShowBaru((v) => !v)}
                onChangeText={(t) => {
                  setPwBaru(t);
                  setPwError(null);
                  setPwSaved(false);
                }}
              />

              <PasswordField
                label="Konfirmasi Kata Sandi Baru"
                value={pwKonfirm}
                visible={showKonfirm}
                editable={isOnline && !pwLoading}
                placeholder="Ulangi kata sandi baru"
                onToggleVisible={() => setShowKonfirm((v) => !v)}
                onChangeText={(t) => {
                  setPwKonfirm(t);
                  setPwError(null);
                  setPwSaved(false);
                }}
              />
            </View>

            <View className="flex-row items-start gap-2.5 bg-surface-elevated border border-surface-border rounded-xl p-3">
              <ShieldCheck size={16} color={POS_COLORS.success} style={{ marginTop: 1 }} />
              <Text className="text-[11px] font-sans text-ink-secondary flex-1 leading-4">
                Syarat keamanan: minimal{" "}
                <Text className="font-sans-semibold text-ink">8 karakter</Text> dengan kombinasi{" "}
                <Text className="font-sans-semibold text-ink">huruf dan angka</Text>, serta berbeda
                dari kata sandi sebelumnya.
              </Text>
            </View>

            {pwError && (
              <Text className="text-xs font-sans-semibold text-status-danger">{pwError}</Text>
            )}

            {pwSaved && !pwError && (
              <View className="flex-row items-center gap-2 bg-status-success-bg border border-status-success-border rounded-xl px-3.5 py-2.5">
                <CheckCircle2 size={15} color={POS_COLORS.success} />
                <Text className="text-xs font-sans-semibold text-status-success">
                  Kata sandi berhasil diperbarui. Verifikasi offline lokal ikut diperbarui.
                </Text>
              </View>
            )}

            <Pressable
              disabled={!isOnline || pwLoading || !pwLama || !pwBaru || !pwKonfirm}
              onPress={() => void handleChangePassword()}
              style={{ minHeight: 48 }}
              className={`rounded-full flex-row items-center justify-center gap-2 ${
                !isOnline || pwLoading || !pwLama || !pwBaru || !pwKonfirm
                  ? "bg-surface-strong"
                  : "bg-ink active:bg-ink-hover"
              }`}
            >
              {pwLoading && <ActivityIndicator size="small" color={POS_COLORS.inkCream} />}
              <Text
                className={`text-sm font-sans-semibold ${
                  !isOnline || pwLoading || !pwLama || !pwBaru || !pwKonfirm
                    ? "text-ink-muted"
                    : "text-ink-cream"
                }`}
              >
                {pwLoading ? "Memperbarui Sandi..." : "Perbarui Kata Sandi"}
              </Text>
            </Pressable>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

function PasswordField({
  label,
  value,
  visible,
  editable,
  placeholder,
  onToggleVisible,
  onChangeText,
}: {
  label: string;
  value: string;
  visible: boolean;
  editable: boolean;
  placeholder: string;
  onToggleVisible: () => void;
  onChangeText: (text: string) => void;
}) {
  return (
    <View>
      <Text className="text-xs font-sans-semibold text-ink mb-1.5">{label}</Text>
      <View
        className={`flex-row items-center border rounded-xl pr-1.5 ${
          editable
            ? "bg-surface-bg border-surface-strong"
            : "bg-surface-elevated border-surface-border"
        }`}
      >
        <TextInput
          value={value}
          onChangeText={onChangeText}
          editable={editable}
          secureTextEntry={!visible}
          placeholder={placeholder}
          placeholderTextColor={POS_COLORS.inkMuted}
          className="flex-1 px-4 py-3 text-sm font-sans text-ink"
        />
        <Pressable
          onPress={onToggleVisible}
          style={{ width: 38, height: 38 }}
          className="items-center justify-center"
        >
          {visible ? (
            <EyeOff size={16} color={POS_COLORS.inkMuted} />
          ) : (
            <Eye size={16} color={POS_COLORS.inkMuted} />
          )}
        </Pressable>
      </View>
    </View>
  );
}
