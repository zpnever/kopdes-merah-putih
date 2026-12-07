"""Pengujian unit & integrasi Kopdes Price Engine (Verification Gate P5)."""

from __future__ import annotations

from datetime import UTC, date, datetime
from urllib.parse import parse_qs, urlparse

import httpx
import pytest
from fastapi.testclient import TestClient

from app.adapters.pihps import PihpsScraperAdapter
from app.config import DEFAULT_COMCAT_ID, DEFAULT_PIHPS_BASE_URL, Settings
from app.main import create_app
from app.mappings import load_commodity_catalog, load_wilayah_catalog
from app.normalizer import (
    build_pihps_source_label,
    convert_oil_kg_to_liter,
    normalize_commodity_name,
    parse_bi_date,
    parse_bi_price,
)

TEST_TOKEN = "test_service_token_super_secret_123"


def make_test_settings(**overrides: object) -> Settings:
    defaults: dict[str, object] = {
        "service_auth_token": TEST_TOKEN,
        "price_adapter": "pihps",
        "pihps_base_url": DEFAULT_PIHPS_BASE_URL,
        "pihps_comcat_id": DEFAULT_COMCAT_ID,
        "pihps_oil_density_kg_per_l": 0.90,
        "pihps_lookback_days": 7,
        "pihps_concurrency": 3,
        "pihps_delay_min_ms": 0,
        "pihps_delay_max_ms": 0,
        "pihps_timeout_seconds": 5.0,
        "pihps_max_retries": 2,
        "pihps_retry_backoffs": (0.0, 0.0),
        "pihps_user_agent": "KopdesTest/1.0",
    }
    defaults.update(overrides)
    return Settings(**defaults)  # type: ignore[arg-type]


SAMPLE_BI_PAYLOAD = {
    "data": [
        {
            "no": "I",
            "name": "Beras",
            "level": 1,
            "04/12/2026": "15,600",
            "07/12/2026": "15,600",
        },
        {
            "no": 4,
            "name": "Beras Kualitas Medium II",
            "level": 2,
            "04/12/2026": "15,500",
            "07/12/2026": "15,750",
        },
        {
            "no": "VII",
            "name": "Cabai Merah",
            "level": 1,
            "04/12/2026": "52,000",
            "07/12/2026": "53,000",
        },
        {
            "no": 14,
            "name": "Cabai Merah Keriting ",  # trailing space nyata dari live BI!
            "level": 2,
            "04/12/2026": "49,800",
            "07/12/2026": "-",  # belum melapor -> skip tenang
        },
        {
            "no": 19,
            "name": "Minyak Goreng Kemasan Bermerk 2",
            "level": 2,
            "04/12/2026": "24,000",  # × 0.90 = 21.600 / liter
            "07/12/2026": "",  # kosong -> skip tenang
        },
        {
            "no": 20,
            "name": "Minyak Goreng Curah",
            "level": 2,
            "04/12/2026": "0",  # <= 0 -> skip tenang
            "07/12/2026": "18,000",  # × 0.90 = 16.200 / liter
        },
        {
            "no": 99,
            "name": "Komoditas Baru Eksperimen BI",
            "level": 2,
            "07/12/2026": "12,000",
        },
    ]
}


def test_static_mappings_match_contract_counts() -> None:
    wilayah = load_wilayah_catalog()
    commodities = load_commodity_catalog()

    assert wilayah.national_kode == "00"
    assert len(wilayah.provinces) == 38
    assert len({p.kode for p in wilayah.provinces}) == 38
    assert len(wilayah.regencies) == 98
    assert len({r.kode for r in wilayah.regencies}) == 98
    assert len({r.regency_id for r in wilayah.regencies}) == 98

    # Total request default: 1 nasional + 34 prov BI + 98 kab/kota BI = 133
    default_targets = wilayah.default_fetch_targets()
    assert len(default_targets) == 133

    # Cek fan-out 4 DOB Papua (93/94/95 dari 33, 96 dari 34)
    papua_target = next(t for t in default_targets if t.level == "PROVINSI" and t.province_id == 33)
    assert [e.kode for e in papua_target.emit_regions] == ["91", "93", "94", "95"]

    pabar_target = next(t for t in default_targets if t.level == "PROVINSI" and t.province_id == 34)
    assert [e.kode for e in pabar_target.emit_regions] == ["92", "96"]

    # 21 sub-komoditas level 2 BI
    assert len(commodities.items) == 21
    assert len({c.kode_pihps for c in commodities.items}) == 21
    assert len({c.kode for c in commodities.items}) == 21
    assert sum(1 for c in commodities.items if c.is_oil) == 3


