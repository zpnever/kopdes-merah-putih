import { MAX_UPLOAD_BYTES } from "@kopdes/shared/constants";
import { POS_CONFIG } from "../config";
import type { AttachedPhotoInput } from "../db/repository";

/**
 * Mengompresi foto nota pemasok di sisi klien (`ARCHITECTURE.md` §7):
 * lebar maks 1600px, kualitas 80%, format JPEG (atau WebP jika didukung),
 * dan memindahkan ke direktori persisten agar tidak terhapus OS saat offline berhari-hari.
 */
export async function compressAndPersistNotaPhoto(params: {
  sourceUri: string;
  originalFilename?: string;
  originalWidth?: number;
}): Promise<AttachedPhotoInput> {
  let finalUri = params.sourceUri;
  let mimeType = "image/jpeg";
  let ext = "jpg";

  try {
    const manipulator = await import("expo-image-manipulator");
    const actions: Array<{ resize: { width: number } }> = [];
    if (!params.originalWidth || params.originalWidth > POS_CONFIG.photoMaxWidthPx) {
      actions.push({ resize: { width: POS_CONFIG.photoMaxWidthPx } });
    }
    const result = await manipulator.manipulateAsync(params.sourceUri, actions, {
      compress: POS_CONFIG.photoCompressQuality,
      format: manipulator.SaveFormat.JPEG,
    });
    finalUri = result.uri;
    mimeType = "image/jpeg";
    ext = "jpg";
  } catch {
    // Jika manipulator tidak tersedia (web/test), gunakan URI asli
    if (params.sourceUri.toLowerCase().endsWith(".png")) {
      mimeType = "image/png";
      ext = "png";
    } else if (params.sourceUri.toLowerCase().endsWith(".webp")) {
      mimeType = "image/webp";
      ext = "webp";
    }
  }

  let sizeBytes = 0;
  try {
    const fs = await import("expo-file-system");
    if (fs.documentDirectory && finalUri.startsWith("file://")) {
      const dir = `${fs.documentDirectory}nota-queue/`;
      const dirInfo = await fs.getInfoAsync(dir);
      if (!dirInfo.exists) {
        await fs.makeDirectoryAsync(dir, { intermediates: true });
      }
      const destUri = `${dir}nota-${Date.now()}-${Math.floor(Math.random() * 10000)}.${ext}`;
      await fs.copyAsync({ from: finalUri, to: destUri });
      finalUri = destUri;
    }
    const info = await fs.getInfoAsync(finalUri);
    if (info.exists && "size" in info && typeof info.size === "number") {
      sizeBytes = info.size;
    }
  } catch {
    // Fallback ukuran
  }

  if (sizeBytes > MAX_UPLOAD_BYTES) {
    throw new Error(
      "Ukuran foto nota setelah kompresi masih melebihi 5 MB. Ambil ulang lebih jauh.",
    );
  }

  const safeName = (params.originalFilename ?? `nota-${Date.now()}.${ext}`)
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .slice(0, 120);

  return {
    localFileUri: finalUri,
    originalFilename: safeName.endsWith(`.${ext}`) ? safeName : `${safeName}.${ext}`,
    mimeType,
    sizeBytes,
  };
}
