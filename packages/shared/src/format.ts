import { TRACKING_CODE_CHARSET, ZONA_WAKTU_LABELS } from "./constants.ts";
import type { ZonaWaktu } from "./enums.ts";

/**
 * Format nominal Rupiah bulat ala Indonesia: `Rp163.500` atau `-Rp6.500`.
 */
export function formatRupiah(nominal: number | bigint): string {
  const num = typeof nominal === "bigint" ? nominal : Math.round(nominal);
  const isNeg = num < 0;
  const absStr = (isNeg ? -num : num).toString();
  const formatted = absStr.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${isNeg ? "-" : ""}Rp${formatted}`;
}

/**
 * Format timestamp UTC menjadi tampilan lokal Kopdes (WIB/WITA/WIT).
 */
export function formatTanggalKopdes(
  input: Date | string,
  zonaWaktu: ZonaWaktu = "Asia/Jakarta",
  withTime = true,
): string {
  const date = typeof input === "string" ? new Date(input) : input;
  if (Number.isNaN(date.getTime())) {
    throw new Error("Tanggal tidak valid");
  }

  const datePart = new Intl.DateTimeFormat("id-ID", {
    timeZone: zonaWaktu,
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);

  if (!withTime) return datePart;

  const timePart = new Intl.DateTimeFormat("id-ID", {
    timeZone: zonaWaktu,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
    .format(date)
    .replace(".", ":");

  return `${datePart} ${timePart} ${ZONA_WAKTU_LABELS[zonaWaktu]}`;
}

/**
 * Konversi Date UTC ke `YYYYMMDD` pada zona waktu Kopdes (dipakai BR-16 & counter harian).
 */
export function formatDateCompactKopdes(
  input: Date,
  zonaWaktu: ZonaWaktu = "Asia/Jakarta",
): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: zonaWaktu,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(input);

  const y = parts.find((p) => p.type === "year")?.value ?? "";
  const m = parts.find((p) => p.type === "month")?.value ?? "";
  const d = parts.find((p) => p.type === "day")?.value ?? "";
  return `${y}${m}${d}`;
}

/**
 * Konversi Date UTC ke periode `YYYY-MM` pada zona waktu Kopdes.
 */
export function formatPeriode(input: Date, zonaWaktu: ZonaWaktu = "Asia/Jakarta"): string {
  const compact = formatDateCompactKopdes(input, zonaWaktu);
  return `${compact.slice(0, 4)}-${compact.slice(4, 6)}`;
}

function sanitizeCode(raw: string, label: string): string {
  const cleaned = raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  if (cleaned.length < 2) {
    throw new Error(`${label} minimal 2 karakter alfanumerik`);
  }
  return cleaned;
}

function validateSequence(seq: number): string {
  if (!Number.isInteger(seq) || seq < 1) {
    throw new Error("Nomor urut harus bilangan bulat >= 1");
  }
  return String(seq).padStart(4, "0");
}

/**
 * BR-16: `[KODE_KOPDES]-[YYYYMMDD]-[KODE_PERANGKAT]-[NNNN]`
 * Contoh: `KMPSKM-20261206-TAB01-0001`
 */
export function generateNomorTransaksi(params: {
  kodeKopdes: string;
  tanggal: Date;
  kodePerangkat: string;
  nomorUrut: number;
  zonaWaktu?: ZonaWaktu;
}): string {
  const kopdes = sanitizeCode(params.kodeKopdes, "kodeKopdes");
  const dateStr = formatDateCompactKopdes(params.tanggal, params.zonaWaktu ?? "Asia/Jakarta");
  const perangkat = sanitizeCode(params.kodePerangkat, "kodePerangkat");
  const seq = validateSequence(params.nomorUrut);
  return `${kopdes}-${dateStr}-${perangkat}-${seq}`;
}

/**
 * BR-16 Pembelian: `PO-[KODE_KOPDES]-[YYYYMMDD]-[KODE_PERANGKAT]-[NNNN]`
 */
export function generateNomorPembelian(params: {
  kodeKopdes: string;
  tanggal: Date;
  kodePerangkat: string;
  nomorUrut: number;
  zonaWaktu?: ZonaWaktu;
}): string {
  return `PO-${generateNomorTransaksi(params)}`;
}

/**
 * Generator kode tiket publik Kritik & Saran: `KRS-YYYYMMDD-XXXX`
 * Menggunakan Web Crypto CSPRNG & charset tanpa karakter ambigu (`0/O/1/I/L`).
 */
export function generateTrackingCode(
  tanggal: Date = new Date(),
  zonaWaktu: ZonaWaktu = "Asia/Jakarta",
): string {
  const dateStr = formatDateCompactKopdes(tanggal, zonaWaktu);
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  let suffix = "";
  for (const byte of bytes) {
    suffix += TRACKING_CODE_CHARSET[byte % TRACKING_CODE_CHARSET.length];
  }
  return `KRS-${dateStr}-${suffix}`;
}

/**
 * RFC 9562 UUIDv7 (time-sortable, aman dibuat offline di Bun, Node, Browser, & Expo).
 */
export function generateUuidV7(nowMs: number = Date.now()): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);

  const ts = BigInt(Math.trunc(nowMs));
  bytes[0] = Number((ts >> 40n) & 0xffn);
  bytes[1] = Number((ts >> 32n) & 0xffn);
  bytes[2] = Number((ts >> 24n) & 0xffn);
  bytes[3] = Number((ts >> 16n) & 0xffn);
  bytes[4] = Number((ts >> 8n) & 0xffn);
  bytes[5] = Number(ts & 0xffn);

  // version 7 (0111)
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x70;
  // variant RFC 4122 (10xx)
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;

  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
