import { formatRupiah, formatTanggalKopdes } from "@kopdes/shared/format";
import { CheckCircle2, Plus, Printer, Share2 } from "lucide-react-native";
import { useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";
import { EditorialEyebrow } from "../components/Common";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { type QrSvgRefLike, ReceiptPreview58mm } from "../components/ReceiptPreview58mm";
import { TopBar } from "../components/TopBar";
import { resolvePublicWebBaseUrl } from "../config";
import { usePos } from "../state/PosContext";
import { POS_COLORS, SOFT_CARD_SHADOW } from "../theme";

/**
 * `POS-06` — Pembayaran Selesai & Struk (`UC-08`, `FR-POS-08`).
 * Split 50/50: Kiri ringkasan sukses, kembalian, status sync & cetak/share PDF;
 * Kanan pratinjau Struk Thermal 58mm realistis di atas latar kertas hangat `#EDE6D8`.
 */
export function PaymentSuccessScreen() {
  const {
    lastCompletedSale,
    kopdesProfile,
    session,
    printer,
    connectedPrinter,
    navigate,
    showToast,
  } = usePos();

  const qrRef = useRef<QrSvgRefLike | null>(null);
  const [printing, setPrinting] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [printerAlertMsg, setPrinterAlertMsg] = useState<string | null>(null);

  if (!lastCompletedSale) {
    return (
      <View className="flex-1 bg-surface-bg items-center justify-center p-8 gap-4">
        <Text className="text-lg font-display-semibold text-ink">Belum ada transaksi selesai.</Text>
        <Pressable
          onPress={() => navigate("POS-02")}
          style={{ minHeight: 48 }}
          className="px-6 rounded-full bg-ink items-center justify-center active:bg-ink-hover"
        >
          <Text className="text-sm font-sans-bold text-ink-cream">Kembali ke Kasir</Text>
        </Pressable>
      </View>
    );
  }

  const trx = lastCompletedSale;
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

  const captureQrBase64 = (): Promise<string | null> =>
    new Promise((resolve) => {
      if (!qrRef.current || typeof qrRef.current.toDataURL !== "function") {
        resolve(null);
        return;
      }
      try {
        qrRef.current.toDataURL((data) => resolve(data || null));
      } catch {
        resolve(null);
      }
    });

  const handleSharePdf = async () => {
    setSharing(true);
    try {
      const qrB64 = await captureQrBase64();
      const res = await printer.shareSaleReceiptPdf(trx, kopdesInfo, qrB64);
      showToast(res.ok ? "success" : "danger", res.message);
    } finally {
      setSharing(false);
    }
  };

  const handlePrintThermal = async () => {
    setPrinting(true);
    try {
      const res = await printer.printSaleReceipt(trx, kopdesInfo);
      if (res.ok) {
        showToast("success", res.message);
      } else {
        setPrinterAlertMsg(res.message);
      }
    } finally {
      setPrinting(false);
    }
  };

  return (
    <View className="flex-1 bg-surface-bg">
      <TopBar
        eyebrow="Struk Transaksi"
        title="Pembayaran selesai"
        subtitle={`No. Struk ${trx.nomorTransaksi}`}
      />

      <View className="flex-1 flex-row">
        {/* Kiri 50%: Status Sukses & Aksi */}
        <ScrollView
          style={{ width: "50%" }}
          className="flex-1 p-6"
          contentContainerStyle={{
            gap: 15,
            paddingBottom: 24,
            justifyContent: "center",
            flexGrow: 1,
          }}
        >
          <View className="items-center gap-1.5">
            <View className="w-16 h-16 rounded-full bg-status-success-bg border border-status-success-border items-center justify-center">
              <CheckCircle2 size={34} color={POS_COLORS.success} />
            </View>
            <Text className="text-[28px] font-display-semibold text-ink mt-1">
              Transaksi berhasil
            </Text>
            <Text className="text-xs font-mono-semibold text-ink-secondary">
              {trx.nomorTransaksi}
            </Text>
            <Text className="text-xs font-sans text-ink-muted">
              {formatTanggalKopdes(trx.waktuTransaksi, kopdesInfo.zonaWaktu, true)}
            </Text>
          </View>

          {/* Kartu sage Kembalian Uang Pelanggan */}
          <View className="bg-status-success-bg border border-status-success-border rounded-2xl p-5 items-center">
            <Text className="text-[11px] font-mono-medium text-status-success uppercase tracking-wider">
              {trx.metodeBayar === "TUNAI"
                ? "Kembalian Uang Pelanggan"
                : "Pembayaran QRIS Dikonfirmasi"}
            </Text>
            <Text className="text-4xl font-display-bold text-status-success mt-1">
              {formatRupiah(trx.metodeBayar === "TUNAI" ? trx.kembalian : trx.total)}
            </Text>
            {trx.referensiPembayaran && (
              <Text className="text-xs font-mono text-status-success mt-1">
                Ref: {trx.referensiPembayaran}
              </Text>
            )}
          </View>

          {/* Ringkasan 2 kolom: Total Bayar & Diterima */}
          <View className="flex-row gap-3">
            <View
              style={SOFT_CARD_SHADOW}
              className="flex-1 bg-surface-card border border-surface-border rounded-xl p-3.5 items-center"
            >
              <Text className="text-[10px] font-mono uppercase text-ink-muted">Total Bayar</Text>
              <Text className="text-lg font-mono-semibold text-ink mt-1">
                {formatRupiah(trx.total)}
              </Text>
            </View>
            <View
              style={SOFT_CARD_SHADOW}
              className="flex-1 bg-surface-card border border-surface-border rounded-xl p-3.5 items-center"
            >
              <Text className="text-[10px] font-mono uppercase text-ink-muted">Diterima</Text>
              <Text className="text-lg font-mono-semibold text-ink mt-1">
                {formatRupiah(trx.uangDiterima)}
              </Text>
            </View>
          </View>

          {/* Status printer */}
          <View className="bg-surface-card border border-surface-border rounded-xl px-4 py-2.5 flex-row items-center justify-between">
            <View className="flex-row items-center gap-2 flex-1">
              <Printer
                size={15}
                color={connectedPrinter ? POS_COLORS.success : POS_COLORS.inkMuted}
              />
              <Text numberOfLines={1} className="text-xs font-sans text-ink-secondary flex-1">
                {connectedPrinter
                  ? `Terhubung: ${connectedPrinter.name}`
                  : "Printer Bluetooth 58mm belum terhubung"}
              </Text>
            </View>
            <Pressable onPress={() => navigate("POS-13")}>
              <Text className="text-xs font-sans-semibold text-brand ml-2">Atur Printer</Text>
            </Pressable>
          </View>

          {/* Tombol Cetak Thermal & Bagikan Digital */}
          <View className="flex-row gap-3">
            <Pressable
              disabled={printing}
              onPress={() => void handlePrintThermal()}
              style={{ minHeight: 50 }}
              className="flex-1 flex-row items-center justify-center gap-2 rounded-full bg-surface-elevated border border-surface-strong active:bg-surface-void px-4"
            >
              {printing ? (
                <ActivityIndicator size="small" color={POS_COLORS.ink} />
              ) : (
                <Printer size={16} color={POS_COLORS.ink} />
              )}
              <Text className="text-xs font-sans-semibold text-ink">Cetak Struk 58mm</Text>
            </Pressable>

            <Pressable
              disabled={sharing}
              onPress={() => void handleSharePdf()}
              style={{ minHeight: 50 }}
              className="flex-1 flex-row items-center justify-center gap-2 rounded-full bg-surface-card border border-surface-strong active:bg-surface-elevated px-4"
            >
              {sharing ? (
                <ActivityIndicator size="small" color={POS_COLORS.ink} />
              ) : (
                <Share2 size={16} color={POS_COLORS.ink} />
              )}
              <Text className="text-xs font-sans-semibold text-ink">Bagikan (WA / PDF)</Text>
            </Pressable>
          </View>

          {/* CTA Pill Utama Mulai Transaksi Baru */}
          <Pressable
            onPress={() => navigate("POS-02")}
            style={{ minHeight: 58 }}
            className="rounded-full bg-ink flex-row items-center justify-center gap-2 active:bg-ink-hover"
          >
            <Plus size={19} color={POS_COLORS.inkCream} />
            <Text className="text-base font-sans-bold text-ink-cream">Mulai Transaksi Baru</Text>
          </Pressable>
        </ScrollView>

        {/* Kanan 50%: Pratinjau Struk Thermal 58mm */}
        <ScrollView
          style={{ width: "50%" }}
          className="flex-1 bg-surface-sidebar border-l border-surface-border p-6"
          contentContainerStyle={{ alignItems: "center", paddingBottom: 32 }}
        >
          <View className="mb-3">
            <EditorialEyebrow label="Pratinjau Struk 58mm" />
          </View>
          <ReceiptPreview58mm
            trx={trx}
            kopdes={kopdesInfo}
            onQrRef={(r) => {
              qrRef.current = r;
            }}
          />
        </ScrollView>
      </View>

      <ConfirmDialog
        visible={printerAlertMsg !== null}
        tone="warning"
        eyebrow="Perangkat Thermal"
        title="Printer 58mm belum terhubung"
        icon={<Printer size={19} color={POS_COLORS.warning} />}
        description={
          printerAlertMsg ??
          "Printer Bluetooth 58mm belum terhubung. Anda tetap bisa membagikan struk sebagai PDF atau mengatur printer terlebih dahulu."
        }
        cancelLabel="Tutup"
        secondaryLabel="Atur Printer"
        confirmLabel="Bagikan PDF"
        confirmTone="ink"
        onCancel={() => setPrinterAlertMsg(null)}
        onSecondary={() => {
          setPrinterAlertMsg(null);
          navigate("POS-13");
        }}
        onConfirm={() => {
          setPrinterAlertMsg(null);
          void handleSharePdf();
        }}
      />
    </View>
  );
}
