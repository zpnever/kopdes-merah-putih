"""Normalizer data harga BI PIHPS (API_PIHIPS_CONTRACT.md §2, §3.1, §4)."""

from __future__ import annotations

import re
from datetime import date, datetime, timedelta, timezone
from decimal import ROUND_HALF_UP, Decimal
from typing import Literal

from app.mappings import load_commodity_catalog
from app.models import NormalizedPriceRecord, RawPriceRecord

WIB_TZ = timezone(timedelta(hours=7))

_WS_RE = re.compile(r"\s+")
_BI_DATE_RE = re.compile(r"^(\d{2})/(\d{2})/(\d{4})$")
_ISO_DATE_RE = re.compile(r"^(\d{4})-(\d{2})-(\d{2})$")


def today_wib(now: datetime | None = None) -> date:
    ref = now.astimezone(WIB_TZ) if now is not None else datetime.now(WIB_TZ)
    return ref.date()


def default_date_window(
    start_date: date | None,
    end_date: date | None,
    *,
    lookback_days: int = 7,
    now: datetime | None = None,
) -> tuple[date, date]:
    resolved_end = end_date or today_wib(now)
    resolved_start = start_date or (resolved_end - timedelta(days=lookback_days))
    if resolved_end < resolved_start:
        raise ValueError("end_date harus sama atau setelah start_date.")
    if (resolved_end - resolved_start).days > 90:
        raise ValueError("Rentang tanggal maksimal 90 hari per permintaan.")
    return resolved_start, resolved_end


def normalize_commodity_name(raw: str) -> str:
    """Trim trailing/leading whitespace dan satukan spasi ganda."""
    return _WS_RE.sub(" ", raw.strip())


def parse_bi_date(key: str) -> date | None:
    """Konversi key tanggal BI `DD/MM/YYYY` menjadi `date` (ISO YYYY-MM-DD)."""
    m = _BI_DATE_RE.match(key.strip())
    if not m:
        return None
    day, month, year = int(m.group(1)), int(m.group(2)), int(m.group(3))
    try:
        return date(year, month, day)
    except ValueError:
        return None


def parse_flexible_date(raw: str) -> date | None:
    """Mendukung `YYYY-MM-DD` maupun `DD/MM/YYYY` untuk impor CSV."""
    cleaned = raw.strip()
    m_iso = _ISO_DATE_RE.match(cleaned)
    if m_iso:
        try:
            return date(int(m_iso.group(1)), int(m_iso.group(2)), int(m_iso.group(3)))
        except ValueError:
            return None
    return parse_bi_date(cleaned)


def parse_bi_price(raw: object) -> int | None:
    """Parse string harga BI (mis. `"15,600"`).

    Nilai `"-"`, kosong, `None`, non-numerik, atau `<= 0` dikembalikan `None` (di-skip tenang).
    """
    if raw is None or isinstance(raw, bool):
        return None
    if isinstance(raw, int):
        return raw if raw > 0 else None
    if isinstance(raw, float):
        val = int(Decimal(str(raw)).to_integral_value(rounding=ROUND_HALF_UP))
        return val if val > 0 else None

    s = str(raw).strip()
    if not s or s in ("-", "–", "—", "N/A", "null", "None"):
        return None
    cleaned = s.replace(",", "").replace(" ", "")
    if not cleaned:
        return None
    if not re.fullmatch(r"-?\d+(\.\d+)?", cleaned):
        return None
    try:
        dec = Decimal(cleaned)
    except Exception:
        return None
    val = int(dec.to_integral_value(rounding=ROUND_HALF_UP))
    return val if val > 0 else None


def parse_csv_price(raw: object) -> int | None:
    """Parse nominal Rupiah dari CSV (menerima `15700`, `15.700`, `15,700`, `Rp15.700`)."""
    if raw is None or isinstance(raw, bool):
        return None
    if isinstance(raw, int):
        return raw if raw > 0 else None
    s = str(raw).strip()
    if not s:
        return None
    s = re.sub(r"^[Rr][Pp]\.?\s*", "", s)
    # Jika format Rupiah Indonesia `15.700` atau `15,700`
    if re.fullmatch(r"\d{1,3}(\.\d{3})+", s):
        s = s.replace(".", "")
    elif re.fullmatch(r"\d{1,3}(,\d{3})+", s):
        s = s.replace(",", "")
    elif re.fullmatch(r"\d{1,3}(\.\d{3})+,\d{1,2}", s):
        s = s.replace(".", "").replace(",", ".")
    return parse_bi_price(s)


