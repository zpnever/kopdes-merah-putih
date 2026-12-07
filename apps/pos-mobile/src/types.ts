import type {
  JenisPromo,
  MetodeBayar,
  StatusBukti,
  StatusPenjualan,
  StatusSesi,
  StatusSinkron,
  StatusVerifikasi,
  SumberBayar,
  SyncEntityType,
  ZonaWaktu,
} from "@kopdes/shared/enums";

export type PosRoute =
  | "POS-01" // Login
  | "POS-02" // Kasir Penjualan (Utama)
  | "POS-03" // Pindai Barcode
  | "POS-04" // Checkout Tunai
  | "POS-05" // Checkout QRIS Statis
  | "POS-06" // Pembayaran Selesai & Struk
  | "POS-07" // Daftar & Detail Penerimaan Barang
  | "POS-08" // Catat Barang Masuk Baru
  | "POS-09" // Stok & Stok Opname
  | "POS-10" // Riwayat Penjualan & Void
  | "POS-11" // Status & Antrean Sinkronisasi
  | "POS-12" // Rekap Harian & Tutup Kasir
  | "POS-13" // Printer Bluetooth 58mm & Perangkat
  | "POS-14" // Profil Kasir & Ganti Kata Sandi
  | "POS-15"; // Panduan Operasional Kasir

export interface PosUserSession {
  userId: string;
  nama: string;
  username: string;
  noHp?: string | null;
  peran: "KASIR";
  kopdesId: string;
  kopdesKode: string;
  kopdesSlug: string;
  kopdesNama: string;
  zonaWaktu: ZonaWaktu;
  perangkatId: string;
  kodePerangkat: string;
  perangkatNama: string;
  wajibGantiSandi: boolean;
  offlineGraceUntil: number; // epoch ms
  lastAuthenticatedAt: number; // epoch ms
  isOfflineLogin: boolean;
}

export interface LocalKopdesProfile {
  id: string;
  kode: string;
  slug: string;
  nama: string;
  alamat: string;
  desaKelurahan: string;
  kecamatan: string;
  kabKotaNama: string;
  provinsiNama: string;
  telepon: string | null;
  zonaWaktu: ZonaWaktu;
  qrisLocalUri: string | null;
  qrisSignedUrl: string | null;
  qrisNmid: string | null;
  publicWebBaseUrl: string;
  lastSyncAt: string | null;
  updatedAt: string;
}

export interface LocalBarang {
  id: string;
  kodeSku: string;
  barcode: string | null;
  nama: string;
  kategori: string;
  satuan: string;
  faktorKonversiSatuan: number;
  hargaBeli: number;
  hargaJual: number;
  teregulasi: boolean;
  kenaPpn: boolean;
  tarifPpnPersen: number;
  stokMinimum: number;
  stokSaldoLokal: number;
  fotoUrl: string | null;
  fotoLocalUri: string | null;
  isQuickSku: boolean;
  aktif: boolean;
  updatedAt: string;
}

export interface LocalPromoBarang {
  id: string;
  barangId: string;
  namaLabel: string;
  jenis: JenisPromo;
  minQty: number;
  nilai: number;
  berlakuMulai: string;
  berlakuSelesai: string | null;
  aktif: boolean;
  updatedAt: string;
}

export interface LocalPemasok {
  id: string;
  kode: string;
  nama: string;
  kontak: string | null;
  alamat: string | null;
  terverifikasi: boolean;
  aktif: boolean;
  updatedAt: string;
}

export interface LocalSesiKasir {
  id: string;
  kopdesId: string;
  kasirId: string;
  kasirNama: string;
  perangkatId: string;
  kodePerangkat: string;
  waktuBuka: string;
  waktuTutup: string | null;
  modalAwal: number;
  totalTunaiPenjualan: number;
  totalQrisPenjualan: number;
  totalPembelianLaci: number;
  kasEkspektasi: number;
  kasAktual: number | null;
  selisihKas: number | null;
  catatan: string | null;
  status: StatusSesi;
  statusSinkron: StatusSinkron;
  syncError: string | null;
}

export interface LocalDetailPenjualan {
  id: string;
  transaksiId: string;
  barangId: string;
  kodeSkuSnapshot: string;
  namaBarangSnapshot: string;
  satuanSnapshot: string;
  teregulasiSnapshot: boolean;
  jumlah: number;
  hargaStandar: number;
  promoId: string | null;
  promoLabelSnapshot: string | null;
  diskonSatuan: number;
  hargaJualSnapshot: number;
  tarifPpnPersen: number;
  nominalPpn: number;
  subtotal: number;
  isOverride: boolean;
  alasanOverride: string | null;
}

export interface LocalPenjualan {
  id: string;
  nomorTransaksi: string;
  kopdesId: string;
  kasirId: string;
  kasirNama: string;
  perangkatId: string;
  kodePerangkat: string;
  sesiKasirId: string | null;
  waktuTransaksi: string;
  subtotalNormal: number;
  totalDiskon: number;
  totalPpn: number;
  total: number;
  metodeBayar: MetodeBayar;
  uangDiterima: number;
  kembalian: number;
  referensiPembayaran: string | null;
  hasOverride: boolean;
  status: StatusPenjualan;
  voidAlasan: string | null;
  voidOleh: string | null;
  voidWaktu: string | null;
  allowNegativeStock: boolean;
  negativeStockReason: string | null;
  createdOffline: boolean;
  statusSinkron: StatusSinkron;
  syncError: string | null;
  syncedAt: string | null;
  items?: LocalDetailPenjualan[];
}

