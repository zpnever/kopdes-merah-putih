import { createHmac, timingSafeEqual } from "node:crypto";
import { mkdir, unlink } from "node:fs/promises";
import { dirname, posix, resolve, sep } from "node:path";
import { ALLOWED_EVIDENCE_MIMES, ALLOWED_IMAGE_MIMES } from "@kopdes/shared/constants";
import { env } from "../lib/env.ts";
import { AppError } from "../lib/errors.ts";

export type AllowedEvidenceMime = (typeof ALLOWED_EVIDENCE_MIMES)[number];
export type AllowedImageMime = (typeof ALLOWED_IMAGE_MIMES)[number];

export interface DetectedFileType {
  mime: AllowedEvidenceMime;
  ext: "jpg" | "png" | "webp" | "pdf";
}

export type UploadBucket = "evidence" | "qris" | "public-assets";

export interface SavedUploadResult {
  storagePath: string; // Relatif POSIX dari UPLOAD_ROOT (tanpa leading slash)
  publicUrl: string | null; // Terisi HANYA untuk bucket "public-assets"
  originalFilename: string;
  mimeType: AllowedEvidenceMime;
  ext: DetectedFileType["ext"];
  sizeBytes: number;
  sha256Checksum: string;
}

export interface SignedDownloadPayload {
  /** Relatif storagePath dari UPLOAD_ROOT */
  p: string;
  /** User ID pemilik token (single-user binding, NFR-SEC-06) */
  u: string;
  /** Content-Disposition mode */
  d: "inline" | "attachment";
  /** MIME type hasil validasi magic bytes */
  m: AllowedEvidenceMime;
  /** Nama file opsional untuk Content-Disposition */
  fn?: string;
  /** Epoch seconds kedaluwarsa */
  exp: number;
}

/**
 * Deteksi tipe berkas MURNI berdasarkan magic bytes (NFR-SEC-07),
 * tidak mempercayai ekstensi maupun header Content-Type dari klien.
 */
export function detectFileMimeFromMagicBytes(bytes: Uint8Array): DetectedFileType | null {
  if (bytes.byteLength < 4) return null;

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mime: "image/jpeg", ext: "jpg" };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.byteLength >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { mime: "image/png", ext: "png" };
  }

  // WebP: RIFF....WEBP
  if (
    bytes.byteLength >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { mime: "image/webp", ext: "webp" };
  }

  // PDF: %PDF-
  if (
    bytes.byteLength >= 5 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  ) {
    return { mime: "application/pdf", ext: "pdf" };
  }

  return null;
}

export function inferMimeFromExtension(storagePath: string): AllowedEvidenceMime | null {
  const lower = storagePath.toLowerCase();
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".pdf")) return "application/pdf";
  return null;
}

export function sanitizeOriginalFilename(raw: string | undefined | null): string {
  const leaf = (raw ?? "berkas").replace(/\\/g, "/").split("/").pop() ?? "";
  let out = "";
  for (const ch of leaf) {
    const code = ch.charCodeAt(0);
    if (code < 0x20 || code === 0x7f || '"<>:|?*'.includes(ch)) {
      out += "_";
    } else {
      out += ch;
    }
  }
  const cleaned = out.trim();
  return (cleaned.length > 0 ? cleaned : "berkas").slice(0, 255);
}

/**
 * Mengubah storagePath relatif menjadi path absolut aman di dalam UPLOAD_ROOT.
 * Menolak path traversal (`..`), null byte, backslash, atau path absolut.
 */
export function resolveSafeUploadPath(
  storagePath: string,
  options: { uploadRoot?: string; requirePrefix?: string } = {},
): string {
  if (
    !storagePath ||
    storagePath.includes("\0") ||
    storagePath.includes("\\") ||
    storagePath.startsWith("/")
  ) {
    throw new AppError(403, "FORBIDDEN_SCOPE", "Path berkas tidak valid.");
  }

  const normalizedPosix = posix.normalize(storagePath);
  if (
    normalizedPosix === "." ||
    normalizedPosix === ".." ||
    normalizedPosix.startsWith("../") ||
    normalizedPosix.includes("/../")
  ) {
    throw new AppError(403, "FORBIDDEN_SCOPE", "Path berkas tidak diizinkan.");
  }

  if (options.requirePrefix && !normalizedPosix.startsWith(options.requirePrefix)) {
    throw new AppError(
      403,
      "FORBIDDEN_SCOPE",
      "Akses berkas berada di luar folder yang diizinkan.",
    );
  }

  const root = resolve(options.uploadRoot ?? env.uploadRoot);
  const target = resolve(root, normalizedPosix);
  const rootPrefix = root.endsWith(sep) ? root : `${root}${sep}`;
  if (!target.startsWith(rootPrefix)) {
    throw new AppError(
      403,
      "FORBIDDEN_SCOPE",
      "Path berkas melanggar batas direktori penyimpanan.",
    );
  }

  return target;
}

