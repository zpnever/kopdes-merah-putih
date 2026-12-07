"use client";

import type { KategoriKritik, StatusKritik } from "@kopdes/shared/enums";
import { KATEGORI_KRITIK_VALUES } from "@kopdes/shared/enums";
import { formatTanggalKopdes } from "@kopdes/shared/format";
import { Eye, Lock, MessageSquare, RefreshCw, Search } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { AppShell } from "../../../components/AppShell.tsx";
import { ModalDialog } from "../../../components/ModalDialog.tsx";
import { TableRegion } from "../../../components/TableRegion.tsx";
import { apiRequest } from "../../../lib/api.ts";
import type { KopdesDto, KritikRingkasanDto, KritikSaranInternalDto } from "../../../lib/types.ts";

const KATEGORI_LABELS: Record<KategoriKritik, string> = {
  HARGA: "Harga Barang",
  KUALITAS_BARANG: "Kualitas Barang",
  PELAYANAN: "Pelayanan",
  STOK: "Ketersediaan Stok",
  LAINNYA: "Lainnya",
};

function formatResponseSpeed(createdAt: string, repliedAt: string | null): string {
  if (!repliedAt) return "Belum dibalas";
  const hours = (Date.parse(repliedAt) - Date.parse(createdAt)) / 3_600_000;
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))} mnt`;
  if (hours < 24) return `${hours.toFixed(1)} jam`;
  return `${(hours / 24).toFixed(1)} hari`;
}

function StatusPill({ status }: { status: StatusKritik }) {
  const cfg = {
    BARU: { label: "Baru", cls: "border-[#E3BFB6] bg-[#F5E2DD] text-[#8A2C1C]" },
    DITINJAU: { label: "Ditinjau", cls: "border-[#BDD0D9] bg-[#E3ECF0] text-[#284958]" },
    SELESAI: { label: "Selesai", cls: "border-[#C2D3BE] bg-[#E6EDE4] text-[#2F4F2B]" },
  }[status];
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${cfg.cls}`}
    >
      {cfg.label}
    </span>
  );
}

