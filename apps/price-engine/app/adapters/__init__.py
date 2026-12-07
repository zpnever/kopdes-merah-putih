"""Slot adapter Price Engine (ARCHITECTURE.md §8)."""

from app.adapters.base import AdapterFetchOutcome, PriceScraperAdapter
from app.adapters.csv_manual import parse_csv_prices
from app.adapters.mock_seed import MockSeedAdapter
from app.adapters.pihps import PihpsScraperAdapter

__all__ = [
    "AdapterFetchOutcome",
    "MockSeedAdapter",
    "PihpsScraperAdapter",
    "PriceScraperAdapter",
    "parse_csv_prices",
]
