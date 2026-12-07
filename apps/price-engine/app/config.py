"""Konfigurasi environment untuk Kopdes Price Engine."""

from __future__ import annotations

import os
from dataclasses import dataclass
from typing import Literal

AdapterName = Literal["pihps", "mock"]

DEFAULT_PIHPS_BASE_URL = "https://www.bi.go.id/hargapangan/WebSite/TabelHarga/GetGridDataDaerah"
DEFAULT_COMCAT_ID = "cat_1,cat_2,cat_3,cat_4,cat_5,cat_6,cat_7,cat_8,cat_9,cat_10"
DEFAULT_USER_AGENT = "KopdesMerahPutih-PriceEngine/1.0 (+https://kopdesmerahputih.id)"


def _parse_float(raw: str | None, fallback: float) -> float:
    if raw is None or not raw.strip():
        return fallback
    try:
        val = float(raw)
        return val if val > 0 else fallback
    except ValueError:
        return fallback


def _parse_int(raw: str | None, fallback: int, *, minimum: int = 0) -> int:
    if raw is None or not raw.strip():
        return fallback
    try:
        val = int(raw)
        return val if val >= minimum else fallback
    except ValueError:
        return fallback


def _parse_backoffs(raw: str | None) -> tuple[float, ...]:
    if raw is None or not raw.strip():
        return (2.0, 5.0, 12.0)
    parts: list[float] = []
    for item in raw.split(","):
        item = item.strip()
        if not item:
            continue
        try:
            parts.append(max(0.0, float(item)))
        except ValueError:
            return (2.0, 5.0, 12.0)
    return tuple(parts) if parts else (2.0, 5.0, 12.0)


@dataclass(frozen=True, slots=True)
class Settings:
    service_auth_token: str
    price_adapter: AdapterName
    pihps_base_url: str
    pihps_comcat_id: str
    pihps_oil_density_kg_per_l: float
    pihps_lookback_days: int
    pihps_concurrency: int
    pihps_delay_min_ms: int
    pihps_delay_max_ms: int
    pihps_timeout_seconds: float
    pihps_max_retries: int
    pihps_retry_backoffs: tuple[float, ...]
    pihps_user_agent: str
    max_date_range_days: int = 90


def load_settings() -> Settings:
    node_env = os.getenv("NODE_ENV", "development").lower()
    raw_adapter = os.getenv("PRICE_ADAPTER", "").strip().lower()
    if raw_adapter in ("pihps", "mock"):
        adapter: AdapterName = "mock" if raw_adapter == "mock" else "pihps"
    elif node_env == "test" or os.getenv("CI", "").lower() == "true":
        adapter = "mock"
    else:
        adapter = "pihps"

    delay_min = _parse_int(os.getenv("PIHPS_DELAY_MIN_MS"), 300, minimum=0)
    delay_max = _parse_int(os.getenv("PIHPS_DELAY_MAX_MS"), 500, minimum=delay_min)

    return Settings(
        service_auth_token=os.getenv(
            "SERVICE_AUTH_TOKEN",
            "dev_only_service_auth_token_replace_in_prod",
        ),
        price_adapter=adapter,
        pihps_base_url=os.getenv("PIHPS_BASE_URL", DEFAULT_PIHPS_BASE_URL).strip(),
        pihps_comcat_id=os.getenv("PIHPS_COMCAT_ID", DEFAULT_COMCAT_ID).strip(),
        pihps_oil_density_kg_per_l=_parse_float(
            os.getenv("PIHPS_OIL_DENSITY_KG_PER_L"),
            0.90,
        ),
        pihps_lookback_days=_parse_int(os.getenv("PIHPS_LOOKBACK_DAYS"), 7, minimum=0),
        pihps_concurrency=_parse_int(os.getenv("PIHPS_CONCURRENCY"), 3, minimum=1),
        pihps_delay_min_ms=delay_min,
        pihps_delay_max_ms=delay_max,
        pihps_timeout_seconds=_parse_float(os.getenv("PIHPS_TIMEOUT_SECONDS"), 15.0),
        pihps_max_retries=_parse_int(os.getenv("PIHPS_MAX_RETRIES"), 3, minimum=1),
        pihps_retry_backoffs=_parse_backoffs(os.getenv("PIHPS_RETRY_BACKOFFS")),
        pihps_user_agent=os.getenv("PIHPS_USER_AGENT", DEFAULT_USER_AGENT).strip(),
    )