export interface LocalDetailPembelian {
  id: string;
  pembelianId: string;
  barangId: string;
  kodeSku: string;
  namaBarang: string;
  satuan: string;
  jumlah: number;
  hargaBeliSatuan: number;
  hargaBeliSebelumnya: number | null;
  hargaJualSaatItu: number;
  isMarginTipis: boolean;
  subtotal: number;
}

export interface LocalPembelian {
  id: string;
  nomorPembelian: string;
  kopdesId: string;
  pemasokId: string;
  pemasokNama: string;
  pemasokTerverifikasi: boolean;
  kasirId: string;
  kasirNama: string;
  perangkatId: string;
  kodePerangkat: string;
  sesiKasirId: string | null;
  nomorNotaPemasok: string | null;
  waktuPembelian: string;
  total: number;
  sumberBayar: SumberBayar;
  statusBukti: StatusBukti;
  statusVerifikasiBukti: StatusVerifikasi | null;
  catatanVerifikasiBukti: string | null;
  photoLocalUri: string | null;
  photoRemoteUrl: string | null;
  isMarginTipis: boolean;
  catatan: string | null;
  createdOffline: boolean;
  statusSinkron: StatusSinkron;
  syncError: string | null;
  syncedAt: string | null;
  items?: LocalDetailPembelian[];
}

export interface LocalStokOpname {
  id: string;
  kopdesId: string;
  barangId: string;
  kodeSku: string;
  namaBarang: string;
  satuan: string;
  stokSistem: number;
  stokFisik: number;
  selisih: number;
  alasan: string;
  dibuatOleh: string;
  waktu: string;
  statusSinkron: StatusSinkron;
  syncError: string | null;
}

export interface SyncOutboxRow {
  seq: number;
  idempotencyKey: string;
  entityType: SyncEntityType;
  entityId: string;
  payloadJson: string;
  status: StatusSinkron;
  retryCount: number;
  nextRetryAt: number | null;
  lastError: string | null;
  createdAt: number;
}

export interface PhotoUploadQueueRow {
  id: string;
  pembelianId: string;
  localFileUri: string;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  status: StatusSinkron;
  retryCount: number;
  nextRetryAt: number | null;
  lastError: string | null;
  createdAt: number;
}

export interface CartRawItem {
  barangId: string;
  jumlah: number;
  isOverride: boolean;
  overrideHarga: number | null;
  alasanOverride: string | null;
}

export interface CartComputedItem {
  barang: LocalBarang;
  jumlah: number;
  hargaStandar: number;
  promoId: string | null;
  promoLabel: string | null;
  diskonSatuan: number;
  hargaFinalSatuan: number;
  tarifPpnPersen: number;
  nominalPpn: number;
  lineNormal: number;
  lineAfterDiscount: number;
  lineDiskon: number;
  isOverride: boolean;
  alasanOverride: string | null;
  upsellHint: string | null;
  exceedsStock: boolean;
}

export interface CartSummary {
  items: CartComputedItem[];
  totalSku: number;
  totalUnits: number;
  subtotalNormal: number;
  totalDiskon: number;
  totalAfterDiscount: number;
  totalPpn: number;
  total: number;
  hasPpnItems: boolean;
  hasOverride: boolean;
  hasNegativeStockRisk: boolean;
  negativeStockItems: CartComputedItem[];
}

export interface MasterDeltaResponseDto {
  server_time: string;
  since: string | null;
  is_full_sync: boolean;
  public_web_base_url?: string;
  kopdes: {
    id: string;
    kode: string;
    slug: string;
    nama: string;
    alamat: string;
    desa_kelurahan: string;
    kecamatan: string;
    kab_kota_kode: string;
    kab_kota_nama: string;
    provinsi_kode: string;
    provinsi_nama: string;
    telepon: string | null;
    zona_waktu: ZonaWaktu;
    qris_nmid: string | null;
    qris_has_image: boolean;
    qris_signed_url: string | null;
    qris_signed_url_expires_at: string | null;
    status: string;
    updated_at: string;
  };
  barang: Array<{
    id: string;
    kopdes_id: string;
    kode_sku: string;
    barcode: string | null;
    nama: string;
    kategori: string;
    satuan: string;
    faktor_konversi_satuan: number;
    harga_beli: number;
    harga_jual: number;
    teregulasi: boolean;
    kena_ppn: boolean;
    tarif_ppn_persen: number;
    stok_minimum: number;
    stok_saldo: number;
    foto_url: string | null;
    is_quick_sku: boolean;
    aktif: boolean;
    updated_at: string;
    stok_updated_at: string;
  }>;
  promo_barang: Array<{
    id: string;
    kopdes_id: string;
    barang_id: string;
    nama_label: string;
    jenis: JenisPromo;
    min_qty: number;
    nilai: number;
    berlaku_mulai: string;
    berlaku_selesai: string | null;
    aktif: boolean;
    updated_at: string;
  }>;
  pemasok: Array<{
    id: string;
    kopdes_id: string;
    kode: string;
    nama: string;
    kontak: string | null;
    alamat: string | null;
    terverifikasi: boolean;
    aktif: boolean;
    updated_at: string;
  }>;
}

export interface SyncStatusSnapshot {
  isOnline: boolean;
  isSyncing: boolean;
  progressCurrent: number;
  progressTotal: number;
  pendingOutboxCount: number;
  failedOutboxCount: number;
  pendingPhotoCount: number;
  failedPhotoCount: number;
  lastSyncAt: string | null;
  lastError: string | null;
  requiresRelogin: boolean;
}

export interface DiskStatus {
  freeBytes: number | null;
  freeMb: number | null;
  level: "OK" | "WARNING" | "BLOCKED";
  message: string | null;
}

export interface ThermalPrinterDevice {
  id: string;
  name: string;
  address: string;
  type: "BLUETOOTH_CLASSIC" | "SIMULATOR";
  connected: boolean;
}
