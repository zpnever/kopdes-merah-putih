"""Loader mapping statis wilayah & komoditas BI PIHPS (API_PIHIPS_CONTRACT.md §3 & §5)."""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Literal

MAPPINGS_DIR = Path(__file__).resolve().parent
_WS_RE = re.compile(r"\s+")


def clean_name_key(raw: str) -> str:
    return _WS_RE.sub(" ", raw.strip()).lower()


@dataclass(frozen=True, slots=True)
class ProvinceMapping:
    kode: str
    nama: str
    province_id: int
    proxy_of: str | None


@dataclass(frozen=True, slots=True)
class RegencyMapping:
    kode: str
    parent_kode: str
    nama: str
    bi_label: str
    province_id: int
    regency_id: int


@dataclass(frozen=True, slots=True)
class CommodityMapping:
    bi_cat: str
    bi_name: str
    kode: str
    kode_pihps: str
    kategori: str
    unit_raw: str
    unit_baku: str
    is_oil: bool
    seed_uuid_num: int


@dataclass(frozen=True, slots=True)
class EmitRegion:
    kode: str
    nama: str
    level: Literal["NASIONAL", "PROVINSI", "KAB_KOTA"]
    proxy_parent: str | None = None


@dataclass(frozen=True, slots=True)
class FetchTarget:
    """Satu target HTTP request unik ke endpoint BI GetGridDataDaerah."""

    primary_kode: str
    level: Literal["NASIONAL", "PROVINSI", "KAB_KOTA"]
    province_id: int | None
    regency_id: int | None
    emit_regions: tuple[EmitRegion, ...]


@dataclass(frozen=True, slots=True)
class WilayahCatalog:
    national_kode: str
    national_nama: str
    provinces: tuple[ProvinceMapping, ...]
    regencies: tuple[RegencyMapping, ...]
    province_by_kode: dict[str, ProvinceMapping]
    provinces_by_bi_id: dict[int, tuple[ProvinceMapping, ...]]
    regency_by_kode: dict[str, RegencyMapping]

    def default_fetch_targets(self) -> list[FetchTarget]:
        """Menghasilkan tepat 133 target request BI: 1 nasional + 34 provinsi + 98 kab/kota."""
        targets: list[FetchTarget] = [
            FetchTarget(
                primary_kode=self.national_kode,
                level="NASIONAL",
                province_id=None,
                regency_id=None,
                emit_regions=(
                    EmitRegion(
                        kode=self.national_kode,
                        nama=self.national_nama,
                        level="NASIONAL",
                    ),
                ),
            )
        ]

        seen_bi_prov: set[int] = set()
        for prov in self.provinces:
            if prov.proxy_of is not None or prov.province_id in seen_bi_prov:
                continue
            seen_bi_prov.add(prov.province_id)
            group = self.provinces_by_bi_id[prov.province_id]
            emits = tuple(
                EmitRegion(
                    kode=p.kode,
                    nama=p.nama,
                    level="PROVINSI",
                    proxy_parent=p.proxy_of,
                )
                for p in group
            )
            targets.append(
                FetchTarget(
                    primary_kode=prov.kode,
                    level="PROVINSI",
                    province_id=prov.province_id,
                    regency_id=None,
                    emit_regions=emits,
                )
            )

        for reg in self.regencies:
            targets.append(
                FetchTarget(
                    primary_kode=reg.kode,
                    level="KAB_KOTA",
                    province_id=reg.province_id,
                    regency_id=reg.regency_id,
                    emit_regions=(
                        EmitRegion(
                            kode=reg.kode,
                            nama=reg.nama,
                            level="KAB_KOTA",
                        ),
                    ),
                )
            )

        return targets

    def resolve_fetch_targets(
        self,
        region_codes: list[str] | None,
    ) -> tuple[list[FetchTarget], list[str]]:
        """Resolusi daftar kode wilayah Kemendagri ke target request BI terdeduplikasi.

        Aturan (API_PIHIPS_CONTRACT.md §5):
        - `None` -> seluruh 133 target penuh (termasuk fan-out 4 DOB Papua `93/94/95/96`).
        - `"00"` -> nasional (tanpa `province_id` & `regency_id`).
        - Kode kab/kota yang terdaftar di 98 BI -> request dengan `province_id` & `regency_id`.
        - Kode kab/kota non-BI (mis. `"3204"`, `"3507"`, `"3578"`) -> fallback ke request provinsi
          (tanpa `regency_id`), dideduplikasi terhadap kode provinsinya, dan di-emit pada kode
          provinsi (`"32"`, `"35"`, dst.).
        - Kode provinsi induk Papua (`"91"`) / Papua Barat (`"92"`) -> 1 request BI + fan-out ke
          provinsi DOB proksinya (`93/94/95` atau `96`) tanpa request tambahan.
        - Kode provinsi proksi diminta sendiri (mis. `["93"]`) -> 1 request `province_id=33`,
          emit `"93"` dengan label proksi.
        """
        if region_codes is None:
            return self.default_fetch_targets(), []

        unknown: list[str] = []
        # Key: (level, province_id, regency_id) -> dict[emit_kode, EmitRegion]
        grouped: dict[tuple[str, int | None, int | None], dict[str, EmitRegion]] = {}
        primary_by_key: dict[tuple[str, int | None, int | None], str] = {}

        def add_emit(
            key: tuple[Literal["NASIONAL", "PROVINSI", "KAB_KOTA"], int | None, int | None],
            primary: str,
            emit: EmitRegion,
        ) -> None:
            if key not in grouped:
                grouped[key] = {}
                primary_by_key[key] = primary
            grouped[key][emit.kode] = emit

        for raw in region_codes:
            code = raw.strip().replace(".", "")
            if not code:
                continue

            if code == self.national_kode:
                add_emit(
                    ("NASIONAL", None, None),
                    self.national_kode,
                    EmitRegion(kode=self.national_kode, nama=self.national_nama, level="NASIONAL"),
                )
                continue

            if code in self.regency_by_kode:
                reg = self.regency_by_kode[code]
                add_emit(
                    ("KAB_KOTA", reg.province_id, reg.regency_id),
                    reg.kode,
                    EmitRegion(kode=reg.kode, nama=reg.nama, level="KAB_KOTA"),
                )
                continue

            if code in self.province_by_kode:
                prov = self.province_by_kode[code]
                key: tuple[Literal["NASIONAL", "PROVINSI", "KAB_KOTA"], int | None, int | None] = (
                    "PROVINSI",
                    prov.province_id,
                    None,
                )
                if prov.proxy_of is None:
                    # Induk provinsi (termasuk 91 -> 91,93,94,95 dan 92 -> 92,96)
                    for member in self.provinces_by_bi_id[prov.province_id]:
                        add_emit(
                            key,
                            prov.kode,
                            EmitRegion(
                                kode=member.kode,
                                nama=member.nama,
                                level="PROVINSI",
                                proxy_parent=member.proxy_of,
                            ),
                        )
                else:
                    add_emit(
                        key,
                        prov.kode,
                        EmitRegion(
                            kode=prov.kode,
                            nama=prov.nama,
                            level="PROVINSI",
                            proxy_parent=prov.proxy_of,
                        ),
                    )
                continue

            # Fallback kab/kota non-daftar (4 digit) -> provinsi induk (tanpa regency_id)
            if len(code) >= 4 and code.isdigit() and code[:2] in self.province_by_kode:
                prov = self.province_by_kode[code[:2]]
                add_emit(
                    ("PROVINSI", prov.province_id, None),
                    prov.kode,
                    EmitRegion(
                        kode=prov.kode,
                        nama=prov.nama,
                        level="PROVINSI",
                        proxy_parent=prov.proxy_of,
                    ),
                )
                continue

            unknown.append(raw)

        targets: list[FetchTarget] = []
        for (level, prov_id, reg_id), emits_map in grouped.items():
            targets.append(
                FetchTarget(
                    primary_kode=primary_by_key[(level, prov_id, reg_id)],
                    level=level,  # type: ignore[arg-type]
                    province_id=prov_id,
                    regency_id=reg_id,
                    emit_regions=tuple(emits_map.values()),
                )
            )
        return targets, unknown


