"""Pembanding kewajaran harga (BR-04, BR-05, BR-06) — paritas dengan @kopdes/shared."""

from __future__ import annotations

from decimal import ROUND_HALF_UP, Decimal

from app.models import AnomalyCandidate, CompareItem, CompareResultItem


def _round_int(value: float) -> int:
    return int(Decimal(str(value)).to_integral_value(rounding=ROUND_HALF_UP))


def _round2(value: float) -> float:
    return float(Decimal(str(value)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def compare_price_item(item: CompareItem) -> CompareResultItem:
    harga_kopdes_baku = _round_int(item.harga_kopdes_asli / item.faktor_konversi_satuan)

    selisih_pasar_nominal: int | None = None
    selisih_pasar_persen: float | None = None
    if item.harga_pasar is not None and item.harga_pasar > 0:
        selisih_pasar_nominal = harga_kopdes_baku - item.harga_pasar
        selisih_pasar_persen = _round2((selisih_pasar_nominal / item.harga_pasar) * 100.0)

    selisih_acuan_nominal: int | None = None
    selisih_acuan_persen: float | None = None
    if item.harga_acuan is not None and item.harga_acuan > 0:
        selisih_acuan_nominal = harga_kopdes_baku - item.harga_acuan
        selisih_acuan_persen = _round2((selisih_acuan_nominal / item.harga_acuan) * 100.0)

    t = item.thresholds

    # BR-05: Aturan HET mendahului harga pasar untuk komoditas teregulasi
    if item.teregulasi and item.harga_acuan is not None and item.harga_acuan > 0:
        batas_het = item.harga_acuan * (1.0 + t.toleransi_het / 100.0)
        if harga_kopdes_baku > batas_het:
            return CompareResultItem(
                barang_id=item.barang_id,
                harga_kopdes_baku=harga_kopdes_baku,
                selisih_pasar_nominal=selisih_pasar_nominal,
                selisih_pasar_persen=selisih_pasar_persen,
                selisih_acuan_nominal=selisih_acuan_nominal,
                selisih_acuan_persen=selisih_acuan_persen,
                status_kewajaran="ANOMALI",
                anomaly_candidate=AnomalyCandidate(
                    jenis="HARGA_HET",
                    keparahan="TINGGI",
                    keandalan_rendah=item.is_stale,
                    nilai_terukur=harga_kopdes_baku,
                    nilai_pembanding=item.harga_acuan,
                ),
            )
        if selisih_pasar_persen is None:
            return CompareResultItem(
                barang_id=item.barang_id,
                harga_kopdes_baku=harga_kopdes_baku,
                selisih_pasar_nominal=selisih_pasar_nominal,
                selisih_pasar_persen=selisih_pasar_persen,
                selisih_acuan_nominal=selisih_acuan_nominal,
                selisih_acuan_persen=selisih_acuan_persen,
                status_kewajaran="NORMAL",
                anomaly_candidate=None,
            )

    if selisih_pasar_persen is None or item.harga_pasar is None:
        return CompareResultItem(
            barang_id=item.barang_id,
            harga_kopdes_baku=harga_kopdes_baku,
            selisih_pasar_nominal=selisih_pasar_nominal,
            selisih_pasar_persen=selisih_pasar_persen,
            selisih_acuan_nominal=selisih_acuan_nominal,
            selisih_acuan_persen=selisih_acuan_persen,
            status_kewajaran="BELUM_ADA_PEMBANDING",
            anomaly_candidate=None,
        )

    # BR-04: Harga <= pasar tetap NORMAL
    if selisih_pasar_persen > t.anomali:
        keparahan = "TINGGI" if selisih_pasar_persen > t.tinggi else "SEDANG"
        return CompareResultItem(
            barang_id=item.barang_id,
            harga_kopdes_baku=harga_kopdes_baku,
            selisih_pasar_nominal=selisih_pasar_nominal,
            selisih_pasar_persen=selisih_pasar_persen,
            selisih_acuan_nominal=selisih_acuan_nominal,
            selisih_acuan_persen=selisih_acuan_persen,
            status_kewajaran="ANOMALI",
            anomaly_candidate=AnomalyCandidate(
                jenis="HARGA_PASAR",
                keparahan=keparahan,
                keandalan_rendah=item.is_stale,
                nilai_terukur=harga_kopdes_baku,
                nilai_pembanding=item.harga_pasar,
            ),
        )

    if selisih_pasar_persen > t.perhatian:
        return CompareResultItem(
            barang_id=item.barang_id,
            harga_kopdes_baku=harga_kopdes_baku,
            selisih_pasar_nominal=selisih_pasar_nominal,
            selisih_pasar_persen=selisih_pasar_persen,
            selisih_acuan_nominal=selisih_acuan_nominal,
            selisih_acuan_persen=selisih_acuan_persen,
            status_kewajaran="PERLU_PERHATIAN",
            anomaly_candidate=None,
        )

    return CompareResultItem(
        barang_id=item.barang_id,
        harga_kopdes_baku=harga_kopdes_baku,
        selisih_pasar_nominal=selisih_pasar_nominal,
        selisih_pasar_persen=selisih_pasar_persen,
        selisih_acuan_nominal=selisih_acuan_nominal,
        selisih_acuan_persen=selisih_acuan_persen,
        status_kewajaran="NORMAL",
        anomaly_candidate=None,
    )
