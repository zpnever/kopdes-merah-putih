import type {
  LocalKopdesProfile,
  LocalPenjualan,
  LocalSesiKasir,
  ThermalPrinterDevice,
} from "../types";
import { EscPosBluetoothAdapter } from "./bluetoothAdapter";
import { encodeSaleReceiptEscPos, encodeShiftRecapEscPos, encodeTestPrintEscPos } from "./escpos";
import { buildSaleReceiptHtml, buildShiftRecapHtml } from "./receiptHtml";

export {
  buildEscPosQrCodeBytes,
  encodeSaleReceiptEscPos,
  encodeShiftRecapEscPos,
  encodeTestPrintEscPos,
} from "./escpos";
export { buildSaleReceiptHtml, buildShiftRecapHtml } from "./receiptHtml";

export interface PrintOutcome {
  ok: boolean;
  mode: "BLUETOOTH_ESCPOS" | "SIMULATOR" | "FALLBACK_REQUIRED";
  message: string;
  byteLength?: number;
  plainText?: string;
}

export class ThermalPrinterManager {
  private readonly adapter = new EscPosBluetoothAdapter();

  getConnectedDevice(): ThermalPrinterDevice | null {
    return this.adapter.getConnectedDevice();
  }

  async scanDevices(): Promise<ThermalPrinterDevice[]> {
    return this.adapter.scanDevices();
  }

  async connect(device: ThermalPrinterDevice): Promise<ThermalPrinterDevice> {
    await this.adapter.connect(device);
    const active = this.adapter.getConnectedDevice();
    if (!active) throw new Error("Gagal menghubungkan printer thermal.");
    return active;
  }

  async disconnect(): Promise<void> {
    await this.adapter.disconnect();
  }

  async printSaleReceipt(
    trx: LocalPenjualan,
    kopdes: Pick<
      LocalKopdesProfile,
      | "nama"
      | "alamat"
      | "desaKelurahan"
      | "kecamatan"
      | "kabKotaNama"
      | "telepon"
      | "slug"
      | "zonaWaktu"
      | "publicWebBaseUrl"
    >,
  ): Promise<PrintOutcome> {
    const encoded = encodeSaleReceiptEscPos(trx, kopdes);
    const device = this.adapter.getConnectedDevice();
    if (!device) {
      return {
        ok: false,
        mode: "FALLBACK_REQUIRED",
        message:
          "Printer Bluetooth 58mm belum terhubung. Anda dapat membagikan struk digital (PDF / WhatsApp) atau menghubungkan printer di menu Pengaturan.",
        plainText: encoded.plainText,
      };
    }

    try {
      await this.adapter.writeRawBytes(encoded.bytes);
      return {
        ok: true,
        mode: device.type === "SIMULATOR" ? "SIMULATOR" : "BLUETOOTH_ESCPOS",
        message:
          device.type === "SIMULATOR"
            ? `Struk ${trx.nomorTransaksi} dicetak ke ${device.name} (${encoded.bytes.byteLength} byte ESC/POS).`
            : `Struk ${trx.nomorTransaksi} berhasil dikirim ke printer ${device.name}.`,
        byteLength: encoded.bytes.byteLength,
        plainText: encoded.plainText,
      };
    } catch (err) {
      return {
        ok: false,
        mode: "FALLBACK_REQUIRED",
        message:
          err instanceof Error
            ? err.message
            : "Gagal mencetak ke printer Bluetooth. Gunakan Bagikan Struk Digital.",
        plainText: encoded.plainText,
      };
    }
  }