/**
 * Validasi konten berkas (ukuran <= 5 MB + magic bytes whitelist) dan hitung SHA-256.
 */
export function validateUploadBytes(
  bytes: Uint8Array,
  options: {
    allowedMimes?: readonly AllowedEvidenceMime[];
    maxBytes?: number;
  } = {},
): { detected: DetectedFileType; sha256Checksum: string } {
  const maxBytes = options.maxBytes ?? env.maxUploadBytes;
  const allowedMimes = options.allowedMimes ?? ALLOWED_EVIDENCE_MIMES;

  if (bytes.byteLength === 0) {
    throw new AppError(422, "VALIDATION_ERROR", "Berkas yang diunggah kosong (0 byte).", {
      details: [{ field: "file", issue: "Berkas tidak boleh kosong" }],
    });
  }

  if (bytes.byteLength > maxBytes) {
    const limitMb = (maxBytes / (1024 * 1024)).toFixed(0);
    throw new AppError(
      413,
      "FILE_TOO_LARGE",
      `Ukuran berkas melebihi batas maksimal ${limitMb} MB.`,
      {
        details: [
          {
            field: "file",
            issue: `Ukuran berkas ${bytes.byteLength} byte melebihi batas ${maxBytes} byte`,
          },
        ],
      },
    );
  }

  const detected = detectFileMimeFromMagicBytes(bytes);
  if (!detected || !allowedMimes.includes(detected.mime)) {
    const labelList = allowedMimes
      .map((m) =>
        m === "image/jpeg"
          ? "JPEG"
          : m === "image/png"
            ? "PNG"
            : m === "image/webp"
              ? "WebP"
              : "PDF",
      )
      .join(", ");
    throw new AppError(
      415,
      "UNSUPPORTED_FILE_TYPE",
      `Tipe berkas tidak didukung atau tidak cocok dengan isi file (magic bytes). Gunakan format: ${labelList}.`,
      {
        details: [
          {
            field: "file",
            issue: detected
              ? `Terdeteksi ${detected.mime}, format diizinkan: ${labelList}`
              : "Isi berkas bukan format gambar/dokumen yang diizinkan",
          },
        ],
      },
    );
  }

  const sha256Checksum = new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
  return { detected, sha256Checksum };
}

/**
 * Menyimpan berkas unggahan secara aman di luar webroot (`UPLOAD_ROOT`):
 * - `public-assets`: `public-assets/{YYYY}/{MM}/{kopdesId}/{uuid}.{ext}` (HANYA foto katalog)
 * - `qris`: `qris/{YYYY}/{MM}/{kopdesId}/{uuid}.{ext}` (internal POS & Pengurus via signed URL)
 * - `evidence`: `{YYYY}/{MM}/{kopdesId}/{uuid}.{ext}` (internal via signed URL)
 */
