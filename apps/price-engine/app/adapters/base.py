"""Kontrak Protocol `PriceScraperAdapter` (ARCHITECTURE.md §8)."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date
from typing import Protocol

from app.models import FailedRegion, FetchParams, RawPriceRecord, RecordError


@dataclass(slots=True)
class AdapterFetchOutcome:
    start_date: date
    end_date: date
    records: list[RawPriceRecord] = field(default_factory=list)
    skipped_count: int = 0
    failed_regions: list[FailedRegion] = field(default_factory=list)
    errors: list[RecordError] = field(default_factory=list)


class PriceScraperAdapter(Protocol):
    name: str

    async def fetch_prices(self, params: FetchParams) -> list[RawPriceRecord]: ...

    async def fetch_with_report(self, params: FetchParams) -> AdapterFetchOutcome: ...