  async printShiftRecap(
    sesi: LocalSesiKasir,
    kopdes: Pick<LocalKopdesProfile, "nama" | "kode" | "zonaWaktu">,
    stats: { jumlahTransaksi: number; jumlahVoid: number },
  ): Promise<PrintOutcome> {
    const encoded = encodeShiftRecapEscPos(sesi, kopdes, stats);
    const device = this.adapter.getConnectedDevice();
    if (!device) {
      return {
        ok: false,
        mode: "FALLBACK_REQUIRED",
        message:
          "Printer Bluetooth belum terhubung. Rekap shift tetap tersimpan — gunakan Bagikan PDF.",
        plainText: encoded.plainText,
      };
    }

    await this.adapter.writeRawBytes(encoded.bytes);
    return {
      ok: true,
      mode: device.type === "SIMULATOR" ? "SIMULATOR" : "BLUETOOTH_ESCPOS",
      message: `Rekap tutup kasir dicetak ke ${device.name} (${encoded.bytes.byteLength} byte).`,
      byteLength: encoded.bytes.byteLength,
      plainText: encoded.plainText,
    };
  }

  async printTestPage(
    kopdesNama: string,
    kodePerangkat: string,
    publicWebBaseUrl?: string,
  ): Promise<PrintOutcome> {
    const device = this.adapter.getConnectedDevice();
    if (!device) {
      return {
        ok: false,
        mode: "FALLBACK_REQUIRED",
        message: "Pilih dan hubungkan printer thermal 58mm terlebih dahulu.",
      };
    }
    const bytes = encodeTestPrintEscPos(kopdesNama, kodePerangkat, publicWebBaseUrl);
    await this.adapter.writeRawBytes(bytes);
    return {
      ok: true,
      mode: device.type === "SIMULATOR" ? "SIMULATOR" : "BLUETOOTH_ESCPOS",
      message: `Tes cetak 58mm berhasil dikirim ke ${device.name} (${bytes.byteLength} byte ESC/POS).`,
      byteLength: bytes.byteLength,
    };
  }

  /**
   * Fallback digital: generate PDF 58mm via `expo-print` & buka share sheet (`expo-sharing` / WA).
   */
  async shareSaleReceiptPdf(
    trx: LocalPenjualan,
    kopdes: Pick<
      LocalKopdesProfile,
      "nama" | "alamat" | "kabKotaNama" | "telepon" | "slug" | "zonaWaktu" | "publicWebBaseUrl"
    >,
    qrBase64Png?: string | null,
  ): Promise<{ ok: boolean; message: string; uri?: string }> {
    const html = buildSaleReceiptHtml(trx, kopdes, qrBase64Png);
    try {
      const Print = await import("expo-print");
      const Sharing = await import("expo-sharing");
      const { uri } = await Print.printToFileAsync({ html, base64: false });
      const canShare = await Sharing.isAvailableAsync();
      if (canShare) {
        await Sharing.shareAsync(uri, {
          mimeType: "application/pdf",
          dialogTitle: `Bagikan Struk ${trx.nomorTransaksi}`,
          UTI: "com.adobe.pdf",
        });
        return { ok: true, message: "Struk PDF siap dibagikan.", uri };
      }
      await Print.printAsync({ html });
      return { ok: true, message: "Dialog cetak/simpan PDF dibuka.", uri };
    } catch (err) {
      return {
        ok: false,
        message:
          err instanceof Error
            ? `Gagal membagikan struk digital: ${err.message}`
            : "Gagal membuat berkas PDF struk.",
      };
    }
  }

  async shareShiftRecapPdf(
    sesi: LocalSesiKasir,
    kopdes: Pick<LocalKopdesProfile, "nama" | "kode" | "zonaWaktu">,
    stats: { jumlahTransaksi: number; jumlahVoid: number },
  ): Promise<{ ok: boolean; message: string }> {
    const html = buildShiftRecapHtml(sesi, kopdes, stats);
    try {
      const Print = await import("expo-print");
      const Sharing = await import("expo-sharing");
      const { uri } = await Print.printToFileAsync({ html });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, {
          mimeType: "application/pdf",
          dialogTitle: `Rekap Shift ${sesi.kasirNama}`,
        });
      } else {
        await Print.printAsync({ html });
      }
      return { ok: true, message: "Rekap shift PDF siap dibagikan." };
    } catch (err) {
      return {
        ok: false,
        message:
          err instanceof Error
            ? `Gagal membuat PDF rekap shift: ${err.message}`
            : "Gagal membagikan PDF rekap shift.",
      };
    }
  }
}
