import { formatRupiah, formatTanggalKopdes } from "@kopdes/shared/format";
import { resolvePublicWebBaseUrl } from "../config";
import { buildPublicKopdesQrUrl } from "../index";
import type { LocalKopdesProfile, LocalPenjualan, LocalSesiKasir } from "../types";

const LINE_WIDTH = 32; // Standar kertas thermal 58mm (Font A = 32 kolom)

// ESC/POS control byte constants
const ESC = 0x1b;
const GS = 0x1d;
const LF = 0x0a;

const CMD_INIT = [ESC, 0x40];
const CMD_ALIGN_LEFT = [ESC, 0x61, 0x00];
const CMD_ALIGN_CENTER = [ESC, 0x61, 0x01];
const CMD_BOLD_ON = [ESC, 0x45, 0x01];
const CMD_BOLD_OFF = [ESC, 0x45, 0x00];
const CMD_SIZE_NORMAL = [GS, 0x21, 0x00];
const CMD_SIZE_DOUBLE_H = [GS, 0x21, 0x01];
const CMD_FEED_CUT = [LF, LF, LF, GS, 0x56, 0x42, 0x00];

function encodeAscii(str: string): number[] {
  // Normalisasi karakter non-ASCII umum (→, –, ×) agar rapi di printer thermal 58mm
  const normalized = str
    .replace(/→/g, "->")
    .replace(/[–—]/g, "-")
    .replace(/×/g, "x")
    .replace(/[•·]/g, "*")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'");
  const out: number[] = [];
  for (let i = 0; i < normalized.length; i++) {
    const code = normalized.charCodeAt(i);
    out.push(code >= 0x20 && code <= 0x7e ? code : 0x3f);
  }
  return out;
}

function padTwoCol(left: string, right: string, width = LINE_WIDTH): string {
  const maxLeft = Math.max(1, width - right.length - 1);
  const clippedLeft = left.length > maxLeft ? left.slice(0, maxLeft) : left;
  const spaces = Math.max(1, width - clippedLeft.length - right.length);
  return `${clippedLeft}${" ".repeat(spaces)}${right}`;
}

