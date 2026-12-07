"use client";

import { formatRupiah } from "@kopdes/shared/format";
import { Ban, Eye, FileText, Receipt, ShieldAlert, Truck } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { ApiClientError, apiRequest } from "../lib/api.ts";
import type {
  AuditTrailDto,
  KopdesDto,
  PosPembelianDto,
  PosPenjualanDto,
  PosSesiKasirDto,
} from "../lib/types.ts";
import { StatusBuktiBadge, VerifikasiBuktiBadge } from "./Badges.tsx";
import { ModalDialog } from "./ModalDialog.tsx";
import { SlideDrawer } from "./SlideDrawer.tsx";
import { TableRegion } from "./TableRegion.tsx";

type TabKey = "penjualan" | "pembelian" | "sesi";

interface PenjualanDetailResp {
  id: string;
  nomor_transaksi: string;
  waktu_transaksi: string;
  subtotal_normal: number;
  total_diskon: number;
  total_ppn: number;
  total: number;
  metode_bayar: string;
  uang_diterima: number;
  kembalian: number;
  status: string;
  void_alasan: string | null;
  items: Array<{
    id: string;
    kode_sku_snapshot: string;
    nama_barang_snapshot: string;
    satuan_snapshot: string;
    jumlah: number;
    harga_standar: number;
    harga_jual_snapshot: number;
    diskon_satuan: number;
    subtotal: number;
    is_override: boolean;
    alasan_override: string | null;
  }>;
}

