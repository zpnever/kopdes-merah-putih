"use client";

import { Eye } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { AppShell } from "../../../components/AppShell.tsx";
import {
  DisclaimerBanner,
  JENIS_ANOMALI_LABELS,
  KeparahanBadge,
  StatusAnomaliBadge,
} from "../../../components/Badges.tsx";
import { SlideDrawer } from "../../../components/SlideDrawer.tsx";
import { TableRegion } from "../../../components/TableRegion.tsx";
import { apiRequest } from "../../../lib/api.ts";
import type { AnomaliDetailDto, AnomaliDto } from "../../../lib/types.ts";

const TABS = [
  { key: "ALL", label: "Semua" },
  { key: "HARGA", label: "Harga" },
  { key: "ANGGARAN", label: "Anggaran" },
  { key: "STOK", label: "Stok" },
  { key: "BUKTI", label: "Bukti" },
  { key: "OVERRIDE", label: "Override" },
] as const;

export default function PengurusAnomaliPage() {
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("ALL");
  const [rows, setRows] = useState<AnomaliDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState<AnomaliDetailDto | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<AnomaliDto[]>(`/anomali?tab=${tab}&limit=50`);
      setRows(res.data);
    } finally {
      setLoading(false);
    }
  }, [tab]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openDetail = async (id: string) => {
    const res = await apiRequest<AnomaliDetailDto>(`/anomali/${id}`);
    setDetail(res.data);
  };

  return (
    <AppShell
      title="Daftar Anomali Koperasi"
      subtitle="Pantau indikasi anomali pada Kopdes Anda beserta catatan hasil klarifikasi atau pemeriksaan Pemerintah."
    >
      <div className="mb-5">
        <DisclaimerBanner />
      </div>

      <div
        role="tablist"
        aria-label="Kategori anomali"
        className="mb-5 flex gap-1 overflow-x-auto border-b border-line"
      >
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={`relative shrink-0 cursor-pointer px-4 py-2.5 text-sm font-medium ${
              tab === t.key ? "text-ink" : "text-muted hover:text-ink"
            }`}
          >
            {t.label}
            {tab === t.key ? (
              <span className="absolute right-0 bottom-0 left-0 border-b-[2.5px] border-brand" />
            ) : null}
          </button>
        ))}
      </div>

      <TableRegion labelledBy="pgr-anomali-caption">
        <table className="kopdes-table">
          <caption id="pgr-anomali-caption" className="visually-hidden">
            Daftar anomali koperasi (baca saja)
          </caption>
          <thead>
            <tr>
              <th>Waktu</th>
              <th>Jenis &amp; Judul</th>
              <th>Keparahan</th>
              <th>Status</th>
              <th>Rincian</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={5} className="py-8 text-center text-xs text-muted">
                  Memuat anomali…
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-8 text-center text-xs text-muted">
                  Tidak ada temuan anomali pada kategori ini.
                </td>
              </tr>
            ) : (
              rows.map((a) => (
                <tr key={a.id}>
                  <td data-label="Waktu" className="font-mono text-xs tabular-nums text-muted">
                    {new Date(a.waktu_deteksi).toLocaleString("id-ID")}
                  </td>
                  <td data-label="Temuan">
                    <div className="font-mono text-[11px] font-semibold text-muted">
                      {JENIS_ANOMALI_LABELS[a.jenis]}
                    </div>
                    <div className="font-medium text-ink">{a.judul}</div>
                  </td>
                  <td data-label="Keparahan">
                    <KeparahanBadge keparahan={a.keparahan} />
                  </td>
                  <td data-label="Status">
                    <StatusAnomaliBadge status={a.status} />
                  </td>
                  <td data-label="Aksi">
                    <button
                      type="button"
                      onClick={() => void openDetail(a.id)}
                      className="kopdes-btn-secondary px-2.5 py-1 text-xs"
                    >
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" /> Lihat Catatan
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </TableRegion>

      <SlideDrawer
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        eyebrow="Detail Anomali (Baca Saja)"
        title={detail ? JENIS_ANOMALI_LABELS[detail.jenis] : "Detail"}
      >
        {detail ? (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <KeparahanBadge keparahan={detail.keparahan} />
              <StatusAnomaliBadge status={detail.status} />
            </div>
            <p className="text-sm font-medium text-ink">{detail.judul}</p>
            {detail.kesimpulan_akhir ? (
              <div className="rounded-[10px] border border-[#C2D3BE] bg-[#E6EDE4]/60 p-3 text-[#2F4F2B]">
                <strong>Kesimpulan Akhir Pemerintah:</strong>
                <p className="mt-1">{detail.kesimpulan_akhir}</p>
              </div>
            ) : null}
            <div>
              <h3 className="mb-2 font-mono text-[11px] font-semibold text-muted uppercase">
                Riwayat Tindak Lanjut Pemerintah ({detail.tindak_lanjut.length})
              </h3>
              {detail.tindak_lanjut.length === 0 ? (
                <p className="text-muted">Belum ada catatan pemeriksaan dari Pemerintah.</p>
              ) : (
                <div className="space-y-2">
                  {detail.tindak_lanjut.map((tl) => (
                    <div key={tl.id} className="rounded-[10px] border border-line bg-card p-3">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-ink">{tl.pengguna_nama}</span>
                        <span className="font-mono text-[10px] text-subtle">
                          {new Date(tl.waktu).toLocaleString("id-ID")}
                        </span>
                      </div>
                      <div className="mt-1 font-mono text-[10px] text-muted">
                        {tl.status_sebelum} → {tl.status_sesudah}
                      </div>
                      <p className="mt-1.5 text-ink">{tl.catatan}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : null}
      </SlideDrawer>
    </AppShell>
  );
}
