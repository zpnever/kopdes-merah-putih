import { formatRupiah, formatTanggalKopdes } from "@kopdes/shared/format";
import { buildPublicKopdesQrUrl } from "../index";
import type { LocalKopdesProfile, LocalPenjualan, LocalSesiKasir } from "../types";

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Membangun HTML struk thermal 58mm realistis untuk fallback `expo-print` (PDF) & `expo-sharing` (WA).
 */
export function buildSaleReceiptHtml(
  trx: LocalPenjualan,
  kopdes: Pick<
    LocalKopdesProfile,
    "nama" | "alamat" | "kabKotaNama" | "telepon" | "slug" | "zonaWaktu" | "publicWebBaseUrl"
  >,
  qrBase64Png?: string | null,
): string {
  const qrUrl = buildPublicKopdesQrUrl(kopdes.publicWebBaseUrl, kopdes.slug);
  const waktuLabel = formatTanggalKopdes(trx.waktuTransaksi, kopdes.zonaWaktu, true);

  const itemsHtml = (trx.items ?? [])
    .map((item) => {
      const qtyStr = Number.isInteger(item.jumlah) ? String(item.jumlah) : item.jumlah.toFixed(2);
      const badges = [
        item.teregulasiSnapshot ? '<span class="tag het">HET</span>' : "",
        item.promoLabelSnapshot
          ? `<span class="tag promo">${escapeHtml(item.promoLabelSnapshot)}</span>`
          : "",
        item.isOverride ? '<span class="tag ovr">OVERRIDE</span>' : "",
      ]
        .filter(Boolean)
        .join(" ");
      const hematRow =
        item.diskonSatuan > 0 && !item.isOverride
          ? `<div class="row sub"><span>Hemat promo/grosir</span><span>-${escapeHtml(
              formatRupiah(Math.round(item.diskonSatuan * item.jumlah)),
            )}</span></div>`
          : "";
      return `
        <div class="item">
          <div class="item-name">${escapeHtml(item.namaBarangSnapshot)} ${badges}</div>
          <div class="row">
            <span>${qtyStr} ${escapeHtml(item.satuanSnapshot)} × ${escapeHtml(formatRupiah(item.hargaJualSnapshot))}</span>
            <span>${escapeHtml(formatRupiah(item.subtotal))}</span>
          </div>
          ${hematRow}
        </div>
      `;
    })
    .join("");

  const qrBlock = qrBase64Png
    ? `<img src="data:image/png;base64,${qrBase64Png}" alt="QR Transparansi Harga" class="qr-img" />`
    : `<div class="qr-fallback">${escapeHtml(qrUrl)}</div>`;

  return `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8" />
<style>
  @page { size: 58mm auto; margin: 4mm; }
  body {
    font-family: 'Courier New', monospace;
    font-size: 10px;
    color: #0f172a;
    width: 50mm;
    margin: 0 auto;
    line-height: 1.35;
  }
  .center { text-align: center; }
  .bold { font-weight: 700; }
  .brand { font-size: 11px; font-weight: 700; color: #c81e1e; letter-spacing: 0.4px; }
  .hr { border-top: 1px dashed #334155; margin: 6px 0; }
  .hr-solid { border-top: 1.5px solid #0f172a; margin: 6px 0; }
  .row { display: flex; justify-content: space-between; gap: 6px; }
  .sub { font-size: 9px; color: #16a34a; }
  .item { margin-bottom: 4px; }
  .item-name { font-weight: 600; }
  .tag { font-size: 7.5px; padding: 1px 3px; border-radius: 2px; font-weight: 700; }
  .tag.het { background: #dbeafe; color: #1d4ed8; }
  .tag.promo { background: #dcfce7; color: #15803d; }
  .tag.ovr { background: #fef3c7; color: #b45309; }
  .total { font-size: 13px; font-weight: 700; }
  .hemat-box { border: 1px dashed #16a34a; background: #f0fdf4; padding: 3px; text-align: center; font-weight: 700; color: #15803d; margin: 6px 0; }
  .void-box { border: 1.5px solid #dc2626; background: #fee2e2; padding: 3px; text-align: center; font-weight: 700; color: #b91c1c; margin: 6px 0; }
  .qr-img { width: 28mm; height: 28mm; margin: 4px auto; display: block; }
  .qr-fallback { border: 1px solid #cbd5e1; padding: 4px; font-size: 8px; word-break: break-all; margin: 4px 0; }
  .small { font-size: 8.5px; color: #475569; word-break: break-all; }
</style>
</head>
<body>
  <div class="center">
    <div class="brand">KOPDESKEL MERAH PUTIH</div>
    <div class="bold">${escapeHtml(kopdes.nama)}</div>
    <div>${escapeHtml(kopdes.alamat)}</div>
    ${kopdes.kabKotaNama ? `<div>${escapeHtml(kopdes.kabKotaNama)}</div>` : ""}
    ${kopdes.telepon ? `<div>Telp: ${escapeHtml(kopdes.telepon)}</div>` : ""}
  </div>
  <div class="hr-solid"></div>
  ${trx.status === "VOID" ? '<div class="void-box">*** STRUK DIBATALKAN (VOID) ***</div>' : ""}
  <div>No : <b>${escapeHtml(trx.nomorTransaksi)}</b></div>
  <div>Tgl: ${escapeHtml(waktuLabel)}</div>
  <div>Ksr: ${escapeHtml(trx.kasirNama)} (${escapeHtml(trx.kodePerangkat)})</div>
  <div>Byr: ${trx.metodeBayar === "TUNAI" ? "Tunai" : "QRIS"}</div>
  ${trx.referensiPembayaran ? `<div>Ref: ${escapeHtml(trx.referensiPembayaran)}</div>` : ""}
  <div class="hr"></div>
  ${itemsHtml}
  <div class="hr"></div>
  <div class="row"><span>Subtotal Normal</span><span>${escapeHtml(formatRupiah(trx.subtotalNormal))}</span></div>
  ${
    trx.totalDiskon > 0
      ? `<div class="row sub"><span>Diskon Otomatis</span><span>-${escapeHtml(formatRupiah(trx.totalDiskon))}</span></div>`
      : ""
  }
  <div class="row"><span>${trx.totalPpn > 0 ? "PPN (11%)" : "PPN Sembako (0%)"}</span><span>${escapeHtml(formatRupiah(trx.totalPpn))}</span></div>
  <div class="hr-solid"></div>
  <div class="row total"><span>TOTAL BAYAR</span><span>${escapeHtml(formatRupiah(trx.total))}</span></div>
  <div class="row"><span>${trx.metodeBayar === "TUNAI" ? "Tunai Diterima" : "QRIS Diterima"}</span><span>${escapeHtml(formatRupiah(trx.uangDiterima))}</span></div>
  ${
    trx.metodeBayar === "TUNAI"
      ? `<div class="row bold"><span>Kembalian</span><span>${escapeHtml(formatRupiah(trx.kembalian))}</span></div>`
      : ""
  }
  ${
    trx.totalDiskon > 0
      ? `<div class="hemat-box">*** ANDA HEMAT ${escapeHtml(formatRupiah(trx.totalDiskon))} ***</div>`
      : ""
  }
  ${
    trx.status === "VOID" && trx.voidAlasan
      ? `<div class="hr"></div><div class="small">Alasan VOID: ${escapeHtml(trx.voidAlasan)}</div>`
      : ""
  }
  <div class="hr"></div>
  <div class="center">
    <div class="bold">Cek Transparansi Harga Publik</div>
    ${qrBlock}
    <div class="small">${escapeHtml(qrUrl)}</div>
    <div style="margin-top:6px;">Terima kasih telah berbelanja<br/>di Kopdeskel Merah Putih!</div>
  </div>
</body>
</html>`;
}

