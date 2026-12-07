"use client";

import { KATEGORI_KEPATUHAN_VALUES, type KategoriKepatuhan } from "@kopdes/shared/enums";
import { formatRupiah } from "@kopdes/shared/format";
import { Eye } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { AppShell } from "../../../components/AppShell.tsx";
import {
  KATEGORI_PENGELUARAN_LABELS,
  KepatuhanBadge,
  getCurrentPeriodeClient,
} from "../../../components/Badges.tsx";
import { SlideDrawer } from "../../../components/SlideDrawer.tsx";
import { TableRegion } from "../../../components/TableRegion.tsx";
import { apiRequest } from "../../../lib/api.ts";
import type { KepatuhanDrilldownDto, KepatuhanListItemDto } from "../../../lib/types.ts";

export default function PemerintahKepatuhanPage() {
  const [periode, setPeriode] = useState(getCurrentPeriodeClient);
  const [kategori, setKategori] = useState<"" | KategoriKepatuhan>("");
  const [rows, setRows] = useState<KepatuhanListItemDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [drilldown, setDrilldown] = useState<KepatuhanDrilldownDto | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const sp = new URLSearchParams({ periode, limit: "50" });
      if (kategori) sp.set("kategori", kategori);
      const res = await apiRequest<KepatuhanListItemDto[]>(`/kepatuhan?${sp.toString()}`);
      setRows(res.data);
    } finally {
      setLoading(false);
    }
  }, [periode, kategori]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openDrilldown = async (kopdesId: string) => {
    const res = await apiRequest<KepatuhanDrilldownDto>(`/kepatuhan/${kopdesId}/${periode}`);
    setDrilldown(res.data);
  };

  return (
    <AppShell
      title="Monitoring Kepatuhan Koperasi"
      subtitle="Skor kepatuhan 0–100 dihitung dari 4 komponen berbobot: Bukti Valid (35%), Sinkronisasi POS (20%), Bebas Anomali (25%), dan Disiplin RAB (20%)."
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <input
            aria-label="Periode kepatuhan"
            type="month"
            value={periode}
            onChange={(e) => setPeriode(e.target.value)}
            className="kopdes-input bg-card font-mono text-xs"
          />
          <select
            aria-label="Filter kategori kepatuhan"
            value={kategori}
            onChange={(e) => setKategori(e.target.value as "" | KategoriKepatuhan)}
            className="kopdes-input bg-card text-xs"
          >
            <option value="">Semua Kategori</option>
            {KATEGORI_KEPATUHAN_VALUES.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </div>
      }
    >
      <TableRegion labelledBy="kepatuhan-caption">
        <table className="kopdes-table">
          <caption id="kepatuhan-caption" className="visually-hidden">
            Peringkat skor kepatuhan Kopdes
          </caption>
          <thead>
            <tr>
              <th>Kopdes &amp; Wilayah</th>
              <th>Skor Total</th>
              <th>Bukti</th>
              <th>Sinkron</th>
              <th>Anomali</th>
              <th>RAB</th>
              <th>Rincian</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-xs text-muted">
                  Menghitung skor kepatuhan periode {periode}…
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-xs text-muted">
                  Tidak ada data kepatuhan pada filter ini.
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.kopdes_id}>
                  <th scope="row">
                    <div className="font-semibold text-ink">{r.kopdes_nama}</div>
                    <div className="font-mono text-[11px] font-normal text-muted">
                      {r.kopdes_kode} · {r.kab_kota_nama}
                    </div>
                  </th>
                  <td data-label="Skor Total">
                    <div className="flex items-center gap-2">
                      <span className="font-display text-xl font-medium tabular-nums text-ink">
                        {r.skor_total.toFixed(1)}
                      </span>
                      <KepatuhanBadge kategori={r.kategori} />
                    </div>
                  </td>
                  <td data-label="Bukti" className="font-mono text-xs tabular-nums">
                    {r.skor_bukti.toFixed(0)}
                  </td>
                  <td data-label="Sinkron" className="font-mono text-xs tabular-nums">
                    {r.skor_sinkron.toFixed(0)}
                  </td>
                  <td data-label="Anomali" className="font-mono text-xs tabular-nums">
                    {r.skor_anomali.toFixed(0)}
                  </td>
                  <td data-label="RAB" className="font-mono text-xs tabular-nums">
                    {r.skor_rab.toFixed(0)}
                  </td>
                  <td data-label="Rincian">
                    <button
                      type="button"
                      onClick={() => void openDrilldown(r.kopdes_id)}
                      className="kopdes-btn-secondary px-2.5 py-1 text-xs"
                    >
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" /> Drilldown
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </TableRegion>

      <SlideDrawer
        open={Boolean(drilldown)}
        onClose={() => setDrilldown(null)}
        eyebrow={`Drilldown Kepatuhan · ${drilldown?.periode ?? ""}`}
        title={drilldown?.kopdes_nama ?? "Detail Kepatuhan"}
      >
        {drilldown ? (
          <div className="space-y-5 text-xs">
            <div className="flex items-center justify-between rounded-[10px] border border-line bg-elevated/50 p-4">
              <div>
                <div className="font-mono text-[11px] text-muted">Skor Total BR-19</div>
                <div className="font-display text-4xl font-medium tabular-nums text-ink">
                  {drilldown.skor_total.toFixed(2)}
                </div>
              </div>
              <KepatuhanBadge kategori={drilldown.kategori} />
            </div>

            {/* 4 Komponen Bar */}
            <div className="space-y-3">
              {[
                {
                  label: `Bukti Valid (${drilldown.bobot.bukti}%)`,
                  skor: drilldown.skor_bukti,
                  ratio: `${drilldown.komponen.bukti.pembilang}/${drilldown.komponen.bukti.penyebut} pengeluaran`,
                },
                {
                  label: `Ketepatan Sinkron POS (${drilldown.bobot.sinkron}%)`,
                  skor: drilldown.skor_sinkron,
                  ratio: `${drilldown.komponen.sinkron.pembilang}/${drilldown.komponen.sinkron.penyebut} hari ≤24 jam`,
                },
                {
                  label: `Bebas Anomali (${drilldown.bobot.anomali}%)`,
                  skor: drilldown.skor_anomali,
                  ratio: `Tinggi: ${drilldown.komponen.anomali.tinggi}, Sedang: ${drilldown.komponen.anomali.sedang}, Rendah: ${drilldown.komponen.anomali.rendah}`,
                },
                {
                  label: `Disiplin RAB (${drilldown.bobot.rab}%)`,
                  skor: drilldown.skor_rab,
                  ratio: `${drilldown.komponen.rab.pembilang}/${drilldown.komponen.rab.penyebut} kategori ≤100%`,
                },
              ].map((bar) => (
                <div key={bar.label}>
                  <div className="flex justify-between font-medium text-ink">
                    <span>{bar.label}</span>
                    <span className="font-mono tabular-nums">{bar.skor.toFixed(1)}</span>
                  </div>
                  <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-elevated">
                    <div
                      className={`h-full rounded-full ${
                        bar.skor >= 80
                          ? "bg-[#5E7E57]"
                          : bar.skor >= 60
                            ? "bg-[#C1862A]"
                            : "bg-brand"
                      }`}
                      style={{ width: `${Math.min(100, Math.max(0, bar.skor))}%` }}
                    />
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] text-subtle">{bar.ratio}</div>
                </div>
              ))}
            </div>

            {/* Pemicu Penalti */}
            {drilldown.komponen.bukti.pemicu_penalti.length > 0 ? (
              <div>
                <h3 className="mb-2 font-mono text-[11px] font-semibold text-brand uppercase">
                  Pengeluaran Tanpa Bukti Valid ({drilldown.komponen.bukti.pemicu_penalti.length})
                </h3>
                <div className="space-y-1.5">
                  {drilldown.komponen.bukti.pemicu_penalti.slice(0, 8).map((p) => (
                    <div
                      key={p.pengeluaran_id}
                      className="rounded-[8px] border border-line bg-card p-2.5"
                    >
                      <div className="flex justify-between font-semibold text-ink">
                        <span>{KATEGORI_PENGELUARAN_LABELS[p.kategori]}</span>
                        <span className="font-mono">{formatRupiah(p.nominal)}</span>
                      </div>
                      <div className="text-muted">
                        {p.tanggal} · {p.keterangan} ({p.status_bukti})
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {drilldown.komponen.anomali.pemicu_penalti.length > 0 ? (
              <div>
                <h3 className="mb-2 font-mono text-[11px] font-semibold text-brand uppercase">
                  Anomali Pemicu Penalti ({drilldown.komponen.anomali.pemicu_penalti.length})
                </h3>
                <div className="space-y-1.5">
                  {drilldown.komponen.anomali.pemicu_penalti.slice(0, 8).map((a) => (
                    <div key={a.id} className="rounded-[8px] border border-line bg-card p-2.5">
                      <div className="font-semibold text-ink">{a.judul}</div>
                      <div className="font-mono text-[10px] text-muted">
                        {a.jenis} · {a.keparahan} · {a.status}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {drilldown.komponen.rab.pemicu_penalti.length > 0 ? (
              <div>
                <h3 className="mb-2 font-mono text-[11px] font-semibold text-brand uppercase">
                  Pelanggaran / Kekosongan RAB
                </h3>
                <div className="space-y-1.5">
                  {drilldown.komponen.rab.pemicu_penalti.map((r) => (
                    <div
                      key={r.kategori}
                      className="rounded-[8px] border border-line bg-card p-2.5"
                    >
                      <div className="font-semibold text-ink">
                        {KATEGORI_PENGELUARAN_LABELS[r.kategori]} — {r.alasan}
                      </div>
                      <div className="font-mono text-[10px] text-muted">
                        Aktual {formatRupiah(r.pengeluaran_neto)} / RAB {formatRupiah(r.anggaran)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </SlideDrawer>
    </AppShell>
  );
}
