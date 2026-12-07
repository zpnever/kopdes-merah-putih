"""Adapter resmi JSON API PIHPS Bank Indonesia (`GetGridDataDaerah`).

Mengikuti kontrak terkunci di `docs/API_PIHIPS_CONTRACT.md`:
- 1 nasional (tanpa `province_id` & `regency_id`)
- 34 provinsi BI (tanpa `regency_id`) + fan-out 4 DOB Papua (`93/94/95` dari 33, `96` dari 34)
- 98 kab/kota BI (`province_id` + `regency_id`)
- Parsing hanya baris `level == 2`, `.strip()` nama komoditas, key tanggal `DD/MM/YYYY`,
  skip tenang nilai `"-"`, kosong, `null`, atau `<= 0`.
- Concurrency `asyncio.Semaphore(3)`, delay `300-500 ms` + jitter, timeout `15s`,
  retry `3x` exponential backoff (`2s, 5s, 12s`), *partial success*.
"""

from __future__ import annotations

import asyncio
import logging
import random
from collections.abc import Callable
from datetime import UTC, date, datetime
from urllib.parse import urlencode

import httpx

from app.adapters.base import AdapterFetchOutcome
from app.config import Settings
from app.mappings import (
    CommodityCatalog,
    FetchTarget,
    WilayahCatalog,
    load_commodity_catalog,
    load_wilayah_catalog,
)
from app.models import FailedRegion, FetchParams, RawPriceRecord, RecordError
from app.normalizer import (
    build_pihps_source_label,
    default_date_window,
    normalize_commodity_name,
    parse_bi_date,
    parse_bi_price,
)

logger = logging.getLogger(__name__)


def build_pihps_query_params(
    target: FetchTarget,
    *,
    start_date: date,
    end_date: date,
    comcat_id: str,
) -> list[tuple[str, str]]:
    """Susun query params `GetGridDataDaerah`.

    Penting: `province_id` & `regency_id` **dihilangkan sepenuhnya** saat `None`
    (bukan string kosong) sesuai hasil verifikasi live `API_PIHIPS_CONTRACT.md` §1.
    """
    params: list[tuple[str, str]] = [
        ("price_type_id", "1"),
        ("comcat_id", comcat_id),
    ]
    if target.province_id is not None:
        params.append(("province_id", str(target.province_id)))
    if target.regency_id is not None:
        params.append(("regency_id", str(target.regency_id)))
    params.extend(
        [
            ("market_id", ""),
            ("tipe_laporan", "1"),
            ("start_date", start_date.isoformat()),
            ("end_date", end_date.isoformat()),
        ]
    )
    return params


def parse_pihps_grid_payload(
    payload: object,
    target: FetchTarget,
    *,
    source_url: str,
    fetched_at: datetime,
    commodity_catalog: CommodityCatalog,
    oil_density: float,
    commodity_filter: set[str] | None = None,
) -> tuple[list[RawPriceRecord], int, list[RecordError]]:
    """Parse payload JSON `GetGridDataDaerah` menjadi `RawPriceRecord[]`."""
    if not isinstance(payload, dict) or not isinstance(payload.get("data"), list):
        raise ValueError("Payload BI PIHPS tidak memiliki array 'data' yang valid.")

    rows = payload["data"]
    records: list[RawPriceRecord] = []
    skipped_count = 0
    errors: list[RecordError] = []

    for row in rows:
        if not isinstance(row, dict):
            continue
        if row.get("level") != 2:
            # Abaikan baris agregat kategori `level == 1` (dan level lain)
            continue

        raw_name = str(row.get("name") or "")
        cleaned_name = normalize_commodity_name(raw_name)
        if not cleaned_name:
            continue

        mapping = commodity_catalog.match_bi_name(cleaned_name)
        if mapping is None:
            logger.warning(
                "Komoditas BI level 2 tidak dikenal: %r (wilayah=%s)",
                raw_name,
                target.primary_kode,
            )
            errors.append(RecordError(raw=cleaned_name, reason="UNKNOWN_COMMODITY"))
            continue

        if commodity_filter is not None and (
            mapping.kode_pihps.upper() not in commodity_filter
            and mapping.kode.upper() not in commodity_filter
        ):
            continue

        for key, raw_val in row.items():
            if key in ("no", "name", "level"):
                continue
            price_date = parse_bi_date(str(key))
            if price_date is None:
                continue

            price_idr = parse_bi_price(raw_val)
            if price_idr is None:
                skipped_count += 1
                continue

            for emit in target.emit_regions:
                source_name = build_pihps_source_label(
                    emit.level,
                    proxy_parent=emit.proxy_parent,
                    is_oil=mapping.is_oil,
                    oil_density=oil_density,
                )
                records.append(
                    RawPriceRecord(
                        external_commodity_code=mapping.kode_pihps,
                        external_commodity_name=cleaned_name,
                        unit_raw=mapping.unit_raw,
                        region_code=emit.kode,
                        region_name=emit.nama,
                        price_idr=price_idr,
                        price_date=price_date,
                        source_name=source_name,
                        source_url=source_url,
                        fetched_at=fetched_at,
                        region_level=emit.level,
                        proxy_parent=emit.proxy_parent,
                        is_oil=mapping.is_oil,
                    )
                )

    return records, skipped_count, errors