@dataclass(frozen=True, slots=True)
class CommodityCatalog:
    items: tuple[CommodityMapping, ...]
    by_bi_name: dict[str, CommodityMapping]
    by_kode_pihps: dict[str, CommodityMapping]
    by_kode: dict[str, CommodityMapping]

    def match_bi_name(self, raw_name: str) -> CommodityMapping | None:
        return self.by_bi_name.get(clean_name_key(raw_name))

    def match_any_code(self, raw_code: str) -> CommodityMapping | None:
        upper = raw_code.strip().upper()
        return self.by_kode_pihps.get(upper) or self.by_kode.get(upper)


@lru_cache(maxsize=1)
def load_wilayah_catalog() -> WilayahCatalog:
    data = json.loads((MAPPINGS_DIR / "wilayah_pihps.json").read_text(encoding="utf-8"))
    provinces = tuple(ProvinceMapping(**p) for p in data["provinces"])
    regencies = tuple(RegencyMapping(**r) for r in data["regencies"])

    province_by_kode = {p.kode: p for p in provinces}
    grouped_bi: dict[int, list[ProvinceMapping]] = {}
    for p in provinces:
        grouped_bi.setdefault(p.province_id, []).append(p)
    provinces_by_bi_id = {
        bi_id: tuple(sorted(lst, key=lambda x: (0 if x.proxy_of is None else 1, x.kode)))
        for bi_id, lst in grouped_bi.items()
    }
    regency_by_kode = {r.kode: r for r in regencies}

    return WilayahCatalog(
        national_kode=data["national"]["kode"],
        national_nama=data["national"]["nama"],
        provinces=provinces,
        regencies=regencies,
        province_by_kode=province_by_kode,
        provinces_by_bi_id=provinces_by_bi_id,
        regency_by_kode=regency_by_kode,
    )


@lru_cache(maxsize=1)
def load_commodity_catalog() -> CommodityCatalog:
    data = json.loads((MAPPINGS_DIR / "commodities_pihps.json").read_text(encoding="utf-8"))
    items = tuple(CommodityMapping(**c) for c in data["commodities"])
    return CommodityCatalog(
        items=items,
        by_bi_name={clean_name_key(c.bi_name): c for c in items},
        by_kode_pihps={c.kode_pihps.upper(): c for c in items},
        by_kode={c.kode.upper(): c for c in items},
    )