export default function PemerintahKritikSaranPage() {
  const [items, setItems] = useState<KritikSaranInternalDto[]>([]);
  const [ringkasan, setRingkasan] = useState<KritikRingkasanDto | null>(null);
  const [kopdesList, setKopdesList] = useState<KopdesDto[]>([]);
  const [loading, setLoading] = useState(true);

  const [kopdesId, setKopdesId] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | StatusKritik>("ALL");
  const [kategoriFilter, setKategoriFilter] = useState<"ALL" | KategoriKritik>("ALL");
  const [searchInput, setSearchInput] = useState("");
  const [queryQ, setQueryQ] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [detail, setDetail] = useState<KritikSaranInternalDto | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const res = await apiRequest<KopdesDto[]>("/kopdes?limit=100");
        setKopdesList(res.data);
      } catch {
        // abaikan
      }
    })();
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ page: String(page), limit: "20" });
      if (kopdesId) qs.set("kopdes_id", kopdesId);
      if (statusFilter !== "ALL") qs.set("status", statusFilter);
      if (kategoriFilter !== "ALL") qs.set("kategori", kategoriFilter);
      if (queryQ) qs.set("q", queryQ);

      const res = await apiRequest<KritikSaranInternalDto[]>(`/kritik-saran?${qs.toString()}`);
      setItems(res.data);
      setTotal(res.meta.pagination?.total ?? res.data.length);
      const meta = res.meta as { ringkasan?: KritikRingkasanDto };
      if (meta.ringkasan) setRingkasan(meta.ringkasan);
    } finally {
      setLoading(false);
    }
  }, [page, kopdesId, statusFilter, kategoriFilter, queryQ]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const totalPages = Math.max(1, Math.ceil(total / 20));
  const persenSelesai =
    ringkasan && ringkasan.total > 0 ? Math.round((ringkasan.selesai / ringkasan.total) * 100) : 0;

  return (
    <AppShell
      title="Kritik & Saran Warga"
      subtitle="Pantau masukan publik dan kecepatan respons Pengurus Kopdes di wilayah kewenangan Anda. Identitas pribadi pelapor diminimalkan sesuai UU PDP."
      actions={
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-elevated px-3 py-1.5 text-xs text-muted">
            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            Baca Saja (Balas oleh Pengurus)
          </span>
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className="kopdes-btn-ghost text-xs"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            Segarkan
          </button>
        </div>
      }
    >
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-[12px] border border-line bg-card p-5">
          <div className="font-mono text-[11px] text-muted">Total Masukan</div>
          <div className="font-display mt-2 text-4xl tabular-nums text-ink">
            {ringkasan ? ringkasan.total : "—"}
          </div>
        </div>
        <div className="rounded-[12px] border border-line bg-card p-5">
          <div className="font-mono text-[11px] text-muted">Belum Ditanggapi (Baru)</div>
          <div className="font-display mt-2 text-4xl tabular-nums text-[#8A2C1C]">
            {ringkasan ? ringkasan.baru : "—"}
          </div>
        </div>
        <div className="rounded-[12px] border border-line bg-card p-5">
          <div className="font-mono text-[11px] text-muted">Tingkat Penyelesaian</div>
          <div className="font-display mt-2 text-4xl tabular-nums text-[#2F4F2B]">
            {ringkasan ? `${persenSelesai}%` : "—"}
          </div>
          <p className="mt-1 font-mono text-[10px] text-subtle">
            {ringkasan?.selesai ?? 0} selesai · {ringkasan?.ditinjau ?? 0} ditinjau
          </p>
        </div>
        <div className="rounded-[12px] border border-line bg-card p-5">
          <div className="font-mono text-[11px] text-muted">Rata-rata Waktu Respons</div>
          <div className="font-display mt-2 text-4xl tabular-nums text-ink">
            {ringkasan?.rata_rata_respons_jam !== null &&
            ringkasan?.rata_rata_respons_jam !== undefined
              ? `${ringkasan.rata_rata_respons_jam} jam`
              : "—"}
          </div>
        </div>
      </div>

      <search className="mb-5 rounded-[10px] border border-line bg-card p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setQueryQ(searchInput.trim());
          }}
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_220px_160px_180px_auto]"
        >
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-subtle"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Cari tiket, nama Kopdes, atau isi pesan…"
              aria-label="Cari kritik dan saran"
              className="kopdes-input pl-9 text-xs"
            />
          </div>
          <select
            aria-label="Filter Kopdes"
            value={kopdesId}
            onChange={(e) => {
              setKopdesId(e.target.value);
              setPage(1);
            }}
            className="kopdes-input text-xs"
          >
            <option value="">Semua Kopdes di wilayah</option>
            {kopdesList.map((k) => (
              <option key={k.id} value={k.id}>
                {k.nama}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as "ALL" | StatusKritik);
              setPage(1);
            }}
            className="kopdes-input text-xs"
          >
            <option value="ALL">Semua status</option>
            <option value="BARU">Baru</option>
            <option value="DITINJAU">Ditinjau</option>
            <option value="SELESAI">Selesai</option>
          </select>
          <select
            aria-label="Filter kategori"
            value={kategoriFilter}
            onChange={(e) => {
              setKategoriFilter(e.target.value as "ALL" | KategoriKritik);
              setPage(1);
            }}
            className="kopdes-input text-xs"
          >
            <option value="ALL">Semua kategori</option>
            {KATEGORI_KRITIK_VALUES.map((k) => (
              <option key={k} value={k}>
                {KATEGORI_LABELS[k]}
              </option>
            ))}
          </select>
          <button type="submit" className="kopdes-btn-primary text-xs">
            Filter
          </button>
        </form>
      </search>

      <TableRegion labelledBy="pmt-kritik-caption">
        <table className="kopdes-table">
          <caption id="pmt-kritik-caption" className="visually-hidden">
            Daftar monitoring kritik dan saran masyarakat
          </caption>
          <thead>
            <tr>
              <th>Tiket &amp; Tanggal</th>
              <th>Kopdes</th>
              <th>Kategori</th>
              <th>Ringkasan Pesan</th>
              <th>Status</th>
              <th>Kecepatan Respons</th>
              <th className="text-right">Aksi</th>
            </tr>
          </thead>
          <tbody>
            {loading && items.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-xs text-muted">
                  Memuat masukan masyarakat…
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-12 text-center">
                  <MessageSquare className="mx-auto h-6 w-6 text-subtle" aria-hidden="true" />
                  <p className="mt-2 text-xs text-muted">
                    Belum ada masukan masyarakat yang cocok dengan filter.
                  </p>
                </td>
              </tr>
            ) : (
              items.map((item) => (
                <tr key={item.id}>
                  <th scope="row">
                    <div className="font-mono text-xs font-semibold text-ink">
                      {item.tracking_code}
                    </div>
                    <div className="font-mono text-[10px] font-normal text-subtle">
                      {formatTanggalKopdes(item.created_at, "Asia/Jakarta", false)}
                    </div>
                  </th>
                  <td data-label="Kopdes" className="text-xs">
                    <div className="font-medium text-ink">{item.kopdes_nama}</div>
                    <div className="text-[11px] text-subtle">{item.kab_kota_nama}</div>
                  </td>
                  <td data-label="Kategori" className="text-xs text-muted">
                    {KATEGORI_LABELS[item.kategori]}
                  </td>
                  <td data-label="Pesan" className="max-w-xs text-xs text-ink">
                    <p className="line-clamp-2">{item.pesan}</p>
                  </td>
                  <td data-label="Status">
                    <StatusPill status={item.status} />
                  </td>
                  <td data-label="Respons" className="font-mono text-xs tabular-nums text-muted">
                    {formatResponseSpeed(item.created_at, item.waktu_tanggapan)}
                  </td>
                  <td data-label="Aksi" className="text-right">
                    <button
                      type="button"
                      onClick={() => setDetail(item)}
                      className="kopdes-btn-ghost text-xs"
                    >
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      Lihat
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </TableRegion>

      {totalPages > 1 ? (
        <div className="mt-4 flex items-center justify-between text-xs text-muted">
          <span className="font-mono">
            Halaman {page} dari {totalPages}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="kopdes-btn-ghost text-xs disabled:opacity-40"
            >
              Sebelumnya
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="kopdes-btn-ghost text-xs disabled:opacity-40"
            >
              Berikutnya
            </button>
          </div>
        </div>
      ) : null}

      <ModalDialog
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        title={detail ? `Tiket ${detail.tracking_code}` : "Detail Masukan"}
        description={
          detail
            ? `${detail.kopdes_nama} · ${detail.kab_kota_nama}, ${detail.provinsi_nama}`
            : undefined
        }
        maxWidthClass="max-w-xl"
      >
        {detail ? (
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <StatusPill status={detail.status} />
              <span className="rounded-full border border-line bg-elevated px-2.5 py-0.5 text-xs text-muted">
                {KATEGORI_LABELS[detail.kategori]}
              </span>
              <span className="font-mono text-[11px] text-subtle">
                Dikirim: {formatTanggalKopdes(detail.created_at)}
              </span>
            </div>

            <div className="rounded-[10px] border border-line bg-canvas p-4">
              <div className="mb-1 font-mono text-[10px] text-subtle uppercase">Pesan Warga</div>
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink">{detail.pesan}</p>
            </div>

            <div className="rounded-[10px] border border-line bg-elevated/60 p-4">
              <div className="mb-1 flex items-center justify-between font-mono text-[10px] text-subtle uppercase">
                <span>Tanggapan Pengurus Kopdes</span>
                {detail.waktu_tanggapan ? (
                  <span>{formatTanggalKopdes(detail.waktu_tanggapan)}</span>
                ) : null}
              </div>
              {detail.tanggapan ? (
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink">
                  {detail.tanggapan}
                </p>
              ) : (
                <p className="text-xs italic text-subtle">Belum ada tanggapan dari Pengurus.</p>
              )}
              {detail.ditanggapi_oleh_nama ? (
                <p className="mt-2 font-mono text-[11px] text-muted">
                  Ditanggapi oleh: {detail.ditanggapi_oleh_nama}
                </p>
              ) : null}
            </div>

            <div className="flex items-center justify-between border-t border-line pt-3 text-[11px] text-subtle">
              <span>Mode baca saja · kewenangan balas ada pada Pengurus Kopdes.</span>
              <button
                type="button"
                onClick={() => setDetail(null)}
                className="kopdes-btn-ghost text-xs"
              >
                Tutup
              </button>
            </div>
          </div>
        ) : null}
      </ModalDialog>
    </AppShell>
  );
}
