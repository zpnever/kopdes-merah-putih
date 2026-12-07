import { formatRupiah } from "@kopdes/shared/format";
import { Lock, Minus, Package, Plus, RefreshCw, ScanBarcode, Search, X } from "lucide-react-native";
import { useMemo, useState } from "react";
import { Image, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { CartPanel } from "../components/CartPanel";
import { EmptyState, SkeletonCardGrid, formatQty } from "../components/Common";
import { TopBar } from "../components/TopBar";
import { POS_CATEGORIES } from "../config";
import { usePos } from "../state/PosContext";
import { POS_COLORS, POS_FONTS, SOFT_CARD_SHADOW } from "../theme";
import type { LocalBarang, LocalPromoBarang } from "../types";

/** Aksen lembut palet *Fieldnote Nusantara* (risograph/gouache) untuk thumbnail tanpa foto */
function getCategoryAccent(kategori: string): { bg: string; fg: string } {
  switch (kategori) {
    case "Beras & Pangan":
      return { bg: "#F4E8D2", fg: "#714A10" };
    case "Minyak & Gula":
      return { bg: "#E3ECF0", fg: "#284958" };
    case "Telur & Segar":
      return { bg: "#F5E2DD", fg: "#8A2C1C" };
    case "Bumbu Desa":
      return { bg: "#EFE1D4", fg: "#7D3F24" };
    case "Subsidi":
      return { bg: "#E6EDE4", fg: "#2F4F2B" };
    default:
      return { bg: "#EDE6D8", fg: "#4C5A64" };
  }
}

/**
 * `POS-02` — Kasir Penjualan (Utama) bergaya *Fieldnote Nusantara*.
 * Split-pane 62% kiri (pencarian, tombol Pindai Barcode, pil kategori, grid 3 kolom)
 * dan 38% kanan sticky (`CartPanel`).
 */
export function CashierScreen() {
  const {
    barangList,
    promoList,
    cartRaw,
    addToCart,
    navigate,
    triggerSync,
    syncStatus,
    apiBaseUrl,
  } = usePos();

  const [query, setQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("Semua");

  const qtyByBarangId = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of cartRaw) m.set(r.barangId, r.jumlah);
    return m;
  }, [cartRaw]);

  const promoBadgeByBarangId = useMemo(() => {
    const now = new Date();
    const m = new Map<string, LocalPromoBarang>();
    for (const p of promoList) {
      if (!p.aktif) continue;
      if (new Date(p.berlakuMulai) > now) continue;
      if (p.berlakuSelesai && new Date(p.berlakuSelesai) < now) continue;
      if (!m.has(p.barangId)) m.set(p.barangId, p);
    }
    return m;
  }, [promoList]);

  const availableCategories = useMemo(() => {
    if (barangList.length === 0) return [...POS_CATEGORIES];
    const present = new Set(barangList.map((b) => b.kategori));
    const ordered: string[] = ["Semua"];
    for (const cat of POS_CATEGORIES) {
      if (cat !== "Semua" && present.has(cat)) {
        ordered.push(cat);
        present.delete(cat);
      }
    }
    for (const extra of present) {
      ordered.push(extra);
    }
    return ordered;
  }, [barangList]);

  const filteredBarang = useMemo(() => {
    const q = query.trim().toLowerCase();
    return barangList.filter((b) => {
      if (selectedCategory !== "Semua" && b.kategori !== selectedCategory) return false;
      if (!q) return true;
      return (
        b.nama.toLowerCase().includes(q) ||
        b.kodeSku.toLowerCase().includes(q) ||
        (b.barcode?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [barangList, query, selectedCategory]);

  const resolveFotoUri = (b: LocalBarang): string | null => {
    if (b.fotoLocalUri) return b.fotoLocalUri;
    if (!b.fotoUrl) return null;
    return b.fotoUrl.startsWith("http") ? b.fotoUrl : `${apiBaseUrl}${b.fotoUrl}`;
  };

  return (
    <View className="flex-1 bg-surface-bg">
      <TopBar eyebrow="Kasir Gerai" />

      <View className="flex-1 flex-row">
        {/* Kiri 62%: Katalog & Pencarian */}
        <View style={{ width: "62%" }} className="flex-1 px-4 pt-3 pb-2">
          {/* Bar pencarian + tombol Pindai Barcode */}
          <View className="flex-row items-center gap-2.5">
            <View
              style={{ minHeight: 46 }}
              className="flex-1 flex-row items-center bg-surface-card border border-surface-strong rounded-full px-4 gap-2"
            >
              <Search size={17} color={POS_COLORS.inkMuted} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Cari nama barang, SKU, atau nomor barcode..."
                placeholderTextColor={POS_COLORS.inkMuted}
                className="flex-1 text-sm font-sans text-ink"
              />
              {query.length > 0 && (
                <Pressable onPress={() => setQuery("")} className="p-1">
                  <X size={15} color={POS_COLORS.inkMuted} />
                </Pressable>
              )}
            </View>

            <Pressable
              onPress={() => navigate("POS-03")}
              style={{ minHeight: 46 }}
              className="px-4 rounded-full bg-ink flex-row items-center gap-2 active:bg-ink-hover"
            >
              <ScanBarcode size={17} color={POS_COLORS.inkCream} />
              <Text className="text-xs font-sans-semibold text-ink-cream">Pindai Barcode</Text>
            </Pressable>
          </View>

          {/* Pil filter kategori — anti-wrap & inline fontFamily agar tidak terpotong di Android */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ flexGrow: 0, flexShrink: 0 }}
            contentContainerStyle={{
              gap: 8,
              paddingVertical: 10,
              paddingRight: 12,
              alignItems: "center",
            }}
          >
            {availableCategories.map((cat) => {
              const active = selectedCategory === cat;
              return (
                <Pressable
                  key={cat}
                  onPress={() => setSelectedCategory(cat)}
                  style={{
                    height: 36,
                    paddingHorizontal: 15,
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
                      fontSize: 12,
                      lineHeight: 16,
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

          {/* Grid kartu barang 3 kolom */}
          {barangList.length === 0 && syncStatus.isSyncing ? (
            <ScrollView className="flex-1 mt-1">
              <SkeletonCardGrid count={6} />
            </ScrollView>
          ) : barangList.length === 0 ? (
            <EmptyState
              icon={<Package size={26} color={POS_COLORS.inkMuted} />}
              title="Katalog barang lokal masih kosong"
              description="Muat ulang data master dari server agar barang, promo, dan stok tersimpan untuk mode offline."
              actionLabel="Muat Data Master"
              onAction={() => void triggerSync({ forceFullMaster: true })}
            />
          ) : filteredBarang.length === 0 ? (
            <EmptyState
              icon={<Search size={24} color={POS_COLORS.inkMuted} />}
              title="Barang tidak ditemukan"
              description={`Tidak ada barang cocok dengan "${query}" pada kategori ${selectedCategory}.`}
              actionLabel="Reset Pencarian"
              onAction={() => {
                setQuery("");
                setSelectedCategory("Semua");
              }}
            />
          ) : (
            <ScrollView
              className="flex-1 mt-1"
              contentContainerStyle={{
                flexDirection: "row",
                flexWrap: "wrap",
                gap: 10,
                paddingBottom: 20,
              }}
            >
              {filteredBarang.map((b) => {
                const inCartQty = qtyByBarangId.get(b.id) ?? 0;
                const promo = b.teregulasi ? undefined : promoBadgeByBarangId.get(b.id);
                const isLow = b.stokSaldoLokal > 0 && b.stokSaldoLokal <= b.stokMinimum;
                const isEmpty = b.stokSaldoLokal <= 0;
                const accent = getCategoryAccent(b.kategori);
                const fotoUri = resolveFotoUri(b);

                return (
                  <Pressable
                    key={b.id}
                    onPress={() => addToCart(b.id, 1)}
                    style={{ width: "31.6%", ...SOFT_CARD_SHADOW }}
                    className={`bg-surface-card rounded-2xl border p-3 justify-between active:opacity-90 ${
                      inCartQty > 0 ? "border-brand border-2" : "border-surface-border"
                    }`}
                  >
                    <View>
                      {/* Thumbnail / Ilustrasi kategori hangat + badge */}
                      <View
                        style={{ height: 82, backgroundColor: accent.bg }}
                        className="rounded-xl overflow-hidden items-center justify-center relative mb-2.5 border border-surface-hairline"
                      >
                        {fotoUri ? (
                          <Image
                            source={{ uri: fotoUri }}
                            style={{ width: "100%", height: "100%" }}
                            resizeMode="cover"
                          />
                        ) : (
                          <View className="items-center">
                            <Package size={25} color={accent.fg} />
                            <Text
                              style={{ color: accent.fg }}
                              className="text-[10px] font-mono-medium mt-1"
                            >
                              {b.kodeSku}
                            </Text>
                          </View>
                        )}

                        {/* Badge HET / Promo kiri atas */}
                        <View style={{ position: "absolute", top: 6, left: 6 }}>
                          {b.teregulasi ? (
                            <View className="flex-row items-center gap-0.5 px-2 py-0.5 rounded-full bg-status-info">
                              <Lock size={8} color={POS_COLORS.inkCream} />
                              <Text className="text-[8px] font-mono-semibold text-ink-cream">
                                HET RESMI
                              </Text>
                            </View>
                          ) : promo ? (
                            <View className="px-2 py-0.5 rounded-full bg-status-success">
                              <Text className="text-[8px] font-mono-semibold text-ink-cream">
                                {promo.namaLabel}
                              </Text>
                            </View>
                          ) : null}
                        </View>

                        {/* Badge Stok kanan bawah */}
                        <View
                          style={{ position: "absolute", bottom: 6, right: 6 }}
                          className={`px-2 py-0.5 rounded-full border ${
                            isEmpty
                              ? "bg-brand border-brand"
                              : isLow
                                ? "bg-status-warning border-status-warning"
                                : "bg-surface-card/95 border-surface-border"
                          }`}
                        >
                          <Text
                            className={`text-[9px] font-mono-semibold ${
                              isEmpty || isLow ? "text-ink-cream" : "text-ink"
                            }`}
                          >
                            {isEmpty
                              ? `Habis (${formatQty(b.stokSaldoLokal)})`
                              : `Stok ${formatQty(b.stokSaldoLokal)}`}
                          </Text>
                        </View>
                      </View>

                      <Text
                        numberOfLines={2}
                        className="text-xs font-sans-semibold text-ink leading-4"
                      >
                        {b.nama}
                      </Text>
                      <Text className="text-[10px] font-mono text-ink-muted mt-0.5">
                        {b.kodeSku} • {b.satuan}
                        {b.kenaPpn ? " • PPN 11%" : ""}
                      </Text>
                    </View>

                    {/* Harga + tombol + / stepper */}
                    <View className="flex-row items-center justify-between mt-3 pt-2 border-t border-surface-hairline">
                      <View className="flex-1 pr-1">
                        <Text className="text-sm font-sans-bold text-ink">
                          {formatRupiah(b.hargaJual)}
                        </Text>
                        <Text className="text-[9px] font-mono text-ink-muted">/{b.satuan}</Text>
                      </View>

                      {inCartQty > 0 ? (
                        <View className="flex-row items-center gap-1 bg-brand-soft rounded-full p-0.5 border border-brand-border">
                          <Pressable
                            onPress={(e) => {
                              e.stopPropagation();
                              addToCart(b.id, -1);
                            }}
                            style={{ width: 30, height: 30 }}
                            className="rounded-full bg-surface-card items-center justify-center"
                          >
                            <Minus size={13} color={POS_COLORS.brand} />
                          </Pressable>
                          <Text className="min-w-[18px] text-center text-xs font-mono-semibold text-brand">
                            {formatQty(inCartQty)}
                          </Text>
                          <Pressable
                            onPress={(e) => {
                              e.stopPropagation();
                              addToCart(b.id, 1);
                            }}
                            style={{ width: 30, height: 30 }}
                            className="rounded-full bg-brand items-center justify-center"
                          >
                            <Plus size={13} color={POS_COLORS.inkCream} />
                          </Pressable>
                        </View>
                      ) : (
                        <Pressable
                          onPress={() => addToCart(b.id, 1)}
                          style={{ width: 36, height: 36 }}
                          className="rounded-full bg-ink items-center justify-center active:bg-ink-hover"
                        >
                          <Plus size={17} color={POS_COLORS.inkCream} />
                        </Pressable>
                      )}
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
          )}

          {/* Footer info kecil */}
          {barangList.length > 0 && (
            <View className="flex-row items-center justify-between py-2 border-t border-surface-border">
              <Text className="text-[11px] font-mono text-ink-muted">
                {filteredBarang.length} / {barangList.length} SKU aktif • Promo & grosir otomatis
              </Text>
              <Pressable
                onPress={() => void triggerSync({ pullMasterOnly: true })}
                className="flex-row items-center gap-1.5 px-2.5 py-1 rounded-full bg-surface-elevated border border-surface-border active:bg-surface-void"
              >
                <RefreshCw size={11} color={POS_COLORS.inkSecondary} />
                <Text className="text-[11px] font-sans-semibold text-ink-secondary">
                  Segarkan Katalog
                </Text>
              </Pressable>
            </View>
          )}
        </View>

        {/* Kanan 38%: Sticky Cart Panel */}
        <View style={{ width: "38%" }}>
          <CartPanel />
        </View>
      </View>
    </View>
  );
}
