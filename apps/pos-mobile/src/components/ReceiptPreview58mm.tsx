import { formatRupiah, formatTanggalKopdes } from "@kopdes/shared/format";
import { Text, View } from "react-native";
import QRCode from "react-native-qrcode-svg";
import { buildPublicKopdesQrUrl } from "../index";
import { POS_COLORS, SOFT_CARD_SHADOW } from "../theme";
import type { LocalKopdesProfile, LocalPenjualan } from "../types";
import { formatQty } from "./Common";
import { KopdesLogoMark } from "./KopdesLogo";

export interface QrSvgRefLike {
  toDataURL(callback: (base64: string) => void): void;
}

/**
 * Pratinjau Struk Thermal 58mm realistis (`POS-06` & `POS-10`, `UC-08`, `FR-POS-08`).
 * Kertas tetap putih `#FFFFFF` agar menyerupai kertas struk thermal asli di atas kanvas hangat.
 */
export function ReceiptPreview58mm({
  trx,
  kopdes,
  onQrRef,
}: {
  trx: LocalPenjualan;
  kopdes: Pick<
    LocalKopdesProfile,
    "nama" | "alamat" | "kabKotaNama" | "telepon" | "slug" | "zonaWaktu" | "publicWebBaseUrl"
  >;
  onQrRef?: (ref: QrSvgRefLike | null) => void;
}) {
  const qrUrl = buildPublicKopdesQrUrl(kopdes.publicWebBaseUrl, kopdes.slug);
  const waktuLabel = formatTanggalKopdes(trx.waktuTransaksi, kopdes.zonaWaktu, true);

  return (
    <View
      style={{ maxWidth: 320, width: "100%", ...SOFT_CARD_SHADOW }}
      className="bg-white border border-surface-strong rounded-2xl p-5 self-center"
    >
      {/* Header Kopdes */}
      <View className="items-center pb-3 border-b border-dashed border-surface-strong">
        <KopdesLogoMark size={34} />
        <Text className="text-[10px] font-mono-semibold tracking-widest text-brand mt-2">
          KOPDESKEL MERAH PUTIH
        </Text>
        <Text className="text-sm font-display-semibold text-ink text-center mt-0.5">
          {kopdes.nama}
        </Text>
        <Text className="text-[10px] font-sans text-ink-secondary text-center mt-0.5">
          {kopdes.alamat}
        </Text>
        {kopdes.kabKotaNama ? (
          <Text className="text-[10px] font-sans text-ink-secondary text-center">
            {kopdes.kabKotaNama}
          </Text>
        ) : null}
        {kopdes.telepon ? (
          <Text className="text-[10px] font-mono text-ink-secondary text-center">
            Telp: {kopdes.telepon}
          </Text>
        ) : null}
      </View>

      {/* Banner VOID */}
      {trx.status === "VOID" && (
        <View className="my-2.5 bg-status-danger-bg border border-status-danger-border rounded-lg py-1.5 px-2 items-center">
          <Text className="text-[10px] font-mono-semibold text-status-danger tracking-wider">
            *** DIBATALKAN (VOID) ***
          </Text>
        </View>
      )}

      {/* Metadata struk */}
      <View className="py-2.5 border-b border-dashed border-surface-strong gap-0.5">
        <View className="flex-row justify-between">
          <Text className="text-[10px] text-ink-secondary font-mono">No.</Text>
          <Text className="text-[10px] font-mono-semibold text-ink">{trx.nomorTransaksi}</Text>
        </View>
        <View className="flex-row justify-between">
          <Text className="text-[10px] text-ink-secondary font-mono">Waktu</Text>
          <Text className="text-[10px] text-ink font-mono">{waktuLabel}</Text>
        </View>
        <View className="flex-row justify-between">
          <Text className="text-[10px] text-ink-secondary font-mono">Kasir</Text>
          <Text className="text-[10px] text-ink font-mono">
            {trx.kasirNama} ({trx.kodePerangkat})
          </Text>
        </View>
        <View className="flex-row justify-between">
          <Text className="text-[10px] text-ink-secondary font-mono">Bayar</Text>
          <Text className="text-[10px] font-mono-semibold text-ink">
            {trx.metodeBayar === "TUNAI" ? "Tunai" : "QRIS"}
          </Text>
        </View>
        {trx.referensiPembayaran && (
          <View className="flex-row justify-between">
            <Text className="text-[10px] text-ink-secondary font-mono">Ref</Text>
            <Text className="text-[10px] text-ink font-mono">{trx.referensiPembayaran}</Text>
          </View>
        )}
      </View>

      {/* Rincian Item */}
      <View className="py-2.5 border-b border-dashed border-surface-strong gap-2">
        {(trx.items ?? []).map((item) => (
          <View key={item.id}>
            <View className="flex-row items-center flex-wrap gap-1">
              <Text className="text-[11px] font-sans-semibold text-ink">
                {item.namaBarangSnapshot}
              </Text>
              {item.teregulasiSnapshot && (
                <Text className="text-[9px] font-mono-semibold text-status-info bg-status-info-bg px-1 rounded">
                  HET
                </Text>
              )}
              {item.promoLabelSnapshot && !item.isOverride && (
                <Text className="text-[9px] font-mono-semibold text-status-success bg-status-success-bg px-1 rounded">
                  {item.promoLabelSnapshot}
                </Text>
              )}
              {item.isOverride && (
                <Text className="text-[9px] font-mono-semibold text-status-warning bg-status-warning-bg px-1 rounded">
                  OVR
                </Text>
              )}
            </View>
            <View className="flex-row justify-between mt-0.5">
              <Text className="text-[10px] text-ink-secondary font-mono">
                {formatQty(item.jumlah)} {item.satuanSnapshot} ×{" "}
                {formatRupiah(item.hargaJualSnapshot)}
              </Text>
              <Text className="text-[11px] font-mono-semibold text-ink">
                {formatRupiah(item.subtotal)}
              </Text>
            </View>
            {item.diskonSatuan > 0 && !item.isOverride && (
              <View className="flex-row justify-between">
                <Text className="text-[9px] text-status-success font-mono">Hemat promo/grosir</Text>
                <Text className="text-[9px] text-status-success font-mono">
                  -{formatRupiah(Math.round(item.diskonSatuan * item.jumlah))}
                </Text>
              </View>
            )}
          </View>
        ))}
      </View>

      {/* Ringkasan Total */}
      <View className="py-2.5 border-b border-dashed border-surface-strong gap-1">
        <View className="flex-row justify-between">
          <Text className="text-[10px] text-ink-secondary font-mono">Subtotal Normal</Text>
          <Text className="text-[10px] text-ink font-mono">{formatRupiah(trx.subtotalNormal)}</Text>
        </View>
        {trx.totalDiskon > 0 && (
          <View className="flex-row justify-between">
            <Text className="text-[10px] text-status-success font-mono">Diskon Otomatis</Text>
            <Text className="text-[10px] font-mono-semibold text-status-success">
              -{formatRupiah(trx.totalDiskon)}
            </Text>
          </View>
        )}
        <View className="flex-row justify-between">
          <Text className="text-[10px] text-ink-secondary font-mono">
            {trx.totalPpn > 0 ? "PPN (11%)" : "PPN Sembako (0%)"}
          </Text>
          <Text className="text-[10px] text-ink font-mono">{formatRupiah(trx.totalPpn)}</Text>
        </View>

        <View className="flex-row justify-between items-baseline pt-1.5 mt-1 border-t border-surface-border">
          <Text className="text-xs font-mono-semibold text-ink">TOTAL BAYAR</Text>
          <Text className="text-sm font-mono-semibold text-ink">{formatRupiah(trx.total)}</Text>
        </View>
        <View className="flex-row justify-between">
          <Text className="text-[10px] text-ink-secondary font-mono">
            {trx.metodeBayar === "TUNAI" ? "Tunai Diterima" : "QRIS Diterima"}
          </Text>
          <Text className="text-[10px] text-ink font-mono">{formatRupiah(trx.uangDiterima)}</Text>
        </View>
        {trx.metodeBayar === "TUNAI" && (
          <View className="flex-row justify-between">
            <Text className="text-[11px] font-mono-medium text-ink">Kembalian</Text>
            <Text className="text-[11px] font-mono-semibold text-status-success">
              {formatRupiah(trx.kembalian)}
            </Text>
          </View>
        )}
      </View>

      {trx.totalDiskon > 0 && (
        <View className="my-2.5 bg-status-success-bg border border-dashed border-status-success-border rounded-lg py-1.5 px-2 items-center">
          <Text className="text-[10px] font-mono-semibold text-status-success">
            *** ANDA HEMAT {formatRupiah(trx.totalDiskon)} ***
          </Text>
        </View>
      )}

      {trx.status === "VOID" && trx.voidAlasan && (
        <View className="mb-2 bg-status-danger-bg rounded-lg p-2">
          <Text className="text-[10px] font-sans text-status-danger">
            Alasan VOID: {trx.voidAlasan}
          </Text>
        </View>
      )}

      {/* QR Code Transparansi Publik */}
      <View className="pt-3 items-center gap-1.5">
        <Text className="text-[10px] font-sans-semibold text-ink">
          Cek Transparansi Harga Publik
        </Text>
        <View className="p-2 bg-white border border-surface-border rounded-xl">
          <QRCode
            value={qrUrl}
            size={104}
            color={POS_COLORS.ink}
            backgroundColor="#FFFFFF"
            getRef={(ref: unknown) => onQrRef?.((ref as QrSvgRefLike | null) ?? null)}
          />
        </View>
        <Text className="text-[9px] text-ink-secondary font-mono text-center">{qrUrl}</Text>
        <Text className="text-[10px] font-sans text-ink-secondary text-center mt-1">
          Terima kasih telah berbelanja di Kopdeskel Merah Putih!
        </Text>
      </View>
    </View>
  );
}
