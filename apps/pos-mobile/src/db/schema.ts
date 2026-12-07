import { index, integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

// Skema Expo SQLite + Drizzle ORM — IDENTIK dengan docs/DATABASE_SCHEMA.md §6 (13 tabel).

export const localKopdesProfile = sqliteTable("local_kopdes_profile", {
  id: text("id").primaryKey(),
  kode: text("kode").notNull(),
  slug: text("slug").notNull(),
  nama: text("nama").notNull(),
  alamat: text("alamat").notNull(),
  desaKelurahan: text("desa_kelurahan").notNull().default(""),
  kecamatan: text("kecamatan").notNull().default(""),
  kabKotaNama: text("kab_kota_nama").notNull().default(""),
  provinsiNama: text("provinsi_nama").notNull().default(""),
  telepon: text("telepon"),
  zonaWaktu: text("zona_waktu").notNull().default("Asia/Jakarta"),
  qrisLocalUri: text("qris_local_uri"),
  qrisSignedUrl: text("qris_signed_url"),
  qrisNmid: text("qris_nmid"),
  publicWebBaseUrl: text("public_web_base_url").notNull().default(""),
  lastSyncAt: text("last_sync_at"),
  updatedAt: text("updated_at").notNull(),
});

export const localBarang = sqliteTable(
  "local_barang",
  {
    id: text("id").primaryKey(),
    kodeSku: text("kode_sku").notNull(),
    barcode: text("barcode"),
    nama: text("nama").notNull(),
    kategori: text("kategori").notNull(),
    satuan: text("satuan").notNull(),
    faktorKonversiSatuan: real("faktor_konversi_satuan").notNull().default(1),
    hargaBeli: integer("harga_beli").notNull(),
    hargaJual: integer("harga_jual").notNull(),
    teregulasi: integer("teregulasi", { mode: "boolean" }).notNull().default(false),
    kenaPpn: integer("kena_ppn", { mode: "boolean" }).notNull().default(false),
    tarifPpnPersen: real("tarif_ppn_persen").notNull().default(0),
    stokMinimum: real("stok_minimum").notNull().default(5),
    stokSaldoLokal: real("stok_saldo_lokal").notNull().default(0),
    fotoUrl: text("foto_url"),
    fotoLocalUri: text("foto_local_uri"),
    isQuickSku: integer("is_quick_sku", { mode: "boolean" }).notNull().default(false),
    aktif: integer("aktif", { mode: "boolean" }).notNull().default(true),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [
    index("idx_local_barang_sku").on(t.kodeSku),
    index("idx_local_barang_barcode").on(t.barcode),
    index("idx_local_barang_aktif_kat").on(t.aktif, t.kategori),
  ],
);

export const localPromoBarang = sqliteTable(
  "local_promo_barang",
  {
    id: text("id").primaryKey(),
    barangId: text("barang_id").notNull(),
    namaLabel: text("nama_label").notNull(),
    jenis: text("jenis").notNull(),
    minQty: real("min_qty").notNull().default(1),
    nilai: integer("nilai").notNull(),
    berlakuMulai: text("berlaku_mulai").notNull(),
    berlakuSelesai: text("berlaku_selesai"),
    aktif: integer("aktif", { mode: "boolean" }).notNull().default(true),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [index("idx_local_promo_barang_id").on(t.barangId, t.aktif)],
);

export const localPemasok = sqliteTable("local_pemasok", {
  id: text("id").primaryKey(),
  kode: text("kode").notNull(),
  nama: text("nama").notNull(),
  kontak: text("kontak"),
  alamat: text("alamat"),
  terverifikasi: integer("terverifikasi", { mode: "boolean" }).notNull().default(true),
  aktif: integer("aktif", { mode: "boolean" }).notNull().default(true),
  updatedAt: text("updated_at").notNull(),
});

// BR-16 counter harian lokal per perangkat (anti-tabrakan saat offline)
export const localCounters = sqliteTable("local_counters", {
  tanggalYyyymmdd: text("tanggal_yyyymmdd").primaryKey(),
  saleSeq: integer("sale_seq").notNull().default(0),
  purchaseSeq: integer("purchase_seq").notNull().default(0),
});

export const localSesiKasir = sqliteTable(
  "local_sesi_kasir",
  {
    id: text("id").primaryKey(),
    kopdesId: text("kopdes_id").notNull(),
    kasirId: text("kasir_id").notNull(),
    kasirNama: text("kasir_nama").notNull(),
    perangkatId: text("perangkat_id").notNull(),
    kodePerangkat: text("kode_perangkat").notNull(),
    waktuBuka: text("waktu_buka").notNull(),
    waktuTutup: text("waktu_tutup"),
    modalAwal: integer("modal_awal").notNull().default(0),
    totalTunaiPenjualan: integer("total_tunai_penjualan").notNull().default(0),
    totalQrisPenjualan: integer("total_qris_penjualan").notNull().default(0),
    totalPembelianLaci: integer("total_pembelian_laci").notNull().default(0),
    kasEkspektasi: integer("kas_ekspektasi").notNull().default(0),
    kasAktual: integer("kas_aktual"),
    selisihKas: integer("selisih_kas"),
    catatan: text("catatan"),
    status: text("status").notNull().default("TERBUKA"),
    statusSinkron: text("status_sinkron").notNull().default("MENUNGGU_SINKRON"),
    syncError: text("sync_error"),
  },
  (t) => [index("idx_local_sesi_status").on(t.status, t.waktuBuka)],
);

export const localPenjualan = sqliteTable(
  "local_penjualan",
  {
    id: text("id").primaryKey(),
    nomorTransaksi: text("nomor_transaksi").notNull().unique(),
    kopdesId: text("kopdes_id").notNull(),
    kasirId: text("kasir_id").notNull(),
    kasirNama: text("kasir_nama").notNull(),
    perangkatId: text("perangkat_id").notNull(),
    kodePerangkat: text("kode_perangkat").notNull(),
    sesiKasirId: text("sesi_kasir_id"),
    waktuTransaksi: text("waktu_transaksi").notNull(),
    subtotalNormal: integer("subtotal_normal").notNull(),
    totalDiskon: integer("total_diskon").notNull().default(0),
    totalPpn: integer("total_ppn").notNull().default(0),
    total: integer("total").notNull(),
    metodeBayar: text("metode_bayar").notNull(),
    uangDiterima: integer("uang_diterima").notNull(),
    kembalian: integer("kembalian").notNull().default(0),
    referensiPembayaran: text("referensi_pembayaran"),
    hasOverride: integer("has_override", { mode: "boolean" }).notNull().default(false),
    status: text("status").notNull().default("NORMAL"),
    voidAlasan: text("void_alasan"),
    voidOleh: text("void_oleh"),
    voidWaktu: text("void_waktu"),
    allowNegativeStock: integer("allow_negative_stock", { mode: "boolean" })
      .notNull()
      .default(false),
    negativeStockReason: text("negative_stock_reason"),
    createdOffline: integer("created_offline", { mode: "boolean" }).notNull().default(false),
    statusSinkron: text("status_sinkron").notNull().default("MENUNGGU_SINKRON"),
    syncError: text("sync_error"),
    syncedAt: text("synced_at"),
  },
  (t) => [
    index("idx_local_penjualan_waktu").on(t.waktuTransaksi),
    index("idx_local_penjualan_sesi").on(t.sesiKasirId),
    index("idx_local_penjualan_sync").on(t.statusSinkron),
  ],
);

export const localDetailPenjualan = sqliteTable(
  "local_detail_penjualan",
  {
    id: text("id").primaryKey(),
    transaksiId: text("transaksi_id")
      .notNull()
      .references(() => localPenjualan.id, { onDelete: "restrict" }),
    barangId: text("barang_id").notNull(),
    kodeSkuSnapshot: text("kode_sku_snapshot").notNull(),
    namaBarangSnapshot: text("nama_barang_snapshot").notNull(),
    satuanSnapshot: text("satuan_snapshot").notNull(),
    teregulasiSnapshot: integer("teregulasi_snapshot", { mode: "boolean" })
      .notNull()
      .default(false),
    jumlah: real("jumlah").notNull(),
    hargaStandar: integer("harga_standar").notNull(),
    promoId: text("promo_id"),
    promoLabelSnapshot: text("promo_label_snapshot"),
    diskonSatuan: integer("diskon_satuan").notNull().default(0),
    hargaJualSnapshot: integer("harga_jual_snapshot").notNull(),
    tarifPpnPersen: real("tarif_ppn_persen").notNull().default(0),
    nominalPpn: integer("nominal_ppn").notNull().default(0),
    subtotal: integer("subtotal").notNull(),
    isOverride: integer("is_override", { mode: "boolean" }).notNull().default(false),
    alasanOverride: text("alasan_override"),
  },
  (t) => [index("idx_local_detail_penjualan_trx").on(t.transaksiId)],
);

export const localPembelian = sqliteTable(
  "local_pembelian",
  {
    id: text("id").primaryKey(),
    nomorPembelian: text("nomor_pembelian").notNull().unique(),
    kopdesId: text("kopdes_id").notNull(),
    pemasokId: text("pemasok_id").notNull(),
    pemasokNama: text("pemasok_nama").notNull(),
    pemasokTerverifikasi: integer("pemasok_terverifikasi", { mode: "boolean" })
      .notNull()
      .default(true),
    kasirId: text("kasir_id").notNull(),
    kasirNama: text("kasir_nama").notNull(),
    perangkatId: text("perangkat_id").notNull(),
    kodePerangkat: text("kode_perangkat").notNull(),
    sesiKasirId: text("sesi_kasir_id"),
    nomorNotaPemasok: text("nomor_nota_pemasok"),
    waktuPembelian: text("waktu_pembelian").notNull(),
    total: integer("total").notNull(),
    sumberBayar: text("sumber_bayar").notNull().default("TRANSFER_PUSAT"),
    statusBukti: text("status_bukti").notNull().default("MENUNGGU_UNGGAH"),
    statusVerifikasiBukti: text("status_verifikasi_bukti"),
    catatanVerifikasiBukti: text("catatan_verifikasi_bukti"),
    photoLocalUri: text("photo_local_uri"),
    photoRemoteUrl: text("photo_remote_url"),
    isMarginTipis: integer("is_margin_tipis", { mode: "boolean" }).notNull().default(false),
    catatan: text("catatan"),
    createdOffline: integer("created_offline", { mode: "boolean" }).notNull().default(false),
    statusSinkron: text("status_sinkron").notNull().default("MENUNGGU_SINKRON"),
    syncError: text("sync_error"),
    syncedAt: text("synced_at"),
  },
  (t) => [
    index("idx_local_pembelian_waktu").on(t.waktuPembelian),
    index("idx_local_pembelian_sync").on(t.statusSinkron),
  ],
);

export const localDetailPembelian = sqliteTable(
  "local_detail_pembelian",
  {
    id: text("id").primaryKey(),
    pembelianId: text("pembelian_id")
      .notNull()
      .references(() => localPembelian.id, { onDelete: "restrict" }),
    barangId: text("barang_id").notNull(),
    kodeSku: text("kode_sku").notNull(),
    namaBarang: text("nama_barang").notNull(),
    satuan: text("satuan").notNull(),
    jumlah: real("jumlah").notNull(),
    hargaBeliSatuan: integer("harga_beli_satuan").notNull(),
    hargaBeliSebelumnya: integer("harga_beli_sebelumnya"),
    hargaJualSaatItu: integer("harga_jual_saat_itu").notNull(),
    isMarginTipis: integer("is_margin_tipis", { mode: "boolean" }).notNull().default(false),
    subtotal: integer("subtotal").notNull(),
  },
  (t) => [index("idx_local_detail_pembelian_parent").on(t.pembelianId)],
);

export const localStokOpname = sqliteTable(
  "local_stok_opname",
  {
    id: text("id").primaryKey(),
    kopdesId: text("kopdes_id").notNull(),
    barangId: text("barang_id").notNull(),
    kodeSku: text("kode_sku").notNull(),
    namaBarang: text("nama_barang").notNull(),
    satuan: text("satuan").notNull(),
    stokSistem: real("stok_sistem").notNull(),
    stokFisik: real("stok_fisik").notNull(),
    selisih: real("selisih").notNull(),
    alasan: text("alasan").notNull(),
    dibuatOleh: text("dibuat_oleh").notNull(),
    waktu: text("waktu").notNull(),
    statusSinkron: text("status_sinkron").notNull().default("MENUNGGU_SINKRON"),
    syncError: text("sync_error"),
  },
  (t) => [index("idx_local_opname_waktu").on(t.waktu)],
);

// Antrean FIFO Outbox (DATABASE_SCHEMA.md §6)
export const syncOutbox = sqliteTable(
  "sync_outbox",
  {
    seq: integer("seq").primaryKey({ autoIncrement: true }),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    payloadJson: text("payload_json").notNull(),
    status: text("status").notNull().default("MENUNGGU_SINKRON"),
    retryCount: integer("retry_count").notNull().default(0),
    nextRetryAt: integer("next_retry_at"),
    lastError: text("last_error"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("idx_sync_outbox_status_seq").on(t.status, t.seq)],
);

// Antrean upload foto nota terpisah agar gagal foto tidak menghambat data pembelian (FR-POS-11)
export const photoUploadQueue = sqliteTable(
  "photo_upload_queue",
  {
    id: text("id").primaryKey(),
    pembelianId: text("pembelian_id").notNull(),
    localFileUri: text("local_file_uri").notNull(),
    originalFilename: text("original_filename").notNull().default("nota.jpg"),
    mimeType: text("mime_type").notNull().default("image/jpeg"),
    sizeBytes: integer("size_bytes").notNull().default(0),
    status: text("status").notNull().default("MENUNGGU_SINKRON"),
    retryCount: integer("retry_count").notNull().default(0),
    nextRetryAt: integer("next_retry_at"),
    lastError: text("last_error"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    index("idx_photo_queue_status").on(t.status, t.createdAt),
    index("idx_photo_queue_pembelian").on(t.pembelianId),
  ],
);

export const localSchema = {
  localKopdesProfile,
  localBarang,
  localPromoBarang,
  localPemasok,
  localCounters,
  localSesiKasir,
  localPenjualan,
  localDetailPenjualan,
  localPembelian,
  localDetailPembelian,
  localStokOpname,
  syncOutbox,
  photoUploadQueue,
};
