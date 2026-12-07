import { formatDateCompactKopdes, formatRupiah, formatTanggalKopdes } from "@kopdes/shared/format";
import { AlertTriangle, Ban, History, Printer, Search, Share2, X } from "lucide-react-native";
import { useEffect, useMemo, useRef, useState } from "react";
import { Modal, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { EmptyState, SyncBadge } from "../components/Common";
import { type QrSvgRefLike, ReceiptPreview58mm } from "../components/ReceiptPreview58mm";
import { TopBar } from "../components/TopBar";
import { resolvePublicWebBaseUrl } from "../config";
import { usePos } from "../state/PosContext";
import { POPOVER_SHADOW, POS_COLORS, POS_FONTS } from "../theme";

type StatusFilter = "ALL" | "NORMAL" | "VOID" | "OVERRIDE";
type MethodFilter = "ALL" | "TUNAI" | "QRIS_STATIS";
type DateScope = "TODAY" | "ALL";

/**
 * `POS-10` — Riwayat Penjualan & Void (`FR-POS-09`, `BR-01`).
 */
export function SalesHistoryScreen() {
  const { penjualanList, getPenjualanById, voidSale, kopdesProfile, session, printer, showToast } =
    usePos();

  const [query, setQuery] = useState("");
  const [dateScope, setDateScope] = useState<DateScope>("ALL");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [methodFilter, setMethodFilter] = useState<MethodFilter>("ALL");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [voidModalOpen, setVoidModalOpen] = useState(false);
  const [voidAlasan, setVoidAlasan] = useState("");
  const [voidError, setVoidError] = useState<string | null>(null);
  const [voiding, setVoiding] = useState(false);

  const qrRef = useRef<QrSvgRefLike | null>(null);
  const zona = kopdesProfile?.zonaWaktu ?? session?.zonaWaktu ?? "Asia/Jakarta";
  const todayCompact = formatDateCompactKopdes(new Date(), zona);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return penjualanList.filter((t) => {
      if (dateScope === "TODAY") {
        if (formatDateCompactKopdes(new Date(t.waktuTransaksi), zona) !== todayCompact) {
          return false;
        }
      }
      if (statusFilter === "NORMAL" && t.status !== "NORMAL") return false;
      if (statusFilter === "VOID" && t.status !== "VOID") return false;
      if (statusFilter === "OVERRIDE" && !t.hasOverride) return false;
      if (methodFilter !== "ALL" && t.metodeBayar !== methodFilter) return false;
      if (!q) return true;
      return (
        t.nomorTransaksi.toLowerCase().includes(q) ||
        t.kasirNama.toLowerCase().includes(q) ||
        (t.referensiPembayaran?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [dateScope, methodFilter, penjualanList, query, statusFilter, todayCompact, zona]);

  useEffect(() => {
    if (!selectedId && filtered[0]) {
      setSelectedId(filtered[0].id);
    }
  }, [filtered, selectedId]);

  const detail = useMemo(() => {
    const targetId = selectedId ?? filtered[0]?.id;
    return targetId ? getPenjualanById(targetId) : null;
  }, [filtered, getPenjualanById, selectedId]);

  const kopdesInfo = {
    nama: kopdesProfile?.nama ?? session?.kopdesNama ?? "Kopdeskel Merah Putih",
    alamat: kopdesProfile?.alamat ?? "Desa Merah Putih",
    desaKelurahan: kopdesProfile?.desaKelurahan ?? "",
    kecamatan: kopdesProfile?.kecamatan ?? "",
    kabKotaNama: kopdesProfile?.kabKotaNama ?? "",
    telepon: kopdesProfile?.telepon ?? null,
    slug: kopdesProfile?.slug ?? session?.kopdesSlug ?? "sukamaju",
    zonaWaktu: zona,
    publicWebBaseUrl: resolvePublicWebBaseUrl(kopdesProfile?.publicWebBaseUrl),
  };

  const handleReprint = async () => {
    if (!detail) return;
    const res = await printer.printSaleReceipt(detail, kopdesInfo);
    showToast(res.ok ? "success" : "warning", res.message);
  };

  const handleShare = async () => {
    if (!detail) return;
    const qrB64 = await new Promise<string | null>((resolve) => {
      if (!qrRef.current?.toDataURL) return resolve(null);
      try {
        qrRef.current.toDataURL((d) => resolve(d || null));
      } catch {
        resolve(null);
      }
    });
    const res = await printer.shareSaleReceiptPdf(detail, kopdesInfo, qrB64);
    showToast(res.ok ? "success" : "danger", res.message);
  };

  const handleConfirmVoid = async () => {
    if (!detail) return;
    const clean = voidAlasan.trim();
    if (clean.length < 5) {
      setVoidError("Alasan void wajib diisi minimal 5 karakter.");
      return;
    }
    setVoiding(true);
    try {
      await voidSale(detail.id, clean);
      setVoidModalOpen(false);
      setVoidAlasan("");
      setVoidError(null);
    } catch (err) {
      setVoidError(err instanceof Error ? err.message : "Gagal membatalkan transaksi.");
    } finally {
      setVoiding(false);
    }
  };

  return (
    <View className="flex-1 bg-surface-bg">
      <TopBar
        eyebrow="Arsip Struk"
        title="Riwayat penjualan & void"
        subtitle="Struk tersimpan lokal, cetak ulang 58mm, dan pembatalan imutabel"
      />

      <View className="flex-1 flex-row">
        {/* Kiri 46%: Daftar Transaksi */}
        <View
          style={{ width: "46%" }}
          className="bg-surface-card border-r border-surface-border p-4 gap-3"
        >
          <View className="flex-row items-center gap-2">
            <View
              style={{ minHeight: 42 }}
              className="flex-1 flex-row items-center border border-surface-strong rounded-full px-3.5 gap-2 bg-surface-bg"
            >
              <Search size={14} color={POS_COLORS.inkMuted} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Cari nomor struk, kasir, atau ref QRIS..."
                placeholderTextColor={POS_COLORS.inkMuted}
                className="flex-1 text-xs font-sans text-ink"
              />
            </View>
            <Pressable
              onPress={() => setDateScope((d) => (d === "TODAY" ? "ALL" : "TODAY"))}
              style={{ minHeight: 42 }}
              className={`px-3.5 rounded-full border items-center justify-center ${
                dateScope === "TODAY"
                  ? "bg-ink border-ink"
                  : "bg-surface-elevated border-surface-border"
              }`}
            >
              <Text
                className={`text-xs font-sans-semibold ${
                  dateScope === "TODAY" ? "text-ink-cream" : "text-ink"
                }`}
              >
                {dateScope === "TODAY" ? "Hari Ini" : "Semua Tgl"}
              </Text>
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
            {(["ALL", "NORMAL", "VOID", "OVERRIDE"] as const).map((st) => {
              const active = statusFilter === st;
              return (
                <Pressable
                  key={st}
                  onPress={() => setStatusFilter(st)}
                  style={{
                    height: 31,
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
                    {st === "ALL" ? "Semua Status" : st}
                  </Text>
                </Pressable>
              );
            })}
            {(["TUNAI", "QRIS_STATIS"] as const).map((m) => {
              const active = methodFilter === m;
              return (
                <Pressable
                  key={m}
                  onPress={() => setMethodFilter((cur) => (cur === m ? "ALL" : m))}
                  style={{
                    height: 31,
                    paddingHorizontal: 13,
                    borderRadius: 999,
                    borderWidth: 1,
                    borderColor: active ? POS_COLORS.info : POS_COLORS.border,
                    backgroundColor: active ? POS_COLORS.info : POS_COLORS.bg,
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
                    {m === "TUNAI" ? "Tunai" : "QRIS"}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          {filtered.length === 0 ? (
            <EmptyState
              icon={<History size={25} color={POS_COLORS.inkMuted} />}
              title="Belum ada transaksi penjualan"
              description="Transaksi yang Anda selesaikan di menu Penjualan akan muncul di sini."
            />
          ) : (
            <ScrollView className="flex-1" contentContainerStyle={{ gap: 8, paddingBottom: 16 }}>
              {filtered.map((t) => {
                const isSelected = detail?.id === t.id;
                return (
                  <Pressable
                    key={t.id}
                    onPress={() => setSelectedId(t.id)}
                    className={`rounded-2xl border p-3.5 gap-1.5 ${
                      isSelected
                        ? "bg-surface-elevated border-brand border-2"
                        : "bg-surface-bg/70 border-surface-border active:bg-surface-elevated"
                    }`}
                  >
                    <View className="flex-row items-center justify-between gap-2">
                      <Text className="text-xs font-mono-semibold text-ink">
                        {t.nomorTransaksi}
                      </Text>
                      <Text
                        className={`text-sm font-mono-semibold ${
                          t.status === "VOID" ? "text-ink-muted line-through" : "text-ink"
                        }`}
                      >
                        {formatRupiah(t.total)}
                      </Text>
                    </View>
                    <Text className="text-[11px] font-sans text-ink-secondary">
                      {formatTanggalKopdes(t.waktuTransaksi, zona, true)} •{" "}
                      {t.metodeBayar === "TUNAI" ? "Tunai" : "QRIS"}
                    </Text>
                    <View className="flex-row items-center gap-1.5 flex-wrap pt-0.5">
                      <SyncBadge status={t.statusSinkron} />
                      {t.status === "VOID" && (
                        <View className="px-2 py-0.5 rounded-full bg-status-danger-bg border border-status-danger-border">
                          <Text className="text-[10px] font-mono-semibold text-status-danger">
                            VOID
                          </Text>
                        </View>
                      )}
                      {t.hasOverride && (
                        <View className="px-2 py-0.5 rounded-full bg-status-warning-bg border border-status-warning-border">
                          <Text className="text-[10px] font-mono-semibold text-status-warning">
                            OVERRIDE
                          </Text>
                        </View>
                      )}
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
          )}
        </View>

        {/* Kanan 54%: Detail Struk + Cetak Ulang + Void */}
        <ScrollView
          style={{ width: "54%" }}
          className="flex-1 bg-surface-sidebar p-5"
          contentContainerStyle={{ alignItems: "center", gap: 14, paddingBottom: 28 }}
        >
          {!detail ? (
            <EmptyState
              icon={<Printer size={26} color={POS_COLORS.inkMuted} />}
              title="Pilih transaksi"
              description="Pilih salah satu transaksi di kiri untuk mencetak ulang struk atau melakukan Void."
            />
          ) : (
            <>
              <View className="flex-row gap-2.5 w-full max-w-md">
                <Pressable
                  onPress={() => void handleReprint()}
                  style={{ minHeight: 44 }}
                  className="flex-1 flex-row items-center justify-center gap-1.5 rounded-full bg-ink active:bg-ink-hover"
                >
                  <Printer size={15} color={POS_COLORS.inkCream} />
                  <Text className="text-xs font-sans-semibold text-ink-cream">Cetak Ulang</Text>
                </Pressable>
                <Pressable
                  onPress={() => void handleShare()}
                  style={{ minHeight: 44 }}
                  className="flex-1 flex-row items-center justify-center gap-1.5 rounded-full bg-surface-card border border-surface-strong active:bg-surface-elevated"
                >
                  <Share2 size={15} color={POS_COLORS.ink} />
                  <Text className="text-xs font-sans-semibold text-ink">Bagikan PDF</Text>
                </Pressable>
                <Pressable
                  disabled={detail.status === "VOID"}
                  onPress={() => {
                    setVoidAlasan("");
                    setVoidError(null);
                    setVoidModalOpen(true);
                  }}
                  style={{ minHeight: 44 }}
                  className={`px-4 flex-row items-center justify-center gap-1.5 rounded-full border ${
                    detail.status === "VOID"
                      ? "bg-surface-elevated border-surface-border opacity-60"
                      : "bg-status-danger-bg border-status-danger-border active:opacity-80"
                  }`}
                >
                  <Ban
                    size={14}
                    color={detail.status === "VOID" ? POS_COLORS.inkMuted : POS_COLORS.danger}
                  />
                  <Text
                    className={`text-xs font-sans-semibold ${
                      detail.status === "VOID" ? "text-ink-muted" : "text-status-danger"
                    }`}
                  >
                    {detail.status === "VOID" ? "Sudah VOID" : "Void"}
                  </Text>
                </Pressable>
              </View>

              {detail.syncError && (
                <View className="w-full max-w-md bg-status-danger-bg border border-status-danger-border rounded-xl p-3">
                  <Text className="text-xs font-sans-semibold text-status-danger">
                    Alasan gagal sinkron: {detail.syncError}
                  </Text>
                </View>
              )}

              <ReceiptPreview58mm
                trx={detail}
                kopdes={kopdesInfo}
                onQrRef={(r) => {
                  qrRef.current = r;
                }}
              />
            </>
          )}
        </ScrollView>
      </View>

      {/* Modal Konfirmasi Void */}
      <Modal
        visible={voidModalOpen && detail !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setVoidModalOpen(false)}
      >
        <Pressable
          onPress={() => setVoidModalOpen(false)}
          style={{
            flex: 1,
            backgroundColor: "rgba(26, 41, 53, 0.48)",
            alignItems: "center",
            justifyContent: "center",
            padding: 24,
          }}
        >
          {detail && (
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
              <View className="px-5 py-4 bg-status-danger-bg border-b border-status-danger-border flex-row items-center justify-between gap-3">
                <View className="flex-row items-center gap-3 flex-1">
                  <View className="w-10 h-10 rounded-xl bg-surface-card border border-status-danger-border items-center justify-center">
                    <AlertTriangle size={18} color={POS_COLORS.brand} />
                  </View>
                  <View className="flex-1">
                    <Text className="text-[10px] font-mono-semibold uppercase tracking-widest text-status-danger">
                      Pembatalan Transaksi
                    </Text>
                    <Text className="text-xl font-display-semibold text-ink leading-6 mt-0.5">
                      Konfirmasi void transaksi
                    </Text>
                  </View>
                </View>
                <Pressable
                  onPress={() => setVoidModalOpen(false)}
                  style={{ width: 34, height: 34 }}
                  className="rounded-full bg-surface-card border border-surface-border items-center justify-center active:opacity-75"
                >
                  <X size={16} color={POS_COLORS.inkSecondary} />
                </Pressable>
              </View>

              <View className="p-5 gap-3.5">
                <View className="bg-surface-bg border border-surface-border rounded-2xl overflow-hidden divide-y divide-surface-hairline">
                  <View className="flex-row items-center justify-between px-4 py-2.5">
                    <Text className="text-xs font-sans text-ink-secondary">Nomor Struk</Text>
                    <Text className="text-xs font-mono-semibold text-ink">
                      {detail.nomorTransaksi}
                    </Text>
                  </View>
                  <View className="flex-row items-center justify-between px-4 py-2.5">
                    <Text className="text-xs font-sans text-ink-secondary">Nominal & Metode</Text>
                    <Text className="text-sm font-mono-semibold text-brand">
                      {formatRupiah(detail.total)} (
                      {detail.metodeBayar === "TUNAI" ? "Tunai" : "QRIS"})
                    </Text>
                  </View>
                </View>

                <Text className="text-xs font-sans text-ink-secondary leading-4">
                  Transaksi asli <Text className="font-sans-bold text-ink">tidak dihapus</Text>.
                  Status berubah menjadi <Text className="font-mono-semibold">VOID</Text>, stok
                  barang dikembalikan otomatis, dan koreksi pemasukan negatif dicatat saat sinkron.
                </Text>

                <View>
                  <Text className="text-xs font-sans-semibold text-ink mb-1.5">
                    Alasan Pembatalan <Text className="text-brand">* (min. 5 karakter)</Text>
                  </Text>
                  <TextInput
                    value={voidAlasan}
                    onChangeText={(t) => {
                      setVoidAlasan(t);
                      setVoidError(null);
                    }}
                    multiline
                    placeholder="Contoh: Salah input jumlah barang / pelanggan batal beli"
                    placeholderTextColor={POS_COLORS.inkMuted}
                    style={{ minHeight: 64, textAlignVertical: "top" }}
                    className="border border-surface-strong rounded-xl px-3.5 py-2.5 text-sm font-sans text-ink bg-surface-bg"
                  />
                </View>

                {voidError && (
                  <Text className="text-xs font-sans-semibold text-status-danger">{voidError}</Text>
                )}

                <View className="flex-row gap-2.5 pt-1">
                  <Pressable
                    onPress={() => setVoidModalOpen(false)}
                    style={{ minHeight: 46 }}
                    className="flex-1 rounded-full border border-surface-strong bg-surface-bg items-center justify-center active:bg-surface-elevated"
                  >
                    <Text className="text-sm font-sans-semibold text-ink-secondary">Batal</Text>
                  </Pressable>
                  <Pressable
                    disabled={voiding}
                    onPress={() => void handleConfirmVoid()}
                    style={{ minHeight: 46 }}
                    className="flex-1 rounded-full bg-brand items-center justify-center active:bg-brand-hover"
                  >
                    <Text className="text-sm font-sans-bold text-ink-cream">
                      {voiding ? "Memproses..." : "Ya, Void Transaksi"}
                    </Text>
                  </Pressable>
                </View>
              </View>
            </Pressable>
          )}
        </Pressable>
      </Modal>
    </View>
  );
}