class PihpsScraperAdapter:
    """Pluggable adapter untuk endpoint resmi PIHPS Bank Indonesia."""

    name = "pihps"

    def __init__(
        self,
        settings: Settings,
        *,
        wilayah_catalog: WilayahCatalog | None = None,
        commodity_catalog: CommodityCatalog | None = None,
        transport: httpx.AsyncBaseTransport | None = None,
        now_provider: Callable[[], datetime] | None = None,
    ) -> None:
        self.settings = settings
        self.wilayah_catalog = wilayah_catalog or load_wilayah_catalog()
        self.commodity_catalog = commodity_catalog or load_commodity_catalog()
        self._transport = transport
        self._now_provider = now_provider or (lambda: datetime.now(UTC))

    async def _sleep_throttle(self) -> None:
        min_ms = self.settings.pihps_delay_min_ms
        max_ms = self.settings.pihps_delay_max_ms
        if max_ms <= 0:
            return
        base_ms = random.uniform(min_ms, max_ms)
        jitter_ms = random.uniform(0.0, max(1.0, (max_ms - min_ms) * 0.2))
        await asyncio.sleep((base_ms + jitter_ms) / 1000.0)

    async def _fetch_single_target(
        self,
        client: httpx.AsyncClient,
        semaphore: asyncio.Semaphore,
        target: FetchTarget,
        *,
        start_date: date,
        end_date: date,
        commodity_filter: set[str] | None,
    ) -> tuple[list[RawPriceRecord], int, list[RecordError], FailedRegion | None]:
        query_params = build_pihps_query_params(
            target,
            start_date=start_date,
            end_date=end_date,
            comcat_id=self.settings.pihps_comcat_id,
        )
        full_url = f"{self.settings.pihps_base_url}?{urlencode(query_params)}"
        max_retries = self.settings.pihps_max_retries
        backoffs = self.settings.pihps_retry_backoffs

        last_status: int | None = None
        last_reason = "UNKNOWN_ERROR"

        async with semaphore:
            for attempt in range(max_retries + 1):
                if attempt > 0:
                    delay = backoffs[min(attempt - 1, len(backoffs) - 1)]
                    if delay > 0:
                        jitter = random.uniform(0.0, min(0.5, delay * 0.1))
                        await asyncio.sleep(delay + jitter)
                else:
                    await self._sleep_throttle()

                try:
                    response = await client.get(self.settings.pihps_base_url, params=query_params)
                    last_status = response.status_code

                    if response.status_code == 429 or response.status_code >= 500:
                        last_reason = f"HTTP_{response.status_code}"
                        continue

                    if response.status_code != 200:
                        return (
                            [],
                            0,
                            [],
                            FailedRegion(
                                region_code=target.primary_kode,
                                province_id=target.province_id,
                                regency_id=target.regency_id,
                                status_code=response.status_code,
                                reason=f"HTTP_{response.status_code}",
                            ),
                        )

                    content_type = response.headers.get("content-type", "").lower()
                    if "json" not in content_type:
                        last_reason = f"NON_JSON_CONTENT_TYPE:{content_type or 'missing'}"
                        continue

                    try:
                        payload = response.json()
                    except Exception:
                        last_reason = "INVALID_JSON"
                        continue

                    fetched_at = self._now_provider()
                    try:
                        records, skipped, errs = parse_pihps_grid_payload(
                            payload,
                            target,
                            source_url=full_url,
                            fetched_at=fetched_at,
                            commodity_catalog=self.commodity_catalog,
                            oil_density=self.settings.pihps_oil_density_kg_per_l,
                            commodity_filter=commodity_filter,
                        )
                    except ValueError as exc:
                        last_reason = f"INVALID_PAYLOAD:{exc}"
                        continue

                    return records, skipped, errs, None
                except httpx.TimeoutException:
                    last_status = None
                    last_reason = "TIMEOUT"
                except httpx.RequestError as exc:
                    last_status = None
                    last_reason = f"NETWORK_ERROR:{type(exc).__name__}"

        return (
            [],
            0,
            [],
            FailedRegion(
                region_code=target.primary_kode,
                province_id=target.province_id,
                regency_id=target.regency_id,
                status_code=last_status,
                reason=last_reason,
            ),
        )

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

        if not targets:
            return outcome

        semaphore = asyncio.Semaphore(self.settings.pihps_concurrency)
        timeout = httpx.Timeout(self.settings.pihps_timeout_seconds)
        headers = {
            "User-Agent": self.settings.pihps_user_agent,
            "Accept": "application/json, text/javascript, */*; q=0.01",
            "Accept-Language": "id-ID,id;q=0.9,en-US;q=0.8",
        }

        async with httpx.AsyncClient(
            timeout=timeout,
            headers=headers,
            transport=self._transport,
            follow_redirects=True,
        ) as client:
            tasks = [
                self._fetch_single_target(
                    client,
                    semaphore,
                    t,
                    start_date=start_date,
                    end_date=end_date,
                    commodity_filter=commodity_filter,
                )
                for t in targets
            ]
            results = await asyncio.gather(*tasks)

        for recs, skipped, errs, failed in results:
            outcome.records.extend(recs)
            outcome.skipped_count += skipped
            outcome.errors.extend(errs)
            if failed is not None:
                outcome.failed_regions.append(failed)

        return outcome

    async def fetch_prices(self, params: FetchParams) -> list[RawPriceRecord]:
        outcome = await self.fetch_with_report(params)
        return outcome.records
