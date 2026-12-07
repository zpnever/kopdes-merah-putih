import { formatRupiah, generateUuidV7 } from "@kopdes/shared/format";
import {
  AlertTriangle,
  ArrowLeft,
  Banknote,
  Delete,
  Lock,
  Plus,
  Printer,
  QrCode,
  ShieldCheck,
} from "lucide-react-native";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import { formatQty } from "../components/Common";
import { NegativeStockModal } from "../components/NegativeStockModal";
import { TopBar } from "../components/TopBar";
import { POS_CONFIG, resolvePublicWebBaseUrl } from "../config";
import { usePos } from "../state/PosContext";
import { POS_COLORS, SOFT_CARD_SHADOW } from "../theme";

function computeCashQuickDenoms(total: number): Array<{ label: string; amount: number }> {
  const out: Array<{ label: string; amount: number }> = [{ label: "Uang Pas", amount: total }];
  const seen = new Set<number>([total]);
  const roundUp10 = Math.ceil(total / 10_000) * 10_000;
  if (roundUp10 > total && !seen.has(roundUp10)) {
    seen.add(roundUp10);
    out.push({ label: formatRupiah(roundUp10), amount: roundUp10 });
  }
  for (const preset of [50_000, 100_000, 200_000]) {
    if (preset > total && !seen.has(preset)) {
      seen.add(preset);
      out.push({ label: formatRupiah(preset), amount: preset });
    }
  }
  return out.slice(0, 5);
}

/**
 * `POS-04` (Checkout — Tunai) & `POS-05` (Checkout — QRIS Statis) (`FR-POS-14, 15`).
 * Split-pane 48% kiri (rincian pesanan, diskon otomatis, PPN, total) & 52% kanan (numpad / QRIS).
 */
