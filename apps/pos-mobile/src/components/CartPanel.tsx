import type { MetodeBayar } from "@kopdes/shared/enums";
import { formatRupiah } from "@kopdes/shared/format";
import {
  Banknote,
  Lock,
  Minus,
  Pencil,
  Plus,
  QrCode,
  ShoppingBag,
  Sparkles,
  Trash2,
} from "lucide-react-native";
import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { usePos } from "../state/PosContext";
import { POS_COLORS } from "../theme";
import type { CartComputedItem } from "../types";
import { formatQty } from "./Common";
import { ConfirmDialog } from "./ConfirmDialog";
import { OverridePriceModal } from "./OverridePriceModal";

/**
 * Panel Keranjang sticky kanan (38% lebar) — digunakan bersama di `POS-02` & `POS-03`.
 * Palet *Fieldnote Nusantara*: hanya 2 pilihan metode bayar (`Tunai` & `QRIS Statis`).
 * - `Tunai` → ketuk `Bayar` untuk masuk ke layar input nominal uang (`POS-04`), lalu `Bayar & Cetak Struk`.
 * - `QRIS Statis` → langsung ke layar QRIS (`POS-05`).
 */
export function CartPanel() {
  const {
    cart,
    addToCart,
    removeFromCart,
    clearCart,
    applyPriceOverride,
    clearPriceOverride,
    setPrefilledCash,
    navigate,
    diskStatus,
  } = usePos();

  const [quickMethod, setQuickMethod] = useState<MetodeBayar>("TUNAI");
  const [overrideTarget, setOverrideTarget] = useState<CartComputedItem | null>(null);
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);

  const isBlocked = diskStatus.level === "BLOCKED";

  const handleCheckout = (method: MetodeBayar) => {
    if (cart.items.length === 0 || isBlocked) return;
    setPrefilledCash(null);
    if (method === "TUNAI") {
      navigate("POS-04");
    } else {
      navigate("POS-05");
    }
  };

  return (
    <View className="flex-1 bg-surface-card border-l border-surface-border justify-between">
      {/* Header keranjang */}
      <View className="flex-row items-center justify-between px-4 py-3 border-b border-surface-border bg-surface-elevated/70">
        <View className="flex-row items-center gap-2">
          <Text className="text-lg font-display-semibold text-ink">Keranjang</Text>
          <View className="px-2.5 py-0.5 rounded-full bg-brand-soft border border-brand-border">
            <Text className="text-[10px] font-mono-semibold text-brand">
              {cart.totalSku} SKU • {formatQty(cart.totalUnits)}
            </Text>
          </View>
        </View>
        {cart.items.length > 0 && (
          <Pressable
            onPress={() => setClearConfirmOpen(true)}
            style={{ minHeight: 34 }}
            className="flex-row items-center gap-1 px-2.5 py-1 rounded-full bg-status-danger-bg border border-status-danger-border active:opacity-80"
          >
            <Trash2 size={12} color={POS_COLORS.danger} />
            <Text className="text-[11px] font-sans-semibold text-status-danger">Kosongkan</Text>
          </Pressable>
        )}
      </View>

      {/* Daftar item keranjang */}
      {cart.items.length === 0 ? (
        <View className="flex-1 items-center justify-center px-6">
          <View className="w-16 h-16 rounded-2xl bg-surface-elevated border border-surface-border items-center justify-center mb-3.5">
            <ShoppingBag size={26} color={POS_COLORS.inkMuted} />
          </View>
          <Text className="text-base font-display-semibold text-ink">Keranjang masih kosong</Text>
          <Text className="text-xs font-sans text-ink-secondary text-center mt-1 leading-4">
            Ketuk kartu barang di kiri atau pindai barcode untuk mulai transaksi.
          </Text>
        </View>
      ) : (
        <ScrollView
          className="flex-1 px-3 py-2.5"
          contentContainerStyle={{ gap: 8, paddingBottom: 12 }}
        >
          {cart.items.map((item) => (
            <View
              key={item.barang.id}
              className={`rounded-xl border p-3 ${
                item.exceedsStock
                  ? "bg-status-warning-bg/70 border-status-warning-border"
                  : item.isOverride
                    ? "bg-status-warning-bg/45 border-status-warning-border"
                    : "bg-surface-bg/60 border-surface-border"
              }`}
            >
              {/* Baris judul + badge HET / Override */}
              <View className="flex-row items-start justify-between gap-2">
                <View className="flex-1">
                  <Text numberOfLines={2} className="text-xs font-sans-semibold text-ink leading-4">
                    {item.barang.nama}
                  </Text>
                  <View className="flex-row items-center flex-wrap gap-1.5 mt-1">
                    <Text className="text-[10px] font-mono text-ink-muted">
                      {item.barang.kodeSku}
                    </Text>
                    {item.barang.teregulasi && (
                      <View className="flex-row items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-status-info-bg border border-status-info-border">
                        <Lock size={9} color={POS_COLORS.info} />
                        <Text className="text-[9px] font-mono-semibold text-status-info">HET</Text>
                      </View>
                    )}
                    {item.promoLabel && !item.isOverride && (
                      <View className="px-1.5 py-0.5 rounded-full bg-status-success-bg border border-status-success-border">
                        <Text className="text-[9px] font-mono-semibold text-status-success">
                          {item.promoLabel}
                        </Text>
                      </View>
                    )}
                    {item.isOverride && (
                      <View className="px-1.5 py-0.5 rounded-full bg-status-warning-bg border border-status-warning-border">
                        <Text className="text-[9px] font-mono-semibold text-status-warning">
                          OVERRIDE
                        </Text>
                      </View>
                    )}
                  </View>
                </View>

                {/* Tombol pensil Override HANYA untuk non-HET (FR-POS-05, BR-03) */}
                <View className="flex-row items-center gap-1">
                  {!item.barang.teregulasi ? (
                    <Pressable
                      onPress={() => setOverrideTarget(item)}
                      style={{ width: 32, height: 32 }}
                      accessibilityLabel={`Override harga ${item.barang.nama}`}
                      className={`rounded-lg border items-center justify-center ${
                        item.isOverride
                          ? "bg-status-warning-bg border-status-warning-border"
                          : "bg-surface-card border-surface-border active:bg-surface-elevated"
                      }`}
                    >
                      <Pencil
                        size={13}
                        color={item.isOverride ? POS_COLORS.warning : POS_COLORS.inkSecondary}
                      />
                    </Pressable>
                  ) : (
                    <View
                      style={{ width: 32, height: 32 }}
                      className="rounded-lg bg-status-info-bg border border-status-info-border items-center justify-center"
                    >
                      <Lock size={13} color={POS_COLORS.info} />
                    </View>
                  )}
                  <Pressable
                    onPress={() => removeFromCart(item.barang.id)}
                    style={{ width: 32, height: 32 }}
                    className="rounded-lg bg-surface-card border border-surface-border items-center justify-center active:bg-status-danger-bg"
                  >
                    <Trash2 size={13} color={POS_COLORS.inkMuted} />
                  </Pressable>
                </View>
              </View>

              {/* Harga + Stepper qty */}
              <View className="flex-row items-center justify-between mt-2.5">
                <View>
                  <View className="flex-row items-center gap-1.5">
                    {(item.diskonSatuan > 0 || item.isOverride) &&
                      item.hargaFinalSatuan !== item.hargaStandar && (
                        <Text className="text-[11px] font-mono text-ink-muted line-through">
                          {formatRupiah(item.hargaStandar)}
                        </Text>
                      )}
                    <Text className="text-[11px] font-mono text-ink-secondary">
                      {formatRupiah(item.hargaFinalSatuan)}/{item.barang.satuan}
                    </Text>
                  </View>
                  <Text className="text-sm font-sans-bold text-ink mt-0.5">
                    {formatRupiah(item.lineAfterDiscount)}
                  </Text>
                </View>

                <View className="flex-row items-center gap-1.5 bg-surface-elevated border border-surface-border rounded-full p-1">
                  <Pressable
                    onPress={() => addToCart(item.barang.id, -1)}
                    style={{ width: 34, height: 34 }}
                    className="rounded-full bg-surface-card border border-surface-border items-center justify-center active:bg-surface-void"
                  >
                    <Minus size={14} color={POS_COLORS.ink} />
                  </Pressable>
                  <Text className="w-7 text-center text-xs font-mono-semibold text-ink">
                    {formatQty(item.jumlah)}
                  </Text>
                  <Pressable
                    onPress={() => addToCart(item.barang.id, 1)}
                    style={{ width: 34, height: 34 }}
                    className="rounded-full bg-ink items-center justify-center active:bg-ink-hover"
                  >
                    <Plus size={14} color={POS_COLORS.inkCream} />
                  </Pressable>
                </View>
              </View>

              {/* Upsell Hint Grosir (FR-POS-16) */}
              {item.upsellHint && (
                <Pressable
                  onPress={() => addToCart(item.barang.id, 1)}
                  className="mt-2 flex-row items-center gap-1.5 bg-status-success-bg border border-status-success-border rounded-lg px-2.5 py-1.5"
                >
                  <Sparkles size={12} color={POS_COLORS.success} />
                  <Text className="text-[11px] font-sans-semibold text-status-success flex-1">
                    {item.upsellHint}
                  </Text>
                </Pressable>
              )}

              {/* Alasan override */}
              {item.isOverride && item.alasanOverride && (
                <Text className="mt-1.5 text-[10px] font-sans text-status-warning italic">
                  Alasan: "{item.alasanOverride}"
                </Text>
              )}

              {/* Peringatan stok kurang */}
              {item.exceedsStock && (
                <Text className="mt-1.5 text-[10px] font-sans-semibold text-status-warning">
                  Melebihi stok lokal ({formatQty(item.barang.stokSaldoLokal)} {item.barang.satuan})
                  — perlu alasan saat bayar
                </Text>
              )}
            </View>
          ))}
        </ScrollView>
      )}

      {/* Ringkasan & Aksi Bayar (Footer Sticky) */}
      <View className="border-t border-surface-border bg-surface-elevated px-4 pt-3 pb-3.5 gap-2.5">
        {/* Toggle ringkas 2 metode bayar: Tunai | QRIS Statis */}
        <View className="flex-row gap-2">
          <Pressable
            onPress={() => setQuickMethod("TUNAI")}
            style={{ minHeight: 44 }}
            className={`flex-1 flex-row items-center justify-center gap-1.5 rounded-full border ${
              quickMethod === "TUNAI"
                ? "bg-ink border-ink"
                : "bg-surface-card border-surface-border active:bg-surface-bg"
            }`}
          >
            <Banknote
              size={15}
              color={quickMethod === "TUNAI" ? POS_COLORS.inkCream : POS_COLORS.inkSecondary}
            />
            <Text
              numberOfLines={1}
              style={{ includeFontPadding: false }}
              className={`text-xs font-sans-semibold ${
                quickMethod === "TUNAI" ? "text-ink-cream" : "text-ink-secondary"
              }`}
            >
              Tunai
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setQuickMethod("QRIS_STATIS")}
            style={{ minHeight: 44 }}
            className={`flex-1 flex-row items-center justify-center gap-1.5 rounded-full border ${
              quickMethod === "QRIS_STATIS"
                ? "bg-ink border-ink"
                : "bg-surface-card border-surface-border active:bg-surface-bg"
            }`}
          >
            <QrCode
              size={15}
              color={quickMethod === "QRIS_STATIS" ? POS_COLORS.inkCream : POS_COLORS.inkSecondary}
            />
            <Text
              numberOfLines={1}
              style={{ includeFontPadding: false }}
              className={`text-xs font-sans-semibold ${
                quickMethod === "QRIS_STATIS" ? "text-ink-cream" : "text-ink-secondary"
              }`}
            >
              QRIS
            </Text>
          </Pressable>
        </View>

        {/* Kalkulasi Subtotal, Diskon, PPN, Total */}
        <View className="gap-1 pt-0.5">
          <View className="flex-row justify-between">
            <Text className="text-xs font-sans text-ink-secondary">Subtotal Normal</Text>
            <Text className="text-xs font-mono-medium text-ink">
              {formatRupiah(cart.subtotalNormal)}
            </Text>
          </View>
          {cart.totalDiskon > 0 && (
            <View className="flex-row justify-between">
              <Text className="text-xs font-sans-semibold text-status-success">
                Diskon Otomatis (Hemat)
              </Text>
              <Text className="text-xs font-mono-semibold text-status-success">
                -{formatRupiah(cart.totalDiskon)}
              </Text>
            </View>
          )}
          <View className="flex-row justify-between">
            <Text className="text-xs font-sans text-ink-secondary">
              {cart.hasPpnItems ? "PPN (11% item kena pajak)" : "PPN Sembako Pokok (0%)"}
            </Text>
            <Text className="text-xs font-mono-medium text-ink">{formatRupiah(cart.totalPpn)}</Text>
          </View>
          <View className="flex-row justify-between items-baseline pt-2 mt-1 border-t border-surface-strong/60">
            <Text className="text-sm font-sans-semibold text-ink">Total Bayar</Text>
            <Text className="text-2xl font-display-bold text-brand">
              {formatRupiah(cart.total)}
            </Text>
          </View>
        </View>

        <Pressable
          disabled={cart.items.length === 0 || isBlocked}
          onPress={() => handleCheckout(quickMethod)}
          style={{ minHeight: 56 }}
          className={`rounded-full items-center justify-center px-5 ${
            cart.items.length === 0 || isBlocked
              ? "bg-surface-strong"
              : "bg-ink active:bg-ink-hover"
          }`}
        >
          <Text
            className={`text-sm font-sans-bold tracking-tight ${
              cart.items.length === 0 || isBlocked ? "text-ink-muted" : "text-ink-cream"
            }`}
          >
            {isBlocked
              ? "Penyimpanan Penuh (<100 MB)"
              : cart.items.length === 0
                ? quickMethod === "TUNAI"
                  ? "Bayar Tunai"
                  : "Bayar & Cetak Struk"
                : quickMethod === "TUNAI"
                  ? `Bayar • ${formatRupiah(cart.total)}`
                  : `Bayar & Cetak Struk • ${formatRupiah(cart.total)}`}
          </Text>
        </Pressable>
      </View>

      <OverridePriceModal
        item={overrideTarget}
        visible={overrideTarget !== null}
        onClose={() => setOverrideTarget(null)}
        onSave={applyPriceOverride}
        onReset={clearPriceOverride}
      />

      <ConfirmDialog
        visible={clearConfirmOpen}
        tone="danger"
        eyebrow="Keranjang Belanja"
        title="Kosongkan seluruh keranjang?"
        icon={<Trash2 size={18} color={POS_COLORS.brand} />}
        metrics={[
          {
            label: "Item di Keranjang",
            value: `${cart.totalSku} SKU • ${formatQty(cart.totalUnits)} unit`,
          },
          { label: "Total Belanja", value: formatRupiah(cart.total), tone: "brand" },
        ]}
        description="Seluruh barang yang sudah dipilih akan dihapus dari keranjang aktif."
        cancelLabel="Batal"
        confirmLabel="Ya, Kosongkan"
        confirmTone="brand"
        onCancel={() => setClearConfirmOpen(false)}
        onConfirm={() => {
          setClearConfirmOpen(false);
          clearCart();
        }}
      />
    </View>
  );
}
