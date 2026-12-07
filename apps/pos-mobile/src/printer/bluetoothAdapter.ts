import type { ThermalPrinterDevice } from "../types";

export interface BluetoothThermalTransport {
  scanDevices(): Promise<ThermalPrinterDevice[]>;
  connect(device: ThermalPrinterDevice): Promise<void>;
  disconnect(): Promise<void>;
  writeRawBytes(bytes: Uint8Array): Promise<void>;
  getConnectedDevice(): ThermalPrinterDevice | null;
}

interface NativeSppBridge {
  scanBondedDevices?: () => Promise<Array<{ name: string; address: string }>>;
  connectDevice?: (address: string) => Promise<void>;
  disconnectDevice?: () => Promise<void>;
  writeBase64?: (base64Payload: string) => Promise<void>;
}

function bytesToBase64(bytes: Uint8Array): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let result = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i] ?? 0;
    const b = bytes[i + 1] ?? 0;
    const c = bytes[i + 2] ?? 0;
    const triple = (a << 16) | (b << 8) | c;
    result += chars[(triple >> 18) & 63];
    result += chars[(triple >> 12) & 63];
    result += i + 1 < bytes.length ? chars[(triple >> 6) & 63] : "=";
    result += i + 2 < bytes.length ? chars[triple & 63] : "=";
  }
  return result;
}

async function getOptionalNativeSppBridge(): Promise<NativeSppBridge | null> {
  try {
    const rn = await import("react-native");
    const mods = rn.NativeModules as Record<string, NativeSppBridge | undefined>;
    return mods.KopdesBluetoothPrinter ?? mods.BluetoothEscposPrinter ?? null;
  } catch {
    return null;
  }
}

const SIMULATED_DEVICES: readonly ThermalPrinterDevice[] = [
  {
    id: "sim-rpp02n",
    name: "RPP02N Thermal 58mm (Demo Simulator)",
    address: "SIM:00:11:22:33:44",
    type: "SIMULATOR",
    connected: false,
  },
];

/**
 * Adapter Bluetooth ESC/POS Thermal 58mm (`EI-HW-02`, `P3-08`).
 * - Pada dev-client Android dengan native Bluetooth Classic SPP (`KopdesBluetoothPrinter`),
 *   langsung mengirim raw bytes ESC/POS via RFCOMM.
 * - Pada Expo Go / emulator tanpa Bluetooth fisik, tetap menyediakan opsi Simulator
 *   agar alur pairing & tes cetak dapat diuji, serta fallback ramah ke *Bagikan Struk Digital (PDF)*.
 */
export class EscPosBluetoothAdapter implements BluetoothThermalTransport {
  private connected: ThermalPrinterDevice | null = null;
  private lastWrittenBytes: Uint8Array | null = null;

  getConnectedDevice(): ThermalPrinterDevice | null {
    return this.connected;
  }

  getLastWrittenBytes(): Uint8Array | null {
    return this.lastWrittenBytes;
  }

  async scanDevices(): Promise<ThermalPrinterDevice[]> {
    const devices: ThermalPrinterDevice[] = [];
    const bridge = await getOptionalNativeSppBridge();

    if (bridge?.scanBondedDevices) {
      try {
        const bonded = await bridge.scanBondedDevices();
        for (const d of bonded) {
          devices.push({
            id: `bt-${d.address}`,
            name: d.name || `Printer ${d.address}`,
            address: d.address,
            type: "BLUETOOTH_CLASSIC",
            connected: this.connected?.address === d.address,
          });
        }
      } catch {
        // Jika izin Bluetooth belum diberikan, kembalikan simulator agar UI tidak crash
      }
    }

    for (const sim of SIMULATED_DEVICES) {
      devices.push({
        ...sim,
        connected: this.connected?.id === sim.id,
      });
    }

    return devices;
  }

  async connect(device: ThermalPrinterDevice): Promise<void> {
    if (device.type === "BLUETOOTH_CLASSIC") {
      const bridge = await getOptionalNativeSppBridge();
      if (!bridge?.connectDevice) {
        throw new Error(
          "Modul Bluetooth Classic native belum tersedia pada runtime ini. Gunakan APK build (EAS) atau fitur Bagikan Struk Digital (PDF).",
        );
      }
      await bridge.connectDevice(device.address);
    }
    this.connected = { ...device, connected: true };
  }

  async disconnect(): Promise<void> {
    if (this.connected?.type === "BLUETOOTH_CLASSIC") {
      const bridge = await getOptionalNativeSppBridge();
      await bridge?.disconnectDevice?.().catch(() => {});
    }
    this.connected = null;
  }

  async writeRawBytes(bytes: Uint8Array): Promise<void> {
    if (!this.connected) {
      throw new Error(
        "Printer thermal Bluetooth 58mm belum terhubung. Hubungkan di menu Pengaturan Printer atau bagikan struk digital (PDF).",
      );
    }
    this.lastWrittenBytes = bytes;

    if (this.connected.type === "BLUETOOTH_CLASSIC") {
      const bridge = await getOptionalNativeSppBridge();
      if (!bridge?.writeBase64) {
        throw new Error("Koneksi Bluetooth printer terputus. Coba hubungkan ulang.");
      }
      await bridge.writeBase64(bytesToBase64(bytes));
    }
  }
}
