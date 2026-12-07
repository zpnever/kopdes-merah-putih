-- =============================================================================
-- Kopdes Merah Putih — Security Triggers, Public Views & Dual Role Grants
-- Rujukan: docs/DATABASE_SCHEMA.md §4 | BR-01, BR-08, BR-09, BR-10, NFR-SEC-05
-- Bersifat idempoten: aman dijalankan ulang setelah setiap migrasi Drizzle.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- 1. Pastikan dual roles selalu tersedia
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'kopdes_app_rw') THEN
    CREATE ROLE kopdes_app_rw LOGIN PASSWORD 'kopdes_app_rw_dev_only'
      NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'kopdes_public_ro') THEN
    CREATE ROLE kopdes_public_ro LOGIN PASSWORD 'kopdes_public_ro_dev_only'
      NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
END
$$;

-- 2. Trigger function imutabilitas & append-only (BR-01, BR-08, BR-09)
CREATE OR REPLACE FUNCTION prevent_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'BR-08/BR-01 violation: % on table % is forbidden', TG_OP, TG_TABLE_NAME
    USING ERRCODE = '42501';
END;
$$ LANGUAGE plpgsql;

-- Strict append-only (blokir UPDATE & DELETE, termasuk superuser/owner!)
DROP TRIGGER IF EXISTS trg_audit_trail_no_update_delete ON audit_trail;
CREATE TRIGGER trg_audit_trail_no_update_delete
  BEFORE UPDATE OR DELETE ON audit_trail
  FOR EACH ROW EXECUTE FUNCTION prevent_mutation();

DROP TRIGGER IF EXISTS trg_tindak_lanjut_no_update_delete ON tindak_lanjut;
CREATE TRIGGER trg_tindak_lanjut_no_update_delete
  BEFORE UPDATE OR DELETE ON tindak_lanjut
  FOR EACH ROW EXECUTE FUNCTION prevent_mutation();

DROP TRIGGER IF EXISTS trg_mutasi_stok_no_update_delete ON mutasi_stok;
CREATE TRIGGER trg_mutasi_stok_no_update_delete
  BEFORE UPDATE OR DELETE ON mutasi_stok
  FOR EACH ROW EXECUTE FUNCTION prevent_mutation();

-- No physical DELETE pada tabel transaksional, finansial, & anomali
DROP TRIGGER IF EXISTS trg_transaksi_penjualan_no_delete ON transaksi_penjualan;
CREATE TRIGGER trg_transaksi_penjualan_no_delete
  BEFORE DELETE ON transaksi_penjualan
  FOR EACH ROW EXECUTE FUNCTION prevent_mutation();

DROP TRIGGER IF EXISTS trg_detail_penjualan_no_update_delete ON detail_penjualan;
CREATE TRIGGER trg_detail_penjualan_no_update_delete
  BEFORE UPDATE OR DELETE ON detail_penjualan
  FOR EACH ROW EXECUTE FUNCTION prevent_mutation();

DROP TRIGGER IF EXISTS trg_pembelian_no_delete ON pembelian;
CREATE TRIGGER trg_pembelian_no_delete
  BEFORE DELETE ON pembelian
  FOR EACH ROW EXECUTE FUNCTION prevent_mutation();

DROP TRIGGER IF EXISTS trg_detail_pembelian_no_update_delete ON detail_pembelian;
CREATE TRIGGER trg_detail_pembelian_no_update_delete
  BEFORE UPDATE OR DELETE ON detail_pembelian
  FOR EACH ROW EXECUTE FUNCTION prevent_mutation();

DROP TRIGGER IF EXISTS trg_pemasukan_no_delete ON pemasukan;
CREATE TRIGGER trg_pemasukan_no_delete
  BEFORE DELETE ON pemasukan
  FOR EACH ROW EXECUTE FUNCTION prevent_mutation();

DROP TRIGGER IF EXISTS trg_pengeluaran_no_delete ON pengeluaran;
CREATE TRIGGER trg_pengeluaran_no_delete
  BEFORE DELETE ON pengeluaran
  FOR EACH ROW EXECUTE FUNCTION prevent_mutation();