export function buildShiftRecapHtml(
  sesi: LocalSesiKasir,
  kopdes: Pick<LocalKopdesProfile, "nama" | "kode" | "zonaWaktu">,
  stats: { jumlahTransaksi: number; jumlahVoid: number },
): string {
  const diff =
    sesi.selisihKas ?? (sesi.kasAktual !== null ? sesi.kasAktual - sesi.kasEkspektasi : 0);
  const diffColor = diff === 0 ? "#16a34a" : "#dc2626";
  return `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8" />
<style>
  @page { size: 58mm auto; margin: 4mm; }
  body { font-family: 'Courier New', monospace; font-size: 10px; color: #0f172a; width: 50mm; margin: 0 auto; line-height: 1.4; }
  .center { text-align: center; }
  .bold { font-weight: 700; }
  .hr { border-top: 1px dashed #334155; margin: 6px 0; }
  .hr-solid { border-top: 1.5px solid #0f172a; margin: 6px 0; }
  .row { display: flex; justify-content: space-between; gap: 6px; }
</style>
</head>
<body>
  <div class="center">
    <div class="bold" style="color:#c81e1e;font-size:11px;">REKAP TUTUP KASIR</div>
    <div class="bold">${escapeHtml(kopdes.nama)}</div>
  </div>
  <div class="hr-solid"></div>
  <div>Kasir : ${escapeHtml(sesi.kasirNama)}</div>
  <div>Tablet: ${escapeHtml(sesi.kodePerangkat)}</div>
  <div>Buka  : ${escapeHtml(formatTanggalKopdes(sesi.waktuBuka, kopdes.zonaWaktu, true))}</div>
  ${sesi.waktuTutup ? `<div>Tutup : ${escapeHtml(formatTanggalKopdes(sesi.waktuTutup, kopdes.zonaWaktu, true))}</div>` : ""}
  <div class="hr"></div>
  <div class="row"><span>Transaksi Normal</span><span>${stats.jumlahTransaksi} trx</span></div>
  <div class="row"><span>Transaksi VOID</span><span>${stats.jumlahVoid} trx</span></div>
  <div class="hr"></div>
  <div class="row"><span>Modal Awal</span><span>${escapeHtml(formatRupiah(sesi.modalAwal))}</span></div>
  <div class="row"><span>Penjualan Tunai</span><span>${escapeHtml(formatRupiah(sesi.totalTunaiPenjualan))}</span></div>
  <div class="row"><span>Penjualan QRIS</span><span>${escapeHtml(formatRupiah(sesi.totalQrisPenjualan))}</span></div>
  <div class="row"><span>Beli dr Laci</span><span>-${escapeHtml(formatRupiah(sesi.totalPembelianLaci))}</span></div>
  <div class="hr-solid"></div>
  <div class="row bold"><span>Kas Ekspektasi</span><span>${escapeHtml(formatRupiah(sesi.kasEkspektasi))}</span></div>
  ${
    sesi.kasAktual !== null
      ? `<div class="row bold"><span>Kas Fisik</span><span>${escapeHtml(formatRupiah(sesi.kasAktual))}</span></div>
         <div class="row bold" style="color:${diffColor};"><span>Selisih Kas</span><span>${diff > 0 ? "+" : ""}${escapeHtml(formatRupiah(diff))}</span></div>`
      : ""
  }
  ${sesi.catatan ? `<div class="hr"></div><div>Catatan: ${escapeHtml(sesi.catatan)}</div>` : ""}
  <div class="hr"></div>
  <div class="center">Kopdes Merah Putih POS</div>
</body>
</html>`;
}
