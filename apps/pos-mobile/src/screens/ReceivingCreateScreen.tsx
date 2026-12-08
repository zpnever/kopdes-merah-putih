import type { SumberBayar } from "@kopdes/shared/enums";
import { formatRupiah, formatTanggalKopdes } from "@kopdes/shared/format";
import { cekMarginTipis } from "@kopdes/shared/rules";
import * as ImagePicker from "expo-image-picker";
import {
  AlertTriangle,
  ArrowLeft,
  BadgeCheck,
  Building2,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ImageIcon,
  LayoutGrid,
  Minus,
  Package,
  Plus,
  Search,
  Trash2,
  Wallet,
  X,
} from "lucide-react-native";
import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { formatQty } from "../components/Common";
import { TopBar } from "../components/TopBar";
import { POS_CATEGORIES } from "../config";
import type { AttachedPhotoInput } from "../db/repository";
import { usePos } from "../state/PosContext";
import { compressAndPersistNotaPhoto } from "../sync/imageCompress";
import { POPOVER_SHADOW, POS_COLORS, POS_FONTS, SOFT_CARD_SHADOW } from "../theme";
import type { LocalBarang } from "../types";

interface DraftReceiveLine {
  barang: LocalBarang;
  jumlah: number;
  hargaBeliSatuan: number;
}