export interface UploadedFileLike {
  readonly size: number;
  readonly name?: string;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export async function saveUploadedFile(
  file: UploadedFileLike,
  options: {
    kopdesId: string;
    bucket: UploadBucket;
    allowedMimes?: readonly AllowedEvidenceMime[];
    maxBytes?: number;
    uploadRoot?: string;
    now?: Date;
  },
): Promise<SavedUploadResult> {
  const maxBytes = options.maxBytes ?? env.maxUploadBytes;
  if (file.size > maxBytes) {
    const limitMb = (maxBytes / (1024 * 1024)).toFixed(0);
    throw new AppError(
      413,
      "FILE_TOO_LARGE",
      `Ukuran berkas melebihi batas maksimal ${limitMb} MB.`,
      {
        details: [
          {
            field: "file",
            issue: `Ukuran berkas ${file.size} byte melebihi batas ${maxBytes} byte`,
          },
        ],
      },
    );
  }

  // Validasi segmen kopdesId agar aman sebagai nama direktori
  if (!/^[a-zA-Z0-9-]+$/.test(options.kopdesId)) {
    throw new AppError(422, "VALIDATION_ERROR", "ID Kopdes untuk penyimpanan berkas tidak valid.");
  }

  const allowedMimes =
    options.allowedMimes ??
    (options.bucket === "evidence" ? ALLOWED_EVIDENCE_MIMES : ALLOWED_IMAGE_MIMES);

  const bytes = new Uint8Array(await file.arrayBuffer());
  const { detected, sha256Checksum } = validateUploadBytes(bytes, { allowedMimes, maxBytes });

  const now = options.now ?? new Date();
  const year = String(now.getUTCFullYear());
  const month = String(now.getUTCMonth() + 1).padStart(2, "0");
  const filename = `${crypto.randomUUID()}.${detected.ext}`;

  const relSubPath = `${year}/${month}/${options.kopdesId}/${filename}`;
  const storagePath =
    options.bucket === "public-assets"
      ? `public-assets/${relSubPath}`
      : options.bucket === "qris"
        ? `qris/${relSubPath}`
        : relSubPath;

  const absPath = resolveSafeUploadPath(storagePath, { uploadRoot: options.uploadRoot });
  await mkdir(dirname(absPath), { recursive: true });
  await Bun.write(absPath, bytes);

  return {
    storagePath,
    publicUrl: options.bucket === "public-assets" ? `/api/v1/public/assets/${relSubPath}` : null,
    originalFilename: sanitizeOriginalFilename(file.name),
    mimeType: detected.mime,
    ext: detected.ext,
    sizeBytes: bytes.byteLength,
    sha256Checksum,
  };
}

/**
 * Menghapus berkas unggahan secara best-effort (untuk rollback transaksi atau penggantian QRIS/foto).
 */
export async function deleteUploadedFileSafe(
  storagePath: string | null | undefined,
  uploadRoot?: string,
): Promise<void> {
  if (!storagePath) return;
  try {
    const absPath = resolveSafeUploadPath(storagePath, { uploadRoot });
    await unlink(absPath);
  } catch {
    // Abaikan jika berkas sudah tidak ada atau path invalid
  }
}

function signPayloadEncoded(encodedPayload: string, secret: string): string {
  return createHmac("sha256", secret).update(encodedPayload).digest("base64url");
}

/**
 * Membuat token unduh bertanda tangan HMAC-SHA256 berumur pendek (default 5 menit, NFR-SEC-06).
 */
export function createSignedDownloadToken(params: {
  storagePath: string;
  userId: string;
  mimeType?: AllowedEvidenceMime;
  disposition?: "inline" | "attachment";
  filename?: string;
  ttlSeconds?: number;
  nowMs?: number;
  secret?: string;
}): { token: string; url: string; expires_at: string } {
  // Pastikan storagePath valid sebelum ditandatangani
  resolveSafeUploadPath(params.storagePath);

  const nowMs = params.nowMs ?? Date.now();
  const ttl = params.ttlSeconds ?? env.fileSignedUrlTtlSeconds;
  const exp = Math.floor(nowMs / 1000) + ttl;
  const mimeType = params.mimeType ?? inferMimeFromExtension(params.storagePath) ?? "image/png";

  const payload: SignedDownloadPayload = {
    p: posix.normalize(params.storagePath),
    u: params.userId,
    d: params.disposition ?? "inline",
    m: mimeType,
    ...(params.filename ? { fn: sanitizeOriginalFilename(params.filename) } : {}),
    exp,
  };

  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = signPayloadEncoded(encoded, params.secret ?? env.fileSigningSecret);
  const token = `${encoded}.${sig}`;

  return {
    token,
    url: `/api/v1/internal/files/download?token=${encodeURIComponent(token)}`,
    expires_at: new Date(exp * 1000).toISOString(),
  };
}

/**
 * Memverifikasi signature HMAC-SHA256 (constant-time), masa berlaku, dan optional single-user binding.
 */
export function verifySignedDownloadToken(
  token: string,
  options: {
    expectedUserId?: string;
    nowMs?: number;
    secret?: string;
  } = {},
): SignedDownloadPayload {
  const trimmed = token.trim();
  const dotIdx = trimmed.indexOf(".");
  if (dotIdx <= 0 || dotIdx === trimmed.length - 1 || trimmed.indexOf(".", dotIdx + 1) !== -1) {
    throw new AppError(403, "FORBIDDEN_SCOPE", "Token unduhan berkas tidak valid.");
  }

  const encoded = trimmed.slice(0, dotIdx);
  const providedSig = trimmed.slice(dotIdx + 1);
  const expectedSig = signPayloadEncoded(encoded, options.secret ?? env.fileSigningSecret);

  const providedBuf = Buffer.from(providedSig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (providedBuf.length !== expectedBuf.length || !timingSafeEqual(providedBuf, expectedBuf)) {
    throw new AppError(403, "FORBIDDEN_SCOPE", "Tanda tangan token unduhan berkas tidak valid.");
  }

  let parsed: SignedDownloadPayload;
  try {
    const raw = Buffer.from(encoded, "base64url").toString("utf8");
    parsed = JSON.parse(raw) as SignedDownloadPayload;
  } catch {
    throw new AppError(403, "FORBIDDEN_SCOPE", "Payload token unduhan berkas rusak.");
  }

  if (
    !parsed ||
    typeof parsed.p !== "string" ||
    typeof parsed.u !== "string" ||
    typeof parsed.exp !== "number" ||
    (parsed.d !== "inline" && parsed.d !== "attachment")
  ) {
    throw new AppError(403, "FORBIDDEN_SCOPE", "Format payload token unduhan tidak valid.");
  }

  const nowSec = Math.floor((options.nowMs ?? Date.now()) / 1000);
  if (parsed.exp < nowSec) {
    throw new AppError(
      401,
      "TOKEN_EXPIRED",
      "Tautan unduhan berkas telah kedaluwarsa. Muat ulang halaman untuk mendapatkan tautan baru.",
    );
  }

  if (options.expectedUserId && parsed.u !== options.expectedUserId) {
    throw new AppError(
      403,
      "FORBIDDEN_SCOPE",
      "Tautan unduhan berkas ini terikat pada sesi pengguna lain.",
    );
  }

  // Re-validasi path agar bebas path traversal
  resolveSafeUploadPath(parsed.p);
  return parsed;
}

/**
 * Helper parsing `multipart/form-data` dengan pengecekan awal Content-Length
 * untuk menolak payload raksasa (413 FILE_TOO_LARGE) secara ramah.
 */
export async function readMultipartFormData(
  request: Request,
  maxBytes: number = env.maxUploadBytes,
): ReturnType<Request["formData"]> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("multipart/form-data")) {
    throw new AppError(
      400,
      "BAD_REQUEST",
      "Permintaan unggah berkas harus menggunakan format multipart/form-data.",
    );
  }

