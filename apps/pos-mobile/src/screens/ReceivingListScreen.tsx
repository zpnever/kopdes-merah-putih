import { formatRupiah, formatTanggalKopdes } from "@kopdes/shared/format";
import * as ImagePicker from "expo-image-picker";
import {
  AlertTriangle,
  BadgeCheck,
  Camera,
  ImageIcon,
  Maximize2,
  PackagePlus,
  Plus,
  RefreshCw,
  Search,
  X,
} from "lucide-react-native";
import { useEffect, useMemo, useState } from "react";
import { Image, Modal, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { EmptyState, SyncBadge, VerifikasiBuktiBadge, formatQty } from "../components/Common";
import { TopBar } from "../components/TopBar";
import { usePos } from "../state/PosContext";
import { compressAndPersistNotaPhoto } from "../sync/imageCompress";
import { POS_COLORS, POS_FONTS, SOFT_CARD_SHADOW } from "../theme";

type VerifFilter =
  | "ALL"
  | "BELUM_DIVERIFIKASI"
  | "VALID"
  | "TIDAK_VALID"
  | "PERLU_KLARIFIKASI"
  | "TANPA_BUKTI";

const FILTER_OPTIONS: ReadonlyArray<{ id: VerifFilter; label: string }> = [
  { id: "ALL", label: "Semua" },
  { id: "BELUM_DIVERIFIKASI", label: "Belum Diverifikasi" },
  { id: "VALID", label: "Valid" },
  { id: "PERLU_KLARIFIKASI", label: "Perlu Klarifikasi" },
  { id: "TIDAK_VALID", label: "Tidak Valid" },
  { id: "TANPA_BUKTI", label: "Tanpa Foto" },
];

/**
 * `POS-07` — Daftar & Detail Penerimaan Barang (`UC-07`).
 * Split-pane: Kiri 42% daftar nota penerimaan; Kanan 58% detail item, foto nota zoomable,
 * tombol Unggah/Kirim Ulang Foto, delta harga beli, badge Margin Tipis, & catatan verifikasi.
 */
export function ReceivingListScreen() {
  const {
    pembelianList,
    photoQueueList,
    selectedPembelianId,
    setSelectedPembelianId,
    getPembelianById,
    attachPembelianPhoto,
    retryPhotoId,
    kopdesProfile,
    session,
    apiBaseUrl,
    navigate,
    showToast,
  } = usePos();

  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<VerifFilter>("ALL");
  const [zoomOpen, setZoomOpen] = useState(false);

  const zona = kopdesProfile?.zonaWaktu ?? session?.zonaWaktu ?? "Asia/Jakarta";

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return pembelianList.filter((p) => {
      if (filter === "TANPA_BUKTI" && p.statusBukti !== "TANPA_BUKTI") return false;
      if (
        filter !== "ALL" &&
        filter !== "TANPA_BUKTI" &&
        (p.statusVerifikasiBukti ?? (p.statusBukti === "LENGKAP" ? "BELUM_DIVERIFIKASI" : null)) !==
          filter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        p.nomorPembelian.toLowerCase().includes(q) ||
        (p.nomorNotaPemasok?.toLowerCase().includes(q) ?? false) ||
        p.pemasokNama.toLowerCase().includes(q)
      );
    });
  }, [filter, pembelianList, query]);

  useEffect(() => {
    if (!selectedPembelianId && filtered[0]) {
      setSelectedPembelianId(filtered[0].id);
    }
  }, [filtered, selectedPembelianId, setSelectedPembelianId]);

  const detail = useMemo(() => {
    const targetId = selectedPembelianId ?? filtered[0]?.id;
    return targetId ? getPembelianById(targetId) : null;
  }, [filtered, getPembelianById, selectedPembelianId]);

  const relatedPhotoQueue = useMemo(() => {
    if (!detail) return null;
    return photoQueueList.find((q) => q.pembelianId === detail.id) ?? null;
  }, [detail, photoQueueList]);

  const photoUri = useMemo(() => {
    if (!detail) return null;
    if (detail.photoLocalUri) return detail.photoLocalUri;
    if (detail.photoRemoteUrl) {
      return detail.photoRemoteUrl.startsWith("http")
        ? detail.photoRemoteUrl
        : `${apiBaseUrl}${detail.photoRemoteUrl}`;
    }
    return null;
  }, [apiBaseUrl, detail]);

  const handlePickPhoto = async (source: "camera" | "library") => {
    if (!detail) return;
    try {
      const res =
        source === "camera"
          ? await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.9 })
          : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.9 });
      if (res.canceled || !res.assets[0]) return;
      const asset = res.assets[0];
      const compressed = await compressAndPersistNotaPhoto({
        sourceUri: asset.uri,
        originalFilename: asset.fileName ?? `nota-${detail.nomorPembelian}.jpg`,
        originalWidth: asset.width,
      });
      attachPembelianPhoto(detail.id, compressed);
    } catch (err) {
      showToast("danger", err instanceof Error ? err.message : "Gagal memproses foto nota.");
    }
  };

  return (
    <View className="flex-1 bg-surface-bg">
      <TopBar
        eyebrow="Pembelian"
        title="Penerimaan barang masuk"
        subtitle="Daftar nota pemasok, foto bukti fisik, & status verifikasi Pemerintah"
      />

      <View className="flex-1 flex-row">
        {/* Kiri 42%: Daftar Nota Penerimaan */}
        <View
          style={{ width: "42%" }}
          className="bg-surface-card border-r border-surface-border p-4 gap-3"
        >
          <View className="flex-row items-center gap-2">
            <View
              style={{ minHeight: 44 }}
              className="flex-1 flex-row items-center border border-surface-strong rounded-full px-3.5 gap-2 bg-surface-bg"
            >
              <Search size={15} color={POS_COLORS.inkMuted} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Cari no. nota atau pemasok..."
                placeholderTextColor={POS_COLORS.inkMuted}
                className="flex-1 text-xs font-sans text-ink"
              />
            </View>
            <Pressable
              onPress={() => navigate("POS-08")}
              style={{ minHeight: 44 }}
              className="px-4 rounded-full bg-ink flex-row items-center gap-1.5 active:bg-ink-hover"
            >
              <Plus size={15} color={POS_COLORS.inkCream} />
              <Text className="text-xs font-sans-semibold text-ink-cream">Catat Masuk</Text>
            </Pressable>
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ flexGrow: 0, flexShrink: 0 }}
            contentContainerStyle={{
              gap: 6,
              paddingVertical: 2,
              paddingRight: 8,
              alignItems: "center",
            }}
          >
            {FILTER_OPTIONS.map((opt) => {
              const active = filter === opt.id;
              return (
                <Pressable
                  key={opt.id}
                  onPress={() => setFilter(opt.id)}
                  style={{
                    height: 32,
                    paddingHorizontal: 13,
                    borderRadius: 999,
                    borderWidth: 1,
                    borderColor: active ? POS_COLORS.ink : POS_COLORS.border,
                    backgroundColor: active ? POS_COLORS.ink : POS_COLORS.bg,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0,
                  }}
                >
                  <Text
                    numberOfLines={1}
                    textBreakStrategy="simple"
                    style={{
                      fontFamily: active ? POS_FONTS.sansSemiBold : POS_FONTS.sansMedium,
                      fontSize: 11,
                      lineHeight: 15,
                      includeFontPadding: false,
                      color: active ? POS_COLORS.inkCream : POS_COLORS.inkSecondary,
                    }}
                  >
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          {filtered.length === 0 ? (
            <EmptyState
              icon={<PackagePlus size={25} color={POS_COLORS.inkMuted} />}
              title="Belum ada penerimaan barang"
              description="Catat barang masuk dari pemasok terdaftar beserta foto nota fisiknya."
              actionLabel="+ Catat Barang Masuk"
              onAction={() => navigate("POS-08")}
            />
          ) : (
            <ScrollView className="flex-1" contentContainerStyle={{ gap: 8, paddingBottom: 16 }}>
              {filtered.map((p) => {
                const isSelected = detail?.id === p.id;
                return (
                  <Pressable
                    key={p.id}
                    onPress={() => setSelectedPembelianId(p.id)}
                    className={`rounded-2xl border p-3.5 gap-2 ${
                      isSelected
                        ? "bg-surface-elevated border-brand border-2"
                        : "bg-surface-bg/70 border-surface-border active:bg-surface-elevated"
                    }`}
                  >
                    <View className="flex-row items-start justify-between gap-2">
                      <View className="flex-1">
                        <View className="flex-row items-center gap-1">
                          <Text numberOfLines={1} className="text-sm font-sans-semibold text-ink">
                            {p.pemasokNama}
                          </Text>
                          {p.pemasokTerverifikasi && (
                            <BadgeCheck size={14} color={POS_COLORS.success} />
                          )}
                        </View>
                        <Text className="text-[11px] font-mono text-ink-secondary mt-0.5">
                          {p.nomorPembelian}
                          {p.nomorNotaPemasok ? ` • Nota ${p.nomorNotaPemasok}` : ""}
                        </Text>
                      </View>
                      <Text className="text-sm font-mono-semibold text-ink">
                        {formatRupiah(p.total)}
                      </Text>
                    </View>

                    <View className="flex-row items-center justify-between flex-wrap gap-1.5">
                      <View className="flex-row items-center gap-1.5 flex-wrap">
                        <View
                          className={`px-2 py-0.5 rounded-full border ${
                            p.sumberBayar === "LACI_KASIR"
                              ? "bg-status-warning-bg border-status-warning-border"
                              : "bg-surface-elevated border-surface-border"
                          }`}
                        >
                          <Text
                            className={`text-[10px] font-sans-semibold ${
                              p.sumberBayar === "LACI_KASIR"
                                ? "text-status-warning"
                                : "text-ink-secondary"
                            }`}
                          >
                            {p.sumberBayar === "LACI_KASIR" ? "Laci Kasir" : "Transfer Pusat"}
                          </Text>
                        </View>
                        <VerifikasiBuktiBadge
                          statusBukti={p.statusBukti}
                          statusVerifikasi={p.statusVerifikasiBukti}
                        />
                        {p.isMarginTipis && (
                          <View className="px-2 py-0.5 rounded-full bg-status-warning-bg border border-status-warning-border">
                            <Text className="text-[10px] font-mono-semibold text-status-warning">
                              Margin Tipis
                            </Text>
                          </View>
                        )}
                      </View>
                      <Text className="text-[10px] font-mono text-ink-muted">
                        {formatTanggalKopdes(p.waktuPembelian, zona, false)}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
          )}
        </View>

        {/* Kanan 58%: Panel Detail Nota Penerimaan */}
        <ScrollView
          style={{ width: "58%" }}
          className="flex-1 p-5"
          contentContainerStyle={{ gap: 14, paddingBottom: 28 }}
        >
          {!detail ? (
            <EmptyState
              icon={<ImageIcon size={26} color={POS_COLORS.inkMuted} />}
              title="Pilih nota penerimaan"
              description="Ketuk salah satu kartu penerimaan barang di sebelah kiri untuk melihat foto nota, rincian item, dan status verifikasi."
            />
          ) : (
            <>
              {/* Header detail */}
              <View
                style={SOFT_CARD_SHADOW}
                className="bg-surface-card border border-surface-border rounded-2xl p-5 gap-3"
              >
                <View className="flex-row items-start justify-between gap-3">
                  <View className="flex-1">
                    <View className="flex-row items-center gap-2 flex-wrap">
                      <Text className="text-xl font-display-semibold text-ink">
                        {detail.pemasokNama}
                      </Text>
                      {detail.pemasokTerverifikasi && (
                        <View className="flex-row items-center gap-1 px-2 py-0.5 rounded-full bg-status-success-bg border border-status-success-border">
                          <BadgeCheck size={11} color={POS_COLORS.success} />
                          <Text className="text-[10px] font-sans-semibold text-status-success">
                            Mitra Terverifikasi
                          </Text>
                        </View>
                      )}
                    </View>
                    <Text className="text-xs font-mono text-ink-secondary mt-1">
                      {detail.nomorPembelian}
                      {detail.nomorNotaPemasok ? ` • No. Nota: ${detail.nomorNotaPemasok}` : ""}
                    </Text>
                    <Text className="text-xs font-sans text-ink-muted mt-0.5">
                      Diterima {formatTanggalKopdes(detail.waktuPembelian, zona, true)} oleh{" "}
                      {detail.kasirNama} ({detail.kodePerangkat})
                    </Text>
                  </View>
                  <View className="items-end gap-1.5">
                    <Text className="text-2xl font-display-bold text-brand">
                      {formatRupiah(detail.total)}
                    </Text>
                    <SyncBadge status={detail.statusSinkron} />
                  </View>
                </View>

                <View className="flex-row flex-wrap gap-2 pt-2.5 border-t border-surface-hairline">
                  <VerifikasiBuktiBadge
                    statusBukti={detail.statusBukti}
                    statusVerifikasi={detail.statusVerifikasiBukti}
                  />
                  <View className="px-2.5 py-1 rounded-full bg-surface-elevated border border-surface-border">
                    <Text className="text-[11px] font-sans-medium text-ink">
                      Sumber Bayar:{" "}
                      {detail.sumberBayar === "LACI_KASIR"
                        ? "Tunai Laci Kasir"
                        : "Transfer Pusat / Pengurus"}
                    </Text>
                  </View>
                  {detail.isMarginTipis && (
                    <View className="flex-row items-center gap-1 px-2.5 py-1 rounded-full bg-status-warning-bg border border-status-warning-border">
                      <AlertTriangle size={12} color={POS_COLORS.warning} />
                      <Text className="text-[11px] font-sans-semibold text-status-warning">
                        Ada SKU Margin Tipis
                      </Text>
                    </View>
                  )}
                </View>

                {detail.catatanVerifikasiBukti && (
                  <View className="bg-status-info-bg border border-status-info-border rounded-xl p-3">
                    <Text className="text-[11px] font-sans-semibold text-status-info">
                      Catatan Verifikasi Pemerintah:
                    </Text>
                    <Text className="text-xs font-sans text-status-info mt-0.5">
                      {detail.catatanVerifikasiBukti}
                    </Text>
                  </View>
                )}

                {detail.catatan && (
                  <Text className="text-xs font-sans text-ink-secondary italic">
                    Catatan kasir: "{detail.catatan}"
                  </Text>
                )}
              </View>

              {/* Foto Nota Fisik */}
              <View
                style={SOFT_CARD_SHADOW}
                className="bg-surface-card border border-surface-border rounded-2xl p-4 gap-3"
              >
                <View className="flex-row items-center justify-between flex-wrap gap-2">
                  <Text className="text-base font-display-semibold text-ink">
                    Foto nota fisik pemasok
                  </Text>
                  <View className="flex-row gap-2">
                    {relatedPhotoQueue && relatedPhotoQueue.status !== "TERSINKRON" && (
                      <Pressable
                        onPress={() => void retryPhotoId(relatedPhotoQueue.id)}
                        style={{ minHeight: 36 }}
                        className="px-3 rounded-full bg-status-warning-bg border border-status-warning-border flex-row items-center gap-1"
                      >
                        <RefreshCw size={12} color={POS_COLORS.warning} />
                        <Text className="text-xs font-sans-semibold text-status-warning">
                          Unggah Ulang
                        </Text>
                      </Pressable>
                    )}
                    <Pressable
                      onPress={() => void handlePickPhoto("camera")}
                      style={{ minHeight: 36 }}
                      className="px-3 rounded-full bg-surface-elevated border border-surface-border flex-row items-center gap-1 active:bg-surface-void"
                    >
                      <Camera size={12} color={POS_COLORS.ink} />
                      <Text className="text-xs font-sans-semibold text-ink">
                        {photoUri ? "Jepret Ulang" : "Foto Nota"}
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => void handlePickPhoto("library")}
                      style={{ minHeight: 36 }}
                      className="px-3 rounded-full bg-surface-elevated border border-surface-border flex-row items-center gap-1 active:bg-surface-void"
                    >
                      <ImageIcon size={12} color={POS_COLORS.ink} />
                      <Text className="text-xs font-sans-semibold text-ink">Galeri</Text>
                    </Pressable>
                  </View>
                </View>

                {photoUri ? (
                  <Pressable
                    onPress={() => setZoomOpen(true)}
                    className="rounded-xl overflow-hidden border border-surface-border bg-surface-elevated relative"
                    style={{ height: 180 }}
                  >
                    <Image
                      source={{ uri: photoUri }}
                      style={{ width: "100%", height: "100%" }}
                      resizeMode="cover"
                    />
                    <View
                      style={{
                        position: "absolute",
                        bottom: 10,
                        right: 10,
                        backgroundColor: "rgba(26, 41, 53, 0.78)",
                      }}
                      className="flex-row items-center gap-1.5 px-3 py-1 rounded-full"
                    >
                      <Maximize2 size={11} color={POS_COLORS.inkCream} />
                      <Text className="text-[11px] font-sans-medium text-ink-cream">
                        Ketuk untuk perbesar
                      </Text>
                    </View>
                  </Pressable>
                ) : (
                  <View className="rounded-xl border border-dashed border-status-danger-border bg-status-danger-bg/60 p-5 items-center gap-1">
                    <Text className="text-xs font-sans-semibold text-status-danger">
                      Belum ada foto nota dilampirkan
                    </Text>
                    <Text className="text-[11px] font-sans text-status-danger/85 text-center">
                      Pengeluaran tanpa bukti akan menurunkan skor kepatuhan koperasi.
                    </Text>
                  </View>
                )}

                {relatedPhotoQueue?.lastError && (
                  <Text className="text-[11px] font-sans-semibold text-status-danger">
                    Galat unggah terakhir: {relatedPhotoQueue.lastError}
                  </Text>
                )}
              </View>

              {/* Rincian Item Barang Masuk */}
              <View
                style={SOFT_CARD_SHADOW}
                className="bg-surface-card border border-surface-border rounded-2xl overflow-hidden"
              >
                <View className="px-4 py-3 bg-surface-elevated border-b border-surface-border">
                  <Text className="text-sm font-sans-semibold text-ink">
                    Rincian Barang Diterima ({detail.items?.length ?? 0} SKU)
                  </Text>
                </View>
                <View className="divide-y divide-surface-hairline">
                  {(detail.items ?? []).map((it) => {
                    const delta =
                      it.hargaBeliSebelumnya !== null
                        ? it.hargaBeliSatuan - it.hargaBeliSebelumnya
                        : null;
                    const sisaMargin = it.hargaJualSaatItu - it.hargaBeliSatuan;
                    return (
                      <View key={it.id} className="px-4 py-3 gap-1">
                        <View className="flex-row items-start justify-between gap-2">
                          <View className="flex-1">
                            <View className="flex-row items-center flex-wrap gap-1.5">
                              <Text className="text-sm font-sans-semibold text-ink">
                                {it.namaBarang}
                              </Text>
                              <Text className="text-[10px] font-mono text-ink-muted">
                                {it.kodeSku}
                              </Text>
                              {it.isMarginTipis && (
                                <View className="px-2 py-0.5 rounded-full bg-status-warning-bg border border-status-warning-border">
                                  <Text className="text-[10px] font-mono-semibold text-status-warning">
                                    Margin Tipis ({formatRupiah(sisaMargin)}/{it.satuan})
                                  </Text>
                                </View>
                              )}
                            </View>
                            <View className="flex-row items-center gap-2 mt-0.5 flex-wrap">
                              <Text className="text-xs font-mono text-ink-secondary">
                                {formatQty(it.jumlah)} {it.satuan} ×{" "}
                                {formatRupiah(it.hargaBeliSatuan)}
                              </Text>
                              {delta !== null && delta !== 0 && (
                                <Text
                                  className={`text-[11px] font-mono-semibold ${
                                    delta > 0 ? "text-status-danger" : "text-status-success"
                                  }`}
                                >
                                  ({delta > 0 ? "+" : ""}
                                  {formatRupiah(delta)} dr beli lalu)
                                </Text>
                              )}
                              <Text className="text-[11px] font-sans text-ink-muted">
                                • Jual toko: {formatRupiah(it.hargaJualSaatItu)}
                              </Text>
                            </View>
                          </View>
                          <Text className="text-sm font-mono-semibold text-ink">
                            {formatRupiah(it.subtotal)}
                          </Text>
                        </View>
                      </View>
                    );
                  })}
                </View>
              </View>
            </>
          )}
        </ScrollView>
      </View>

      {/* Modal zoom foto nota */}
      <Modal
        visible={zoomOpen && Boolean(photoUri)}
        transparent
        animationType="fade"
        onRequestClose={() => setZoomOpen(false)}
      >
        <View
          style={{ backgroundColor: "rgba(26, 41, 53, 0.92)" }}
          className="flex-1 items-center justify-center p-6"
        >
          <Pressable
            onPress={() => setZoomOpen(false)}
            style={{ position: "absolute", top: 28, right: 28, width: 46, height: 46, zIndex: 10 }}
            className="rounded-full bg-surface-card/20 items-center justify-center"
          >
            <X size={24} color={POS_COLORS.inkCream} />
          </Pressable>
          {photoUri && (
            <Image
              source={{ uri: photoUri }}
              style={{ width: "92%", height: "85%" }}
              resizeMode="contain"
            />
          )}
        </View>
      </Modal>
    </View>
  );
}