function wrapText(text: string, width = LINE_WIDTH): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const w of words) {
    if (!current) {
      current = w.slice(0, width);
    } else if (current.length + 1 + w.length <= width) {
      current = `${current} ${w}`;
    } else {
      lines.push(current);
      current = w.slice(0, width);
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [""];
}

function divider(ch = "-"): string {
  return ch.repeat(LINE_WIDTH);
}

/**
 * Perintah ESC/POS native QR Code Model 2 (`GS ( k`) untuk printer thermal 58mm.
 */
export function buildEscPosQrCodeBytes(url: string, moduleSize = 5): number[] {
  const data = encodeAscii(url);
  const len = data.length + 3;
  const pL = len & 0xff;
  const pH = (len >> 8) & 0xff;
  const size = Math.min(8, Math.max(3, moduleSize));

  return [
    // Select QR model 2
    GS,
    0x28,
    0x6b,
    0x04,
    0x00,
    0x31,
    0x41,
    0x32,
    0x00,
    // Set module size
    GS,
    0x28,
    0x6b,
    0x03,
    0x00,
    0x31,
    0x43,
    size,
    // Set error correction level M (49)
    GS,
    0x28,
    0x6b,
    0x03,
    0x00,
    0x31,
    0x45,
    0x31,
    // Store data in symbol storage area
    GS,
    0x28,
    0x6b,
    pL,
    pH,
    0x31,
    0x50,
    0x30,
    ...data,
    // Print QR symbol
    GS,
    0x28,
    0x6b,
    0x03,
    0x00,
    0x31,
    0x51,
    0x30,
  ];
}

export interface ReceiptEscPosOutput {
  bytes: Uint8Array;
  plainText: string;
  qrUrl: string;
}

/**
 * Membangun payload biner ESC/POS 58mm & pratinjau teks untuk struk penjualan POS (`UC-08`, `FR-POS-08`).
 * Memuat header Kopdes, nomor transaksi BR-16, item + HET/Promo/Grosir/Override,
 * `*** ANDA HEMAT ***`, PPN, Total, Bayar, Kembalian, dan QR Code publik `/kopdes/[slug]`.
 */
export function encodeSaleReceiptEscPos(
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
): ReceiptEscPosOutput {
  const bytes: number[] = [...CMD_INIT];
  const textLines: string[] = [];

  const pushLine = (line: string, opts?: { center?: boolean; bold?: boolean; tall?: boolean }) => {
    bytes.push(...(opts?.center ? CMD_ALIGN_CENTER : CMD_ALIGN_LEFT));
    if (opts?.bold) bytes.push(...CMD_BOLD_ON);
    if (opts?.tall) bytes.push(...CMD_SIZE_DOUBLE_H);
    bytes.push(...encodeAscii(line), LF);
    if (opts?.tall) bytes.push(...CMD_SIZE_NORMAL);
    if (opts?.bold) bytes.push(...CMD_BOLD_OFF);
    textLines.push(line);
  };

  const qrUrl = buildPublicKopdesQrUrl(kopdes.publicWebBaseUrl, kopdes.slug);
  const waktuLabel = formatTanggalKopdes(trx.waktuTransaksi, kopdes.zonaWaktu, true);

  pushLine("KOPDESKEL MERAH PUTIH", { center: true, bold: true });
  for (const l of wrapText(kopdes.nama)) {
    pushLine(l, { center: true, bold: true });
  }
  for (const l of wrapText(kopdes.alamat)) {
    pushLine(l, { center: true });
  }
  if (kopdes.kabKotaNama) {
    pushLine(kopdes.kabKotaNama, { center: true });
  }
  if (kopdes.telepon) {
    pushLine(`Telp: ${kopdes.telepon}`, { center: true });
  }

  pushLine(divider("="));
  if (trx.status === "VOID") {
    pushLine("*** STRUK DIBATALKAN (VOID) ***", { center: true, bold: true });
    pushLine(divider("="));
  }

  pushLine(`No : ${trx.nomorTransaksi}`);
  pushLine(`Tgl: ${waktuLabel}`);
  pushLine(`Ksr: ${trx.kasirNama} (${trx.kodePerangkat})`);
  pushLine(`Byr: ${trx.metodeBayar === "TUNAI" ? "Tunai" : "QRIS"}`);
  if (trx.referensiPembayaran) {
    pushLine(`Ref: ${trx.referensiPembayaran}`);
  }
  pushLine(divider("-"));

  for (const item of trx.items ?? []) {
    const tags: string[] = [];
    if (item.teregulasiSnapshot) tags.push("HET");
    if (item.promoLabelSnapshot) tags.push(item.promoLabelSnapshot);
    if (item.isOverride) tags.push("OVR");
    const suffix = tags.length > 0 ? ` [${tags.join(",")}]` : "";
    for (const l of wrapText(`${item.namaBarangSnapshot}${suffix}`)) {
      pushLine(l);
    }
    const qtyStr = Number.isInteger(item.jumlah) ? String(item.jumlah) : item.jumlah.toFixed(2);
    const left = `  ${qtyStr} ${item.satuanSnapshot} x ${formatRupiah(item.hargaJualSnapshot)}`;
    pushLine(padTwoCol(left, formatRupiah(item.subtotal)));
    if (item.diskonSatuan > 0 && !item.isOverride) {
      const savedLine = Math.round(item.diskonSatuan * item.jumlah);
      pushLine(padTwoCol("  Hemat promo/grosir", `-${formatRupiah(savedLine)}`));
    }
  }

  pushLine(divider("-"));
  pushLine(padTwoCol("Subtotal Normal", formatRupiah(trx.subtotalNormal)));
  if (trx.totalDiskon > 0) {
    pushLine(padTwoCol("Diskon Otomatis", `-${formatRupiah(trx.totalDiskon)}`));
  }
  pushLine(
    padTwoCol(trx.totalPpn > 0 ? "PPN (11%)" : "PPN Sembako (0%)", formatRupiah(trx.totalPpn)),
  );
  pushLine(divider("="));
  pushLine(padTwoCol("TOTAL BAYAR", formatRupiah(trx.total)), { bold: true, tall: true });
  pushLine(
    padTwoCol(
      trx.metodeBayar === "TUNAI" ? "Tunai Diterima" : "QRIS Diterima",
      formatRupiah(trx.uangDiterima),
    ),
  );
  if (trx.metodeBayar === "TUNAI") {
    pushLine(padTwoCol("Kembalian", formatRupiah(trx.kembalian)), { bold: true });
  }

  if (trx.totalDiskon > 0) {
    pushLine(divider("-"));
    pushLine(`*** ANDA HEMAT ${formatRupiah(trx.totalDiskon)} ***`, { center: true, bold: true });
  }

  if (trx.status === "VOID" && trx.voidAlasan) {
    pushLine(divider("-"));
    for (const l of wrapText(`Alasan VOID: ${trx.voidAlasan}`)) {
      pushLine(l);
    }
  }

  pushLine(divider("-"));
  pushLine("Cek Transparansi Harga Publik:", { center: true });
  bytes.push(...CMD_ALIGN_CENTER, ...buildEscPosQrCodeBytes(qrUrl, 5), LF);
  textLines.push(`[QR CODE: ${qrUrl}]`);
  for (const l of wrapText(qrUrl)) {
    pushLine(l, { center: true });
  }
  pushLine("Terima kasih telah berbelanja", { center: true });
  pushLine("di Kopdeskel Merah Putih!", { center: true });
  bytes.push(...CMD_FEED_CUT);

  return {
    bytes: new Uint8Array(bytes),
    plainText: textLines.join("\n"),
    qrUrl,
  };
}

/**
 * Membangun payload ESC/POS 58mm untuk rekap tutup kasir / shift (`FR-POS-12`, `POS-12`).
 */
export function encodeShiftRecapEscPos(
  sesi: LocalSesiKasir,
  kopdes: Pick<LocalKopdesProfile, "nama" | "kode" | "zonaWaktu">,
  stats: { jumlahTransaksi: number; jumlahVoid: number },
): { bytes: Uint8Array; plainText: string } {
  const bytes: number[] = [...CMD_INIT];
  const lines: string[] = [];

  const pushLine = (line: string, opts?: { center?: boolean; bold?: boolean }) => {
    bytes.push(...(opts?.center ? CMD_ALIGN_CENTER : CMD_ALIGN_LEFT));
    if (opts?.bold) bytes.push(...CMD_BOLD_ON);
    bytes.push(...encodeAscii(line), LF);
    if (opts?.bold) bytes.push(...CMD_BOLD_OFF);
    lines.push(line);
  };

  pushLine("REKAP TUTUP KASIR", { center: true, bold: true });
  for (const l of wrapText(kopdes.nama)) pushLine(l, { center: true });
  pushLine(divider("="));
  pushLine(`Kasir : ${sesi.kasirNama}`);
  pushLine(`Tablet: ${sesi.kodePerangkat}`);
  pushLine(`Buka  : ${formatTanggalKopdes(sesi.waktuBuka, kopdes.zonaWaktu, true)}`);
  if (sesi.waktuTutup) {
    pushLine(`Tutup : ${formatTanggalKopdes(sesi.waktuTutup, kopdes.zonaWaktu, true)}`);
  }
  pushLine(`Status: ${sesi.status}`);
  pushLine(divider("-"));
  pushLine(padTwoCol("Transaksi Normal", `${stats.jumlahTransaksi} trx`));
  pushLine(padTwoCol("Transaksi VOID", `${stats.jumlahVoid} trx`));
  pushLine(divider("-"));
  pushLine(padTwoCol("Modal Awal", formatRupiah(sesi.modalAwal)));
  pushLine(padTwoCol("Penjualan Tunai", formatRupiah(sesi.totalTunaiPenjualan)));
  pushLine(padTwoCol("Penjualan QRIS", formatRupiah(sesi.totalQrisPenjualan)));
  pushLine(padTwoCol("Beli dr Laci", `-${formatRupiah(sesi.totalPembelianLaci)}`));
  pushLine(divider("="));
  pushLine(padTwoCol("Kas Ekspektasi", formatRupiah(sesi.kasEkspektasi)), { bold: true });
  if (sesi.kasAktual !== null) {
    pushLine(padTwoCol("Kas Fisik", formatRupiah(sesi.kasAktual)), { bold: true });
    const diff = sesi.selisihKas ?? sesi.kasAktual - sesi.kasEkspektasi;
    const prefix = diff > 0 ? "+" : "";
    pushLine(padTwoCol("Selisih Kas", `${prefix}${formatRupiah(diff)}`), { bold: true });
  }
  if (sesi.catatan) {
    pushLine(divider("-"));
    for (const l of wrapText(`Catatan: ${sesi.catatan}`)) pushLine(l);
  }
  pushLine(divider("-"));
  pushLine("Dicetak oleh Kopdes POS", { center: true });
  bytes.push(...CMD_FEED_CUT);

  return { bytes: new Uint8Array(bytes), plainText: lines.join("\n") };
}

/**
 * Payload ESC/POS untuk tombol "Tes Cetak" di layar `POS-13`.
 */
export function encodeTestPrintEscPos(
  kopdesNama: string,
  kodePerangkat: string,
  publicWebBaseUrl?: string,
): Uint8Array {
  const qrBaseUrl = (publicWebBaseUrl?.trim() || resolvePublicWebBaseUrl()).replace(/\/+$/, "");
  const bytes: number[] = [
    ...CMD_INIT,
    ...CMD_ALIGN_CENTER,
    ...CMD_BOLD_ON,
    ...encodeAscii("KOPDES MERAH PUTIH POS"),
    LF,
    ...CMD_BOLD_OFF,
    ...encodeAscii(kopdesNama.slice(0, 32)),
    LF,
    ...encodeAscii(`Perangkat: ${kodePerangkat}`),
    LF,
    ...encodeAscii(divider("-")),
    LF,
    ...encodeAscii("Tes cetak thermal 58mm OK!"),
    LF,
    ...encodeAscii("12345678901234567890123456789012"),
    LF,
    ...buildEscPosQrCodeBytes(qrBaseUrl, 4),
    LF,
    ...CMD_FEED_CUT,
  ];
  return new Uint8Array(bytes);
}