DROP TRIGGER IF EXISTS trg_anomali_no_delete ON anomali;
CREATE TRIGGER trg_anomali_no_delete
  BEFORE DELETE ON anomali
  FOR EACH ROW EXECUTE FUNCTION prevent_mutation();

-- 3. Empat Public Read-Only Views (BR-10: NOL data keuangan, harga_beli, & PII!)
CREATE OR REPLACE VIEW v_public_kopdes AS
SELECT
  id,
  kode,
  slug,
  nama,
  alamat,
  desa_kelurahan,
  kecamatan,
  kab_kota_kode,
  kab_kota_nama,
  provinsi_kode,
  provinsi_nama,
  zona_waktu
FROM kopdes
WHERE status = 'AKTIF';

CREATE OR REPLACE VIEW v_public_harga_terkini AS
SELECT DISTINCT ON (b.id)
  b.id AS barang_id,
  k.id AS kopdes_id,
  k.kode AS kopdes_kode,
  k.slug AS kopdes_slug,
  k.nama AS kopdes_nama,
  k.kab_kota_kode,
  k.kab_kota_nama,
  k.provinsi_kode,
  k.provinsi_nama,
  b.kode_sku,
  b.nama AS nama_barang,
  b.kategori,
  b.satuan,
  b.faktor_konversi_satuan,
  b.teregulasi,
  b.foto_url,
  kr.id AS komoditas_id,
  kr.kode AS komoditas_kode,
  kr.nama_baku AS komoditas_nama,
  kr.satuan_baku,
  COALESCE(ph.harga_kopdes_asli, b.harga_jual) AS harga_kopdes_asli,
  COALESCE(ph.harga_kopdes_baku, ROUND(b.harga_jual / b.faktor_konversi_satuan)::bigint) AS harga_kopdes_baku,
  ph.harga_pasar,
  hrp.sumber AS sumber_pasar,
  hrp.tanggal AS tanggal_pasar,
  hrp.waktu_ambil AS waktu_ambil_pasar,
  ph.harga_acuan,
  hra.sumber AS sumber_acuan,
  hra.no_regulasi,
  hra.tanggal AS tanggal_acuan,
  ph.selisih_pasar_nominal,
  ph.selisih_pasar_persen,
  ph.selisih_acuan_nominal,
  ph.selisih_acuan_persen,
  COALESCE(ph.status_kewajaran, 'BELUM_ADA_PEMBANDING'::status_kewajaran) AS status_kewajaran,
  COALESCE(ph.is_stale, false) AS is_stale,
  ph.tanggal AS tanggal_perbandingan,
  COALESCE(ph.waktu_pembaruan, b.updated_at) AS waktu_pembaruan
FROM barang b
INNER JOIN kopdes k ON k.id = b.kopdes_id AND k.status = 'AKTIF'
LEFT JOIN komoditas_referensi kr ON kr.id = b.komoditas_referensi_id
LEFT JOIN perbandingan_harga ph ON ph.barang_id = b.id
LEFT JOIN harga_referensi hrp ON hrp.id = ph.harga_pasar_id
LEFT JOIN harga_referensi hra ON hra.id = ph.harga_acuan_id
WHERE b.aktif = true
ORDER BY b.id, ph.tanggal DESC NULLS LAST;

CREATE OR REPLACE VIEW v_public_tren_harga AS
SELECT
  ph.tanggal,
  ph.kopdes_id,
  k.slug AS kopdes_slug,
  k.kab_kota_kode,
  k.provinsi_kode,
  ph.barang_id,
  ph.komoditas_id,
  ph.harga_kopdes_baku,
  ph.harga_pasar,
  hrp.sumber AS sumber_pasar,
  ph.harga_acuan,
  hra.sumber AS sumber_acuan,
  ph.status_kewajaran,
  ph.is_stale,
  ph.waktu_pembaruan
FROM perbandingan_harga ph
INNER JOIN kopdes k ON k.id = ph.kopdes_id AND k.status = 'AKTIF'
INNER JOIN barang b ON b.id = ph.barang_id AND b.aktif = true
LEFT JOIN harga_referensi hrp ON hrp.id = ph.harga_pasar_id
LEFT JOIN harga_referensi hra ON hra.id = ph.harga_acuan_id;