function buildNotaPlaceholder(kodePemasok?: string | null): string {
  const parts = (kodePemasok ?? "").split("-").filter(Boolean);
  const tag = parts[parts.length - 1] ?? "MTR";
  const now = new Date();
  const ym = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}`;
  return `SJ-${tag}-${ym}-001`;
}

/**
 * `POS-08` — Catat Barang Masuk Baru (`UC-07`, `FR-POS-06, 17, 18`).
 * Desain *Fieldnote Nusantara* bergaya *Editorial Invoice Ledger*:
 * - Dropdown searchable untuk Pemasok Terdaftar (dengan kode pemasok unik `PM-SKM-2601-BLG`).
 * - Pencarian barang autocomplete instan + Modal Katalog 2 kolom (multi-pilih).
 * - Tabel ledger `Item Diterima` bersih & adaptif sesuai lebar tablet/sidebar.
 */
export function ReceivingCreateScreen() {
  const {
    pemasokList,
    barangList,
    activeShift,
    kopdesProfile,
    session,
    diskStatus,
    createPembelian,
    navigate,
    showToast,
  } = usePos();

  const [ledgerWidth, setLedgerWidth] = useState(0);
  const isWideLedger = ledgerWidth >= 640;

  const [selectedPemasokId, setSelectedPemasokId] = useState<string>(pemasokList[0]?.id ?? "");
  const [supplierModalOpen, setSupplierModalOpen] = useState(false);
  const [supplierQuery, setSupplierQuery] = useState("");

  const [catalogModalOpen, setCatalogModalOpen] = useState(false);
  const [catalogQuery, setCatalogQuery] = useState("");
  const [catalogCategory, setCatalogCategory] = useState<string>("Semua");

  const [nomorNota, setNomorNota] = useState("");
  const [searchItem, setSearchItem] = useState("");
  const [lines, setLines] = useState<DraftReceiveLine[]>([]);
  const [sumberBayar, setSumberBayar] = useState<SumberBayar>("TRANSFER_PUSAT");
  const [catatan, setCatatan] = useState("");
  const [photo, setPhoto] = useState<AttachedPhotoInput | null>(null);
  const [compressing, setCompressing] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!selectedPemasokId && pemasokList[0]) {
      setSelectedPemasokId(pemasokList[0].id);
    }
  }, [pemasokList, selectedPemasokId]);

  const zona = kopdesProfile?.zonaWaktu ?? session?.zonaWaktu ?? "Asia/Jakarta";
  const selectedPemasok = useMemo(
    () => pemasokList.find((p) => p.id === selectedPemasokId) ?? null,
    [pemasokList, selectedPemasokId],
  );

  const filteredSuppliers = useMemo(() => {
    const q = supplierQuery.trim().toLowerCase();
    if (!q) return pemasokList;
    return pemasokList.filter(
      (p) =>
        p.nama.toLowerCase().includes(q) ||
        p.kode.toLowerCase().includes(q) ||
        (p.kontak?.toLowerCase().includes(q) ?? false) ||
        (p.alamat?.toLowerCase().includes(q) ?? false),
    );
  }, [pemasokList, supplierQuery]);

  const qtyByBarangId = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of lines) m.set(l.barang.id, l.jumlah);
    return m;
  }, [lines]);

  const availableCategories = useMemo(() => {
    if (barangList.length === 0) return ["Semua"];
    const present = new Set(barangList.map((b) => b.kategori));
    const ordered: string[] = ["Semua"];
    for (const cat of POS_CATEGORIES) {
      if (cat !== "Semua" && present.has(cat)) {
        ordered.push(cat);
        present.delete(cat);
      }
    }
    for (const extra of present) ordered.push(extra);
    return ordered;
  }, [barangList]);

  const searchResults = useMemo(() => {
    const q = searchItem.trim().toLowerCase();
    if (!q) return [];
    return barangList
      .filter(
        (b) =>
          b.nama.toLowerCase().includes(q) ||
          b.kodeSku.toLowerCase().includes(q) ||
          (b.barcode?.toLowerCase().includes(q) ?? false),
      )
      .slice(0, 6);
  }, [barangList, searchItem]);

  const catalogFiltered = useMemo(() => {
    const q = catalogQuery.trim().toLowerCase();
    return barangList.filter((b) => {
      if (catalogCategory !== "Semua" && b.kategori !== catalogCategory) return false;
      if (!q) return true;
      return (
        b.nama.toLowerCase().includes(q) ||
        b.kodeSku.toLowerCase().includes(q) ||
        (b.barcode?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [barangList, catalogCategory, catalogQuery]);

  const addLine = (barang: LocalBarang, clearSearch = false) => {
    setLines((prev) => {
      const idx = prev.findIndex((l) => l.barang.id === barang.id);
      if (idx !== -1) {
        const copy = [...prev];
        const curr = copy[idx];
        if (curr) copy[idx] = { ...curr, jumlah: Math.round((curr.jumlah + 1) * 1000) / 1000 };
        return copy;
      }
      return [...prev, { barang, jumlah: 1, hargaBeliSatuan: barang.hargaBeli }];
    });
    if (clearSearch) setSearchItem("");
  };

  const handleSearchSubmit = () => {
    const q = searchItem.trim().toLowerCase();
    if (!q) return;
    const exact = barangList.find(
      (b) => b.kodeSku.toLowerCase() === q || (b.barcode?.toLowerCase() === q && q.length > 0),
    );
    if (exact) {
      addLine(exact, true);
      return;
    }
    if (searchResults.length === 1 && searchResults[0]) {
      addLine(searchResults[0], true);
    }
  };

  const updateLineQty = (barangId: string, nextQty: number) => {
    const clean = Math.round(nextQty * 1000) / 1000;
    if (!Number.isFinite(clean) || clean <= 0) {
      setLines((prev) => prev.filter((l) => l.barang.id !== barangId));
      return;
    }
    setLines((prev) => prev.map((l) => (l.barang.id === barangId ? { ...l, jumlah: clean } : l)));
  };

  const updateLinePrice = (barangId: string, harga: number) => {
    setLines((prev) =>
      prev.map((l) =>
        l.barang.id === barangId ? { ...l, hargaBeliSatuan: Math.max(0, Math.round(harga)) } : l,
      ),
    );
  };

  const summary = useMemo(() => {
    let totalUnits = 0;
    let totalValue = 0;
    let marginAlerts = 0;
    for (const l of lines) {
      totalUnits = Math.round((totalUnits + l.jumlah) * 1000) / 1000;
      totalValue += Math.round(l.jumlah * l.hargaBeliSatuan);
      if (
        cekMarginTipis({
          hargaBeliBaru: l.hargaBeliSatuan,
          hargaJualSaatIni: l.barang.hargaJual,
        }).isMarginTipis
      ) {
        marginAlerts += 1;
      }
    }
    return { totalSku: lines.length, totalUnits, totalValue, marginAlerts };
  }, [lines]);

  const handleCapturePhoto = async (source: "camera" | "library") => {
    try {
      const res =
        source === "camera"
          ? await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.9 })
          : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.9 });
      if (res.canceled || !res.assets[0]) return;
      const asset = res.assets[0];
      setCompressing(true);
      const compressed = await compressAndPersistNotaPhoto({
        sourceUri: asset.uri,
        originalFilename: asset.fileName ?? `nota-${Date.now()}.jpg`,
        originalWidth: asset.width,
      });
      setPhoto(compressed);
      showToast("success", "Foto nota berhasil dikompresi dan siap disimpan.");
    } catch (err) {
      showToast(
        "danger",
        err instanceof Error ? err.message : "Gagal mengambil atau mengompresi foto nota.",
      );
    } finally {
      setCompressing(false);
    }
  };

  const handleSave = async () => {
    if (!selectedPemasokId) {
      showToast("warning", "Pilih pemasok terdaftar terlebih dahulu.");
      return;
    }
    if (lines.length === 0) {
      showToast("warning", "Tambahkan minimal 1 barang yang diterima.");
      return;
    }
    if (summary.totalValue <= 0) {
      showToast("warning", "Total nilai pembelian harus lebih dari Rp0.");
      return;
    }
    setSaving(true);
    try {
      await createPembelian({
        pemasokId: selectedPemasokId,
        nomorNotaPemasok: nomorNota.trim() || null,
        sumberBayar,
        catatan: catatan.trim() || null,
        items: lines.map((l) => ({
          barangId: l.barang.id,
          jumlah: l.jumlah,
          hargaBeliSatuan: l.hargaBeliSatuan,
        })),
        photo,
      });
    } catch (err) {
      showToast("danger", err instanceof Error ? err.message : "Gagal menyimpan barang masuk.");
    } finally {
      setSaving(false);
    }
  };

  const isBlocked = diskStatus.level === "BLOCKED";
  const drawerBalance = activeShift?.kasEkspektasi ?? 0;

  return (
    <View className="flex-1 bg-surface-bg">
      <TopBar
        eyebrow="Pembelian Baru"
        title="Catat barang masuk baru"
        subtitle={`Waktu terima otomatis: ${formatTanggalKopdes(new Date(), zona, true)}`}
      />

      <View className="flex-1 flex-row">
        {/* Kiri 63%: Info Pemasok (Dropdown) + Unified Ledger Barang Diterima */}
        <View style={{ flex: 63, minWidth: 0 }}>
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 28 }}
            keyboardShouldPersistTaps="handled"
          >
            <View className="flex-row items-center justify-between gap-2">
              <Pressable
                onPress={() => navigate("POS-07")}
                style={{ minHeight: 36 }}
                className="flex-row items-center gap-1.5 self-start px-3.5 py-1.5 rounded-full bg-surface-card border border-surface-border active:bg-surface-elevated"
              >
                <ArrowLeft size={14} color={POS_COLORS.ink} />
                <Text className="text-xs font-sans-semibold text-ink">
                  Kembali ke Daftar Penerimaan
                </Text>
              </Pressable>
              <Text className="text-[10px] font-mono text-ink-muted">
                Penambahan pemasok baru oleh Pengurus
              </Text>
            </View>

            {/* Kartu 1: Dropdown Pemasok Terdaftar + No. Nota tersusun vertikal (kolom) */}
            <View
              style={SOFT_CARD_SHADOW}
              className="bg-surface-card border border-surface-border rounded-2xl p-4 gap-3"
            >
              <View className="gap-3">
                {/* Dropdown Pemasok Terdaftar */}
                <View className="gap-1.5">
                  <Text className="text-xs font-sans-semibold text-ink">
                    Pemasok Terdaftar <Text className="text-brand">*</Text>
                  </Text>
                  <Pressable
                    onPress={() => {
                      setSupplierQuery("");
                      setSupplierModalOpen(true);
                    }}
                    style={{
                      minHeight: 50,
                      paddingHorizontal: 14,
                      paddingVertical: 8,
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: POS_COLORS.borderStrong,
                      backgroundColor: POS_COLORS.bg,
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                    }}
                  >
                    {selectedPemasok ? (
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                          <Text
                            numberOfLines={1}
                            style={{
                              fontFamily: POS_FONTS.sansSemiBold,
                              fontSize: 13,
                              color: POS_COLORS.ink,
                              flexShrink: 1,
                            }}
                          >
                            {selectedPemasok.nama}
                          </Text>
                          {selectedPemasok.terverifikasi && (
                            <BadgeCheck size={14} color={POS_COLORS.success} />
                          )}
                        </View>
                        <Text
                          numberOfLines={1}
                          style={{
                            fontFamily: POS_FONTS.monoMedium,
                            fontSize: 10,
                            color: POS_COLORS.inkMuted,
                            marginTop: 2,
                          }}
                        >
                          {selectedPemasok.kode}
                          {selectedPemasok.kontak ? ` • ${selectedPemasok.kontak}` : ""}
                        </Text>
                      </View>
                    ) : (
                      <Text className="text-sm font-sans text-ink-muted flex-1">
                        Pilih pemasok terdaftar...
                      </Text>
                    )}
                    <ChevronDown size={17} color={POS_COLORS.inkSecondary} />
                  </Pressable>
                </View>

                {/* Input No. Nota / Surat Jalan */}
                <View className="gap-1.5">
                  <Text className="text-xs font-sans-semibold text-ink">
                    No. Nota / Surat Jalan
                  </Text>
                  <TextInput
                    value={nomorNota}
                    onChangeText={setNomorNota}
                    autoCapitalize="characters"
                    placeholder={buildNotaPlaceholder(selectedPemasok?.kode)}
                    placeholderTextColor={POS_COLORS.inkMuted}
                    style={{
                      minHeight: 46,
                      paddingHorizontal: 14,
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: POS_COLORS.borderStrong,
                      backgroundColor: POS_COLORS.bg,
                      fontFamily: POS_FONTS.monoMedium,
                      fontSize: 12,
                      color: POS_COLORS.ink,
                    }}
                  />
                </View>
              </View>

              {selectedPemasok && (
                <View className="flex-row items-center justify-between flex-wrap gap-2 pt-2 border-t border-surface-hairline">
                  <View className="flex-row items-center gap-2 flex-wrap">
                    <View className="px-2.5 py-0.5 rounded-full bg-surface-elevated border border-surface-border">
                      <Text className="text-[10px] font-mono-semibold text-ink-secondary">
                        KODE: {selectedPemasok.kode}
                      </Text>
                    </View>
                    {selectedPemasok.terverifikasi && (
                      <View className="flex-row items-center gap-1 px-2.5 py-0.5 rounded-full bg-status-success-bg border border-status-success-border">
                        <BadgeCheck size={11} color={POS_COLORS.success} />
                        <Text className="text-[10px] font-sans-semibold text-status-success">
                          Mitra Terverifikasi
                        </Text>
                      </View>
                    )}
                  </View>
                  {selectedPemasok.alamat && (
                    <Text
                      numberOfLines={1}
                      className="text-[10px] font-sans text-ink-muted flex-shrink"
                    >
                      {selectedPemasok.alamat}
                    </Text>
                  )}
                </View>
              )}
            </View>

            {/* Kartu 2: Unified Ledger Barang Diterima + Search Autocomplete + Modal Katalog */}
            <View
              style={SOFT_CARD_SHADOW}
              onLayout={(e) => {
                const nextWidth = Math.round(e.nativeEvent.layout.width);
                if (nextWidth > 0 && nextWidth !== ledgerWidth) {
                  setLedgerWidth(nextWidth);
                }
              }}
              className="bg-surface-card border border-surface-border rounded-2xl overflow-hidden"
            >
              {/* Header Ledger */}
              <View className="px-4 py-3 bg-surface-card border-b border-surface-hairline flex-row items-center justify-between gap-2.5">
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text
                    numberOfLines={1}
                    className="text-lg font-display-semibold text-ink leading-6"
                  >
                    Item diterima
                  </Text>
                  <Text numberOfLines={1} className="text-[10px] font-mono text-ink-muted mt-0.5">
                    {summary.totalSku} SKU • {formatQty(summary.totalUnits)} unit
                  </Text>
                </View>

                <Pressable
                  onPress={() => {
                    setCatalogQuery("");
                    setCatalogCategory("Semua");
                    setCatalogModalOpen(true);
                  }}
                  style={{
                    height: 36,
                    paddingHorizontal: 13,
                    borderRadius: 999,
                    borderWidth: 1,
                    borderColor: lines.length === 0 ? POS_COLORS.ink : POS_COLORS.borderStrong,
                    backgroundColor: lines.length === 0 ? POS_COLORS.ink : POS_COLORS.elevated,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 6,
                    flexShrink: 0,
                  }}
                  className="active:opacity-80"
                >
                  <LayoutGrid
                    size={13}
                    color={lines.length === 0 ? POS_COLORS.inkCream : POS_COLORS.ink}
                  />
                  <Text
                    numberOfLines={1}
                    textBreakStrategy="simple"
                    style={{
                      fontFamily: POS_FONTS.sansSemiBold,
                      fontSize: 12,
                      lineHeight: 16,
                      includeFontPadding: false,
                      color: lines.length === 0 ? POS_COLORS.inkCream : POS_COLORS.ink,
                    }}
                  >
                    Pilih Katalog ({barangList.length})
                  </Text>
                </Pressable>
              </View>

              {/* Bar Pencarian Cepat / Autocomplete */}
              <View className="px-4 py-3 bg-surface-bg/50 border-b border-surface-border gap-2">
                <View
                  style={{ minHeight: 42 }}
                  className="flex-row items-center border border-surface-strong rounded-xl px-3 gap-2 bg-surface-card"
                >
                  <Search size={15} color={POS_COLORS.inkMuted} />
                  <TextInput
                    value={searchItem}
                    onChangeText={setSearchItem}
                    onSubmitEditing={handleSearchSubmit}
                    returnKeyType="done"
                    placeholder="Ketik nama barang, kode SKU, atau scan barcode untuk tambah cepat..."
                    placeholderTextColor={POS_COLORS.inkMuted}
                    className="flex-1 text-xs font-sans text-ink"
                  />
                  {searchItem.length > 0 && (
                    <Pressable onPress={() => setSearchItem("")} className="p-1">
                      <X size={14} color={POS_COLORS.inkMuted} />
                    </Pressable>
                  )}
                </View>

                {/* Dropdown hasil pencarian instan — hanya tampil saat sedang mengetik */}
                {searchItem.trim().length > 0 && (
                  <View className="rounded-xl border border-surface-strong bg-surface-card overflow-hidden">
                    {searchResults.length === 0 ? (
                      <View className="px-3.5 py-3 items-center">
                        <Text className="text-xs font-sans text-ink-muted">
                          Barang "{searchItem.trim()}" tidak ditemukan di katalog master.
                        </Text>
                      </View>
                    ) : (
                      searchResults.map((b, idx) => {
                        const inQty = qtyByBarangId.get(b.id) ?? 0;
                        return (
                          <Pressable
                            key={b.id}
                            onPress={() => addLine(b, true)}
                            style={{
                              minHeight: 46,
                              borderTopWidth: idx === 0 ? 0 : 1,
                              borderTopColor: POS_COLORS.hairline,
                            }}
                            className="px-3.5 py-2 flex-row items-center justify-between gap-2 active:bg-surface-elevated"
                          >
                            <View style={{ flex: 1, minWidth: 0 }}>
                              <View className="flex-row items-center gap-1.5">
                                <Text
                                  numberOfLines={1}
                                  className="text-xs font-sans-semibold text-ink flex-shrink"
                                >
                                  {b.nama}
                                </Text>
                                <View className="px-1.5 py-0.5 rounded bg-surface-elevated">
                                  <Text className="text-[9px] font-mono-medium text-ink-secondary">
                                    {b.kodeSku}
                                  </Text>
                                </View>
                              </View>
                              <Text className="text-[10px] font-mono text-ink-muted mt-0.5">
                                Stok {formatQty(b.stokSaldoLokal)} {b.satuan} • Beli terakhir{" "}
                                {formatRupiah(b.hargaBeli)}
                              </Text>
                            </View>

                            <View
                              className={`px-2.5 py-1 rounded-full flex-row items-center gap-1 border ${
                                inQty > 0
                                  ? "bg-brand-soft border-brand-border"
                                  : "bg-surface-elevated border-surface-strong"
                              }`}
                            >
                              <Plus
                                size={11}
                                color={inQty > 0 ? POS_COLORS.brand : POS_COLORS.ink}
                              />
                              <Text
                                className={`text-[10px] font-mono-semibold ${
                                  inQty > 0 ? "text-brand" : "text-ink"
                                }`}
                              >
                                {inQty > 0 ? `+1 (×${formatQty(inQty)})` : "Tambah"}
                              </Text>
                            </View>
                          </Pressable>
                        );
                      })
                    )}
                  </View>
                )}
              </View>

              {/* Isi Tabel Ledger Item Diterima */}
              {lines.length === 0 ? (
                <View className="py-10 px-6 items-center gap-2.5">
                  <View className="w-12 h-12 rounded-2xl bg-surface-elevated border border-surface-border items-center justify-center">
                    <Package size={22} color={POS_COLORS.inkMuted} />
                  </View>
                  <Text className="text-base font-display-semibold text-ink">
                    Belum ada barang di daftar nota
                  </Text>
                  <Text className="text-xs font-sans text-ink-secondary text-center max-w-xs leading-4">
                    Ketik nama atau SKU di kolom pencarian di atas, atau buka katalog untuk memilih
                    beberapa barang sekaligus.
                  </Text>
                  <Pressable
                    onPress={() => {
                      setCatalogQuery("");
                      setCatalogCategory("Semua");
                      setCatalogModalOpen(true);
                    }}
                    style={{ minHeight: 40 }}
                    className="mt-1 px-4 rounded-full bg-surface-elevated border border-surface-strong flex-row items-center gap-1.5 active:bg-surface-void"
                  >
                    <Plus size={14} color={POS_COLORS.ink} />
                    <Text className="text-xs font-sans-semibold text-ink">Buka Katalog Master</Text>
                  </Pressable>
                </View>
              ) : (
                <View>
                  {/* Header kolom untuk layar lebar (lebar aktual kartu >= 640dp) */}
                  {isWideLedger && (
                    <View className="flex-row items-center gap-2.5 px-4 py-2 bg-surface-elevated border-b border-surface-border">
                      <Text
                        numberOfLines={1}
                        style={{ flex: 1, minWidth: 160 }}
                        className="text-[10px] font-mono-semibold uppercase tracking-wider text-ink-muted"
                      >
                        Barang & Stok
                      </Text>
                      <Text
                        numberOfLines={1}
                        style={{ width: 112, flexShrink: 0 }}
                        className="text-[10px] font-mono-semibold uppercase tracking-wider text-ink-muted text-center"
                      >
                        Jumlah
                      </Text>
                      <Text
                        numberOfLines={1}
                        style={{ width: 128, flexShrink: 0 }}
                        className="text-[10px] font-mono-semibold uppercase tracking-wider text-ink-muted text-right"
                      >
                        Harga Beli
                      </Text>
                      <Text
                        numberOfLines={1}
                        style={{ width: 98, flexShrink: 0 }}
                        className="text-[10px] font-mono-semibold uppercase tracking-wider text-ink-muted text-right"
                      >
                        Subtotal
                      </Text>
                      <View style={{ width: 32, flexShrink: 0 }} />
                    </View>
                  )}

                  {lines.map((line, idx) => {
                    const stokBaru =
                      Math.round((line.barang.stokSaldoLokal + line.jumlah) * 1000) / 1000;
                    const subtotal = Math.round(line.jumlah * line.hargaBeliSatuan);
                    const delta = line.hargaBeliSatuan - line.barang.hargaBeli;
                    const margin = cekMarginTipis({
                      hargaBeliBaru: line.hargaBeliSatuan,
                      hargaJualSaatIni: line.barang.hargaJual,
                    });

                    const stepperEl = (
                      <View
                        style={{
                          width: 112,
                          height: 36,
                          borderRadius: 10,
                          borderWidth: 1,
                          borderColor: POS_COLORS.borderStrong,
                          backgroundColor: POS_COLORS.card,
                          flexDirection: "row",
                          alignItems: "center",
                          padding: 2,
                        }}
                      >
                        <Pressable
                          onPress={() => updateLineQty(line.barang.id, line.jumlah - 1)}
                          style={{
                            width: 30,
                            height: 30,
                            borderRadius: 7,
                            backgroundColor: POS_COLORS.elevated,
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          <Minus size={13} color={POS_COLORS.ink} />
                        </Pressable>
                        <TextInput
                          value={String(line.jumlah)}
                          onChangeText={(t) => {
                            if (t.trim() === "") return;
                            const num = Number(t.replace(",", "."));
                            if (!Number.isNaN(num) && num > 0) updateLineQty(line.barang.id, num);
                          }}
                          keyboardType="decimal-pad"
                          style={{
                            flex: 1,
                            textAlign: "center",
                            fontFamily: POS_FONTS.monoSemiBold,
                            fontSize: 12,
                            color: POS_COLORS.ink,
                            paddingVertical: 0,
                          }}
                        />
                        <Pressable
                          onPress={() => updateLineQty(line.barang.id, line.jumlah + 1)}
                          style={{
                            width: 30,
                            height: 30,
                            borderRadius: 7,
                            backgroundColor: POS_COLORS.ink,
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          <Plus size={13} color={POS_COLORS.inkCream} />
                        </Pressable>
                      </View>
                    );

                    const priceInputEl = (
                      <View
                        style={{
                          height: 36,
                          borderRadius: 10,
                          borderWidth: 1,
                          borderColor: POS_COLORS.borderStrong,
                          backgroundColor: POS_COLORS.card,
                          flexDirection: "row",
                          alignItems: "center",
                          paddingHorizontal: 9,
                          gap: 4,
                        }}
                      >
                        <Text
                          style={{
                            fontFamily: POS_FONTS.mono,
                            fontSize: 11,
                            color: POS_COLORS.inkMuted,
                          }}
                        >
                          Rp
                        </Text>
                        <TextInput
                          value={String(line.hargaBeliSatuan)}
                          onChangeText={(t) =>
                            updateLinePrice(line.barang.id, Number(t.replace(/[^0-9]/g, "")) || 0)
                          }
                          keyboardType="numeric"
                          style={{
                            flex: 1,
                            textAlign: "right",
                            fontFamily: POS_FONTS.monoSemiBold,
                            fontSize: 12,
                            color: POS_COLORS.ink,
                            paddingVertical: 0,
                          }}
                        />
                      </View>
                    );

                    return (
                      <View
                        key={line.barang.id}
                        style={{
                          borderTopWidth: idx === 0 ? 0 : 1,
                          borderTopColor: POS_COLORS.hairline,
                          backgroundColor: margin.isMarginTipis
                            ? "rgba(247, 236, 217, 0.5)"
                            : idx % 2 === 1
                              ? "rgba(245, 240, 229, 0.35)"
                              : POS_COLORS.card,
                        }}
                        className="px-4 py-3 gap-2"
                      >
                        {isWideLedger ? (
                          <View className="flex-row items-center gap-2.5">
                            <View style={{ flex: 1, minWidth: 160 }}>
                              <Text
                                numberOfLines={1}
                                className="text-[13px] font-sans-semibold text-ink"
                              >
                                {line.barang.nama}
                              </Text>
                              <View className="flex-row items-center gap-1.5 mt-1 flex-wrap">
                                <View className="px-1.5 py-0.5 rounded bg-surface-elevated border border-surface-hairline">
                                  <Text className="text-[9px] font-mono-medium text-ink-secondary">
                                    {line.barang.kodeSku}
                                  </Text>
                                </View>
                                <Text className="text-[10px] font-mono text-status-success">
                                  Stok {formatQty(line.barang.stokSaldoLokal)}→{formatQty(stokBaru)}{" "}
                                  {line.barang.satuan}
                                </Text>
                                <Text className="text-[10px] font-mono text-ink-muted">
                                  • Jual {formatRupiah(line.barang.hargaJual)}
                                </Text>
                              </View>
                            </View>

                            <View style={{ width: 112, flexShrink: 0, alignItems: "center" }}>
                              {stepperEl}
                              <Text className="text-[9px] font-mono text-ink-muted mt-0.5">
                                {line.barang.satuan}
                              </Text>
                            </View>

                            <View style={{ width: 128, flexShrink: 0 }}>
                              {priceInputEl}
                              {delta !== 0 && (
                                <Text
                                  numberOfLines={1}
                                  className={`text-[9px] font-mono-semibold text-right mt-0.5 ${
                                    delta > 0 ? "text-status-danger" : "text-status-success"
                                  }`}
                                >
                                  {delta > 0 ? "+" : ""}
                                  {formatRupiah(delta)}
                                </Text>
                              )}
                            </View>

                            <View style={{ width: 98, flexShrink: 0, alignItems: "flex-end" }}>
                              <Text
                                numberOfLines={1}
                                className="text-[13px] font-mono-semibold text-ink"
                              >
                                {formatRupiah(subtotal)}
                              </Text>
                            </View>

                            <View style={{ width: 32, flexShrink: 0, alignItems: "flex-end" }}>
                              <Pressable
                                onPress={() => updateLineQty(line.barang.id, 0)}
                                style={{ width: 30, height: 30 }}
                                className="rounded-lg items-center justify-center active:bg-status-danger-bg"
                              >
                                <Trash2 size={14} color={POS_COLORS.inkMuted} />
                              </Pressable>
                            </View>
                          </View>
                        ) : (
                          /* Layout kompak flat-ledger untuk lebar aktual < 640dp (anti label patah/sempit) */
                          <View className="gap-2">
                            <View className="flex-row items-start justify-between gap-2">
                              <View style={{ flex: 1, minWidth: 0 }}>
                                <View className="flex-row items-center gap-1.5 flex-wrap">
                                  <Text
                                    style={{ flexShrink: 1 }}
                                    className="text-[13px] font-sans-semibold text-ink"
                                  >
                                    {line.barang.nama}
                                  </Text>
                                  <View className="px-1.5 py-0.5 rounded bg-surface-elevated border border-surface-hairline">
                                    <Text className="text-[9px] font-mono-medium text-ink-secondary">
                                      {line.barang.kodeSku}
                                    </Text>
                                  </View>
                                </View>
                                <Text className="text-[10px] font-mono text-ink-muted mt-0.5">
                                  <Text className="text-status-success">
                                    Stok {formatQty(line.barang.stokSaldoLokal)} →{" "}
                                    {formatQty(stokBaru)} {line.barang.satuan}
                                  </Text>{" "}
                                  • Jual {formatRupiah(line.barang.hargaJual)}
                                </Text>
                              </View>
                              <Pressable
                                onPress={() => updateLineQty(line.barang.id, 0)}
                                style={{ width: 30, height: 30, flexShrink: 0 }}
                                className="rounded-lg items-center justify-center active:bg-status-danger-bg"
                              >
                                <Trash2 size={14} color={POS_COLORS.danger} />
                              </Pressable>
                            </View>

                            <View className="flex-row items-end gap-2.5">
                              <View style={{ flexShrink: 0 }} className="gap-1">
                                <Text
                                  numberOfLines={1}
                                  className="text-[10px] font-mono text-ink-muted"
                                >
                                  Qty ({line.barang.satuan})
                                </Text>
                                {stepperEl}
                              </View>

                              <View style={{ flex: 1, minWidth: 108 }} className="gap-1">
                                <View className="flex-row items-center justify-between gap-1">
                                  <Text
                                    numberOfLines={1}
                                    className="text-[10px] font-mono text-ink-muted"
                                  >
                                    Harga Beli
                                  </Text>
                                  {delta !== 0 && (
                                    <Text
                                      numberOfLines={1}
                                      className={`text-[9px] font-mono-semibold ${
                                        delta > 0 ? "text-status-danger" : "text-status-success"
                                      }`}
                                    >
                                      {delta > 0 ? "+" : ""}
                                      {formatRupiah(delta)}
                                    </Text>
                                  )}
                                </View>
                                {priceInputEl}
                              </View>

                              <View
                                style={{ minWidth: 84, flexShrink: 0, alignItems: "flex-end" }}
                                className="gap-1"
                              >
                                <Text
                                  numberOfLines={1}
                                  className="text-[10px] font-mono text-ink-muted"
                                >
                                  Subtotal
                                </Text>
                                <View style={{ height: 36, justifyContent: "center" }}>
                                  <Text
                                    numberOfLines={1}
                                    className="text-[13px] font-mono-semibold text-ink"
                                  >
                                    {formatRupiah(subtotal)}
                                  </Text>
                                </View>
                              </View>
                            </View>
                          </View>
                        )}

                        {/* Warning inline MARGIN_TIPIS (BR-20) */}
                        {margin.isMarginTipis && (
                          <View className="flex-row items-start gap-2 bg-status-warning-bg border border-status-warning-border rounded-xl px-3 py-2">
                            <AlertTriangle
                              size={13}
                              color={POS_COLORS.warning}
                              style={{ marginTop: 1 }}
                            />
                            <Text className="text-[11px] font-sans text-status-warning flex-1 leading-4">
                              <Text className="font-sans-bold">Margin tipis:</Text> sisa{" "}
                              <Text className="font-mono-semibold">
                                {formatRupiah(margin.sisaMargin)}/{line.barang.satuan}
                              </Text>{" "}
                              (≤ {formatRupiah(margin.batasMinimalMargin)}). Akan diberitahukan ke
                              Pengurus.
                            </Text>
                          </View>
                        )}
                      </View>
                    );
                  })}

                  {/* Footer subtotal tabel */}
                  <View className="px-4 py-3 bg-surface-elevated/80 border-t border-surface-border flex-row items-center justify-between gap-2">
                    <Pressable
                      onPress={() => {
                        setCatalogQuery("");
                        setCatalogModalOpen(true);
                      }}
                      className="flex-row items-center gap-1 py-1"
                    >
                      <Plus size={13} color={POS_COLORS.brand} />
                      <Text className="text-xs font-sans-semibold text-brand">
                        Tambah barang lain
                      </Text>
                    </Pressable>
                    <View className="flex-row items-baseline gap-2.5">
                      <Text className="text-[11px] font-mono text-ink-secondary">
                        {summary.totalSku} SKU ({formatQty(summary.totalUnits)} unit)
                      </Text>
                      <Text className="text-lg font-display-bold text-brand">
                        {formatRupiah(summary.totalValue)}
                      </Text>
                    </View>
                  </View>
                </View>
              )}
            </View>
          </ScrollView>
        </View>

        {/* Kanan 37%: Foto Nota, Sumber Bayar, Catatan, Ringkasan & CTA */}
        <View
          style={{ flex: 37, minWidth: 0 }}
          className="bg-surface-card border-l border-surface-border"
        >
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 28 }}
            keyboardShouldPersistTaps="handled"
          >
            {/* 1. Foto Nota Fisik */}
            <View className="gap-2">
              <Text className="text-xs font-sans-semibold text-ink">
                1. Foto Nota Fisik Pemasok
              </Text>
              {photo ? (
                <View className="rounded-xl overflow-hidden border border-status-success-border bg-surface-elevated">
                  <Image
                    source={{ uri: photo.localFileUri }}
                    style={{ width: "100%", height: 140 }}
                    resizeMode="cover"
                  />
                  <View className="px-3 py-2 bg-status-success-bg flex-row items-center justify-between">
                    <View className="flex-row items-center gap-1.5 flex-1">
                      <CheckCircle2 size={14} color={POS_COLORS.success} />
                      <Text numberOfLines={1} className="text-[11px] font-mono text-status-success">
                        {photo.sizeBytes > 0
                          ? `${Math.max(1, Math.round(photo.sizeBytes / 1024))} KB • Terkompresi`
                          : photo.originalFilename}
                      </Text>
                    </View>
                    <Pressable onPress={() => setPhoto(null)}>
                      <Text className="text-[11px] font-sans-semibold text-status-danger ml-2">
                        Hapus
                      </Text>
                    </Pressable>
                  </View>
                </View>
              ) : (
                <View className="rounded-xl border border-dashed border-surface-strong bg-surface-bg p-4 items-center gap-1">
                  <ImageIcon size={22} color={POS_COLORS.inkMuted} />
                  <Text className="text-xs font-sans-semibold text-ink-secondary">
                    Lampirkan foto nota (maks 5 MB)
                  </Text>
                  <Text className="text-[10px] font-sans text-ink-muted text-center">
                    Otomatis dikompresi & antre terpisah saat offline
                  </Text>
                </View>
              )}

              <View className="flex-row gap-2">
                <Pressable
                  disabled={compressing}
                  onPress={() => void handleCapturePhoto("camera")}
                  style={{ minHeight: 42 }}
                  className="flex-1 flex-row items-center justify-center gap-1.5 rounded-full bg-surface-elevated border border-surface-strong active:bg-surface-void"
                >
                  <Camera size={14} color={POS_COLORS.ink} />
                  <Text className="text-xs font-sans-semibold text-ink">
                    {photo ? "Jepret Ulang" : "Ambil Foto"}
                  </Text>
                </Pressable>
                <Pressable
                  disabled={compressing}
                  onPress={() => void handleCapturePhoto("library")}
                  style={{ minHeight: 42 }}
                  className="flex-1 flex-row items-center justify-center gap-1.5 rounded-full border border-surface-border bg-surface-bg active:bg-surface-elevated"
                >
                  <ImageIcon size={14} color={POS_COLORS.ink} />
                  <Text className="text-xs font-sans-semibold text-ink">Pilih Galeri</Text>
                </Pressable>
              </View>
            </View>

            {/* 2. Sumber Pembayaran Nota */}
            <View className="gap-2">
              <Text className="text-xs font-sans-semibold text-ink">2. Sumber Pembayaran Nota</Text>
              <Pressable
                onPress={() => setSumberBayar("TRANSFER_PUSAT")}
                className={`rounded-xl border p-3 flex-row items-start gap-2.5 ${
                  sumberBayar === "TRANSFER_PUSAT"
                    ? "bg-surface-elevated border-ink border-2"
                    : "bg-surface-bg border-surface-border"
                }`}
              >
                <Building2
                  size={17}
                  color={sumberBayar === "TRANSFER_PUSAT" ? POS_COLORS.ink : POS_COLORS.inkMuted}
                  style={{ marginTop: 2 }}
                />
                <View className="flex-1">
                  <Text className="text-xs font-sans-semibold text-ink">
                    Dibayar Pengurus / Transfer Pusat
                  </Text>
                  <Text className="text-[10px] font-sans text-ink-secondary mt-0.5">
                    Default • Tidak memotong saldo tunai laci kasir.
                  </Text>
                </View>
              </Pressable>

              <Pressable
                onPress={() => setSumberBayar("LACI_KASIR")}
                className={`rounded-xl border p-3 flex-row items-start gap-2.5 ${
                  sumberBayar === "LACI_KASIR"
                    ? "bg-status-warning-bg border-status-warning border-2"
                    : "bg-surface-bg border-surface-border"
                }`}
              >
                <Wallet
                  size={17}
                  color={sumberBayar === "LACI_KASIR" ? POS_COLORS.warning : POS_COLORS.inkMuted}
                  style={{ marginTop: 2 }}
                />
                <View className="flex-1">
                  <Text className="text-xs font-sans-semibold text-ink">
                    Ambil Tunai Laci Kasir
                  </Text>
                  <Text className="text-[10px] font-sans text-ink-secondary mt-0.5">
                    Memotong kas ekspektasi shift aktif ({formatRupiah(drawerBalance)}).
                  </Text>
                </View>
              </Pressable>
            </View>

            {/* 3. Catatan Opsional */}
            <View className="gap-1.5">
              <Text className="text-xs font-sans-semibold text-ink">3. Catatan (Opsional)</Text>
              <TextInput
                value={catatan}
                onChangeText={setCatatan}
                multiline
                placeholder="Misal: Pengiriman pagi, kondisi kemasan baik"
                placeholderTextColor={POS_COLORS.inkMuted}
                style={{ minHeight: 56, textAlignVertical: "top" }}
                className="border border-surface-strong rounded-xl px-3 py-2 text-xs font-sans text-ink bg-surface-bg"
              />
            </View>

            {/* 4. Ringkasan & CTA */}
            <View className="bg-surface-elevated border border-surface-border rounded-2xl p-4 gap-1.5">
              <View className="flex-row justify-between">
                <Text className="text-xs font-sans text-ink-secondary">Total SKU / Unit</Text>
                <Text className="text-xs font-mono-medium text-ink">
                  {summary.totalSku} SKU • {formatQty(summary.totalUnits)} unit
                </Text>
              </View>
              <View className="flex-row justify-between">
                <Text className="text-xs font-sans text-ink-secondary">Status Foto Nota</Text>
                <Text
                  className={`text-xs font-sans-semibold ${
                    photo ? "text-status-success" : "text-status-warning"
                  }`}
                >
                  {photo ? "Terlampir (siap unggah)" : "Belum dilampirkan"}
                </Text>
              </View>
              {summary.marginAlerts > 0 && (
                <View className="flex-row justify-between">
                  <Text className="text-xs font-sans-semibold text-status-warning">
                    Alert Margin Tipis
                  </Text>
                  <Text className="text-xs font-mono-semibold text-status-warning">
                    {summary.marginAlerts} SKU
                  </Text>
                </View>
              )}
              <View className="flex-row justify-between items-baseline pt-2 mt-1 border-t border-surface-strong/70">
                <Text className="text-sm font-sans-semibold text-ink">Total Pembelian</Text>
                <Text className="text-2xl font-display-bold text-brand">
                  {formatRupiah(summary.totalValue)}
                </Text>
              </View>
              <Text className="text-[10px] font-sans text-ink-muted mt-1">
                Otomatis mencatat pengeluaran PEMBELIAN_BARANG saat tersinkron.
              </Text>
            </View>

            <Pressable
              disabled={saving || isBlocked || lines.length === 0 || summary.totalValue <= 0}
              onPress={() => void handleSave()}
              style={{ minHeight: 56 }}
              className={`rounded-full flex-row items-center justify-center gap-2 ${
                saving || isBlocked || lines.length === 0 || summary.totalValue <= 0
                  ? "bg-surface-strong"
                  : "bg-ink active:bg-ink-hover"
              }`}
            >
              {saving && <ActivityIndicator size="small" color={POS_COLORS.inkCream} />}
              <Text
                className={`text-sm font-sans-bold ${
                  saving || isBlocked || lines.length === 0 || summary.totalValue <= 0
                    ? "text-ink-muted"
                    : "text-ink-cream"
                }`}
              >
                {saving ? "Menyimpan..." : "Simpan Barang Masuk"}
              </Text>
            </Pressable>
          </ScrollView>
        </View>
      </View>

      {/* Modal Dropdown Pemasok Terdaftar (Searchable) */}
      <Modal
        visible={supplierModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setSupplierModalOpen(false)}
      >
        <Pressable
          onPress={() => setSupplierModalOpen(false)}
          style={{ flex: 1, backgroundColor: "rgba(26, 41, 53, 0.42)" }}
          className="items-center justify-center p-6"
        >
          <Pressable
            onPress={(e) => e.stopPropagation()}
            style={{ width: "100%", maxWidth: 520, maxHeight: "78%", ...POPOVER_SHADOW }}
            className="bg-surface-card border border-surface-border rounded-2xl overflow-hidden"
          >
            <View className="px-5 py-4 bg-surface-elevated border-b border-surface-border flex-row items-center justify-between">
              <View>
                <Text className="text-lg font-display-semibold text-ink">
                  Pilih pemasok terdaftar
                </Text>
                <Text className="text-[11px] font-mono text-ink-muted mt-0.5">
                  {pemasokList.length} mitra aktif pada Kopdes ini
                </Text>
              </View>
              <Pressable
                onPress={() => setSupplierModalOpen(false)}
                style={{ width: 34, height: 34 }}
                className="rounded-full bg-surface-card border border-surface-border items-center justify-center"
              >
                <X size={16} color={POS_COLORS.inkSecondary} />
              </Pressable>
            </View>

            <View className="px-4 py-3 border-b border-surface-hairline bg-surface-bg/60">
              <View
                style={{ minHeight: 40 }}
                className="flex-row items-center gap-2 px-3 rounded-xl bg-surface-card border border-surface-strong"
              >
                <Search size={14} color={POS_COLORS.inkMuted} />
                <TextInput
                  value={supplierQuery}
                  onChangeText={setSupplierQuery}
                  placeholder="Cari nama pemasok, kode unik, atau kontak..."
                  placeholderTextColor={POS_COLORS.inkMuted}
                  className="flex-1 text-xs font-sans text-ink"
                />
                {supplierQuery.length > 0 && (
                  <Pressable onPress={() => setSupplierQuery("")}>
                    <X size={13} color={POS_COLORS.inkMuted} />
                  </Pressable>
                )}
              </View>
            </View>

            <ScrollView style={{ maxHeight: 340 }} contentContainerStyle={{ padding: 10, gap: 6 }}>
              {filteredSuppliers.length === 0 ? (
                <View className="py-8 items-center">
                  <Text className="text-xs font-sans text-ink-muted">Pemasok tidak ditemukan.</Text>
                </View>
              ) : (
                filteredSuppliers.map((p) => {
                  const selected = p.id === selectedPemasokId;
                  return (
                    <Pressable
                      key={p.id}
                      onPress={() => {
                        setSelectedPemasokId(p.id);
                        setSupplierModalOpen(false);
                      }}
                      className={`rounded-xl border px-3.5 py-3 flex-row items-start justify-between gap-3 ${
                        selected
                          ? "bg-brand-soft/75 border-brand"
                          : "bg-surface-bg/70 border-surface-border active:bg-surface-elevated"
                      }`}
                    >
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <View className="flex-row items-center gap-1.5 flex-wrap">
                          <Text
                            className={`text-sm font-sans-semibold ${
                              selected ? "text-brand" : "text-ink"
                            }`}
                          >
                            {p.nama}
                          </Text>
                          {p.terverifikasi && <BadgeCheck size={14} color={POS_COLORS.success} />}
                        </View>
                        <View className="flex-row items-center gap-2 mt-1 flex-wrap">
                          <View className="px-2 py-0.5 rounded-full bg-surface-card border border-surface-border">
                            <Text className="text-[10px] font-mono-semibold text-ink-secondary">
                              {p.kode}
                            </Text>
                          </View>
                          {p.kontak && (
                            <Text className="text-[11px] font-mono text-ink-muted">{p.kontak}</Text>
                          )}
                        </View>
                        {p.alamat && (
                          <Text
                            numberOfLines={1}
                            className="text-[11px] font-sans text-ink-secondary mt-1"
                          >
                            {p.alamat}
                          </Text>
                        )}
                      </View>

                      <View
                        style={{
                          width: 24,
                          height: 24,
                          borderRadius: 12,
                          borderWidth: 1.5,
                          borderColor: selected ? POS_COLORS.brand : POS_COLORS.borderStrong,
                          backgroundColor: selected ? POS_COLORS.brand : POS_COLORS.card,
                          alignItems: "center",
                          justifyContent: "center",
                          marginTop: 2,
                        }}
                      >
                        {selected && <Check size={13} color={POS_COLORS.inkCream} />}
                      </View>
                    </Pressable>
                  );
                })
              )}
            </ScrollView>

            <View className="px-5 py-2.5 bg-surface-elevated/60 border-t border-surface-hairline">
              <Text className="text-[10px] font-sans text-ink-muted">
                Penambahan pemasok baru dilakukan oleh Pengurus melalui Portal Web Admin.
              </Text>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Modal Katalog Master 2 Kolom (Multi-Pilih Barang) */}
      <Modal
        visible={catalogModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setCatalogModalOpen(false)}
      >
        <Pressable
          onPress={() => setCatalogModalOpen(false)}
          style={{ flex: 1, backgroundColor: "rgba(26, 41, 53, 0.45)" }}
          className="items-center justify-center p-6"
        >
          <Pressable
            onPress={(e) => e.stopPropagation()}
            style={{ width: "100%", maxWidth: 740, maxHeight: "84%", ...POPOVER_SHADOW }}
            className="bg-surface-card border border-surface-border rounded-2xl overflow-hidden"
          >
            {/* Header Modal Katalog */}
            <View className="px-5 py-3.5 bg-surface-elevated border-b border-surface-border flex-row items-center justify-between gap-3">
              <View>
                <Text className="text-lg font-display-semibold text-ink">
                  Pilih barang dari katalog master
                </Text>
                <Text className="text-[11px] font-sans text-ink-secondary">
                  Ketuk beberapa barang sekaligus, lalu tekan Selesai
                </Text>
              </View>
              <Pressable
                onPress={() => setCatalogModalOpen(false)}
                style={{ width: 34, height: 34 }}
                className="rounded-full bg-surface-card border border-surface-border items-center justify-center"
              >
                <X size={16} color={POS_COLORS.inkSecondary} />
              </Pressable>
            </View>

            {/* Filter & Pencarian Modal Katalog */}
            <View className="px-5 pt-3 pb-2 border-b border-surface-hairline bg-surface-bg/70 gap-2">
              <View
                style={{ minHeight: 42 }}
                className="flex-row items-center gap-2 px-3.5 rounded-full bg-surface-card border border-surface-strong"
              >
                <Search size={15} color={POS_COLORS.inkMuted} />
                <TextInput
                  value={catalogQuery}
                  onChangeText={setCatalogQuery}
                  placeholder="Cari nama barang, SKU, atau barcode..."
                  placeholderTextColor={POS_COLORS.inkMuted}
                  className="flex-1 text-xs font-sans text-ink"
                />
                {catalogQuery.length > 0 && (
                  <Pressable onPress={() => setCatalogQuery("")}>
                    <X size={14} color={POS_COLORS.inkMuted} />
                  </Pressable>
                )}
              </View>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ flexGrow: 0, flexShrink: 0 }}
                contentContainerStyle={{ gap: 6, paddingVertical: 4, alignItems: "center" }}
              >
                {availableCategories.map((cat) => {
                  const active = catalogCategory === cat;
                  return (
                    <Pressable
                      key={cat}
                      onPress={() => setCatalogCategory(cat)}
                      style={{
                        height: 32,
                        paddingHorizontal: 13,
                        borderRadius: 999,
                        borderWidth: 1,
                        borderColor: active ? POS_COLORS.ink : POS_COLORS.border,
                        backgroundColor: active ? POS_COLORS.ink : POS_COLORS.card,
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
                        {cat}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>

            {/* Grid 2 Kolom Barang */}
            <ScrollView
              style={{ flexGrow: 1, maxHeight: 360 }}
              contentContainerStyle={{
                padding: 16,
                flexDirection: "row",
                flexWrap: "wrap",
                gap: 10,
              }}
            >
              {catalogFiltered.length === 0 ? (
                <View className="w-full py-10 items-center">
                  <Text className="text-xs font-sans text-ink-muted">
                    Tidak ada barang cocok dengan pencarian ini.
                  </Text>
                </View>
              ) : (
                catalogFiltered.map((b) => {
                  const inQty = qtyByBarangId.get(b.id) ?? 0;
                  return (
                    <Pressable
                      key={b.id}
                      onPress={() => addLine(b)}
                      style={{ width: "48.8%" }}
                      className={`rounded-xl border p-3 flex-row items-center justify-between gap-2.5 ${
                        inQty > 0
                          ? "bg-brand-soft/60 border-brand"
                          : "bg-surface-bg border-surface-border active:bg-surface-elevated"
                      }`}
                    >
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text numberOfLines={1} className="text-xs font-sans-semibold text-ink">
                          {b.nama}
                        </Text>
                        <Text className="text-[10px] font-mono text-ink-muted mt-0.5">
                          {b.kodeSku} • Stok {formatQty(b.stokSaldoLokal)} {b.satuan}
                        </Text>
                        <Text className="text-[10px] font-mono-medium text-ink-secondary mt-0.5">
                          Beli lalu: {formatRupiah(b.hargaBeli)}
                        </Text>
                      </View>

                      {inQty > 0 ? (
                        <View className="flex-row items-center gap-1 bg-surface-card border border-brand-border rounded-full p-0.5">
                          <Pressable
                            onPress={(e) => {
                              e.stopPropagation();
                              updateLineQty(b.id, inQty - 1);
                            }}
                            style={{ width: 28, height: 28 }}
                            className="rounded-full bg-surface-elevated items-center justify-center"
                          >
                            <Minus size={12} color={POS_COLORS.brand} />
                          </Pressable>
                          <Text className="min-w-[20px] text-center text-xs font-mono-semibold text-brand">
                            {formatQty(inQty)}
                          </Text>
                          <Pressable
                            onPress={(e) => {
                              e.stopPropagation();
                              updateLineQty(b.id, inQty + 1);
                            }}
                            style={{ width: 28, height: 28 }}
                            className="rounded-full bg-brand items-center justify-center"
                          >
                            <Plus size={12} color={POS_COLORS.inkCream} />
                          </Pressable>
                        </View>
                      ) : (
                        <View
                          style={{ width: 32, height: 32 }}
                          className="rounded-full bg-ink items-center justify-center"
                        >
                          <Plus size={15} color={POS_COLORS.inkCream} />
                        </View>
                      )}
                    </Pressable>
                  );
                })
              )}
            </ScrollView>

            {/* Footer Modal Katalog */}
            <View className="px-5 py-3 bg-surface-elevated border-t border-surface-border flex-row items-center justify-between gap-3">
              <Text className="text-xs font-mono text-ink-secondary">
                {summary.totalSku} SKU • {formatQty(summary.totalUnits)} unit •{" "}
                <Text className="font-mono-semibold text-brand">
                  {formatRupiah(summary.totalValue)}
                </Text>
              </Text>
              <Pressable
                onPress={() => setCatalogModalOpen(false)}
                style={{ minHeight: 40 }}
                className="px-5 rounded-full bg-ink items-center justify-center active:bg-ink-hover"
              >
                <Text className="text-xs font-sans-bold text-ink-cream">
                  Selesai{summary.totalSku > 0 ? ` (${summary.totalSku} SKU)` : ""}
                </Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}
