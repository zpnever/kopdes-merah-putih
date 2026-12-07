"""FastAPI application — Kopdes Merah Putih Price Engine (API_CONTRACTS.md §4)."""

from __future__ import annotations

import hmac
import logging

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import JSONResponse

from app.adapters.csv_manual import parse_csv_prices
from app.adapters.mock_seed import MockSeedAdapter
from app.adapters.pihps import PihpsScraperAdapter
from app.comparator import compare_price_item
from app.config import Settings, load_settings
from app.mappings import load_commodity_catalog, load_wilayah_catalog
from app.models import (
    CompareRequest,
    CompareResponse,
    CsvIngestResponse,
    FetchRequest,
    FetchResponse,
    HealthResponse,
    JenisHargaRef,
)
from app.normalizer import normalize_raw_record

MAX_CSV_BYTES = 5 * 1024 * 1024  # 5 MB

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
)


def create_app(
    settings: Settings | None = None,
    *,
    pihps_adapter: PihpsScraperAdapter | None = None,
    mock_adapter: MockSeedAdapter | None = None,
) -> FastAPI:
    cfg = settings or load_settings()
    wilayah_catalog = load_wilayah_catalog()
    commodity_catalog = load_commodity_catalog()

    adapters = {
        "pihps": pihps_adapter or PihpsScraperAdapter(cfg),
        "mock": mock_adapter or MockSeedAdapter(cfg),
    }

    app = FastAPI(
        title="Kopdes Merah Putih — Price Engine",
        version="1.0.0",
        description=(
            "Layanan internal pengambilan, normalisasi, dan pembandingan harga PIHPS "
            "Bank Indonesia (GetGridDataDaerah). Dilindungi header X-Service-Token."
        ),
    )

    @app.middleware("http")
    async def verify_service_token(request: Request, call_next):
        if request.url.path.startswith("/internal/"):
            provided = request.headers.get("x-service-token", "")
            expected = cfg.service_auth_token
            if not expected or not provided or not hmac.compare_digest(provided, expected):
                return JSONResponse(
                    status_code=401,
                    content={
                        "error": {
                            "code": "UNAUTHORIZED",
                            "message": "Header X-Service-Token tidak valid atau tidak ditemukan.",
                        }
                    },
                )
        return await call_next(request)

    @app.get("/health", response_model=HealthResponse, tags=["Health"])
    async def health() -> HealthResponse:
        return HealthResponse(
            status="ok",
            active_adapter=cfg.price_adapter,
            oil_density_kg_per_l=cfg.pihps_oil_density_kg_per_l,
            target_regions_count=len(wilayah_catalog.default_fetch_targets()),
            commodities_count=len(commodity_catalog.items),
        )

    @app.get("/internal/v1/targets", tags=["Internal"])
    async def list_default_targets() -> dict[str, object]:
        targets = wilayah_catalog.default_fetch_targets()
        return {
            "total_requests": len(targets),
            "region_codes": [t.primary_kode for t in targets],
            "provinces_count": len(wilayah_catalog.provinces),
            "regencies_count": len(wilayah_catalog.regencies),
        }

    @app.post("/internal/v1/fetch", response_model=FetchResponse, tags=["Internal"])
    async def fetch_prices(body: FetchRequest) -> FetchResponse:
        chosen = body.adapter or cfg.price_adapter
        adapter = adapters[chosen]
        try:
            outcome = await adapter.fetch_with_report(body)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

        normalized = [
            normalize_raw_record(rec, oil_density=cfg.pihps_oil_density_kg_per_l)
            for rec in outcome.records
        ]

        return FetchResponse(
            adapter=chosen,
            start_date=outcome.start_date,
            end_date=outcome.end_date,
            fetched_count=len(outcome.records),
            normalized_count=len(normalized),
            skipped_count=outcome.skipped_count,
            failed_count=len(outcome.failed_regions),
            records=normalized,
            failed_regions=outcome.failed_regions,
            errors=outcome.errors,
        )

    @app.post("/internal/v1/ingest/csv", response_model=CsvIngestResponse, tags=["Internal"])
    async def ingest_csv(
        file: UploadFile = File(...),
        jenis: JenisHargaRef = Form(...),
        sumber: str = Form(..., min_length=2, max_length=120),
    ) -> CsvIngestResponse:
        raw_bytes = await file.read(MAX_CSV_BYTES + 1)
        if len(raw_bytes) > MAX_CSV_BYTES:
            raise HTTPException(status_code=413, detail="Ukuran berkas CSV maksimal 5 MB.")
        if not raw_bytes.strip():
            raise HTTPException(status_code=422, detail="Berkas CSV kosong.")

        return parse_csv_prices(
            raw_bytes,
            jenis=jenis,
            sumber=sumber,
            oil_density=cfg.pihps_oil_density_kg_per_l,
        )

    @app.post("/internal/v1/compare", response_model=CompareResponse, tags=["Internal"])
    async def compare_prices(body: CompareRequest) -> CompareResponse:
        return CompareResponse(results=[compare_price_item(item) for item in body.items])

    return app


app = create_app()
