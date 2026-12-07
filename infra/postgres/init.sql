-- Kopdes Merah Putih — Inisialisasi Role & Ekstensi PostgreSQL 16 (BR-10)
-- Catatan produksi: ganti password role via ALTER ROLE setelah bootstrap.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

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

REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO kopdes_app_rw, kopdes_public_ro;