export function CheckoutScreen({ mode }: { mode: "TUNAI" | "QRIS_STATIS" }) {
  const {
    cart,
    kopdesProfile,
    session,
    apiBaseUrl,
    prefilledCash,
    printer,
    connectedPrinter,
    completeSale,
    navigate,
    showToast,
  } = usePos();

  const [cashDigits, setCashDigits] = useState<string>(
    prefilledCash !== null && prefilledCash > 0 ? String(prefilledCash) : "",
  );
  const [referensiQris, setReferensiQris] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [negModalOpen, setNegModalOpen] = useState(false);

  const { height: windowHeight } = useWindowDimensions();
  const qrisBoxSize = Math.max(140, Math.min(184, Math.round(windowHeight * 0.24)));

  // Lazy idempotency client UUIDv7 unik per sesi checkout (anti transaksi ganda)
  const checkoutTxIdRef = useRef<string | null>(null);
  const lastClickTsRef = useRef<number>(0);

  const getCheckoutTxId = () => {
    if (!checkoutTxIdRef.current) {
      checkoutTxIdRef.current = generateUuidV7();
    }
    return checkoutTxIdRef.current;
  };

  useEffect(() => {
    if (prefilledCash !== null && prefilledCash > 0) {
      setCashDigits(String(prefilledCash));
    } else {
      setCashDigits("");
    }
  }, [prefilledCash]);

  const cashReceived = Number(cashDigits || "0");
  const kembalian = Math.max(0, cashReceived - cart.total);
  const kurang = Math.max(0, cart.total - cashReceived);
  const isCashSufficient = cashReceived >= cart.total && cart.total >= 0;

  const quickDenoms = useMemo(() => computeCashQuickDenoms(cart.total), [cart.total]);

  const qrisImageUri = useMemo(() => {
    if (kopdesProfile?.qrisLocalUri) return kopdesProfile.qrisLocalUri;
    if (kopdesProfile?.qrisSignedUrl) {
      return kopdesProfile.qrisSignedUrl.startsWith("http")
        ? kopdesProfile.qrisSignedUrl
        : `${apiBaseUrl}${kopdesProfile.qrisSignedUrl}`;
    }
    return null;
  }, [apiBaseUrl, kopdesProfile?.qrisLocalUri, kopdesProfile?.qrisSignedUrl]);

  const handleNumpad = (key: string) => {
    if (key === "BACK") {
      setCashDigits((prev) => prev.slice(0, -1));
      return;
    }
    if (key === "CLEAR") {
      setCashDigits("");
      return;
    }
    setCashDigits((prev) => {
      const next = (prev === "0" ? "" : prev) + key;
      if (next.length > 10) return prev;
      return next;
    });
  };

  const executeComplete = async (negReason?: string) => {
    if (submitting || cart.items.length === 0) return;

    // Debounce anti-dobel (FR-POS-15)
    const now = Date.now();
    if (now - lastClickTsRef.current < POS_CONFIG.qrisConfirmDebounceMs) {
      return;
    }
    lastClickTsRef.current = now;

    setSubmitting(true);
    try {
      const savedSale = await completeSale({
        metodeBayar: mode,
        uangDiterima: mode === "TUNAI" ? cashReceived : cart.total,
        referensiPembayaran: mode === "QRIS_STATIS" ? referensiQris.trim() || null : null,
        allowNegativeStock: Boolean(negReason),
        negativeStockReason: negReason ?? null,
        clientTransactionId: getCheckoutTxId(),
      });

      // Pada mode Tunai ("Bayar & Cetak Struk"), langsung cetak otomatis jika printer Bluetooth sudah terhubung
      if (mode === "TUNAI" && connectedPrinter) {
        const kopdesInfo = {
          nama: kopdesProfile?.nama ?? session?.kopdesNama ?? "Kopdeskel Merah Putih",
          alamat: kopdesProfile?.alamat ?? "Desa Merah Putih",
          desaKelurahan: kopdesProfile?.desaKelurahan ?? "",
          kecamatan: kopdesProfile?.kecamatan ?? "",
          kabKotaNama: kopdesProfile?.kabKotaNama ?? "",
          telepon: kopdesProfile?.telepon ?? null,
          slug: kopdesProfile?.slug ?? session?.kopdesSlug ?? "sukamaju",
          zonaWaktu: kopdesProfile?.zonaWaktu ?? session?.zonaWaktu ?? ("Asia/Jakarta" as const),
          publicWebBaseUrl: resolvePublicWebBaseUrl(kopdesProfile?.publicWebBaseUrl),
        };
        void printer.printSaleReceipt(savedSale, kopdesInfo).then((res) => {
          showToast(res.ok ? "success" : "warning", res.message);
        });
      }
    } catch (err) {
      lastClickTsRef.current = 0;
      showToast("danger", err instanceof Error ? err.message : "Gagal menyelesaikan pembayaran.");
    } finally {
      setSubmitting(false);
    }
  };

  const handlePayPress = () => {
    if (cart.items.length === 0) return;
    if (mode === "TUNAI" && !isCashSufficient) return;
    if (cart.hasNegativeStockRisk) {
      setNegModalOpen(true);
      return;
    }
    void executeComplete();
  };

  const numpadRows = [
    ["1", "2", "3"],
    ["4", "5", "6"],
    ["7", "8", "9"],
    ["000", "0", "BACK"],
  ];

  return (
    <View className="flex-1 bg-surface-bg">
      <TopBar
        eyebrow="Pembayaran"
        title={mode === "TUNAI" ? "Checkout — pembayaran tunai" : "Checkout — QRIS"}
        subtitle="Periksa rincian belanja dan konfirmasi pembayaran"
      />

      <View className="flex-1 flex-row">
        {/* Kiri 48%: Rincian Pesanan */}
        <View
          style={{ width: "48%" }}
          className="bg-surface-card border-r border-surface-border p-5 justify-between"
        >
          <View className="flex-1">
            <View className="flex-row items-center justify-between mb-3">
              <View className="flex-row items-center gap-2.5">
                <Pressable
                  onPress={() => navigate("POS-02")}
                  style={{ width: 40, height: 40 }}
                  className="rounded-full bg-surface-elevated border border-surface-border items-center justify-center active:bg-surface-void"
                >
                  <ArrowLeft size={17} color={POS_COLORS.ink} />
                </Pressable>
                <View>
                  <Text className="text-lg font-display-semibold text-ink">Rincian pesanan</Text>
                  <Text className="text-xs font-mono text-ink-secondary">
                    {cart.totalSku} SKU • {formatQty(cart.totalUnits)} unit
                  </Text>
                </View>
              </View>

              <Pressable
                onPress={() => navigate("POS-02")}
                style={{ minHeight: 38 }}
                className="flex-row items-center gap-1 px-3.5 py-1.5 rounded-full border border-surface-strong bg-surface-bg active:bg-surface-elevated"
              >
                <Plus size={14} color={POS_COLORS.ink} />
                <Text className="text-xs font-sans-semibold text-ink">Tambah Barang</Text>
              </Pressable>
            </View>

            <View className="bg-status-info-bg border border-status-info-border rounded-xl px-3.5 py-2 flex-row items-center gap-2 mb-3">
              <ShieldCheck size={15} color={POS_COLORS.info} />
              <Text className="text-[11px] font-sans-medium text-status-info flex-1">
                Diskon promo & grosir otomatis • Barang HET terkunci resmi
              </Text>
            </View>

            <ScrollView className="flex-1" contentContainerStyle={{ gap: 6, paddingBottom: 12 }}>
              {cart.items.map((item) => (
                <View
                  key={item.barang.id}
                  className="flex-row items-start justify-between py-2.5 border-b border-surface-hairline gap-3"
                >
                  <View className="flex-1">
                    <View className="flex-row items-center flex-wrap gap-1">
                      <Text className="text-sm font-sans-semibold text-ink">
                        {item.barang.nama}
                      </Text>
                      {item.barang.teregulasi && (
                        <View className="flex-row items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-status-info-bg border border-status-info-border">
                          <Lock size={9} color={POS_COLORS.info} />
                          <Text className="text-[9px] font-mono-semibold text-status-info">
                            HET
                          </Text>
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
                    <Text className="text-xs font-mono text-ink-secondary mt-0.5">
                      {formatQty(item.jumlah)} {item.barang.satuan} ×{" "}
                      {formatRupiah(item.hargaFinalSatuan)}
                      {item.hargaFinalSatuan !== item.hargaStandar
                        ? ` (normal ${formatRupiah(item.hargaStandar)})`
                        : ""}
                    </Text>
                    {item.isOverride && item.alasanOverride && (
                      <Text className="text-[10px] font-sans text-status-warning italic mt-0.5">
                        Alasan: {item.alasanOverride}
                      </Text>
                    )}
                  </View>

                  <View className="items-end">
                    <Text className="text-sm font-mono-semibold text-ink">
                      {formatRupiah(item.lineAfterDiscount)}
                    </Text>
                    {item.lineDiskon > 0 && !item.isOverride && (
                      <Text className="text-[10px] font-mono text-status-success">
                        Hemat {formatRupiah(item.lineDiskon)}
                      </Text>
                    )}
                  </View>
                </View>
              ))}
            </ScrollView>
          </View>

          {/* Total Ringkasan */}
          <View className="bg-surface-elevated border border-surface-border rounded-2xl p-4 gap-1.5">
            <View className="flex-row justify-between">
              <Text className="text-xs font-sans text-ink-secondary">Subtotal Normal</Text>
              <Text className="text-xs font-mono-medium text-ink">
                {formatRupiah(cart.subtotalNormal)}
              </Text>
            </View>
            <View className="flex-row justify-between">
              <Text className="text-xs font-sans-semibold text-status-success">
                Diskon Otomatis (Promo & Grosir)
              </Text>
              <Text className="text-xs font-mono-semibold text-status-success">
                -{formatRupiah(cart.totalDiskon)}
              </Text>
            </View>
            <View className="flex-row justify-between">
              <Text className="text-xs font-sans text-ink-secondary">
                {cart.hasPpnItems ? "PPN (11%)" : "PPN Sembako Pokok (0%)"}
              </Text>
              <Text className="text-xs font-mono-medium text-ink">
                {formatRupiah(cart.totalPpn)}
              </Text>
            </View>
            <View className="flex-row justify-between items-baseline pt-2.5 mt-1.5 border-t border-surface-strong/70">
              <Text className="text-sm font-sans-semibold text-ink">Total Harus Dibayar</Text>
              <Text className="text-[28px] font-display-bold text-brand">
                {formatRupiah(cart.total)}
              </Text>
            </View>
          </View>
        </View>

        {/* Kanan 52%: Tab Tunai (Numpad) | QRIS Statis Koperasi */}
        <ScrollView
          style={{ width: "52%" }}
          className="flex-1"
          bounces={false}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{
            flexGrow: 1,
            paddingHorizontal: 20,
            paddingVertical: 14,
            gap: mode === "QRIS_STATIS" ? 10 : 12,
            justifyContent: mode === "QRIS_STATIS" ? "space-between" : "flex-start",
          }}
          keyboardShouldPersistTaps="handled"
        >
          {/* Tab switcher POS-04 <-> POS-05 */}
          <View className="flex-row bg-surface-card border border-surface-border rounded-full p-1.5 gap-1.5">
            <Pressable
              onPress={() => navigate("POS-04")}
              style={{ minHeight: 44 }}
              className={`flex-1 flex-row items-center justify-center gap-2 rounded-full ${
                mode === "TUNAI" ? "bg-ink" : "bg-transparent active:bg-surface-elevated"
              }`}
            >
              <Banknote
                size={16}
                color={mode === "TUNAI" ? POS_COLORS.inkCream : POS_COLORS.inkSecondary}
              />
              <Text
                className={`text-sm font-sans-semibold ${
                  mode === "TUNAI" ? "text-ink-cream" : "text-ink-secondary"
                }`}
              >
                Tunai (Numpad)
              </Text>
            </Pressable>
            <Pressable
              onPress={() => navigate("POS-05")}
              style={{ minHeight: 44 }}
              className={`flex-1 flex-row items-center justify-center gap-2 rounded-full ${
                mode === "QRIS_STATIS" ? "bg-ink" : "bg-transparent active:bg-surface-elevated"
              }`}
            >
              <QrCode
                size={16}
                color={mode === "QRIS_STATIS" ? POS_COLORS.inkCream : POS_COLORS.inkSecondary}
              />
              <Text
                className={`text-sm font-sans-semibold ${
                  mode === "QRIS_STATIS" ? "text-ink-cream" : "text-ink-secondary"
                }`}
              >
                QRIS
              </Text>
            </Pressable>
          </View>

          {mode === "TUNAI" ? (
            <>
              {/* Display Uang Diterima + Kembalian */}
              <View className="flex-row gap-3">
                <View
                  style={SOFT_CARD_SHADOW}
                  className="flex-1 bg-surface-card border border-surface-strong rounded-2xl p-4"
                >
                  <View className="flex-row items-center justify-between">
                    <Text className="text-[11px] font-mono uppercase text-ink-secondary">
                      Uang Diterima
                    </Text>
                    {cashDigits.length > 0 && (
                      <Pressable onPress={() => handleNumpad("CLEAR")}>
                        <Text className="text-[11px] font-sans-semibold text-brand">Reset</Text>
                      </Pressable>
                    )}
                  </View>
                  <Text className="text-2xl font-display-bold text-ink mt-1">
                    {formatRupiah(cashReceived)}
                  </Text>
                </View>

                <View
                  className={`flex-1 rounded-2xl p-4 border ${
                    isCashSufficient
                      ? "bg-status-success-bg border-status-success-border"
                      : "bg-status-danger-bg border-status-danger-border"
                  }`}
                >
                  <Text
                    className={`text-[11px] font-mono uppercase ${
                      isCashSufficient ? "text-status-success" : "text-status-danger"
                    }`}
                  >
                    {isCashSufficient ? "Kembalian" : "Kurang Bayar"}
                  </Text>
                  <Text
                    className={`text-2xl font-display-bold mt-1 ${
                      isCashSufficient ? "text-status-success" : "text-status-danger"
                    }`}
                  >
                    {formatRupiah(isCashSufficient ? kembalian : kurang)}
                  </Text>
                </View>
              </View>

              {/* Pecahan Cepat */}
              <View className="flex-row flex-wrap gap-2">
                {quickDenoms.map((q) => {
                  const selected = cashReceived === q.amount;
                  return (
                    <Pressable
                      key={q.amount}
                      onPress={() => setCashDigits(String(q.amount))}
                      style={{ minHeight: 42 }}
                      className={`px-4 py-2 rounded-full border items-center justify-center ${
                        selected
                          ? "bg-ink border-ink"
                          : "bg-surface-card border-surface-border active:bg-surface-elevated"
                      }`}
                    >
                      <Text
                        className={`text-xs font-mono-semibold ${
                          selected ? "text-ink-cream" : "text-ink"
                        }`}
                      >
                        {q.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {/* Numpad 3x4 besar (>= 60dp per tombol, EI-UI-02) */}
              <View className="gap-2">
                {numpadRows.map((row) => (
                  <View key={row.join("-")} className="flex-row gap-2">
                    {row.map((key) => {
                      const isBack = key === "BACK";
                      return (
                        <Pressable
                          key={key}
                          onPress={() => handleNumpad(key)}
                          style={{ minHeight: 60 }}
                          className={`flex-1 rounded-2xl border items-center justify-center ${
                            isBack
                              ? "bg-status-danger-bg border-status-danger-border active:opacity-80"
                              : "bg-surface-card border-surface-border active:bg-surface-elevated"
                          }`}
                        >
                          {isBack ? (
                            <View className="flex-row items-center gap-1.5">
                              <Delete size={19} color={POS_COLORS.danger} />
                              <Text className="text-sm font-sans-semibold text-status-danger">
                                Hapus
                              </Text>
                            </View>
                          ) : (
                            <Text className="text-xl font-mono-semibold text-ink">{key}</Text>
                          )}
                        </Pressable>
                      );
                    })}
                  </View>
                ))}
              </View>

              {/* Indikator Printer */}
              <View className="flex-row items-center justify-between px-4 py-2.5 rounded-full bg-surface-card border border-surface-border">
                <View className="flex-row items-center gap-2">
                  <Printer
                    size={15}
                    color={connectedPrinter ? POS_COLORS.success : POS_COLORS.inkMuted}
                  />
                  <Text className="text-xs font-sans text-ink-secondary">
                    {connectedPrinter
                      ? `Printer siap: ${connectedPrinter.name}`
                      : "Printer Bluetooth belum terhubung (fallback PDF tersedia)"}
                  </Text>
                </View>
              </View>

              {/* CTA Pill Bayar & Cetak Struk (Tunai) */}
              <Pressable
                disabled={!isCashSufficient || submitting || cart.items.length === 0}
                onPress={handlePayPress}
                style={{ minHeight: 60 }}
                className={`rounded-full flex-row items-center justify-center gap-2 ${
                  !isCashSufficient || submitting || cart.items.length === 0
                    ? "bg-surface-strong"
                    : "bg-ink active:bg-ink-hover"
                }`}
              >
                {submitting ? (
                  <ActivityIndicator size="small" color={POS_COLORS.inkCream} />
                ) : (
                  <Printer
                    size={17}
                    color={
                      !isCashSufficient || cart.items.length === 0
                        ? POS_COLORS.inkMuted
                        : POS_COLORS.inkCream
                    }
                  />
                )}
                <Text
                  className={`text-base font-sans-bold ${
                    !isCashSufficient || submitting || cart.items.length === 0
                      ? "text-ink-muted"
                      : "text-ink-cream"
                  }`}
                >
                  {submitting
                    ? "Memproses & Mencetak..."
                    : `Bayar & Cetak Struk • ${formatRupiah(cart.total)}`}
                </Text>
              </Pressable>
            </>
          ) : (
            <View style={{ flex: 1, justifyContent: "space-between", gap: 8 }}>
              {/* POS-05: Kartu QRIS kolom vertikal ringkas — tanpa header berlebih, pas 1 halaman */}
              <View
                style={{
                  flex: 1,
                  justifyContent: "center",
                  alignItems: "center",
                  ...SOFT_CARD_SHADOW,
                }}
                className="bg-surface-card border border-surface-border rounded-2xl px-4 py-3 gap-2.5"
              >
                <View
                  style={{ width: qrisBoxSize, height: qrisBoxSize }}
                  className="rounded-2xl border border-surface-strong bg-white items-center justify-center overflow-hidden p-2"
                >
                  {qrisImageUri ? (
                    <Image
                      source={{ uri: qrisImageUri }}
                      style={{ width: "100%", height: "100%" }}
                      resizeMode="contain"
                    />
                  ) : (
                    <View className="items-center gap-1.5 px-2">
                      <QrCode size={48} color={POS_COLORS.inkMuted} />
                      <Text className="text-[10px] font-sans text-ink-muted text-center leading-4">
                        Gambar QRIS belum diunggah. Gunakan standee fisik atau unggah di Portal
                        Pengurus.
                      </Text>
                    </View>
                  )}
                </View>

                {kopdesProfile?.qrisNmid ? (
                  <Text className="text-[10px] font-mono text-ink-muted">
                    NMID: {kopdesProfile.qrisNmid}
                  </Text>
                ) : null}

                <View className="bg-brand-soft border border-brand-border rounded-xl px-4 py-2 items-center w-full">
                  <Text className="text-[9px] font-mono-medium uppercase tracking-wider text-status-danger">
                    Nominal diinput pembeli
                  </Text>
                  <Text className="text-xl font-display-bold text-brand mt-0.5">
                    {formatRupiah(cart.total)}
                  </Text>
                </View>
              </View>

              {/* Blok bawah ringkas: Referensi + Peringatan + CTA */}
              <View className="gap-2">
                <View
                  style={SOFT_CARD_SHADOW}
                  className="bg-surface-card border border-surface-border rounded-2xl px-3.5 py-2 gap-1"
                >
                  <Text className="text-[11px] font-sans-semibold text-ink">
                    No. Referensi / Nama Pengirim (Opsional)
                  </Text>
                  <TextInput
                    value={referensiQris}
                    onChangeText={setReferensiQris}
                    placeholder="Contoh: RRN 4829 / Ibu Ani (DANA)"
                    placeholderTextColor={POS_COLORS.inkMuted}
                    maxLength={100}
                    style={{ height: 38 }}
                    className="border border-surface-strong rounded-xl px-3 text-xs font-sans text-ink bg-surface-bg"
                  />
                </View>

                <View className="flex-row items-center gap-2 bg-status-warning-bg border border-status-warning-border rounded-xl px-3 py-2">
                  <AlertTriangle size={14} color={POS_COLORS.warning} />
                  <Text className="text-[10px] font-sans text-status-warning flex-1 leading-4">
                    Pastikan dana{" "}
                    <Text className="font-mono-semibold">{formatRupiah(cart.total)}</Text> sudah
                    masuk di aplikasi merchant Kopdes sebelum konfirmasi.
                  </Text>
                </View>

                {/* CTA Konfirmasi Dana Masuk */}
                <Pressable
                  disabled={submitting || cart.items.length === 0}
                  onPress={handlePayPress}
                  style={{ height: 52 }}
                  className={`rounded-full flex-row items-center justify-center gap-2 ${
                    submitting || cart.items.length === 0
                      ? "bg-surface-strong"
                      : "bg-ink active:bg-ink-hover"
                  }`}
                >
                  {submitting && <ActivityIndicator size="small" color={POS_COLORS.inkCream} />}
                  <Text
                    className={`text-sm font-sans-bold ${
                      submitting || cart.items.length === 0 ? "text-ink-muted" : "text-ink-cream"
                    }`}
                  >
                    {submitting
                      ? "Mengonfirmasi..."
                      : `Konfirmasi Dana Masuk • ${formatRupiah(cart.total)}`}
                  </Text>
                </Pressable>
              </View>
            </View>
          )}
        </ScrollView>
      </View>

      <NegativeStockModal
        visible={negModalOpen}
        items={cart.negativeStockItems}
        onCancel={() => setNegModalOpen(false)}
        onConfirm={(reason) => {
          setNegModalOpen(false);
          void executeComplete(reason);
        }}
      />
    </View>
  );
}