-- TANPA nama_pelapor, kontak_pelapor, ip_hash, ditanggapi_oleh! (FR-KRS-05)
CREATE OR REPLACE VIEW v_public_kritik_tiket AS
SELECT
  ks.tracking_code,
  ks.kopdes_id,
  k.nama AS kopdes_nama,
  k.slug AS kopdes_slug,
  ks.kategori,
  ks.pesan,
  ks.status,
  ks.tanggapan,
  ks.created_at,
  ks.waktu_tanggapan
FROM kritik_saran ks
INNER JOIN kopdes k ON k.id = ks.kopdes_id AND k.status = 'AKTIF';

-- 4. SECURITY DEFINER function untuk kirim kritik & saran oleh kopdes_public_ro
--    tanpa memberi hak SELECT pada tabel kritik_saran yang memuat PII!
CREATE OR REPLACE FUNCTION fn_public_submit_kritik(
  p_id UUID,
  p_tracking_code VARCHAR(24),
  p_kopdes_id UUID,
  p_kategori kategori_kritik,
  p_pesan TEXT,
  p_nama_pelapor VARCHAR(120) DEFAULT NULL,
  p_kontak_pelapor VARCHAR(120) DEFAULT NULL,
  p_ip_hash CHAR(64) DEFAULT NULL
)
RETURNS TABLE (
  tracking_code VARCHAR(24),
  kopdes_nama VARCHAR(160),
  kategori kategori_kritik,
  status status_kritik,
  created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_kopdes_nama VARCHAR(160);
  v_created_at TIMESTAMPTZ;
BEGIN
  SELECT k.nama INTO v_kopdes_nama
  FROM kopdes k
  WHERE k.id = p_kopdes_id AND k.status = 'AKTIF';

  IF v_kopdes_nama IS NULL THEN
    RAISE EXCEPTION 'Kopdes tidak ditemukan atau tidak aktif' USING ERRCODE = '23503';
  END IF;

  INSERT INTO kritik_saran (
    id, tracking_code, kopdes_id, kategori, pesan, nama_pelapor, kontak_pelapor, ip_hash
  ) VALUES (
    p_id, p_tracking_code, p_kopdes_id, p_kategori, trim(p_pesan),
    NULLIF(trim(COALESCE(p_nama_pelapor, '')), ''),
    NULLIF(trim(COALESCE(p_kontak_pelapor, '')), ''),
    p_ip_hash
  )
  RETURNING kritik_saran.created_at INTO v_created_at;

  RETURN QUERY SELECT p_tracking_code, v_kopdes_nama, p_kategori, 'BARU'::status_kritik, v_created_at;
END;
$$;

-- 5. Penegakan Hak Akses Dual Roles (Principle of Least Privilege)
REVOKE ALL ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, kopdes_public_ro, kopdes_app_rw;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, kopdes_public_ro, kopdes_app_rw;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, kopdes_public_ro, kopdes_app_rw;

GRANT USAGE ON SCHEMA public TO kopdes_public_ro, kopdes_app_rw;

-- Role Publik: HANYA view publik + tabel referensi wilayah/komoditas + fungsi submit kritik
GRANT SELECT ON
  wilayah,
  komoditas_referensi,
  v_public_kopdes,
  v_public_harga_terkini,
  v_public_tren_harga,
  v_public_kritik_tiket
TO kopdes_public_ro;

GRANT EXECUTE ON FUNCTION fn_public_submit_kritik(
  UUID, VARCHAR, UUID, kategori_kritik, TEXT, VARCHAR, VARCHAR, CHAR
) TO kopdes_public_ro;

-- Role Internal: CRUD operasional, kecuali pembatasan keras append-only & no-delete
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO kopdes_app_rw;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO kopdes_app_rw;
GRANT EXECUTE ON FUNCTION fn_public_submit_kritik(
  UUID, VARCHAR, UUID, kategori_kritik, TEXT, VARCHAR, VARCHAR, CHAR
) TO kopdes_app_rw;

REVOKE UPDATE, DELETE ON
  audit_trail,
  tindak_lanjut,
  mutasi_stok,
  detail_penjualan,
  detail_pembelian
FROM kopdes_app_rw;

REVOKE DELETE ON
  transaksi_penjualan,
  pembelian,
  pemasukan,
  pengeluaran,
  anomali
FROM kopdes_app_rw;