def test_normalizer_helpers() -> None:
    assert normalize_commodity_name("Cabai Merah Keriting ") == "Cabai Merah Keriting"
    assert normalize_commodity_name("  Beras   Kualitas  Medium II ") == "Beras Kualitas Medium II"
    assert parse_bi_date("04/12/2026") == date(2026, 12, 4)
    assert parse_bi_date("31/02/2026") is None
    assert parse_bi_date("name") is None

    assert parse_bi_price("15,600") == 15600
    assert parse_bi_price(" 140,250 ") == 140250
    assert parse_bi_price("-") is None
    assert parse_bi_price("") is None
    assert parse_bi_price(None) is None
    assert parse_bi_price("0") is None
    assert parse_bi_price("-500") is None

    assert convert_oil_kg_to_liter(24000, 0.90) == 21600
    assert convert_oil_kg_to_liter(18000, 0.90) == 16200

    # Label sumber deterministik (API_PIHIPS_CONTRACT.md §4)
    assert build_pihps_source_label("KAB_KOTA") == "PIHPS Bank Indonesia"
    assert (
        build_pihps_source_label("KAB_KOTA", is_oil=True)
        == "PIHPS Bank Indonesia (konv. 0,90 kg/L)"
    )
    assert (
        build_pihps_source_label("PROVINSI")
        == "PIHPS Bank Indonesia (Rata-rata Provinsi)"
    )
    assert (
        build_pihps_source_label("PROVINSI", is_oil=True)
        == "PIHPS Bank Indonesia (Rata-rata Provinsi; konv. 0,90 kg/L)"
    )
    assert (
        build_pihps_source_label("PROVINSI", proxy_parent="91", is_oil=True)
        == "PIHPS Bank Indonesia (Rata-rata Prov. Papua — Proksi; konv. 0,90 kg/L)"
    )
    assert (
        build_pihps_source_label("PROVINSI", proxy_parent="92", is_oil=True)
        == "PIHPS Bank Indonesia (Rata-rata Prov. Papua Barat — Proksi; konv. 0,90 kg/L)"
    )
    assert (
        build_pihps_source_label("NASIONAL", is_oil=True)
        == "PIHPS Bank Indonesia (Rata-rata Nasional; konv. 0,90 kg/L)"
    )
    # Pastikan semua label <= 120 karakter (VARCHAR(120))
    for level in ("KAB_KOTA", "PROVINSI", "NASIONAL"):
        for proxy in (None, "91", "92"):
            for oil in (False, True):
                assert (
                    len(build_pihps_source_label(level, proxy_parent=proxy, is_oil=oil)) <= 120
                )


def test_service_token_middleware_and_health() -> None:
    app = create_app(make_test_settings(price_adapter="mock"))
    client = TestClient(app)

    health = client.get("/health")
    assert health.status_code == 200
    assert health.json()["status"] == "ok"
    assert health.json()["active_adapter"] == "mock"
    assert health.json()["target_regions_count"] == 133
    assert health.json()["commodities_count"] == 21

    # Tanpa token -> 401
    r_missing = client.post("/internal/v1/fetch", json={})
    assert r_missing.status_code == 401
    assert r_missing.json()["error"]["code"] == "UNAUTHORIZED"

    # Token salah -> 401
    r_wrong = client.post(
        "/internal/v1/fetch",
        headers={"X-Service-Token": "wrong_token"},
        json={},
    )
    assert r_wrong.status_code == 401

    # Token benar -> 200
    r_ok = client.post(
        "/internal/v1/fetch",
        headers={"X-Service-Token": TEST_TOKEN},
        json={
            "adapter": "mock",
            "region_codes": ["00"],
            "start_date": "2026-12-07",
            "end_date": "2026-12-07",
        },
    )
    assert r_ok.status_code == 200
    body = r_ok.json()
    assert body["adapter"] == "mock"
    assert body["normalized_count"] == 21


