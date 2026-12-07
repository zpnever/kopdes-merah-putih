import { POS_CONFIG } from "../config";
import type { DiskStatus } from "../types";

export function evaluateDiskStatus(freeBytes: number | null): DiskStatus {
  if (freeBytes === null || !Number.isFinite(freeBytes) || freeBytes < 0) {
    return {
      freeBytes: null,
      freeMb: null,
      level: "OK",
      message: null,
    };
  }

  const freeMb = Math.floor(freeBytes / (1024 * 1024));
  if (freeBytes < POS_CONFIG.diskBlockBytes) {
    return {
      freeBytes,
      freeMb,
      level: "BLOCKED",
      message: `Ruang penyimpanan tablet kritis (${freeMb} MB tersisa, batas minimal 100 MB). Transaksi baru diblokir sementara — lakukan sinkronisasi & bersihkan cache foto nota pada menu Sinkron.`,
    };
  }

  if (freeBytes < POS_CONFIG.diskWarnBytes) {
    return {
      freeBytes,
      freeMb,
      level: "WARNING",
      message: `Ruang penyimpanan hampir penuh (${freeMb} MB tersisa). Segera sinkronkan data dan bersihkan cache foto yang sudah terunggah.`,
    };
  }

  return {
    freeBytes,
    freeMb,
    level: "OK",
    message: null,
  };
}

/**
 * Memeriksa sisa ruang penyimpanan tablet via `expo-file-system` (`ARCHITECTURE.md` §6, `SRS 4.3`).
 * `< 200 MB` -> banner kuning WARNING; `< 100 MB` -> blokir transaksi baru.
 */
export async function checkFreeDiskSpace(): Promise<DiskStatus> {
  try {
    const fs = await import("expo-file-system");
    if (typeof fs.getFreeDiskStorageAsync === "function") {
      const bytes = await fs.getFreeDiskStorageAsync();
      return evaluateDiskStatus(bytes);
    }
  } catch {
    // Web preview / test environment
  }
  return evaluateDiskStatus(null);
}

/**
 * Menghapus file cache foto nota lokal yang statusnya SUDAH `TERSINKRON` di server
 * untuk membebaskan ruang penyimpanan tablet.
 */
export async function cleanupSyncedPhotoCache(uris: readonly string[]): Promise<number> {
  let deleted = 0;
  try {
    const fs = await import("expo-file-system");
    for (const uri of uris) {
      if (!uri || !uri.startsWith("file://")) continue;
      try {
        const info = await fs.getInfoAsync(uri);
        if (info.exists) {
          await fs.deleteAsync(uri, { idempotent: true });
          deleted += 1;
        }
      } catch {
        // lanjutkan file berikutnya
      }
    }
  } catch {
    // ignore outside native runtime
  }
  return deleted;
}

/**
 * Mengunduh & menyimpan gambar QRIS statis Koperasi ke direktori lokal tablet
 * agar tetap tampil tajam di `POS-05` walaupun koneksi internet putus sementara!
 */
export async function cacheQrisImageLocally(params: {
  signedUrl: string;
  baseUrl: string;
  accessToken: string | null;
  kopdesKode: string;
}): Promise<string | null> {
  try {
    const fs = await import("expo-file-system");
    if (!fs.documentDirectory) return null;
    const fullUrl = params.signedUrl.startsWith("http")
      ? params.signedUrl
      : `${params.baseUrl.replace(/\/+$/, "")}${params.signedUrl}`;

    const dir = `${fs.documentDirectory}kopdes-cache/`;
    const dirInfo = await fs.getInfoAsync(dir);
    if (!dirInfo.exists) {
      await fs.makeDirectoryAsync(dir, { intermediates: true });
    }
    const targetUri = `${dir}qris-${params.kopdesKode.toLowerCase()}.png`;
    const headers: Record<string, string> = {};
    if (params.accessToken) {
      headers.Authorization = `Bearer ${params.accessToken}`;
    }
    const res = await fs.downloadAsync(fullUrl, targetUri, { headers });
    return res.status === 200 ? res.uri : null;
  } catch {
    return null;
  }
}