export function TransaksiExplorer({ viewerRole: role }: { viewerRole: "PENGURUS" | "PEMERINTAH" }) {
  const [tab, setTab] = useState<TabKey>("penjualan");
  const [kopdesList, setKopdesList] = useState<KopdesDto[]>([]);
  const [kopdesId, setKopdesId] = useState("");
  const [qText, setQText] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);

  const [penjualan, setPenjualan] = useState<PosPenjualanDto[]>([]);
  const [pembelian, setPembelian] = useState<PosPembelianDto[]>([]);
  const [sesiList, setSesiList] = useState<PosSesiKasirDto[]>([]);

  const [selectedTrx, setSelectedTrx] = useState<PenjualanDetailResp | null>(null);
  const [drawerAudits, setDrawerAudits] = useState<AuditTrailDto[]>([]);
  const [drawerTab, setDrawerTab] = useState<"rincian" | "audit">("rincian");

  const [voidTarget, setVoidTarget] = useState<PosPenjualanDto | null>(null);
  const [voidAlasan, setVoidAlasan] = useState("");
  const [voidError, setVoidError] = useState<string | null>(null);
  const [voiding, setVoiding] = useState(false);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    if (role !== "PEMERINTAH") return;
    void (async () => {
      try {
        const res = await apiRequest<KopdesDto[]>("/kopdes?limit=100");
        setKopdesList(res.data);
      } catch {
        // ignore
      }
    })();
  }, [role]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const sp = new URLSearchParams({ limit: "40" });
      if (kopdesId) sp.set("kopdes_id", kopdesId);
      if (qText.trim()) sp.set("q", qText.trim());

      if (tab === "penjualan") {
        if (statusFilter === "VOID" || statusFilter === "NORMAL") sp.set("status", statusFilter);
        if (statusFilter === "OVERRIDE") sp.set("has_override", "true");
        const res = await apiRequest<PosPenjualanDto[]>(`/pos/penjualan?${sp.toString()}`);
        setPenjualan(res.data);
      } else if (tab === "pembelian") {
        const res = await apiRequest<PosPembelianDto[]>(`/pos/pembelian?${sp.toString()}`);
        setPembelian(res.data);
      } else {
        const res = await apiRequest<PosSesiKasirDto[]>(`/pos/sesi-kasir?${sp.toString()}`);
        setSesiList(res.data);
      }
    } finally {
      setLoading(false);
    }
  }, [tab, kopdesId, qText, statusFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openPenjualanDetail = async (id: string) => {
    setDrawerTab("rincian");
    setDrawerAudits([]);
    const res = await apiRequest<PenjualanDetailResp>(`/pos/penjualan/${id}`);
    setSelectedTrx(res.data);
    if (role === "PEMERINTAH") {
      try {
        const audRes = await apiRequest<AuditTrailDto[]>(`/audit-trail?objek_id=${id}&limit=20`);
        setDrawerAudits(audRes.data);
      } catch {
        setDrawerAudits([]);
      }
    }
  };

  const openBuktiPreview = async (buktiId: string) => {
    const res = await apiRequest<{ url: string }>(`/keuangan/bukti/${buktiId}/download-token`, {
      method: "POST",
      body: { disposition: "inline" },
    });
    setPreviewUrl(res.data.url);
  };

  const handleVoid = async (e: FormEvent) => {
    e.preventDefault();
    if (!voidTarget) return;
    setVoiding(true);
    setVoidError(null);
    try {
      await apiRequest(`/pos/penjualan/${voidTarget.id}/void`, {
        method: "POST",
        body: { alasan: voidAlasan.trim() },
      });
      setVoidTarget(null);
      setVoidAlasan("");
      await loadData();
    } catch (err) {
      setVoidError(err instanceof ApiClientError ? err.message : "Gagal melakukan void transaksi.");
    } finally {
      setVoiding(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Single-row scrollable accessible tablist */}
      <div
        role="tablist"
        aria-label="Kategori transaksi POS"
        className="flex gap-1 overflow-x-auto border-b border-line"
      >
        {(
          [
            { key: "penjualan", label: "Penjualan POS", icon: Receipt },
            { key: "pembelian", label: "Barang Masuk (Pembelian)", icon: Truck },
            { key: "sesi", label: "Sesi / Tutup Kasir", icon: FileText },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const selected = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setTab(t.key)}
              className={`relative flex shrink-0 cursor-pointer items-center gap-2 px-4 py-2.5 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                selected ? "text-ink" : "text-muted hover:text-ink"
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              {t.label}
              {selected ? (
                <span
                  className="absolute right-0 bottom-0 left-0 border-b-[2.5px] border-brand"
                  aria-hidden="true"
                />
              ) : null}
            </button>
          );
        })}
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-end gap-3 rounded-[10px] border border-line bg-card p-4">
        {role === "PEMERINTAH" ? (
          <div>
            <label htmlFor="trx-kopdes" className="mb-1 block text-[11px] font-semibold text-muted">
              Kopdes
            </label>
            <select
              id="trx-kopdes"
              value={kopdesId}
              onChange={(e) => setKopdesId(e.target.value)}
              className="kopdes-input text-xs"
            >
              <option value="">Semua Kopdes Wilayah</option>
              {kopdesList.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.kode} — {k.nama}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        {tab === "penjualan" ? (
          <div>
            <label htmlFor="trx-status" className="mb-1 block text-[11px] font-semibold text-muted">
              Status
            </label>
            <select
              id="trx-status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="kopdes-input text-xs"
            >
              <option value="">Semua</option>
              <option value="NORMAL">Normal</option>
              <option value="VOID">Void</option>
              <option value="OVERRIDE">Mengandung Override</option>
            </select>
          </div>
        ) : null}
        <div className="min-w-[220px] flex-1">
          <label htmlFor="trx-q" className="mb-1 block text-[11px] font-semibold text-muted">
            Cari Nomor Transaksi / Nota
          </label>
          <input
            id="trx-q"
            type="search"
            placeholder="Ketik nomor transaksi…"
            value={qText}
            onChange={(e) => setQText(e.target.value)}
            className="kopdes-input w-full text-xs"
          />
        </div>
      </div>

      {/* Tab Panel: Penjualan */}
      {tab === "penjualan" ? (
        <TableRegion labelledBy="penjualan-caption">
          <table className="kopdes-table">
            <caption id="penjualan-caption" className="visually-hidden">
              Daftar transaksi penjualan POS
            </caption>
            <thead>
              <tr>
                <th>No. Transaksi</th>
                {role === "PEMERINTAH" ? <th>Kopdes</th> : null}
                <th>Waktu</th>
                <th>Metode</th>
                <th>Total</th>
                <th>Status</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-xs text-muted">
                    Memuat transaksi penjualan…
                  </td>
                </tr>
              ) : penjualan.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-xs text-muted">
                    Belum ada transaksi penjualan pada filter ini.
                  </td>
                </tr>
              ) : (
                penjualan.map((p) => (
                  <tr key={p.id}>
                    <td
                      data-label="No. Transaksi"
                      className="font-mono text-xs font-semibold text-ink"
                    >
                      {p.nomor_transaksi}
                      {p.has_override ? (
                        <span className="ml-2 inline-flex items-center gap-1 rounded-full border border-[#E2CCA4] bg-[#F7ECD9] px-2 py-0.5 text-[10px] text-[#714A10]">
                          <ShieldAlert className="h-2.5 w-2.5" /> Override
                        </span>
                      ) : null}
                    </td>
                    {role === "PEMERINTAH" ? (
                      <td data-label="Kopdes" className="text-xs text-muted">
                        {p.kopdes_nama ?? p.kopdes_kode ?? "—"}
                      </td>
                    ) : null}
                    <td data-label="Waktu" className="font-mono text-xs tabular-nums text-muted">
                      {new Date(p.waktu_transaksi).toLocaleString("id-ID")}
                    </td>
                    <td data-label="Metode" className="text-xs text-ink">
                      {p.metode_bayar === "QRIS_STATIS" ? "QRIS Statis" : "Tunai"}
                    </td>
                    <td data-label="Total" className="font-mono text-xs font-semibold tabular-nums">
                      {formatRupiah(p.total)}
                    </td>
                    <td data-label="Status">
                      <span
                        className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                          p.status === "VOID"
                            ? "border-[#E3BFB6] bg-[#F5E2DD] text-[#8A2C1C]"
                            : "border-[#C2D3BE] bg-[#E6EDE4] text-[#2F4F2B]"
                        }`}
                      >
                        {p.status}
                      </span>
                    </td>
                    <td data-label="Aksi">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void openPenjualanDetail(p.id)}
                          className="kopdes-btn-secondary px-2.5 py-1 text-xs"
                        >
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" /> Detail
                        </button>
                        {role === "PENGURUS" && p.status === "NORMAL" ? (
                          <button
                            type="button"
                            onClick={() => {
                              setVoidTarget(p);
                              setVoidError(null);
                              setVoidAlasan("");
                            }}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#E3BFB6] bg-[#F5E2DD] px-2.5 py-1 text-xs font-semibold text-[#8A2C1C] hover:bg-[#eccfc7]"
                          >
                            <Ban className="h-3.5 w-3.5" aria-hidden="true" /> Void
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </TableRegion>
      ) : null}

      {/* Tab Panel: Pembelian */}
      {tab === "pembelian" ? (
        <TableRegion labelledBy="pembelian-caption">
          <table className="kopdes-table">
            <caption id="pembelian-caption" className="visually-hidden">
              Daftar pembelian barang masuk POS
            </caption>
            <thead>
              <tr>
                <th>No. Pembelian</th>
                {role === "PEMERINTAH" ? <th>Kopdes</th> : null}
                <th>Pemasok</th>
                <th>Waktu</th>
                <th>Sumber Bayar</th>
                <th>Total</th>
                <th>Bukti</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-xs text-muted">
                    Memuat data pembelian…
                  </td>
                </tr>
              ) : pembelian.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-xs text-muted">
                    Belum ada transaksi barang masuk.
                  </td>
                </tr>
              ) : (
                pembelian.map((b) => (
                  <tr key={b.id}>
                    <td
                      data-label="No. Pembelian"
                      className="font-mono text-xs font-semibold text-ink"
                    >
                      <div>{b.nomor_pembelian}</div>
                      {b.nomor_nota_pemasok ? (
                        <div className="text-[10px] font-normal text-subtle">
                          Nota: {b.nomor_nota_pemasok}
                        </div>
                      ) : null}
                    </td>
                    {role === "PEMERINTAH" ? (
                      <td data-label="Kopdes" className="text-xs text-muted">
                        {b.kopdes_nama ?? b.kopdes_kode ?? "—"}
                      </td>
                    ) : null}
                    <td data-label="Pemasok" className="text-xs text-ink">
                      {b.pemasok_nama ?? "—"}
                    </td>
                    <td data-label="Waktu" className="font-mono text-xs tabular-nums text-muted">
                      {new Date(b.waktu_pembelian).toLocaleString("id-ID")}
                    </td>
                    <td data-label="Sumber Bayar" className="text-xs text-muted">
                      {b.sumber_bayar === "LACI_KASIR" ? "Laci Kasir" : "Transfer Pusat"}
                    </td>
                    <td data-label="Total" className="font-mono text-xs font-semibold tabular-nums">
                      {formatRupiah(b.total)}
                    </td>
                    <td data-label="Bukti">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusBuktiBadge status={b.status_bukti} />
                        {b.bukti_terbaru ? (
                          <>
                            <VerifikasiBuktiBadge status={b.bukti_terbaru.status_verifikasi} />
                            <button
                              type="button"
                              onClick={() => {
                                const bukti = b.bukti_terbaru;
                                if (bukti) void openBuktiPreview(bukti.id);
                              }}
                              className="text-xs font-semibold text-brand underline"
                            >
                              Pratinjau Nota
                            </button>
                          </>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </TableRegion>
      ) : null}

      {/* Tab Panel: Sesi Kasir */}
      {tab === "sesi" ? (
        <TableRegion labelledBy="sesi-caption">
          <table className="kopdes-table">
            <caption id="sesi-caption" className="visually-hidden">
              Riwayat sesi dan tutup kasir
            </caption>
            <thead>
              <tr>
                <th>Waktu Buka</th>
                <th>Kasir / Perangkat</th>
                <th>Modal Awal</th>
                <th>Penjualan Tunai / QRIS</th>
                <th>Kas Ekspektasi</th>
                <th>Selisih Kas</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-xs text-muted">
                    Memuat sesi kasir…
                  </td>
                </tr>
              ) : sesiList.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-xs text-muted">
                    Belum ada riwayat sesi kasir.
                  </td>
                </tr>
              ) : (
                sesiList.map((s) => (
                  <tr key={s.id}>
                    <td data-label="Waktu Buka" className="font-mono text-xs tabular-nums">
                      {new Date(s.waktu_buka).toLocaleString("id-ID")}
                    </td>
                    <td data-label="Kasir" className="text-xs text-ink">
                      {s.kasir_nama ?? "—"} ·{" "}
                      <span className="font-mono text-subtle">{s.kode_perangkat ?? "—"}</span>
                    </td>
                    <td data-label="Modal" className="font-mono text-xs tabular-nums">
                      {formatRupiah(s.modal_awal)}
                    </td>
                    <td data-label="Penjualan" className="font-mono text-xs tabular-nums">
                      <div>Tunai: {formatRupiah(s.total_tunai_penjualan)}</div>
                      <div className="text-subtle">
                        QRIS: {formatRupiah(s.total_qris_penjualan)}
                      </div>
                    </td>
                    <td data-label="Kas Ekspektasi" className="font-mono text-xs tabular-nums">
                      {formatRupiah(s.kas_ekspektasi)}
                    </td>
                    <td
                      data-label="Selisih"
                      className="font-mono text-xs font-semibold tabular-nums"
                    >
                      {s.selisih_kas !== null ? formatRupiah(s.selisih_kas) : "—"}
                    </td>
                    <td data-label="Status">
                      <span
                        className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                          s.status === "TERBUKA"
                            ? "border-[#E2CCA4] bg-[#F7ECD9] text-[#714A10]"
                            : "border-[#C2D3BE] bg-[#E6EDE4] text-[#2F4F2B]"
                        }`}
                      >
                        {s.status}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </TableRegion>
      ) : null}

      {/* Detail Drawer Penjualan (+ Audit Trail untuk PEMERINTAH) */}
      <SlideDrawer
        open={Boolean(selectedTrx)}
        onClose={() => setSelectedTrx(null)}
        eyebrow="Rincian Struk POS"
        title={selectedTrx?.nomor_transaksi ?? "Detail Transaksi"}
      >
        {selectedTrx ? (
          <div className="space-y-4">
            {role === "PEMERINTAH" ? (
              <div role="tablist" className="flex gap-2 border-b border-line pb-2">
                <button
                  type="button"
                  role="tab"
                  aria-selected={drawerTab === "rincian"}
                  onClick={() => setDrawerTab("rincian")}
                  className={`cursor-pointer rounded-full px-3 py-1 text-xs font-semibold ${
                    drawerTab === "rincian" ? "bg-ink text-[#F6F1E9]" : "text-muted hover:text-ink"
                  }`}
                >
                  Rincian Struk
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={drawerTab === "audit"}
                  onClick={() => setDrawerTab("audit")}
                  className={`cursor-pointer rounded-full px-3 py-1 text-xs font-semibold ${
                    drawerTab === "audit" ? "bg-ink text-[#F6F1E9]" : "text-muted hover:text-ink"
                  }`}
                >
                  Audit Trail Terkait ({drawerAudits.length})
                </button>
              </div>
            ) : null}

            {drawerTab === "rincian" ? (
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-2 rounded-[10px] border border-line bg-elevated/50 p-3">
                  <div>
                    <span className="text-muted">Waktu</span>
                    <div className="font-mono font-semibold text-ink">
                      {new Date(selectedTrx.waktu_transaksi).toLocaleString("id-ID")}
                    </div>
                  </div>
                  <div>
                    <span className="text-muted">Status</span>
                    <div className="font-semibold text-ink">{selectedTrx.status}</div>
                  </div>
                  <div>
                    <span className="text-muted">Total Bayar</span>
                    <div className="font-mono font-bold text-ink">
                      {formatRupiah(selectedTrx.total)}
                    </div>
                  </div>
                  <div>
                    <span className="text-muted">Diskon / PPN</span>
                    <div className="font-mono text-ink">
                      -{formatRupiah(selectedTrx.total_diskon)} / +
                      {formatRupiah(selectedTrx.total_ppn)}
                    </div>
                  </div>
                </div>
                {selectedTrx.void_alasan ? (
                  <div className="rounded-[8px] border border-[#E3BFB6] bg-[#F5E2DD] p-3 text-[#8A2C1C]">
                    <strong>Alasan Void:</strong> {selectedTrx.void_alasan}
                  </div>
                ) : null}
                <div className="divide-y divide-line rounded-[10px] border border-line bg-card">
                  {selectedTrx.items.map((it) => (
                    <div key={it.id} className="p-3">
                      <div className="flex justify-between font-semibold text-ink">
                        <span>{it.nama_barang_snapshot}</span>
                        <span className="font-mono tabular-nums">{formatRupiah(it.subtotal)}</span>
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-muted">
                        {it.jumlah} {it.satuan_snapshot} × {formatRupiah(it.harga_jual_snapshot)}
                      </div>
                      {it.is_override ? (
                        <div className="mt-1 text-[11px] text-[#714A10]">
                          Override harga: {it.alasan_override}
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-2 text-xs">
                {drawerAudits.length === 0 ? (
                  <p className="text-muted">Tidak ada catatan audit trail untuk transaksi ini.</p>
                ) : (
                  drawerAudits.map((a) => (
                    <div key={a.id} className="rounded-[10px] border border-line bg-card p-3">
                      <div className="flex justify-between font-mono text-[11px]">
                        <span className="font-semibold text-ink">{a.aksi}</span>
                        <span className="text-subtle">
                          {new Date(a.waktu).toLocaleString("id-ID")}
                        </span>
                      </div>
                      <div className="mt-1 text-muted">
                        {a.pengguna_nama ?? "Sistem"} ({a.peran ?? "—"})
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        ) : null}
      </SlideDrawer>

      {/* Modal Void Transaksi (Khusus PENGURUS) */}
      <ModalDialog
        open={Boolean(voidTarget)}
        onClose={() => setVoidTarget(null)}
        title="Void Transaksi Penjualan"
        description={`Membatalkan ${voidTarget?.nomor_transaksi ?? ""} akan membuat koreksi pemasukan negatif dan mengembalikan stok secara otomatis (BR-01).`}
      >
        <form onSubmit={handleVoid} className="space-y-4">
          {voidError ? (
            <div className="rounded-[8px] border border-[#E3BFB6] bg-[#F5E2DD] p-3 text-xs text-[#8A2C1C]">
              {voidError}
            </div>
          ) : null}
          <div>
            <label htmlFor="void-alasan" className="mb-1 block text-xs font-semibold text-ink">
              Alasan Void (wajib minimal 5 karakter)
            </label>
            <textarea
              id="void-alasan"
              required
              minLength={5}
              rows={3}
              value={voidAlasan}
              onChange={(e) => setVoidAlasan(e.target.value)}
              className="kopdes-input w-full"
              placeholder="Contoh: Pelanggan membatalkan pembelian sebelum barang keluar"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setVoidTarget(null)}
              className="kopdes-btn-secondary"
            >
              Batal
            </button>
            <button type="submit" disabled={voiding} className="kopdes-btn-primary">
              {voiding ? "Memproses…" : "Konfirmasi Void"}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Modal Pratinjau Nota Signed URL */}
      <ModalDialog
        open={Boolean(previewUrl)}
        onClose={() => setPreviewUrl(null)}
        title="Pratinjau Nota Pembelian (Tautan Aman 5 Menit)"
        maxWidthClass="max-w-3xl"
      >
        {previewUrl ? (
          <div className="space-y-3">
            <img
              src={previewUrl}
              alt="Bukti nota pembelian"
              className="max-h-[65vh] w-full rounded-[8px] border border-line object-contain bg-canvas"
            />
            <div className="text-right">
              <a
                href={previewUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="kopdes-btn-secondary text-xs"
              >
                Buka di Tab Baru
              </a>
            </div>
          </div>
        ) : null}
      </ModalDialog>
    </div>
  );
}
