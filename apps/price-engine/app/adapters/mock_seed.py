"""Mock adapter deterministik (default untuk CI & automated test, tanpa request ke bi.go.id)."""

from __future__ import annotations

import hashlib
from collections.abc import Callable
from datetime import UTC, date, datetime, timedelta

from app.adapters.base import AdapterFetchOutcome
from app.config import Settings
from app.mappings import (
    CommodityCatalog,
    WilayahCatalog,
    load_commodity_catalog,
    load_wilayah_catalog,
)
from app.models import FailedRegion, FetchParams, RawPriceRecord
from app.normalizer import build_pihps_source_label, default_date_window

# Harga dasar realistis Rp/kg (termasuk minyak goreng dalam Rp/kg sebelum konversi × 0.90!)
_BASE_PRICES_KG: dict[str, int] = {
    "PIHPS_BERAS_BAWAH_1": 13900,
    "PIHPS_BERAS_BAWAH_2": 13500,
    "PIHPS_BERAS_MED_1": 15200,
    "PIHPS_BERAS_MED_2": 14800,
    "PIHPS_BERAS_SUPER_1": 16800,
    "PIHPS_BERAS_SUPER_2": 16200,
    "PIHPS_AYAM_RAS": 38500,
    "PIHPS_SAPI_1": 140000,
    "PIHPS_SAPI_2": 131000,
    "PIHPS_TELUR_RAS": 29200,
    "PIHPS_BWMERAH": 37500,
    "PIHPS_BWPUTIH": 42000,
    "PIHPS_CABAI_MERAH_BESAR": 48500,
    "PIHPS_CABAI_MERAH_KERITING": 51000,
    "PIHPS_CABAI_RAWIT_HIJAU": 46000,
    "PIHPS_CABAI_RAWIT": 62000,
    "PIHPS_MG_CURAH": 18500,  # × 0.90 = 16.650 / liter
    "PIHPS_MG_KEMASAN_1": 23500,  # × 0.90 = 21.150 / liter
    "PIHPS_MG_KEMASAN_2": 20000,  # × 0.90 = 18.000 / liter
    "PIHPS_GULA_PREMIUM": 19500,
    "PIHPS_GULA_LOKAL": 17900,
}


def _deterministic_offset(region_code: str, commodity_code: str, d: date) -> int:
    digest = hashlib.sha256(f"{region_code}:{commodity_code}:{d.isoformat()}".encode()).digest()
    raw = int.from_bytes(digest[:2], "big") % 11  # 0..10
    return (raw - 5) * 100  # -500 .. +500 Rp/kg (bulat ratusan)


def _iter_business_dates(start_date: date, end_date: date) -> list[date]:
    days: list[date] = []
    cur = start_date
    while cur <= end_date:
        if cur.weekday() < 5:  # Senin..Jumat (meniru hari rilis BI)
            days.append(cur)
        cur += timedelta(days=1)
    if not days:
        days.append(end_date)
    return days


class MockSeedAdapter:
    """Adapter deterministik offline untuk CI, automated test, & demo tanpa internet."""

    name = "mock"

    def __init__(
        self,
        settings: Settings,
        *,
        wilayah_catalog: WilayahCatalog | None = None,
        commodity_catalog: CommodityCatalog | None = None,
        now_provider: Callable[[], datetime] | None = None,
    ) -> None:
        self.settings = settings
        self.wilayah_catalog = wilayah_catalog or load_wilayah_catalog()
        self.commodity_catalog = commodity_catalog or load_commodity_catalog()
        self._now_provider = now_provider or (lambda: datetime.now(UTC))

    async def fetch_with_report(self, params: FetchParams) -> AdapterFetchOutcome:
        now = self._now_provider()
        start_date, end_date = default_date_window(
            params.start_date,
            params.end_date,
            lookback_days=self.settings.pihps_lookback_days,
            now=now,
        )
        targets, unknown_codes = self.wilayah_catalog.resolve_fetch_targets(params.region_codes)
        commodity_filter = (
            {c.strip().upper() for c in params.commodity_codes if c.strip()}
            if params.commodity_codes
            else None
        )

        outcome = AdapterFetchOutcome(start_date=start_date, end_date=end_date)
        for bad in unknown_codes:
            outcome.failed_regions.append(
                FailedRegion(
                    region_code=bad,
                    province_id=None,
                    regency_id=None,
                    status_code=None,
                    reason="UNKNOWN_REGION_CODE",
                )
            )

        dates = _iter_business_dates(start_date, end_date)
        for target in targets:
            for item in self.commodity_catalog.items:
                if commodity_filter is not None and (
                    item.kode_pihps.upper() not in commodity_filter
                    and item.kode.upper() not in commodity_filter
                ):
                    continue
                base = _BASE_PRICES_KG.get(item.kode_pihps, 15000)
                # Wilayah Papua & Maluku sedikit lebih tinggi agar realistis
                regional_premium = 2500 if target.primary_kode.startswith(("8", "9")) else 0
                for d in dates:
                    price_kg = max(
                        1000,
                        base
                        + regional_premium
                        + _deterministic_offset(target.primary_kode, item.kode_pihps, d),
                    )
                    for emit in target.emit_regions:
                        source_name = build_pihps_source_label(
                            emit.level,
                            proxy_parent=emit.proxy_parent,
                            is_oil=item.is_oil,
                            oil_density=self.settings.pihps_oil_density_kg_per_l,
                        )
                        outcome.records.append(
                            RawPriceRecord(
                                external_commodity_code=item.kode_pihps,
                                external_commodity_name=item.bi_name,
                                unit_raw=item.unit_raw,
                                region_code=emit.kode,
                                region_name=emit.nama,
                                price_idr=price_kg,
                                price_date=d,
                                source_name=source_name,
                                source_url="mock://pihps-seed",
                                fetched_at=now,
                                region_level=emit.level,
                                proxy_parent=emit.proxy_parent,
                                is_oil=item.is_oil,
                            )
                        )

        return outcome

    async def fetch_prices(self, params: FetchParams) -> list[RawPriceRecord]:
        outcome = await self.fetch_with_report(params)
        return outcome.records
