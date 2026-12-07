"""Adapter impor manual CSV harga referensi (PASAR_PIHPS & HARGA_ACUAN_HET)."""

from __future__ import annotations

import csv
import io
from datetime import UTC, datetime

from app.mappings import load_commodity_catalog, load_wilayah_catalog
from app.models import CsvIngestResponse, JenisHargaRef, NormalizedPriceRecord, RecordError
from app.normalizer import (
    convert_oil_kg_to_liter,
    format_density_id,
    parse_csv_price,
    parse_flexible_date,
)

MAX_CSV_ROWS = 5000


def _pick(row: dict[str, str], *keys: str) -> str:
    for k in keys:
        val = row.get(k)
        if val is not None and val.strip():
            return val.strip()
    return ""


def parse_csv_prices(
    raw_bytes: bytes,
    *,
    jenis: JenisHargaRef,
    sumber: str,
    oil_density: float = 0.90,
) -> CsvIngestResponse:
    try:
        text = raw_bytes.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = raw_bytes.decode("latin-1")

    sample = text[:2048]
    delimiter = ";" if sample.count(";") > sample.count(",") else ","
    reader = csv.DictReader(io.StringIO(text), delimiter=delimiter)
    if not reader.fieldnames:
        return CsvIngestResponse(
            normalized_count=0,
            failed_count=1,
            records=[],
            errors=[RecordError(raw="", reason="Header CSV tidak ditemukan.")],
        )

    commodity_catalog = load_commodity_catalog()
    wilayah_catalog = load_wilayah_catalog()
    now = datetime.now(UTC)

    records: list[NormalizedPriceRecord] = []
    errors: list[RecordError] = []
    clean_sumber = sumber.strip()[:120]

    for row_idx, raw_row in enumerate(reader, start=2):
        if row_idx - 1 > MAX_CSV_ROWS:
            errors.append(
                RecordError(
                    raw=f"baris {row_idx}",
                    reason=f"Melebihi batas maksimal {MAX_CSV_ROWS} baris CSV.",
                )
            )
            break

        norm_row = {
            (k or "").strip().lower().replace(" ", "_"): (v or "").strip()
            for k, v in raw_row.items()
            if k is not None
        }
        if not any(norm_row.values()):
            continue

        raw_code = _pick(
            norm_row,
            "komoditas_kode",
            "kode_komoditas",
            "kode",
            "kode_pihps",
            "external_commodity_code",
        )
        raw_wilayah = _pick(norm_row, "wilayah_kode", "kode_wilayah", "region_code")
        raw_tanggal = _pick(norm_row, "tanggal", "date", "berlaku_mulai")
        raw_harga = _pick(norm_row, "harga", "price", "price_idr")
        raw_satuan = _pick(norm_row, "satuan", "unit", "unit_raw").lower()
        raw_regulasi = _pick(norm_row, "no_regulasi", "regulasi") or None
        raw_selesai = _pick(norm_row, "berlaku_selesai", "end_date")
        raw_url = _pick(norm_row, "sumber_url", "url") or None
        row_sumber = _pick(norm_row, "sumber") or clean_sumber

        if not raw_code or not raw_wilayah or not raw_tanggal or not raw_harga:
            errors.append(
                RecordError(
                    raw=f"baris {row_idx}",
                    reason=(
                        "Kolom wajib tidak lengkap "
                        "(komoditas_kode, wilayah_kode, tanggal, harga)."
                    ),
                )
            )
            continue

        price_date = parse_flexible_date(raw_tanggal)
        if price_date is None:
            errors.append(
                RecordError(
                    raw=f"baris {row_idx}: tanggal={raw_tanggal}",
                    reason="Format tanggal tidak valid (gunakan YYYY-MM-DD atau DD/MM/YYYY).",
                )
            )
            continue

        berlaku_selesai = None
        if raw_selesai:
            berlaku_selesai = parse_flexible_date(raw_selesai)
            if berlaku_selesai is None or berlaku_selesai < price_date:
                errors.append(
                    RecordError(
                        raw=f"baris {row_idx}: berlaku_selesai={raw_selesai}",
                        reason="Tanggal berlaku_selesai tidak valid atau sebelum tanggal mulai.",
                    )
                )
                continue

        price_raw = parse_csv_price(raw_harga)
        if price_raw is None or price_raw > 1_000_000_000:
            errors.append(
                RecordError(
                    raw=f"baris {row_idx}: harga={raw_harga}",
                    reason="Harga harus bilangan bulat positif Rupiah (≤ 1.000.000.000).",
                )
            )
            continue

        wilayah_kode = raw_wilayah.replace(".", "")
        if wilayah_kode == "00":
            region_name = wilayah_catalog.national_nama
        elif wilayah_kode in wilayah_catalog.province_by_kode:
            region_name = wilayah_catalog.province_by_kode[wilayah_kode].nama
        elif wilayah_kode in wilayah_catalog.regency_by_kode:
            region_name = wilayah_catalog.regency_by_kode[wilayah_kode].nama
        else:
            # Izinkan kode kab/kota valid di PostgreSQL (mis. 3204, 3507, 3578);
            # validasi akhir terhadap tabel `wilayah` dilakukan di apps/api.
            region_name = wilayah_kode

        mapping = commodity_catalog.match_any_code(raw_code) or commodity_catalog.match_bi_name(
            raw_code
        )
        commodity_kode = mapping.kode if mapping else raw_code.upper()
        ext_code = mapping.kode_pihps if mapping else raw_code.upper()
        commodity_name = mapping.bi_name if mapping else raw_code
        unit_baku = mapping.unit_baku if mapping else (raw_satuan or "kg")
        unit_raw = raw_satuan or unit_baku

        is_oil_kg = bool(mapping and mapping.is_oil and unit_raw == "kg" and jenis == "PASAR_PIHPS")
        if is_oil_kg:
            price_norm = convert_oil_kg_to_liter(price_raw, oil_density)
            factor = oil_density
            if "konv." not in row_sumber:
                row_sumber = f"{row_sumber} (konv. {format_density_id(oil_density)} kg/L)"
        else:
            price_norm = price_raw
            factor = 1.0

        records.append(
            NormalizedPriceRecord(
                external_commodity_code=ext_code,
                commodity_kode=commodity_kode,
                external_commodity_name=commodity_name,
                unit_raw=unit_raw,
                unit_baku=unit_baku,
                conversion_factor=factor,
                region_code=wilayah_kode,
                region_name=region_name,
                price_raw_idr=price_raw,
                price_idr=price_norm,
                price_date=price_date,
                jenis=jenis,
                source_name=row_sumber[:120],
                source_url=raw_url,
                no_regulasi=raw_regulasi[:100] if raw_regulasi else None,
                berlaku_selesai=berlaku_selesai,
                fetched_at=now,
            )
        )

    return CsvIngestResponse(
        normalized_count=len(records),
        failed_count=len(errors),
        records=records,
        errors=errors,
    )