@pytest.mark.asyncio
async def test_pihps_adapter_query_params_parsing_oil_conversion_and_papua_fanout() -> None:
    captured_queries: list[dict[str, list[str]]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        parsed = urlparse(str(request.url))
        qs = parse_qs(parsed.query, keep_blank_values=True)
        captured_queries.append(qs)
        return httpx.Response(
            200,
            headers={"content-type": "application/json; charset=utf-8"},
            json=SAMPLE_BI_PAYLOAD,
        )

    settings = make_test_settings()
    adapter = PihpsScraperAdapter(
        settings,
        transport=httpx.MockTransport(handler),
        now_provider=lambda: datetime(2026, 12, 7, 8, 0, tzinfo=UTC),
    )
    app = create_app(settings, pihps_adapter=adapter)
    client = TestClient(app)

    # Uji:
    # - "00" (nasional -> tanpa province_id & regency_id)
    # - "3204" & "32" (fallback Kab. Bandung -> deduplikasi jadi 1 request province_id=12)
    # - "3273" (Kota Bandung -> province_id=12 & regency_id=27)
    # - "91" (Papua -> 1 request province_id=33, fan-out ke 91, 93, 94, 95)
    # - "92" (Papua Barat -> 1 request province_id=34, fan-out ke 92, 96)
    res = client.post(
        "/internal/v1/fetch",
        headers={"X-Service-Token": TEST_TOKEN},
        json={
            "adapter": "pihps",
            "start_date": "2026-12-04",
            "end_date": "2026-12-07",
            "region_codes": ["00", "3204", "32", "3273", "91", "92"],
        },
    )
    assert res.status_code == 200
    data = res.json()

    # Tepat 5 HTTP request (3204 & 32 dideduplikasi, 93/94/95 & 96 tanpa request tambahan!)
    assert len(captured_queries) == 5

    # Cek parameter nasional: TIDAK ADA province_id maupun regency_id
    nat_qs = next(q for q in captured_queries if "province_id" not in q)
    assert "regency_id" not in nat_qs
    assert nat_qs["price_type_id"] == ["1"]
    assert nat_qs["market_id"] == [""]
    assert nat_qs["tipe_laporan"] == ["1"]

    # Cek parameter provinsi Jabar (fallback 3204 + 32): ada province_id=12, TIDAK ADA regency_id
    jabar_qs = [
        q for q in captured_queries if q.get("province_id") == ["12"] and "regency_id" not in q
    ]
    assert len(jabar_qs) == 1

    # Cek parameter Kota Bandung (3273): province_id=12 & regency_id=27
    bdg_qs = [
        q
        for q in captured_queries
        if q.get("province_id") == ["12"] and q.get("regency_id") == ["27"]
    ]
    assert len(bdg_qs) == 1

    records = data["records"]
    # Emit regions: 00 (1) + 32 (1) + 3273 (1) + 91,93,94,95 (4) + 92,96 (2) = 9 region emissions
    # Per payload valid cells (level 2 known):
    # - Beras Medium II: 04/12 (15500), 07/12 (15750) -> 2
    # - Cabai Merah Keriting (stripped!): 04/12 (49800), 07/12 skipped ("-") -> 1
    # - Minyak Goreng Kemasan 2: 04/12 (24000 -> 21600), 07/12 skipped ("") -> 1
    # - Minyak Goreng Curah: 04/12 skipped ("0"), 07/12 (18000 -> 16200) -> 1
    # Total = 5 cells × 9 emitted regions = 45 records!
    assert data["normalized_count"] == 45
    assert data["skipped_count"] == 3 * 5  # 3 skipped cells per 5 HTTP calls
    assert data["failed_count"] == 0

    # Unknown commodity tercatat sebagai warning tanpa menggagalkan wilayah
    assert len(data["errors"]) == 5
    assert all(e["reason"] == "UNKNOWN_COMMODITY" for e in data["errors"])

    # Level 1 tidak pernah masuk
    assert all(r["external_commodity_name"] != "Beras" for r in records)
    assert all(r["external_commodity_name"] != "Cabai Merah" for r in records)

    # Trailing space ter-strip
    cabai_bdg = next(
        r
        for r in records
        if r["region_code"] == "3273"
        and r["external_commodity_code"] == "PIHPS_CABAI_MERAH_KERITING"
    )
    assert cabai_bdg["external_commodity_name"] == "Cabai Merah Keriting"
    assert cabai_bdg["price_date"] == "2026-12-04"
    assert cabai_bdg["price_idr"] == 49800
    assert cabai_bdg["source_name"] == "PIHPS Bank Indonesia"

    # Konversi minyak goreng Rp/kg -> Rp/liter (× 0.90)
    oil_bdg = next(
        r
        for r in records
        if r["region_code"] == "3273" and r["external_commodity_code"] == "PIHPS_MG_KEMASAN_2"
    )
    assert oil_bdg["price_raw_idr"] == 24000
    assert oil_bdg["price_idr"] == 21600
    assert oil_bdg["unit_raw"] == "kg"
    assert oil_bdg["unit_baku"] == "liter"
    assert oil_bdg["conversion_factor"] == 0.9
    assert oil_bdg["source_name"] == "PIHPS Bank Indonesia (konv. 0,90 kg/L)"

    # Fallback 3204 tersimpan di region_code "32" (bukan "3204")
    assert all(r["region_code"] != "3204" for r in records)
    jabar_rec = next(
        r
        for r in records
        if r["region_code"] == "32" and r["external_commodity_code"] == "PIHPS_BERAS_MED_2"
    )
    assert jabar_rec["source_name"] == "PIHPS Bank Indonesia (Rata-rata Provinsi)"

    # Fan-out 4 DOB Papua dengan label proksi deterministik
    for dob in ("93", "94", "95"):
        dob_oil = next(
            r
            for r in records
            if r["region_code"] == dob and r["external_commodity_code"] == "PIHPS_MG_CURAH"
        )
        assert dob_oil["price_idr"] == 16200
        assert (
            dob_oil["source_name"]
            == "PIHPS Bank Indonesia (Rata-rata Prov. Papua — Proksi; konv. 0,90 kg/L)"
        )

    pbd_beras = next(
        r
        for r in records
        if r["region_code"] == "96" and r["external_commodity_code"] == "PIHPS_BERAS_MED_2"
    )
    assert (
        pbd_beras["source_name"]
        == "PIHPS Bank Indonesia (Rata-rata Prov. Papua Barat — Proksi)"
    )


def test_pihps_partial_failure_and_retry() -> None:
    attempts_by_reg: dict[str, int] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        qs = parse_qs(urlparse(str(request.url)).query)
        reg = qs.get("regency_id", ["none"])[0]
        attempts_by_reg[reg] = attempts_by_reg.get(reg, 0) + 1

        if reg == "27":  # Kota Bandung -> sukses setelah 1x retry (HTTP 503 lalu 200)
            if attempts_by_reg[reg] == 1:
                return httpx.Response(503, text="Service Unavailable")
            return httpx.Response(
                200,
                headers={"content-type": "application/json"},
                json=SAMPLE_BI_PAYLOAD,
            )
        if reg == "30":  # Kota Bekasi -> selalu HTML maintenance (non-JSON) -> gagal setelah retry
            return httpx.Response(
                200,
                headers={"content-type": "text/html"},
                text="<html>Maintenance</html>",
            )
        return httpx.Response(429, text="Too Many Requests")

    settings = make_test_settings(pihps_max_retries=2, pihps_retry_backoffs=(0.0, 0.0))
    adapter = PihpsScraperAdapter(settings, transport=httpx.MockTransport(handler))
    app = create_app(settings, pihps_adapter=adapter)
    client = TestClient(app)

    res = client.post(
        "/internal/v1/fetch",
        headers={"X-Service-Token": TEST_TOKEN},
        json={
            "adapter": "pihps",
            "start_date": "2026-12-04",
            "end_date": "2026-12-07",
            "region_codes": ["3273", "3275", "3271"],
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["normalized_count"] == 5  # 3273 berhasil!
    assert body["failed_count"] == 2  # 3275 & 3271 gagal setelah 3 total attempt (1 + 2 retry)
    assert attempts_by_reg == {"27": 2, "30": 3, "31": 3}

    failed_codes = {f["region_code"]: f["reason"] for f in body["failed_regions"]}
    assert "3275" in failed_codes and "NON_JSON" in failed_codes["3275"]
    assert failed_codes["3271"] == "HTTP_429"


def test_date_range_max_90_days_validation() -> None:
    app = create_app(make_test_settings(price_adapter="mock"))
    client = TestClient(app)

    res = client.post(
        "/internal/v1/fetch",
        headers={"X-Service-Token": TEST_TOKEN},
        json={"start_date": "2026-01-01", "end_date": "2026-06-01"},
    )
    assert res.status_code == 422


def test_csv_ingest_and_compare_endpoints() -> None:
    app = create_app(make_test_settings(price_adapter="mock"))
    client = TestClient(app)

    csv_content = (
        "komoditas_kode,wilayah_kode,tanggal,harga,no_regulasi,satuan\n"
        "BERAS_SPHP,00,2026-12-07,12500,Perbadan 5/2026,kg\n"
        "MINYAK_CURAH,32,07/12/2026,20.000,,kg\n"
        "TEPUNG_TERIGU,3204,2026-12-07,-500,,kg\n"
        "GULA_PASIR,32,bad-date,17500,,kg\n"
    )

    res_csv = client.post(
        "/internal/v1/ingest/csv",
        headers={"X-Service-Token": TEST_TOKEN},
        data={"jenis": "PASAR_PIHPS", "sumber": "Impor Manual Dinas"},
        files={"file": ("harga.csv", csv_content.encode("utf-8"), "text/csv")},
    )
    assert res_csv.status_code == 200
    out = res_csv.json()
    assert out["normalized_count"] == 2
    assert out["failed_count"] == 2
    oil = next(r for r in out["records"] if r["commodity_kode"] == "MINYAK_CURAH")
    assert oil["price_raw_idr"] == 20000
    assert oil["price_idr"] == 18000  # konv. × 0.90

    res_cmp = client.post(
        "/internal/v1/compare",
        headers={"X-Service-Token": TEST_TOKEN},
        json={
            "items": [
                {
                    "barang_id": "b1",
                    "harga_kopdes_asli": 65000,
                    "faktor_konversi_satuan": 5,
                    "teregulasi": True,
                    "harga_pasar": 14000,
                    "harga_acuan": 12500,
                    "is_stale": False,
                },
                {
                    "barang_id": "b2",
                    "harga_kopdes_asli": 22000,
                    "faktor_konversi_satuan": 1,
                    "teregulasi": False,
                    "harga_pasar": 17000,
                    "is_stale": True,
                },
                {
                    "barang_id": "b3",
                    "harga_kopdes_asli": 15000,
                    "faktor_konversi_satuan": 1,
                    "teregulasi": False,
                    "harga_pasar": 16000,
                    "is_stale": False,
                },
            ]
        },
    )
    assert res_cmp.status_code == 200
    cmp_results = {r["barang_id"]: r for r in res_cmp.json()["results"]}
    assert cmp_results["b1"]["status_kewajaran"] == "ANOMALI"
    assert cmp_results["b1"]["anomaly_candidate"]["jenis"] == "HARGA_HET"
    assert cmp_results["b1"]["anomaly_candidate"]["keparahan"] == "TINGGI"

    assert cmp_results["b2"]["status_kewajaran"] == "ANOMALI"
    assert cmp_results["b2"]["anomaly_candidate"]["jenis"] == "HARGA_PASAR"
    assert cmp_results["b2"]["anomaly_candidate"]["keparahan"] == "SEDANG"
    assert cmp_results["b2"]["anomaly_candidate"]["keandalan_rendah"] is True

    assert cmp_results["b3"]["status_kewajaran"] == "NORMAL"
    assert cmp_results["b3"]["selisih_pasar_nominal"] == -1000
