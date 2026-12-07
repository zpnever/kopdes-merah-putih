"""Kontrak Pydantic v2 untuk Price Engine (ARCHITECTURE.md §8 & API_CONTRACTS.md §4)."""

from __future__ import annotations

from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field, model_validator

JenisHargaRef = Literal["PASAR_PIHPS", "HARGA_ACUAN_HET"]
StatusKewajaran = Literal["NORMAL", "PERLU_PERHATIAN", "ANOMALI", "BELUM_ADA_PEMBANDING"]
JenisAnomaliHarga = Literal["HARGA_HET", "HARGA_PASAR"]
TingkatKeparahan = Literal["SEDANG", "TINGGI"]


class RawPriceRecord(BaseModel):
    external_commodity_code: str
    external_commodity_name: str
    unit_raw: str
    region_code: str
    region_name: str
    price_idr: int
    price_date: date
    source_name: str
    source_url: str | None = None
    fetched_at: datetime
    region_level: Literal["NASIONAL", "PROVINSI", "KAB_KOTA"] = "PROVINSI"
    proxy_parent: str | None = None
    is_oil: bool = False


class NormalizedPriceRecord(BaseModel):
    external_commodity_code: str
    commodity_kode: str
    external_commodity_name: str
    unit_raw: str
    unit_baku: str
    conversion_factor: float
    region_code: str
    region_name: str
    price_raw_idr: int
    price_idr: int
    price_date: date
    jenis: JenisHargaRef = "PASAR_PIHPS"
    source_name: str
    source_url: str | None = None
    no_regulasi: str | None = None
    berlaku_selesai: date | None = None
    fetched_at: datetime


class FetchParams(BaseModel):
    start_date: date | None = None
    end_date: date | None = None
    region_codes: list[str] | None = None
    commodity_codes: list[str] | None = None

    @model_validator(mode="after")
    def validate_dates(self) -> FetchParams:
        if self.start_date and self.end_date:
            if self.end_date < self.start_date:
                raise ValueError("end_date harus sama atau setelah start_date.")
            delta = (self.end_date - self.start_date).days
            if delta > 90:
                raise ValueError("Rentang tanggal maksimal 90 hari per permintaan.")
        return self


class FetchRequest(FetchParams):
    adapter: Literal["mock", "pihps"] | None = None


class FailedRegion(BaseModel):
    region_code: str
    province_id: int | None = None
    regency_id: int | None = None
    status_code: int | None = None
    reason: str


class RecordError(BaseModel):
    raw: str
    reason: str


class FetchResponse(BaseModel):
    adapter: Literal["mock", "pihps"]
    start_date: date
    end_date: date
    fetched_count: int
    normalized_count: int
    skipped_count: int
    failed_count: int
    records: list[NormalizedPriceRecord]
    failed_regions: list[FailedRegion]
    errors: list[RecordError]


class CsvIngestResponse(BaseModel):
    normalized_count: int
    failed_count: int
    records: list[NormalizedPriceRecord]
    errors: list[RecordError]


class CompareThresholds(BaseModel):
    perhatian: float = Field(default=10.0, ge=0)
    anomali: float = Field(default=20.0, ge=0)
    tinggi: float = Field(default=35.0, ge=0)
    toleransi_het: float = Field(default=0.0, ge=0)


class CompareItem(BaseModel):
    barang_id: str
    harga_kopdes_asli: int = Field(gt=0)
    faktor_konversi_satuan: float = Field(default=1.0, gt=0)
    teregulasi: bool = False
    harga_pasar: int | None = None
    harga_acuan: int | None = None
    is_stale: bool = False
    thresholds: CompareThresholds = Field(default_factory=CompareThresholds)


class CompareRequest(BaseModel):
    items: list[CompareItem] = Field(min_length=1, max_length=2000)


class AnomalyCandidate(BaseModel):
    jenis: JenisAnomaliHarga
    keparahan: TingkatKeparahan
    keandalan_rendah: bool
    nilai_terukur: int
    nilai_pembanding: int


class CompareResultItem(BaseModel):
    barang_id: str
    harga_kopdes_baku: int
    selisih_pasar_nominal: int | None
    selisih_pasar_persen: float | None
    selisih_acuan_nominal: int | None
    selisih_acuan_persen: float | None
    status_kewajaran: StatusKewajaran
    anomaly_candidate: AnomalyCandidate | None = None


class CompareResponse(BaseModel):
    results: list[CompareResultItem]


class HealthResponse(BaseModel):
    status: Literal["ok"]
    active_adapter: Literal["mock", "pihps"]
    oil_density_kg_per_l: float
    target_regions_count: int
    commodities_count: int