def format_density_id(density: float) -> str:
    return f"{density:.2f}".replace(".", ",")


def build_pihps_source_label(
    level: Literal["NASIONAL", "PROVINSI", "KAB_KOTA"],
    *,
    proxy_parent: str | None = None,
    is_oil: bool = False,
    oil_density: float = 0.90,
) -> str:
    """Menghasilkan label `sumber` deterministik sesuai API_PIHIPS_CONTRACT.md §4 (≤ 120 char)."""
    density_str = format_density_id(oil_density)
    if level == "KAB_KOTA":
        if is_oil:
            return f"PIHPS Bank Indonesia (konv. {density_str} kg/L)"
        return "PIHPS Bank Indonesia"

    if level == "NASIONAL":
        if is_oil:
            return f"PIHPS Bank Indonesia (Rata-rata Nasional; konv. {density_str} kg/L)"
        return "PIHPS Bank Indonesia (Rata-rata Nasional)"

    # PROVINSI
    if proxy_parent == "91":
        if is_oil:
            return (
                "PIHPS Bank Indonesia "
                f"(Rata-rata Prov. Papua — Proksi; konv. {density_str} kg/L)"
            )
        return "PIHPS Bank Indonesia (Rata-rata Prov. Papua — Proksi)"
    if proxy_parent == "92":
        if is_oil:
            return (
                "PIHPS Bank Indonesia "
                f"(Rata-rata Prov. Papua Barat — Proksi; konv. {density_str} kg/L)"
            )
        return "PIHPS Bank Indonesia (Rata-rata Prov. Papua Barat — Proksi)"

    if is_oil:
        return f"PIHPS Bank Indonesia (Rata-rata Provinsi; konv. {density_str} kg/L)"
    return "PIHPS Bank Indonesia (Rata-rata Provinsi)"


def convert_oil_kg_to_liter(harga_kg: int, density: float = 0.90) -> int:
    """Konversi harga Minyak Goreng PIHPS dari `Rp/kg` ke `Rp/liter` (× 0,90 default)."""
    result = (Decimal(harga_kg) * Decimal(str(density))).to_integral_value(rounding=ROUND_HALF_UP)
    return int(result)


def normalize_raw_record(
    raw: RawPriceRecord,
    *,
    oil_density: float = 0.90,
) -> NormalizedPriceRecord:
    """Normalisasi 1 RawPriceRecord menjadi NormalizedPriceRecord siap UPSERT."""
    catalog = load_commodity_catalog()
    cleaned_name = normalize_commodity_name(raw.external_commodity_name)
    mapping = catalog.match_any_code(raw.external_commodity_code) or catalog.match_bi_name(
        cleaned_name
    )

    is_oil = mapping.is_oil if mapping else raw.is_oil
    unit_raw = raw.unit_raw.strip().lower() or "kg"
    unit_baku = mapping.unit_baku if mapping else ("liter" if is_oil else unit_raw)
    commodity_kode = mapping.kode if mapping else raw.external_commodity_code.strip().upper()
    ext_code = mapping.kode_pihps if mapping else raw.external_commodity_code.strip().upper()

    if is_oil and unit_raw == "kg" and unit_baku == "liter":
        price_norm = convert_oil_kg_to_liter(raw.price_idr, oil_density)
        factor = oil_density
    else:
        price_norm = raw.price_idr
        factor = 1.0

    source_name = raw.source_name.strip()
    if source_name.startswith("PIHPS Bank Indonesia") and "Mock" not in source_name:
        source_name = build_pihps_source_label(
            raw.region_level,
            proxy_parent=raw.proxy_parent,
            is_oil=is_oil and unit_raw == "kg",
            oil_density=oil_density,
        )
    elif is_oil and unit_raw == "kg" and "konv." not in source_name:
        density_str = format_density_id(oil_density)
        source_name = f"{source_name} (konv. {density_str} kg/L)"[:120]

    return NormalizedPriceRecord(
        external_commodity_code=ext_code,
        commodity_kode=commodity_kode,
        external_commodity_name=mapping.bi_name if mapping else cleaned_name,
        unit_raw=unit_raw,
        unit_baku=unit_baku,
        conversion_factor=factor,
        region_code=raw.region_code.strip().replace(".", ""),
        region_name=raw.region_name.strip(),
        price_raw_idr=raw.price_idr,
        price_idr=price_norm,
        price_date=raw.price_date,
        jenis="PASAR_PIHPS",
        source_name=source_name[:120],
        source_url=raw.source_url,
        fetched_at=raw.fetched_at,
    )