  // Tambah overhead 256 KB untuk field teks & boundary multipart
  const contentLengthRaw = request.headers.get("content-length");
  if (contentLengthRaw) {
    const contentLength = Number(contentLengthRaw);
    if (Number.isFinite(contentLength) && contentLength > maxBytes + 256 * 1024) {
      const limitMb = (maxBytes / (1024 * 1024)).toFixed(0);
      throw new AppError(
        413,
        "FILE_TOO_LARGE",
        `Ukuran berkas melebihi batas maksimal ${limitMb} MB.`,
      );
    }
  }

  try {
    return await request.formData();
  } catch {
    throw new AppError(400, "BAD_REQUEST", "Gagal membaca data multipart/form-data.");
  }
}

export function isUploadedFileLike(entry: unknown): entry is UploadedFileLike {
  return (
    entry !== null &&
    typeof entry === "object" &&
    typeof (entry as UploadedFileLike).size === "number" &&
    typeof (entry as UploadedFileLike).arrayBuffer === "function"
  );
}

export function extractPublicAssetStoragePath(publicUrl: string | null | undefined): string | null {
  if (!publicUrl) return null;
  const prefix = "/api/v1/public/assets/";
  if (!publicUrl.startsWith(prefix)) return null;
  const rel = publicUrl.slice(prefix.length);
  return rel ? `public-assets/${rel}` : null;
}
