CREATE TYPE "public"."entity_status" AS ENUM('AKTIF', 'NONAKTIF');--> statement-breakpoint
CREATE TYPE "public"."jenis_anomali" AS ENUM('HARGA_PASAR', 'HARGA_HET', 'OVER_BUDGET', 'PENGELUARAN_LUAR_RAB', 'PENGELUARAN_BERULANG', 'TRANSAKSI_BESAR', 'TANPA_BUKTI', 'BUKTI_TIDAK_VALID', 'OVERRIDE_HARGA_BERULANG', 'STOK_NEGATIF', 'SELISIH_OPNAME', 'MARGIN_TIPIS');--> statement-breakpoint
CREATE TYPE "public"."jenis_bukti" AS ENUM('NOTA', 'INVOICE', 'BUKTI_BAYAR');--> statement-breakpoint
CREATE TYPE "public"."jenis_harga_ref" AS ENUM('PASAR_PIHPS', 'HARGA_ACUAN_HET');--> statement-breakpoint
CREATE TYPE "public"."jenis_mutasi" AS ENUM('PENJUALAN', 'VOID_PENJUALAN', 'PEMBELIAN', 'KOREKSI_PEMBELIAN', 'OPNAME_MASUK', 'OPNAME_KELUAR', 'PENYESUAIAN_MANUAL');--> statement-breakpoint
CREATE TYPE "public"."jenis_promo" AS ENUM('DISKON_NOMINAL', 'DISKON_PERSEN', 'HARGA_SPESIAL', 'GROSIR_BERTINGKAT');--> statement-breakpoint
CREATE TYPE "public"."job_status" AS ENUM('RUNNING', 'SUCCESS', 'PARTIAL', 'FAILED');--> statement-breakpoint
CREATE TYPE "public"."kategori_kepatuhan" AS ENUM('PATUH', 'CUKUP', 'PERLU_PEMBINAAN');--> statement-breakpoint
CREATE TYPE "public"."kategori_kritik" AS ENUM('HARGA', 'KUALITAS_BARANG', 'PELAYANAN', 'STOK', 'LAINNYA');--> statement-breakpoint
CREATE TYPE "public"."kategori_pengeluaran" AS ENUM('PEMBELIAN_BARANG', 'OPERASIONAL', 'TRANSPORTASI', 'GAJI', 'LAIN_LAIN');--> statement-breakpoint
CREATE TYPE "public"."metode_bayar" AS ENUM('TUNAI', 'QRIS_STATIS');--> statement-breakpoint
CREATE TYPE "public"."scope_level" AS ENUM('NASIONAL', 'PROVINSI', 'KAB_KOTA');--> statement-breakpoint
CREATE TYPE "public"."status_anomali" AS ENUM('BARU', 'DITINJAU', 'DALAM_PEMERIKSAAN', 'SELESAI_DIBENARKAN', 'SELESAI_TERBUKTI');--> statement-breakpoint
CREATE TYPE "public"."status_bukti" AS ENUM('LENGKAP', 'MENUNGGU_UNGGAH', 'TANPA_BUKTI');--> statement-breakpoint
CREATE TYPE "public"."status_kewajaran" AS ENUM('NORMAL', 'PERLU_PERHATIAN', 'ANOMALI', 'BELUM_ADA_PEMBANDING');--> statement-breakpoint
CREATE TYPE "public"."status_kritik" AS ENUM('BARU', 'DITINJAU', 'SELESAI');--> statement-breakpoint
CREATE TYPE "public"."status_penjualan" AS ENUM('NORMAL', 'VOID');--> statement-breakpoint
CREATE TYPE "public"."status_sesi" AS ENUM('TERBUKA', 'DITUTUP');--> statement-breakpoint
CREATE TYPE "public"."status_verifikasi" AS ENUM('BELUM_DIVERIFIKASI', 'VALID', 'TIDAK_VALID', 'PERLU_KLARIFIKASI');--> statement-breakpoint
CREATE TYPE "public"."sumber_bayar" AS ENUM('TRANSFER_PUSAT', 'LACI_KASIR');--> statement-breakpoint
CREATE TYPE "public"."sumber_pemasukan" AS ENUM('PENJUALAN_POS', 'SIMPANAN_ANGGOTA', 'MODAL_HIBAH', 'LAINNYA');--> statement-breakpoint
CREATE TYPE "public"."tingkat_keparahan" AS ENUM('RENDAH', 'SEDANG', 'TINGGI');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('KASIR', 'PENGURUS', 'PEMERINTAH', 'ADMINISTRATOR');--> statement-breakpoint
CREATE TYPE "public"."zona_waktu_enum" AS ENUM('Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura');--> statement-breakpoint
CREATE TABLE "kopdes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"kode" varchar(16) NOT NULL,
	"slug" varchar(100) NOT NULL,
	"nama" varchar(160) NOT NULL,
	"alamat" text NOT NULL,
	"desa_kelurahan" varchar(100) NOT NULL,
	"kecamatan" varchar(100) NOT NULL,
	"kab_kota_kode" varchar(16) NOT NULL,
	"kab_kota_nama" varchar(100) NOT NULL,
	"provinsi_kode" varchar(16) NOT NULL,
	"provinsi_nama" varchar(100) NOT NULL,
	"zona_waktu" "zona_waktu_enum" DEFAULT 'Asia/Jakarta' NOT NULL,
	"qris_image_path" varchar(255),
	"qris_nmid" varchar(64),
	"telepon" varchar(32),
	"status" "entity_status" DEFAULT 'AKTIF' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "kopdes_kode_unique" UNIQUE("kode"),
	CONSTRAINT "kopdes_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "pengguna" (
	"id" uuid PRIMARY KEY NOT NULL,
	"nama" varchar(120) NOT NULL,
	"username" varchar(64) NOT NULL,
	"password_hash" text NOT NULL,
	"peran" "user_role" NOT NULL,
	"kopdes_id" uuid,
	"scope_level" "scope_level",
	"scope_region_code" varchar(16),
	"instansi" varchar(160),
	"no_surat_tugas" varchar(100),
	"no_hp" varchar(32),
	"wajib_ganti_sandi" boolean DEFAULT false NOT NULL,
	"status" "entity_status" DEFAULT 'AKTIF' NOT NULL,
	"last_login_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pengguna_username_unique" UNIQUE("username"),
	CONSTRAINT "chk_pengguna_kopdes_role" CHECK ((("pengguna"."peran" IN ('KASIR', 'PENGURUS')) = ("pengguna"."kopdes_id" IS NOT NULL))),
	CONSTRAINT "chk_pengguna_pemerintah_scope" CHECK ((("pengguna"."peran" = 'PEMERINTAH') = ("pengguna"."scope_level" IS NOT NULL AND "pengguna"."scope_region_code" IS NOT NULL)))
);
--> statement-breakpoint
CREATE TABLE "perangkat_pos" (
	"id" uuid PRIMARY KEY NOT NULL,
	"kopdes_id" uuid NOT NULL,
	"kode_perangkat" varchar(12) NOT NULL,
	"nama" varchar(80) NOT NULL,
	"device_fingerprint" varchar(128),
	"status" "entity_status" DEFAULT 'AKTIF' NOT NULL,
	"last_sync_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_perangkat_kopdes_kode" UNIQUE("kopdes_id","kode_perangkat")
);
--> statement-breakpoint
CREATE TABLE "refresh_tokens" (
	"id" uuid PRIMARY KEY NOT NULL,
	"pengguna_id" uuid NOT NULL,
	"family_id" uuid NOT NULL,
	"token_hash" char(64) NOT NULL,
	"client_type" varchar(16) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"replaced_by_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "refresh_tokens_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "chk_refresh_client_type" CHECK ("refresh_tokens"."client_type" IN ('WEB', 'POS_MOBILE'))
);
--> statement-breakpoint
CREATE TABLE "wilayah" (
	"kode" varchar(16) PRIMARY KEY NOT NULL,
	"nama" varchar(120) NOT NULL,
	"level" "scope_level" NOT NULL,
	"parent_kode" varchar(16)
);
--> statement-breakpoint
CREATE TABLE "barang" (
	"id" uuid PRIMARY KEY NOT NULL,
	"kopdes_id" uuid NOT NULL,
	"kode_sku" varchar(40) NOT NULL,
	"barcode" varchar(64),
	"nama" varchar(160) NOT NULL,
	"kategori" varchar(64) NOT NULL,
	"satuan" varchar(24) NOT NULL,
	"faktor_konversi_satuan" numeric(12, 4) DEFAULT '1.0000' NOT NULL,
	"harga_beli" bigint NOT NULL,
	"harga_jual" bigint NOT NULL,
	"teregulasi" boolean DEFAULT false NOT NULL,
	"kena_ppn" boolean DEFAULT false NOT NULL,
	"tarif_ppn_persen" numeric(5, 2) DEFAULT '0.00' NOT NULL,
	"stok_minimum" numeric(12, 3) DEFAULT '5.000' NOT NULL,
	"komoditas_referensi_id" uuid,
	"foto_url" varchar(255),
	"is_quick_sku" boolean DEFAULT false NOT NULL,
	"aktif" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_barang_kopdes_sku" UNIQUE("kopdes_id","kode_sku"),
	CONSTRAINT "chk_barang_harga_beli" CHECK ("barang"."harga_beli" >= 0),
	CONSTRAINT "chk_barang_harga_jual" CHECK ("barang"."harga_jual" > 0),
	CONSTRAINT "chk_barang_konversi" CHECK ("barang"."faktor_konversi_satuan" > 0)
);
--> statement-breakpoint
CREATE TABLE "komoditas_referensi" (
	"id" uuid PRIMARY KEY NOT NULL,
	"kode" varchar(32) NOT NULL,
	"nama_baku" varchar(120) NOT NULL,
	"kategori" varchar(64) NOT NULL,
	"satuan_baku" varchar(24) NOT NULL,
	"kode_pihps" varchar(64),
	"kode_harga_acuan" varchar(64),
	"is_komoditas_teregulasi_default" boolean DEFAULT false NOT NULL,
	"aktif" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "komoditas_referensi_kode_unique" UNIQUE("kode")
);
--> statement-breakpoint
CREATE TABLE "mutasi_stok" (
	"id" uuid PRIMARY KEY NOT NULL,
	"kopdes_id" uuid NOT NULL,
	"barang_id" uuid NOT NULL,
	"jenis" "jenis_mutasi" NOT NULL,
	"jumlah_delta" numeric(12, 3) NOT NULL,
	"saldo_sesudah" numeric(12, 3) NOT NULL,
	"referensi_tipe" varchar(32) NOT NULL,
	"referensi_id" uuid NOT NULL,
	"alasan" text,
	"dibuat_oleh" uuid NOT NULL,
	"waktu" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pemasok" (
	"id" uuid PRIMARY KEY NOT NULL,
	"kopdes_id" uuid NOT NULL,
	"kode" varchar(24) NOT NULL,
	"nama" varchar(160) NOT NULL,
	"kontak" varchar(64),
	"alamat" text,
	"terverifikasi" boolean DEFAULT true NOT NULL,
	"aktif" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_pemasok_kopdes_kode" UNIQUE("kopdes_id","kode")
);
--> statement-breakpoint
CREATE TABLE "promo_barang" (
	"id" uuid PRIMARY KEY NOT NULL,
	"kopdes_id" uuid NOT NULL,
	"barang_id" uuid NOT NULL,
	"nama_label" varchar(80) NOT NULL,
	"jenis" "jenis_promo" NOT NULL,
	"min_qty" numeric(12, 3) DEFAULT '1.000' NOT NULL,
	"nilai" bigint NOT NULL,
	"berlaku_mulai" timestamp with time zone NOT NULL,
	"berlaku_selesai" timestamp with time zone,
	"aktif" boolean DEFAULT true NOT NULL,
	"dibuat_oleh" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_promo_nilai" CHECK ("promo_barang"."nilai" > 0),
	CONSTRAINT "chk_promo_min_qty" CHECK ("promo_barang"."min_qty" > 0)
);
--> statement-breakpoint
CREATE TABLE "riwayat_harga_barang" (
	"id" uuid PRIMARY KEY NOT NULL,
	"barang_id" uuid NOT NULL,
	"kopdes_id" uuid NOT NULL,
	"harga_lama" bigint NOT NULL,
	"harga_baru" bigint NOT NULL,
	"alasan" text,
	"diubah_oleh" uuid NOT NULL,
	"waktu" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stok" (
	"barang_id" uuid PRIMARY KEY NOT NULL,
	"kopdes_id" uuid NOT NULL,
	"saldo" numeric(12, 3) DEFAULT '0.000' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stok_opname" (
	"id" uuid PRIMARY KEY NOT NULL,
	"kopdes_id" uuid NOT NULL,
	"barang_id" uuid NOT NULL,
	"stok_sistem" numeric(12, 3) NOT NULL,
	"stok_fisik" numeric(12, 3) NOT NULL,
	"selisih" numeric(12, 3) NOT NULL,
	"alasan" text NOT NULL,
	"dibuat_oleh" uuid NOT NULL,
	"waktu" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "detail_pembelian" (
	"id" uuid PRIMARY KEY NOT NULL,
	"pembelian_id" uuid NOT NULL,
	"barang_id" uuid NOT NULL,
	"jumlah" numeric(12, 3) NOT NULL,
	"harga_beli_satuan" bigint NOT NULL,
	"harga_beli_sebelumnya" bigint,
	"harga_jual_saat_itu" bigint NOT NULL,
	"is_margin_tipis" boolean DEFAULT false NOT NULL,
	"subtotal" bigint NOT NULL,
	CONSTRAINT "chk_detail_pembelian_jumlah" CHECK ("detail_pembelian"."jumlah" > 0),
	CONSTRAINT "chk_detail_pembelian_harga" CHECK ("detail_pembelian"."harga_beli_satuan" >= 0)
);
--> statement-breakpoint
CREATE TABLE "detail_penjualan" (
	"id" uuid PRIMARY KEY NOT NULL,
	"transaksi_id" uuid NOT NULL,
	"barang_id" uuid NOT NULL,
	"kode_sku_snapshot" varchar(40) NOT NULL,
	"nama_barang_snapshot" varchar(160) NOT NULL,
	"satuan_snapshot" varchar(24) NOT NULL,
	"teregulasi_snapshot" boolean NOT NULL,
	"jumlah" numeric(12, 3) NOT NULL,
	"harga_standar" bigint NOT NULL,
	"promo_id" uuid,
	"promo_label_snapshot" varchar(80),
	"diskon_satuan" bigint DEFAULT 0 NOT NULL,
	"harga_jual_snapshot" bigint NOT NULL,
	"tarif_ppn_persen" numeric(5, 2) DEFAULT '0.00' NOT NULL,
	"nominal_ppn" bigint DEFAULT 0 NOT NULL,
	"subtotal" bigint NOT NULL,
	"is_override" boolean DEFAULT false NOT NULL,
	"alasan_override" text,
	CONSTRAINT "chk_detail_penjualan_jumlah" CHECK ("detail_penjualan"."jumlah" > 0),
	CONSTRAINT "chk_detail_het_no_override" CHECK (NOT ("detail_penjualan"."teregulasi_snapshot" AND "detail_penjualan"."is_override")),
	CONSTRAINT "chk_detail_override_alasan" CHECK (NOT "detail_penjualan"."is_override" OR ("detail_penjualan"."alasan_override" IS NOT NULL AND length(trim("detail_penjualan"."alasan_override")) >= 5))
);
--> statement-breakpoint
CREATE TABLE "pembelian" (
	"id" uuid PRIMARY KEY NOT NULL,
	"nomor_pembelian" varchar(48) NOT NULL,
	"kopdes_id" uuid NOT NULL,
	"pemasok_id" uuid NOT NULL,
	"kasir_id" uuid NOT NULL,
	"perangkat_id" uuid NOT NULL,
	"sesi_kasir_id" uuid,
	"nomor_nota_pemasok" varchar(80),
	"waktu_pembelian" timestamp with time zone NOT NULL,
	"total" bigint NOT NULL,
	"sumber_bayar" "sumber_bayar" DEFAULT 'TRANSFER_PUSAT' NOT NULL,
	"status_bukti" "status_bukti" DEFAULT 'MENUNGGU_UNGGAH' NOT NULL,
	"catatan" text,
	"created_offline" boolean DEFAULT false NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pembelian_nomor_pembelian_unique" UNIQUE("nomor_pembelian"),
	CONSTRAINT "chk_pembelian_total" CHECK ("pembelian"."total" > 0)
);
--> statement-breakpoint
CREATE TABLE "sesi_kasir" (
	"id" uuid PRIMARY KEY NOT NULL,
	"kopdes_id" uuid NOT NULL,
	"kasir_id" uuid NOT NULL,
	"perangkat_id" uuid NOT NULL,
	"waktu_buka" timestamp with time zone NOT NULL,
	"waktu_tutup" timestamp with time zone,
	"modal_awal" bigint DEFAULT 0 NOT NULL,
	"total_tunai_penjualan" bigint DEFAULT 0 NOT NULL,
	"total_qris_penjualan" bigint DEFAULT 0 NOT NULL,
	"total_pembelian_laci" bigint DEFAULT 0 NOT NULL,
	"kas_ekspektasi" bigint DEFAULT 0 NOT NULL,
	"kas_aktual" bigint,
	"selisih_kas" bigint,
	"catatan" text,
	"status" "status_sesi" DEFAULT 'TERBUKA' NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "transaksi_penjualan" (
	"id" uuid PRIMARY KEY NOT NULL,
	"nomor_transaksi" varchar(48) NOT NULL,
	"kopdes_id" uuid NOT NULL,
	"kasir_id" uuid NOT NULL,
	"perangkat_id" uuid NOT NULL,
	"sesi_kasir_id" uuid,
	"waktu_transaksi" timestamp with time zone NOT NULL,
	"subtotal_normal" bigint NOT NULL,
	"total_diskon" bigint DEFAULT 0 NOT NULL,
	"total_ppn" bigint DEFAULT 0 NOT NULL,
	"total" bigint NOT NULL,
	"metode_bayar" "metode_bayar" NOT NULL,
	"uang_diterima" bigint NOT NULL,
	"kembalian" bigint DEFAULT 0 NOT NULL,
	"referensi_pembayaran" varchar(100),
	"has_override" boolean DEFAULT false NOT NULL,
	"status" "status_penjualan" DEFAULT 'NORMAL' NOT NULL,
	"void_alasan" text,
	"void_oleh" uuid,
	"void_waktu" timestamp with time zone,
	"created_offline" boolean DEFAULT false NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "transaksi_penjualan_nomor_transaksi_unique" UNIQUE("nomor_transaksi"),
	CONSTRAINT "chk_penjualan_total" CHECK ("transaksi_penjualan"."total" >= 0),
	CONSTRAINT "chk_penjualan_uang_diterima" CHECK ("transaksi_penjualan"."uang_diterima" >= "transaksi_penjualan"."total"),
	CONSTRAINT "chk_penjualan_void_alasan" CHECK ("transaksi_penjualan"."status" = 'NORMAL' OR ("transaksi_penjualan"."void_alasan" IS NOT NULL AND length(trim("transaksi_penjualan"."void_alasan")) >= 5))
);
--> statement-breakpoint
CREATE TABLE "anggaran" (
	"id" uuid PRIMARY KEY NOT NULL,
	"kopdes_id" uuid NOT NULL,
	"periode" char(7) NOT NULL,
	"kategori" "kategori_pengeluaran" NOT NULL,
	"nominal" bigint NOT NULL,
	"catatan" text,
	"dibuat_oleh" uuid NOT NULL,
	"terkunci" boolean DEFAULT false NOT NULL,
	"dikunci_oleh" uuid,
	"dikunci_pada" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_anggaran_kopdes_periode_kat" UNIQUE("kopdes_id","periode","kategori"),
	CONSTRAINT "chk_anggaran_periode" CHECK ("anggaran"."periode" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
	CONSTRAINT "chk_anggaran_nominal" CHECK ("anggaran"."nominal" >= 0)
);
--> statement-breakpoint
CREATE TABLE "bukti_transaksi" (
	"id" uuid PRIMARY KEY NOT NULL,
	"kopdes_id" uuid NOT NULL,
	"pengeluaran_id" uuid,
	"pembelian_id" uuid,
	"jenis" "jenis_bukti" NOT NULL,
	"storage_path" varchar(255) NOT NULL,
	"original_filename" varchar(255) NOT NULL,
	"mime_type" varchar(64) NOT NULL,
	"size_bytes" integer NOT NULL,
	"sha256_checksum" char(64) NOT NULL,
	"status_verifikasi" "status_verifikasi" DEFAULT 'BELUM_DIVERIFIKASI' NOT NULL,
	"diverifikasi_oleh" uuid,
	"catatan_verifikasi" text,
	"waktu_verifikasi" timestamp with time zone,
	"diunggah_oleh" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_bukti_size" CHECK ("bukti_transaksi"."size_bytes" > 0 AND "bukti_transaksi"."size_bytes" <= 5242880),
	CONSTRAINT "chk_bukti_parent" CHECK (("bukti_transaksi"."pengeluaran_id" IS NOT NULL OR "bukti_transaksi"."pembelian_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "indikator_kepatuhan" (
	"id" uuid PRIMARY KEY NOT NULL,
	"kopdes_id" uuid NOT NULL,
	"periode" char(7) NOT NULL,
	"skor_total" numeric(6, 2) NOT NULL,
	"kategori" "kategori_kepatuhan" NOT NULL,
	"skor_bukti" numeric(6, 2) NOT NULL,
	"skor_sinkron" numeric(6, 2) NOT NULL,
	"skor_anomali" numeric(6, 2) NOT NULL,
	"skor_rab" numeric(6, 2) NOT NULL,
	"bobot_snapshot" jsonb NOT NULL,
	"detail_komponen" jsonb NOT NULL,
	"dihitung_pada" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_kepatuhan_kopdes_periode" UNIQUE("kopdes_id","periode"),
	CONSTRAINT "chk_kepatuhan_periode" CHECK ("indikator_kepatuhan"."periode" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$')
);
--> statement-breakpoint
CREATE TABLE "pemasukan" (
	"id" uuid PRIMARY KEY NOT NULL,
	"kopdes_id" uuid NOT NULL,
	"sumber" "sumber_pemasukan" NOT NULL,
	"nominal" bigint NOT NULL,
	"tanggal" date NOT NULL,
	"keterangan" text NOT NULL,
	"transaksi_penjualan_id" uuid,
	"entri_koreksi" boolean DEFAULT false NOT NULL,
	"referensi_koreksi_id" uuid,
	"alasan_koreksi" text,
	"dibuat_oleh" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_pemasukan_nominal" CHECK ("pemasukan"."entri_koreksi" OR "pemasukan"."nominal" > 0),
	CONSTRAINT "chk_pemasukan_koreksi_alasan" CHECK (NOT "pemasukan"."entri_koreksi" OR ("pemasukan"."alasan_koreksi" IS NOT NULL AND length(trim("pemasukan"."alasan_koreksi")) >= 5))
);
--> statement-breakpoint
CREATE TABLE "pengeluaran" (
	"id" uuid PRIMARY KEY NOT NULL,
	"kopdes_id" uuid NOT NULL,
	"kategori" "kategori_pengeluaran" NOT NULL,
	"nominal" bigint NOT NULL,
	"tanggal" date NOT NULL,
	"penerima" varchar(160),
	"keterangan" text NOT NULL,
	"sumber_bayar" "sumber_bayar" DEFAULT 'TRANSFER_PUSAT' NOT NULL,
	"status_bukti" "status_bukti" DEFAULT 'TANPA_BUKTI' NOT NULL,
	"pembelian_id" uuid,
	"entri_koreksi" boolean DEFAULT false NOT NULL,
	"referensi_koreksi_id" uuid,
	"alasan_koreksi" text,
	"dibuat_oleh" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_pengeluaran_nominal" CHECK ("pengeluaran"."entri_koreksi" OR "pengeluaran"."nominal" > 0),
	CONSTRAINT "chk_pengeluaran_koreksi_alasan" CHECK (NOT "pengeluaran"."entri_koreksi" OR ("pengeluaran"."alasan_koreksi" IS NOT NULL AND length(trim("pengeluaran"."alasan_koreksi")) >= 5))
);
--> statement-breakpoint
CREATE TABLE "rekap_keuangan" (
	"id" uuid PRIMARY KEY NOT NULL,
	"kopdes_id" uuid NOT NULL,
	"periode" char(7) NOT NULL,
	"total_pemasukan" bigint DEFAULT 0 NOT NULL,
	"total_pengeluaran" bigint DEFAULT 0 NOT NULL,
	"total_anggaran" bigint DEFAULT 0 NOT NULL,
	"saldo_periode" bigint DEFAULT 0 NOT NULL,
	"saldo_kumulatif" bigint DEFAULT 0 NOT NULL,
	"realisasi_persen" numeric(6, 2),
	"rincian_kategori" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"data_lengkap" boolean DEFAULT true NOT NULL,
	"dihitung_pada" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_rekap_kopdes_periode" UNIQUE("kopdes_id","periode"),
	CONSTRAINT "chk_rekap_periode" CHECK ("rekap_keuangan"."periode" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$')
);
--> statement-breakpoint
CREATE TABLE "harga_referensi" (
	"id" uuid PRIMARY KEY NOT NULL,
	"komoditas_id" uuid NOT NULL,
	"jenis" "jenis_harga_ref" NOT NULL,
	"wilayah_kode" varchar(16) NOT NULL,
	"tanggal" date NOT NULL,
	"berlaku_selesai" date,
	"harga" bigint NOT NULL,
	"sumber" varchar(120) NOT NULL,
	"no_regulasi" varchar(100),
	"sumber_url" text,
	"diverifikasi_oleh" uuid,
	"waktu_ambil" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_harga_ref_entry" UNIQUE("komoditas_id","jenis","wilayah_kode","tanggal","sumber"),
	CONSTRAINT "chk_harga_ref_positif" CHECK ("harga_referensi"."harga" > 0)
);
--> statement-breakpoint
CREATE TABLE "job_execution_log" (
	"id" uuid PRIMARY KEY NOT NULL,
	"job_name" varchar(64) NOT NULL,
	"adapter_name" varchar(48),
	"triggered_by" varchar(16) NOT NULL,
	"triggered_by_user_id" uuid,
	"status" "job_status" NOT NULL,
	"records_fetched" integer DEFAULT 0 NOT NULL,
	"records_saved" integer DEFAULT 0 NOT NULL,
	"records_failed" integer DEFAULT 0 NOT NULL,
	"error_message" text,
	"metadata" jsonb,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "chk_job_triggered_by" CHECK ("job_execution_log"."triggered_by" IN ('SCHEDULE', 'MANUAL'))
);
--> statement-breakpoint
CREATE TABLE "perbandingan_harga" (
	"id" uuid PRIMARY KEY NOT NULL,
	"kopdes_id" uuid NOT NULL,
	"barang_id" uuid NOT NULL,
	"komoditas_id" uuid,
	"tanggal" date NOT NULL,
	"harga_kopdes_asli" bigint NOT NULL,
	"harga_kopdes_baku" bigint NOT NULL,
	"harga_pasar_id" uuid,
	"harga_pasar" bigint,
	"harga_acuan_id" uuid,
	"harga_acuan" bigint,
	"selisih_pasar_nominal" bigint,
	"selisih_pasar_persen" numeric(6, 2),
	"selisih_acuan_nominal" bigint,
	"selisih_acuan_persen" numeric(6, 2),
	"status_kewajaran" "status_kewajaran" NOT NULL,
	"is_stale" boolean DEFAULT false NOT NULL,
	"waktu_pembaruan" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_perbandingan_barang_tanggal" UNIQUE("barang_id","tanggal")
);
--> statement-breakpoint
CREATE TABLE "anomali" (
	"id" uuid PRIMARY KEY NOT NULL,
	"dedup_key" varchar(160) NOT NULL,
	"kopdes_id" uuid NOT NULL,
	"jenis" "jenis_anomali" NOT NULL,
	"keparahan" "tingkat_keparahan" NOT NULL,
	"referensi_tipe" varchar(32) NOT NULL,
	"referensi_id" uuid NOT NULL,
	"judul" varchar(200) NOT NULL,
	"nilai_terukur" numeric(18, 2),
	"nilai_pembanding" numeric(18, 2),
	"keandalan_rendah" boolean DEFAULT false NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" "status_anomali" DEFAULT 'BARU' NOT NULL,
	"kesimpulan_akhir" text,
	"ditutup_oleh" uuid,
	"ditutup_pada" timestamp with time zone,
	"waktu_deteksi" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "anomali_dedup_key_unique" UNIQUE("dedup_key"),
	CONSTRAINT "chk_anomali_kesimpulan" CHECK ("anomali"."status" NOT IN ('SELESAI_DIBENARKAN', 'SELESAI_TERBUKTI') OR ("anomali"."kesimpulan_akhir" IS NOT NULL AND length(trim("anomali"."kesimpulan_akhir")) >= 10))
);
--> statement-breakpoint
CREATE TABLE "audit_trail" (
	"id" uuid PRIMARY KEY NOT NULL,
	"pengguna_id" uuid,
	"peran" varchar(24),
	"kopdes_id" uuid,
	"aksi" varchar(32) NOT NULL,
	"objek_tipe" varchar(48) NOT NULL,
	"objek_id" varchar(64),
	"nilai_sebelum" jsonb,
	"nilai_sesudah" jsonb,
	"request_id" varchar(64),
	"ip_address" varchar(64),
	"user_agent" text,
	"waktu" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "konfigurasi_ambang" (
	"id" uuid PRIMARY KEY NOT NULL,
	"scope_level" "scope_level" NOT NULL,
	"wilayah_kode" varchar(16) NOT NULL,
	"kategori_komoditas" varchar(64) DEFAULT '*' NOT NULL,
	"ambang_harga_perhatian_persen" numeric(6, 2) DEFAULT '10.00' NOT NULL,
	"ambang_harga_anomali_persen" numeric(6, 2) DEFAULT '20.00' NOT NULL,
	"ambang_harga_tinggi_persen" numeric(6, 2) DEFAULT '35.00' NOT NULL,
	"toleransi_harga_acuan_persen" numeric(6, 2),
	"batas_usang_hari" integer DEFAULT 3 NOT NULL,
	"ambang_besar_persen_rab" numeric(6, 2) DEFAULT '20.00' NOT NULL,
	"ambang_besar_nominal" bigint DEFAULT 5000000 NOT NULL,
	"berulang_min_count" integer DEFAULT 3 NOT NULL,
	"berulang_window_hari" integer DEFAULT 7 NOT NULL,
	"berulang_toleransi_persen" numeric(6, 2) DEFAULT '5.00' NOT NULL,
	"margin_tipis_persen" numeric(6, 2) DEFAULT '5.00' NOT NULL,
	"margin_tipis_nominal" bigint DEFAULT 500 NOT NULL,
	"bobot_kepatuhan" jsonb,
	"alasan_perubahan" text NOT NULL,
	"diubah_oleh" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_konfigurasi_ambang_scope" UNIQUE("scope_level","wilayah_kode","kategori_komoditas"),
	CONSTRAINT "chk_ambang_het_nasional_only" CHECK ("konfigurasi_ambang"."scope_level" = 'NASIONAL' OR ("konfigurasi_ambang"."toleransi_harga_acuan_persen" IS NULL AND "konfigurasi_ambang"."bobot_kepatuhan" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "kritik_saran" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tracking_code" varchar(24) NOT NULL,
	"kopdes_id" uuid NOT NULL,
	"kategori" "kategori_kritik" NOT NULL,
	"pesan" text NOT NULL,
	"nama_pelapor" varchar(120),
	"kontak_pelapor" varchar(120),
	"ip_hash" char(64),
	"status" "status_kritik" DEFAULT 'BARU' NOT NULL,
	"tanggapan" text,
	"ditanggapi_oleh" uuid,
	"waktu_tanggapan" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "kritik_saran_tracking_code_unique" UNIQUE("tracking_code"),
	CONSTRAINT "chk_kritik_pesan_len" CHECK (length(trim("kritik_saran"."pesan")) >= 10 AND length("kritik_saran"."pesan") <= 2000)
);
--> statement-breakpoint
CREATE TABLE "notifikasi" (
	"id" uuid PRIMARY KEY NOT NULL,
	"pengguna_id" uuid NOT NULL,
	"kopdes_id" uuid,
	"anomali_id" uuid,
	"tipe" varchar(32) NOT NULL,
	"judul" varchar(160) NOT NULL,
	"pesan" text NOT NULL,
	"dibaca" boolean DEFAULT false NOT NULL,
	"dibaca_pada" timestamp with time zone,
	"waktu" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tindak_lanjut" (
	"id" uuid PRIMARY KEY NOT NULL,
	"anomali_id" uuid NOT NULL,
	"pengguna_id" uuid NOT NULL,
	"status_sebelum" "status_anomali" NOT NULL,
	"status_sesudah" "status_anomali" NOT NULL,
	"catatan" text NOT NULL,
	"lampiran_path" varchar(255),
	"lampiran_nama" varchar(255),
	"lampiran_mime" varchar(64),
	"waktu" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "kopdes" ADD CONSTRAINT "kopdes_kab_kota_kode_wilayah_kode_fk" FOREIGN KEY ("kab_kota_kode") REFERENCES "public"."wilayah"("kode") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kopdes" ADD CONSTRAINT "kopdes_provinsi_kode_wilayah_kode_fk" FOREIGN KEY ("provinsi_kode") REFERENCES "public"."wilayah"("kode") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pengguna" ADD CONSTRAINT "pengguna_kopdes_id_kopdes_id_fk" FOREIGN KEY ("kopdes_id") REFERENCES "public"."kopdes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pengguna" ADD CONSTRAINT "pengguna_scope_region_code_wilayah_kode_fk" FOREIGN KEY ("scope_region_code") REFERENCES "public"."wilayah"("kode") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "perangkat_pos" ADD CONSTRAINT "perangkat_pos_kopdes_id_kopdes_id_fk" FOREIGN KEY ("kopdes_id") REFERENCES "public"."kopdes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_pengguna_id_pengguna_id_fk" FOREIGN KEY ("pengguna_id") REFERENCES "public"."pengguna"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wilayah" ADD CONSTRAINT "wilayah_parent_kode_wilayah_kode_fk" FOREIGN KEY ("parent_kode") REFERENCES "public"."wilayah"("kode") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "barang" ADD CONSTRAINT "barang_kopdes_id_kopdes_id_fk" FOREIGN KEY ("kopdes_id") REFERENCES "public"."kopdes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "barang" ADD CONSTRAINT "barang_komoditas_referensi_id_komoditas_referensi_id_fk" FOREIGN KEY ("komoditas_referensi_id") REFERENCES "public"."komoditas_referensi"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mutasi_stok" ADD CONSTRAINT "mutasi_stok_kopdes_id_kopdes_id_fk" FOREIGN KEY ("kopdes_id") REFERENCES "public"."kopdes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mutasi_stok" ADD CONSTRAINT "mutasi_stok_barang_id_barang_id_fk" FOREIGN KEY ("barang_id") REFERENCES "public"."barang"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mutasi_stok" ADD CONSTRAINT "mutasi_stok_dibuat_oleh_pengguna_id_fk" FOREIGN KEY ("dibuat_oleh") REFERENCES "public"."pengguna"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pemasok" ADD CONSTRAINT "pemasok_kopdes_id_kopdes_id_fk" FOREIGN KEY ("kopdes_id") REFERENCES "public"."kopdes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promo_barang" ADD CONSTRAINT "promo_barang_kopdes_id_kopdes_id_fk" FOREIGN KEY ("kopdes_id") REFERENCES "public"."kopdes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promo_barang" ADD CONSTRAINT "promo_barang_barang_id_barang_id_fk" FOREIGN KEY ("barang_id") REFERENCES "public"."barang"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promo_barang" ADD CONSTRAINT "promo_barang_dibuat_oleh_pengguna_id_fk" FOREIGN KEY ("dibuat_oleh") REFERENCES "public"."pengguna"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "riwayat_harga_barang" ADD CONSTRAINT "riwayat_harga_barang_barang_id_barang_id_fk" FOREIGN KEY ("barang_id") REFERENCES "public"."barang"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "riwayat_harga_barang" ADD CONSTRAINT "riwayat_harga_barang_kopdes_id_kopdes_id_fk" FOREIGN KEY ("kopdes_id") REFERENCES "public"."kopdes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "riwayat_harga_barang" ADD CONSTRAINT "riwayat_harga_barang_diubah_oleh_pengguna_id_fk" FOREIGN KEY ("diubah_oleh") REFERENCES "public"."pengguna"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stok" ADD CONSTRAINT "stok_barang_id_barang_id_fk" FOREIGN KEY ("barang_id") REFERENCES "public"."barang"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stok" ADD CONSTRAINT "stok_kopdes_id_kopdes_id_fk" FOREIGN KEY ("kopdes_id") REFERENCES "public"."kopdes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stok_opname" ADD CONSTRAINT "stok_opname_kopdes_id_kopdes_id_fk" FOREIGN KEY ("kopdes_id") REFERENCES "public"."kopdes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stok_opname" ADD CONSTRAINT "stok_opname_barang_id_barang_id_fk" FOREIGN KEY ("barang_id") REFERENCES "public"."barang"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stok_opname" ADD CONSTRAINT "stok_opname_dibuat_oleh_pengguna_id_fk" FOREIGN KEY ("dibuat_oleh") REFERENCES "public"."pengguna"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "detail_pembelian" ADD CONSTRAINT "detail_pembelian_pembelian_id_pembelian_id_fk" FOREIGN KEY ("pembelian_id") REFERENCES "public"."pembelian"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "detail_pembelian" ADD CONSTRAINT "detail_pembelian_barang_id_barang_id_fk" FOREIGN KEY ("barang_id") REFERENCES "public"."barang"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "detail_penjualan" ADD CONSTRAINT "detail_penjualan_transaksi_id_transaksi_penjualan_id_fk" FOREIGN KEY ("transaksi_id") REFERENCES "public"."transaksi_penjualan"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "detail_penjualan" ADD CONSTRAINT "detail_penjualan_barang_id_barang_id_fk" FOREIGN KEY ("barang_id") REFERENCES "public"."barang"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "detail_penjualan" ADD CONSTRAINT "detail_penjualan_promo_id_promo_barang_id_fk" FOREIGN KEY ("promo_id") REFERENCES "public"."promo_barang"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pembelian" ADD CONSTRAINT "pembelian_kopdes_id_kopdes_id_fk" FOREIGN KEY ("kopdes_id") REFERENCES "public"."kopdes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pembelian" ADD CONSTRAINT "pembelian_pemasok_id_pemasok_id_fk" FOREIGN KEY ("pemasok_id") REFERENCES "public"."pemasok"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pembelian" ADD CONSTRAINT "pembelian_kasir_id_pengguna_id_fk" FOREIGN KEY ("kasir_id") REFERENCES "public"."pengguna"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pembelian" ADD CONSTRAINT "pembelian_perangkat_id_perangkat_pos_id_fk" FOREIGN KEY ("perangkat_id") REFERENCES "public"."perangkat_pos"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pembelian" ADD CONSTRAINT "pembelian_sesi_kasir_id_sesi_kasir_id_fk" FOREIGN KEY ("sesi_kasir_id") REFERENCES "public"."sesi_kasir"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sesi_kasir" ADD CONSTRAINT "sesi_kasir_kopdes_id_kopdes_id_fk" FOREIGN KEY ("kopdes_id") REFERENCES "public"."kopdes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sesi_kasir" ADD CONSTRAINT "sesi_kasir_kasir_id_pengguna_id_fk" FOREIGN KEY ("kasir_id") REFERENCES "public"."pengguna"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sesi_kasir" ADD CONSTRAINT "sesi_kasir_perangkat_id_perangkat_pos_id_fk" FOREIGN KEY ("perangkat_id") REFERENCES "public"."perangkat_pos"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transaksi_penjualan" ADD CONSTRAINT "transaksi_penjualan_kopdes_id_kopdes_id_fk" FOREIGN KEY ("kopdes_id") REFERENCES "public"."kopdes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transaksi_penjualan" ADD CONSTRAINT "transaksi_penjualan_kasir_id_pengguna_id_fk" FOREIGN KEY ("kasir_id") REFERENCES "public"."pengguna"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transaksi_penjualan" ADD CONSTRAINT "transaksi_penjualan_perangkat_id_perangkat_pos_id_fk" FOREIGN KEY ("perangkat_id") REFERENCES "public"."perangkat_pos"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transaksi_penjualan" ADD CONSTRAINT "transaksi_penjualan_sesi_kasir_id_sesi_kasir_id_fk" FOREIGN KEY ("sesi_kasir_id") REFERENCES "public"."sesi_kasir"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transaksi_penjualan" ADD CONSTRAINT "transaksi_penjualan_void_oleh_pengguna_id_fk" FOREIGN KEY ("void_oleh") REFERENCES "public"."pengguna"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "anggaran" ADD CONSTRAINT "anggaran_kopdes_id_kopdes_id_fk" FOREIGN KEY ("kopdes_id") REFERENCES "public"."kopdes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "anggaran" ADD CONSTRAINT "anggaran_dibuat_oleh_pengguna_id_fk" FOREIGN KEY ("dibuat_oleh") REFERENCES "public"."pengguna"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "anggaran" ADD CONSTRAINT "anggaran_dikunci_oleh_pengguna_id_fk" FOREIGN KEY ("dikunci_oleh") REFERENCES "public"."pengguna"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bukti_transaksi" ADD CONSTRAINT "bukti_transaksi_kopdes_id_kopdes_id_fk" FOREIGN KEY ("kopdes_id") REFERENCES "public"."kopdes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bukti_transaksi" ADD CONSTRAINT "bukti_transaksi_pengeluaran_id_pengeluaran_id_fk" FOREIGN KEY ("pengeluaran_id") REFERENCES "public"."pengeluaran"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bukti_transaksi" ADD CONSTRAINT "bukti_transaksi_pembelian_id_pembelian_id_fk" FOREIGN KEY ("pembelian_id") REFERENCES "public"."pembelian"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bukti_transaksi" ADD CONSTRAINT "bukti_transaksi_diverifikasi_oleh_pengguna_id_fk" FOREIGN KEY ("diverifikasi_oleh") REFERENCES "public"."pengguna"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bukti_transaksi" ADD CONSTRAINT "bukti_transaksi_diunggah_oleh_pengguna_id_fk" FOREIGN KEY ("diunggah_oleh") REFERENCES "public"."pengguna"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "indikator_kepatuhan" ADD CONSTRAINT "indikator_kepatuhan_kopdes_id_kopdes_id_fk" FOREIGN KEY ("kopdes_id") REFERENCES "public"."kopdes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pemasukan" ADD CONSTRAINT "pemasukan_kopdes_id_kopdes_id_fk" FOREIGN KEY ("kopdes_id") REFERENCES "public"."kopdes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pemasukan" ADD CONSTRAINT "pemasukan_transaksi_penjualan_id_transaksi_penjualan_id_fk" FOREIGN KEY ("transaksi_penjualan_id") REFERENCES "public"."transaksi_penjualan"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pemasukan" ADD CONSTRAINT "pemasukan_referensi_koreksi_id_pemasukan_id_fk" FOREIGN KEY ("referensi_koreksi_id") REFERENCES "public"."pemasukan"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pemasukan" ADD CONSTRAINT "pemasukan_dibuat_oleh_pengguna_id_fk" FOREIGN KEY ("dibuat_oleh") REFERENCES "public"."pengguna"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pengeluaran" ADD CONSTRAINT "pengeluaran_kopdes_id_kopdes_id_fk" FOREIGN KEY ("kopdes_id") REFERENCES "public"."kopdes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pengeluaran" ADD CONSTRAINT "pengeluaran_pembelian_id_pembelian_id_fk" FOREIGN KEY ("pembelian_id") REFERENCES "public"."pembelian"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pengeluaran" ADD CONSTRAINT "pengeluaran_referensi_koreksi_id_pengeluaran_id_fk" FOREIGN KEY ("referensi_koreksi_id") REFERENCES "public"."pengeluaran"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pengeluaran" ADD CONSTRAINT "pengeluaran_dibuat_oleh_pengguna_id_fk" FOREIGN KEY ("dibuat_oleh") REFERENCES "public"."pengguna"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rekap_keuangan" ADD CONSTRAINT "rekap_keuangan_kopdes_id_kopdes_id_fk" FOREIGN KEY ("kopdes_id") REFERENCES "public"."kopdes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "harga_referensi" ADD CONSTRAINT "harga_referensi_komoditas_id_komoditas_referensi_id_fk" FOREIGN KEY ("komoditas_id") REFERENCES "public"."komoditas_referensi"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "harga_referensi" ADD CONSTRAINT "harga_referensi_wilayah_kode_wilayah_kode_fk" FOREIGN KEY ("wilayah_kode") REFERENCES "public"."wilayah"("kode") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "harga_referensi" ADD CONSTRAINT "harga_referensi_diverifikasi_oleh_pengguna_id_fk" FOREIGN KEY ("diverifikasi_oleh") REFERENCES "public"."pengguna"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_execution_log" ADD CONSTRAINT "job_execution_log_triggered_by_user_id_pengguna_id_fk" FOREIGN KEY ("triggered_by_user_id") REFERENCES "public"."pengguna"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "perbandingan_harga" ADD CONSTRAINT "perbandingan_harga_kopdes_id_kopdes_id_fk" FOREIGN KEY ("kopdes_id") REFERENCES "public"."kopdes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "perbandingan_harga" ADD CONSTRAINT "perbandingan_harga_barang_id_barang_id_fk" FOREIGN KEY ("barang_id") REFERENCES "public"."barang"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "perbandingan_harga" ADD CONSTRAINT "perbandingan_harga_komoditas_id_komoditas_referensi_id_fk" FOREIGN KEY ("komoditas_id") REFERENCES "public"."komoditas_referensi"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "perbandingan_harga" ADD CONSTRAINT "perbandingan_harga_harga_pasar_id_harga_referensi_id_fk" FOREIGN KEY ("harga_pasar_id") REFERENCES "public"."harga_referensi"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "perbandingan_harga" ADD CONSTRAINT "perbandingan_harga_harga_acuan_id_harga_referensi_id_fk" FOREIGN KEY ("harga_acuan_id") REFERENCES "public"."harga_referensi"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "anomali" ADD CONSTRAINT "anomali_kopdes_id_kopdes_id_fk" FOREIGN KEY ("kopdes_id") REFERENCES "public"."kopdes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "anomali" ADD CONSTRAINT "anomali_ditutup_oleh_pengguna_id_fk" FOREIGN KEY ("ditutup_oleh") REFERENCES "public"."pengguna"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_trail" ADD CONSTRAINT "audit_trail_pengguna_id_pengguna_id_fk" FOREIGN KEY ("pengguna_id") REFERENCES "public"."pengguna"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "konfigurasi_ambang" ADD CONSTRAINT "konfigurasi_ambang_wilayah_kode_wilayah_kode_fk" FOREIGN KEY ("wilayah_kode") REFERENCES "public"."wilayah"("kode") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "konfigurasi_ambang" ADD CONSTRAINT "konfigurasi_ambang_diubah_oleh_pengguna_id_fk" FOREIGN KEY ("diubah_oleh") REFERENCES "public"."pengguna"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kritik_saran" ADD CONSTRAINT "kritik_saran_kopdes_id_kopdes_id_fk" FOREIGN KEY ("kopdes_id") REFERENCES "public"."kopdes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kritik_saran" ADD CONSTRAINT "kritik_saran_ditanggapi_oleh_pengguna_id_fk" FOREIGN KEY ("ditanggapi_oleh") REFERENCES "public"."pengguna"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifikasi" ADD CONSTRAINT "notifikasi_pengguna_id_pengguna_id_fk" FOREIGN KEY ("pengguna_id") REFERENCES "public"."pengguna"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifikasi" ADD CONSTRAINT "notifikasi_kopdes_id_kopdes_id_fk" FOREIGN KEY ("kopdes_id") REFERENCES "public"."kopdes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifikasi" ADD CONSTRAINT "notifikasi_anomali_id_anomali_id_fk" FOREIGN KEY ("anomali_id") REFERENCES "public"."anomali"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tindak_lanjut" ADD CONSTRAINT "tindak_lanjut_anomali_id_anomali_id_fk" FOREIGN KEY ("anomali_id") REFERENCES "public"."anomali"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tindak_lanjut" ADD CONSTRAINT "tindak_lanjut_pengguna_id_pengguna_id_fk" FOREIGN KEY ("pengguna_id") REFERENCES "public"."pengguna"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_kopdes_wilayah" ON "kopdes" USING btree ("provinsi_kode","kab_kota_kode");--> statement-breakpoint
CREATE INDEX "idx_kopdes_status" ON "kopdes" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_pengguna_kopdes" ON "pengguna" USING btree ("kopdes_id");--> statement-breakpoint
CREATE INDEX "idx_pengguna_peran_status" ON "pengguna" USING btree ("peran","status");--> statement-breakpoint
CREATE INDEX "idx_refresh_pengguna_revoked" ON "refresh_tokens" USING btree ("pengguna_id","revoked_at");--> statement-breakpoint
CREATE INDEX "idx_refresh_family" ON "refresh_tokens" USING btree ("family_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_barang_kopdes_barcode" ON "barang" USING btree ("kopdes_id","barcode") WHERE "barang"."barcode" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "idx_barang_delta_sync" ON "barang" USING btree ("kopdes_id","aktif","updated_at");--> statement-breakpoint
CREATE INDEX "idx_barang_komoditas_ref" ON "barang" USING btree ("komoditas_referensi_id");--> statement-breakpoint
CREATE INDEX "idx_mutasi_stok_barang_waktu" ON "mutasi_stok" USING btree ("barang_id","waktu" desc);--> statement-breakpoint
CREATE INDEX "idx_mutasi_stok_kopdes_waktu" ON "mutasi_stok" USING btree ("kopdes_id","waktu" desc);--> statement-breakpoint
CREATE INDEX "idx_promo_kopdes_barang_aktif" ON "promo_barang" USING btree ("kopdes_id","barang_id","aktif");--> statement-breakpoint
CREATE INDEX "idx_riwayat_harga_barang_waktu" ON "riwayat_harga_barang" USING btree ("barang_id","waktu" desc);--> statement-breakpoint
CREATE INDEX "idx_stok_opname_kopdes_waktu" ON "stok_opname" USING btree ("kopdes_id","waktu" desc);--> statement-breakpoint
CREATE INDEX "idx_detail_pembelian_parent" ON "detail_pembelian" USING btree ("pembelian_id");--> statement-breakpoint
CREATE INDEX "idx_detail_penjualan_trx" ON "detail_penjualan" USING btree ("transaksi_id");--> statement-breakpoint
CREATE INDEX "idx_pembelian_kopdes_waktu" ON "pembelian" USING btree ("kopdes_id","waktu_pembelian" desc);--> statement-breakpoint
CREATE INDEX "idx_sesi_kasir_kopdes_waktu" ON "sesi_kasir" USING btree ("kopdes_id","waktu_buka" desc);--> statement-breakpoint
CREATE INDEX "idx_sesi_kasir_kasir_status" ON "sesi_kasir" USING btree ("kasir_id","status");--> statement-breakpoint
CREATE INDEX "idx_penjualan_kopdes_waktu" ON "transaksi_penjualan" USING btree ("kopdes_id","waktu_transaksi" desc);--> statement-breakpoint
CREATE INDEX "idx_penjualan_kasir_waktu" ON "transaksi_penjualan" USING btree ("kasir_id","waktu_transaksi" desc);--> statement-breakpoint
CREATE INDEX "idx_penjualan_status" ON "transaksi_penjualan" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_penjualan_synced_at" ON "transaksi_penjualan" USING btree ("synced_at");--> statement-breakpoint
CREATE INDEX "idx_bukti_kopdes_status" ON "bukti_transaksi" USING btree ("kopdes_id","status_verifikasi");--> statement-breakpoint
CREATE INDEX "idx_bukti_pengeluaran" ON "bukti_transaksi" USING btree ("pengeluaran_id");--> statement-breakpoint
CREATE INDEX "idx_bukti_pembelian" ON "bukti_transaksi" USING btree ("pembelian_id");--> statement-breakpoint
CREATE INDEX "idx_bukti_sha256" ON "bukti_transaksi" USING btree ("sha256_checksum");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_pemasukan_penjualan_normal" ON "pemasukan" USING btree ("transaksi_penjualan_id") WHERE "pemasukan"."transaksi_penjualan_id" IS NOT NULL AND "pemasukan"."entri_koreksi" = false;--> statement-breakpoint
CREATE INDEX "idx_pemasukan_kopdes_tanggal" ON "pemasukan" USING btree ("kopdes_id","tanggal" desc);--> statement-breakpoint
CREATE UNIQUE INDEX "uq_pengeluaran_pembelian_normal" ON "pengeluaran" USING btree ("pembelian_id") WHERE "pengeluaran"."pembelian_id" IS NOT NULL AND "pengeluaran"."entri_koreksi" = false;--> statement-breakpoint
CREATE INDEX "idx_pengeluaran_kopdes_tanggal" ON "pengeluaran" USING btree ("kopdes_id","tanggal" desc);--> statement-breakpoint
CREATE INDEX "idx_pengeluaran_kopdes_kategori_tgl" ON "pengeluaran" USING btree ("kopdes_id","kategori","tanggal");--> statement-breakpoint
CREATE INDEX "idx_harga_ref_lookup" ON "harga_referensi" USING btree ("komoditas_id","jenis","wilayah_kode","tanggal" desc);--> statement-breakpoint
CREATE INDEX "idx_job_log_name_started" ON "job_execution_log" USING btree ("job_name","started_at" desc);--> statement-breakpoint
CREATE INDEX "idx_perbandingan_kopdes_tgl" ON "perbandingan_harga" USING btree ("kopdes_id","tanggal" desc);--> statement-breakpoint
CREATE INDEX "idx_perbandingan_status" ON "perbandingan_harga" USING btree ("status_kewajaran");--> statement-breakpoint
CREATE INDEX "idx_anomali_kopdes_status" ON "anomali" USING btree ("kopdes_id","status","waktu_deteksi" desc);--> statement-breakpoint
CREATE INDEX "idx_anomali_jenis_keparahan" ON "anomali" USING btree ("jenis","keparahan","status");--> statement-breakpoint
CREATE INDEX "idx_audit_waktu" ON "audit_trail" USING btree ("waktu" desc);--> statement-breakpoint
CREATE INDEX "idx_audit_kopdes_waktu" ON "audit_trail" USING btree ("kopdes_id","waktu" desc);--> statement-breakpoint
CREATE INDEX "idx_audit_pengguna_waktu" ON "audit_trail" USING btree ("pengguna_id","waktu" desc);--> statement-breakpoint
CREATE INDEX "idx_audit_objek" ON "audit_trail" USING btree ("objek_tipe","objek_id");--> statement-breakpoint
CREATE INDEX "idx_kritik_kopdes_status" ON "kritik_saran" USING btree ("kopdes_id","status","created_at" desc);--> statement-breakpoint
CREATE INDEX "idx_notifikasi_user_dibaca" ON "notifikasi" USING btree ("pengguna_id","dibaca","waktu" desc);--> statement-breakpoint
CREATE INDEX "idx_tindak_lanjut_anomali" ON "tindak_lanjut" USING btree ("anomali_id","waktu" desc);