"use client";

import { JENIS_MUTASI_VALUES, type JenisMutasi } from "@kopdes/shared/enums";
import { formatTanggalKopdes } from "@kopdes/shared/format";
import {
  AlertCircle,
  AlertTriangle,
  Boxes,
  CheckCircle2,
  ClipboardCheck,
  History,
  RefreshCw,
  Search,
} from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { AppShell } from "../../../components/AppShell.tsx";
import {
  HetBadge,
  JENIS_MUTASI_LABELS,
  StokStatusBadge,
  formatQty,
} from "../../../components/Badges.tsx";
import { ModalDialog } from "../../../components/ModalDialog.tsx";
import { SlideDrawer } from "../../../components/SlideDrawer.tsx";
import { TableRegion } from "../../../components/TableRegion.tsx";
import { ApiClientError, apiRequest } from "../../../lib/api.ts";
import { useAuth } from "../../../lib/auth-context.tsx";
import {
  type MutasiStokDto,
  type StokItemDto,
  type StokRingkasanDto,
  type StokStatus,
  extractFieldErrors,
} from "../../../lib/types.ts";

export default function PengurusStokPage() {
  const { user } = useAuth();
  const zonaWaktu = user?.kopdes?.zona_waktu ?? "Asia/Jakarta";

  const [ringkasan, setRingkasan] = useState<StokRingkasanDto | null>(null);
  const [rows, setRows] = useState<StokItemDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);
  const [pageSuccess, setPageSuccess] = useState<string | null>(null);

  // Filters
  const [searchInput, setSearchInput] = useState("");
  const [queryQ, setQueryQ] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | StokStatus>("ALL");
  const [aktifFilter, setAktifFilter] = useState<"true" | "all">("true");

  // Modal Stok Opname
  const [opnameTarget, setOpnameTarget] = useState<StokItemDto | null>(null);
  const [stokFisikInput, setStokFisikInput] = useState("");
  const [alasanInput, setAlasanInput] = useState("");
  const [savingOpname, setSavingOpname] = useState(false);
  const [opnameError, setOpnameError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // Drawer Mutasi Stok
  const [mutasiTarget, setMutasiTarget] = useState<StokItemDto | null>(null);
  const [mutasiRows, setMutasiRows] = useState<MutasiStokDto[]>([]);
  const [mutasiLoading, setMutasiLoading] = useState(false);
  const [mutasiError, setMutasiError] = useState<string | null>(null);
  const [mutasiJenis, setMutasiJenis] = useState<"ALL" | JenisMutasi>("ALL");

  const loadStok = useCallback(async () => {
    setLoading(true);
    setPageError(null);
    try {
      const sp = new URLSearchParams({ limit: "100" });
      if (queryQ) sp.set("q", queryQ);
      if (statusFilter !== "ALL") sp.set("status", statusFilter);
      if (aktifFilter === "true") sp.set("aktif", "true");

      const [sumRes, listRes] = await Promise.all([
        apiRequest<StokRingkasanDto>("/stok/ringkasan"),
        apiRequest<StokItemDto[]>(`/stok?${sp.toString()}`),
      ]);
      setRingkasan(sumRes.data);
      setRows(listRes.data);
    } catch (err) {
      setPageError(err instanceof ApiClientError ? err.message : "Gagal memuat saldo stok.");
    } finally {
      setLoading(false);
    }
  }, [queryQ, statusFilter, aktifFilter]);

  useEffect(() => {
    void loadStok();
  }, [loadStok]);

  const loadMutasi = useCallback(async (barangId: string, jenis: "ALL" | JenisMutasi) => {
    setMutasiLoading(true);
    setMutasiError(null);
    try {
      const sp = new URLSearchParams({ limit: "50" });
      if (jenis !== "ALL") sp.set("jenis", jenis);
      const res = await apiRequest<MutasiStokDto[]>(`/stok/${barangId}/mutasi?${sp.toString()}`);
      setMutasiRows(res.data);
    } catch (err) {
      setMutasiError(
        err instanceof ApiClientError ? err.message : "Gagal memuat riwayat mutasi stok.",
      );
    } finally {
      setMutasiLoading(false);
    }
  }, []);

  useEffect(() => {
    if (mutasiTarget) {
      void loadMutasi(mutasiTarget.barang_id, mutasiJenis);
    }
  }, [mutasiTarget, mutasiJenis, loadMutasi]);

  const openOpname = (item: StokItemDto) => {
    setOpnameTarget(item);
    setStokFisikInput(String(item.saldo));
    setAlasanInput("");
    setOpnameError(null);
    setFieldErrors({});
  };

  const parsedFisik = Number(stokFisikInput);
  const isFisikValid =
    stokFisikInput.trim() !== "" && Number.isFinite(parsedFisik) && parsedFisik >= 0;
  const computedSelisih =
    opnameTarget && isFisikValid
      ? Math.round((parsedFisik - opnameTarget.saldo + Number.EPSILON) * 1000) / 1000
      : null;

  const handleSubmitOpname = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!opnameTarget) return;
    setSavingOpname(true);
    setOpnameError(null);
    setFieldErrors({});
    setPageSuccess(null);
    try {
      const res = await apiRequest<{
        saldo_baru: number;
        anomali_id: string | null;
        opname: { selisih: number };
      }>("/stok/opname", {
        method: "POST",
        body: {
          barang_id: opnameTarget.barang_id,
          stok_fisik: Number(stokFisikInput),
          alasan: alasanInput.trim(),
        },
      });
      const sel = res.data.opname.selisih;
      setPageSuccess(
        sel === 0
          ? `Opname ${opnameTarget.kode_sku} selesai — stok fisik cocok (${formatQty(res.data.saldo_baru)} ${opnameTarget.satuan}).`
          : `Opname ${opnameTarget.kode_sku} tersimpan. Saldo diperbarui ke ${formatQty(res.data.saldo_baru)} ${opnameTarget.satuan} (selisih ${sel > 0 ? `+${formatQty(sel)}` : formatQty(sel)}). Anomali SELISIH_OPNAME tercatat.`,
      );
      setOpnameTarget(null);
      await loadStok();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setOpnameError(err.message);
        setFieldErrors(extractFieldErrors(err.details));
      } else {
        setOpnameError("Gagal menyimpan stok opname.");
      }
    } finally {
      setSavingOpname(false);
    }
  };

  const openMutasiDrawer = (item: StokItemDto) => {
    setMutasiJenis("ALL");
    setMutasiRows([]);
    setMutasiTarget(item);
  };

  const kpiCards: Array<{
    key: "ALL" | StokStatus;
    label: string;
    value: number | undefined;
    tone: string;
  }> = [
    { key: "ALL", label: "Total SKU Aktif", value: ringkasan?.total_sku, tone: "text-ink" },
    { key: "AMAN", label: "Stok Aman", value: ringkasan?.aman, tone: "text-[#2F4F2B]" },
    { key: "RENDAH", label: "Stok Rendah", value: ringkasan?.rendah, tone: "text-[#714A10]" },
    { key: "HABIS", label: "Habis / Negatif", value: ringkasan?.habis, tone: "text-[#8A2C1C]" },
  ];

  return (
    <AppShell
      title="Stok & Opname"
      subtitle="Pantau saldo stok real-time, lakukan penyesuaian stok opname dengan alasan wajib, dan telusuri riwayat mutasi stok."
      actions={
        <button type="button" onClick={() => void loadStok()} className="kopdes-btn-ghost">
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Muat Ulang
        </button>
      }
    >
      {/* KPI Strip interaktif (klik untuk filter cepat) */}
      <div className="mb-6 grid gap-px overflow-hidden rounded-[10px] border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
        {kpiCards.map((card) => {
          const active = statusFilter === card.key;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => setStatusFilter(card.key)}
              aria-pressed={active}
              className={`relative cursor-pointer px-5 py-4 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                active ? "bg-elevated" : "bg-card hover:bg-elevated/70"
              }`}
            >
              {active ? (
                <span
                  className="absolute left-0 top-0 h-[2px] w-full bg-brand"
                  aria-hidden="true"
                />
              ) : null}
              <div className="text-[10px] font-bold tracking-[0.16em] text-muted uppercase">
                {card.label}
              </div>
              <div className={`font-display mt-1 text-4xl font-normal tabular-nums ${card.tone}`}>
                {card.value !== undefined ? card.value : "—"}
              </div>
            </button>
          );
        })}
      </div>

      {/* Filter Bar */}
      <search className="mb-5 rounded-[10px] border border-line bg-card p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setQueryQ(searchInput.trim());
          }}
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_180px_180px_auto]"
        >
          <div>
            <label htmlFor="st-q" className="mb-1 block text-[11px] font-semibold text-muted">
              Cari Barang / SKU / Barcode
            </label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-subtle"
                aria-hidden="true"
              />
              <input
                id="st-q"
                name="q"
                type="search"
                spellCheck={false}
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="mis. BRS-001, MinyakKita..."
                className="kopdes-input pl-9"
              />
            </div>
          </div>

          <div>
            <label htmlFor="st-status" className="mb-1 block text-[11px] font-semibold text-muted">
              Status Stok
            </label>
            <select
              id="st-status"
              name="status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as "ALL" | StokStatus)}
              className="kopdes-input"
            >
              <option value="ALL">Semua status</option>
              <option value="HABIS">Habis / Negatif</option>
              <option value="RENDAH">Stok Rendah</option>
              <option value="AMAN">Stok Aman</option>
            </select>
          </div>

          <div>
            <label htmlFor="st-aktif" className="mb-1 block text-[11px] font-semibold text-muted">
              Katalog
            </label>
            <select
              id="st-aktif"
              name="aktif"
              value={aktifFilter}
              onChange={(e) => setAktifFilter(e.target.value as "true" | "all")}
              className="kopdes-input"
            >
              <option value="true">Barang aktif saja</option>
              <option value="all">Termasuk nonaktif</option>
            </select>
          </div>

          <div className="flex items-end gap-2">
            <button type="submit" className="kopdes-btn-primary h-[41px]">
              Cari
            </button>
            <button
              type="button"
              onClick={() => {
                setSearchInput("");
                setQueryQ("");
                setStatusFilter("ALL");
                setAktifFilter("true");
              }}
              className="kopdes-btn-ghost h-[41px]"
            >
              Reset
            </button>
          </div>
        </form>
      </search>

      {pageSuccess ? (
        <output className="kopdes-alert-success mb-4 flex items-center gap-2 px-4 py-3 text-sm">
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          {pageSuccess}
        </output>
      ) : null}

      {pageError ? (
        <div
          role="alert"
          className="kopdes-alert-error mb-4 flex items-center justify-between gap-3 px-4 py-3 text-sm"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            {pageError}
          </span>
          <button type="button" onClick={() => void loadStok()} className="kopdes-btn-ghost">
            Coba Lagi
          </button>
        </div>
      ) : null}

      <TableRegion labelledBy="stok-caption">
        <table className="kopdes-table">
          <caption id="stok-caption" className="visually-hidden">
            Daftar saldo stok real-time Kopdes
          </caption>
          <thead>
            <tr>
              <th>Barang &amp; SKU</th>
              <th>Kategori</th>
              <th>Saldo Stok</th>
              <th>Minimum</th>
              <th>Status</th>
              <th>Pembaruan Terakhir</th>
              <th className="text-right">Aksi</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={7} className="py-12 text-center text-sm text-muted">
                  Memuat saldo stok…
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-14 text-center">
                  <Boxes className="mx-auto mb-3 h-7 w-7 text-subtle" aria-hidden="true" />
                  <p className="text-sm font-semibold text-ink">Tidak ada data stok cocok</p>
                  <p className="mt-1 text-xs text-muted">
                    Ubah filter pencarian atau tambahkan barang di halaman Barang &amp; Promo.
                  </p>
                </td>
              </tr>
            ) : (
              rows.map((item) => {
                const ratio =
                  item.stok_minimum > 0
                    ? Math.min(100, Math.max(0, (item.saldo / (item.stok_minimum * 2)) * 100))
                    : item.saldo > 0
                      ? 100
                      : 0;
                const barTone =
                  item.status_stok === "HABIS"
                    ? "bg-[#B8432E]"
                    : item.status_stok === "RENDAH"
                      ? "bg-[#C1862A]"
                      : "bg-[#5E7E57]";
                return (
                  <tr key={item.barang_id}>
                    <th scope="row">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-ink">{item.nama}</span>
                        {item.teregulasi ? <HetBadge teregulasi /> : null}
                        {!item.aktif ? (
                          <span className="rounded-[10px] border border-line px-1.5 py-0.5 text-[9px] font-bold text-subtle uppercase">
                            Nonaktif
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-muted">
                        {item.kode_sku}
                        {item.barcode ? ` · ${item.barcode}` : ""}
                      </div>
                    </th>
                    <td data-label="Kategori" className="text-xs text-muted">
                      {item.kategori}
                    </td>
                    <td data-label="Saldo Stok">
                      <div className="font-mono text-sm font-bold tabular-nums text-ink">
                        {formatQty(item.saldo)}{" "}
                        <span className="font-sans text-xs font-normal text-muted">
                          {item.satuan}
                        </span>
                      </div>
                      <div className="mt-1.5 h-1 w-24 overflow-hidden bg-line" aria-hidden="true">
                        <div className={`h-full ${barTone}`} style={{ width: `${ratio}%` }} />
                      </div>
                    </td>
                    <td data-label="Minimum" className="font-mono text-xs tabular-nums text-muted">
                      {formatQty(item.stok_minimum)} {item.satuan}
                    </td>
                    <td data-label="Status">
                      <StokStatusBadge status={item.status_stok} saldo={item.saldo} />
                    </td>
                    <td data-label="Pembaruan" className="text-xs text-muted tabular-nums">
                      {formatTanggalKopdes(item.updated_at, zonaWaktu)}
                    </td>
                    <td data-label="Aksi" className="text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => openOpname(item)}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#E3BFB6] bg-brand-soft px-2.5 py-1.5 text-xs font-semibold text-ink transition hover:bg-brand"
                        >
                          <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
                          Opname
                        </button>
                        <button
                          type="button"
                          onClick={() => openMutasiDrawer(item)}
                          className="kopdes-btn-ghost"
                        >
                          <History className="h-3.5 w-3.5" aria-hidden="true" />
                          Mutasi
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </TableRegion>

      {/* Modal Stok Opname */}
      <ModalDialog
        open={Boolean(opnameTarget)}
        onClose={() => setOpnameTarget(null)}
        title={opnameTarget ? `Stok Opname · ${opnameTarget.kode_sku}` : "Stok Opname"}
        description={
          opnameTarget
            ? `${opnameTarget.nama} — masukkan hasil penghitungan fisik rak/gudang.`
            : undefined
        }
      >
        {opnameError ? (
          <div role="alert" className="kopdes-alert-error mb-4 p-3 text-sm">
            {opnameError}
          </div>
        ) : null}

        {opnameTarget ? (
          <form onSubmit={handleSubmitOpname} className="space-y-4">
            <div className="grid grid-cols-3 gap-px overflow-hidden rounded-[10px] border border-line bg-line">
              <div className="bg-canvas p-3">
                <div className="text-[10px] font-bold tracking-[0.12em] text-muted uppercase">
                  Stok Sistem
                </div>
                <div className="font-display mt-1 text-3xl font-normal tabular-nums text-ink">
                  {formatQty(opnameTarget.saldo)}
                </div>
                <div className="text-[11px] text-subtle">{opnameTarget.satuan}</div>
              </div>
              <div className="bg-canvas p-3">
                <div className="text-[10px] font-bold tracking-[0.12em] text-muted uppercase">
                  Stok Fisik
                </div>
                <div className="font-display mt-1 text-3xl font-normal tabular-nums text-[#284958]">
                  {isFisikValid ? formatQty(parsedFisik) : "—"}
                </div>
                <div className="text-[11px] text-subtle">{opnameTarget.satuan}</div>
              </div>
              <div className="bg-canvas p-3">
                <div className="text-[10px] font-bold tracking-[0.12em] text-muted uppercase">
                  Selisih (Delta)
                </div>
                <div
                  className={`font-display mt-1 text-3xl font-normal tabular-nums ${
                    computedSelisih === null || computedSelisih === 0
                      ? "text-[#2F4F2B]"
                      : computedSelisih > 0
                        ? "text-[#284958]"
                        : "text-[#8A2C1C]"
                  }`}
                >
                  {computedSelisih === null
                    ? "—"
                    : computedSelisih > 0
                      ? `+${formatQty(computedSelisih)}`
                      : formatQty(computedSelisih)}
                </div>
                <div className="text-[11px] text-subtle">{opnameTarget.satuan}</div>
              </div>
            </div>

            <div>
              <label htmlFor="op-fisik" className="mb-1 block text-xs font-semibold text-ink">
                Jumlah Stok Fisik ({opnameTarget.satuan}) *
              </label>
              <input
                id="op-fisik"
                name="stok_fisik"
                type="number"
                step="0.001"
                min={0}
                required
                inputMode="decimal"
                value={stokFisikInput}
                onChange={(e) => {
                  setFieldErrors((p) => ({ ...p, stok_fisik: "" }));
                  setStokFisikInput(e.target.value);
                }}
                aria-invalid={fieldErrors.stok_fisik ? "true" : "false"}
                className="kopdes-input font-mono text-base tabular-nums"
              />
              {fieldErrors.stok_fisik ? (
                <p className="mt-1 text-xs text-[#8A2C1C]">{fieldErrors.stok_fisik}</p>
              ) : null}
            </div>

            <div>
              <label htmlFor="op-alasan" className="mb-1 block text-xs font-semibold text-ink">
                Alasan / Catatan Opname *
              </label>
              <textarea
                id="op-alasan"
                name="alasan"
                required
                minLength={5}
                maxLength={500}
                rows={3}
                value={alasanInput}
                onChange={(e) => {
                  setFieldErrors((p) => ({ ...p, alasan: "" }));
                  setAlasanInput(e.target.value);
                }}
                placeholder="mis. Perhitungan fisik mingguan — 2 kemasan rusak di gudang belakang"
                aria-invalid={fieldErrors.alasan ? "true" : "false"}
                aria-describedby="op-alasan-help"
                className="kopdes-input"
              />
              {fieldErrors.alasan ? (
                <p className="mt-1 text-xs text-[#8A2C1C]">{fieldErrors.alasan}</p>
              ) : (
                <p id="op-alasan-help" className="mt-1 text-[11px] text-subtle">
                  Minimal 5 karakter. Wajib diisi untuk jejak audit.
                </p>
              )}
            </div>

            {computedSelisih !== null && computedSelisih !== 0 ? (
              <div className="kopdes-alert-warning flex items-start gap-2.5 p-3 text-xs leading-relaxed">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  Terdeteksi selisih{" "}
                  <strong className="font-mono">
                    {computedSelisih > 0
                      ? `+${formatQty(computedSelisih)}`
                      : formatQty(computedSelisih)}{" "}
                    {opnameTarget.satuan}
                  </strong>
                  . Mutasi <em>append-only</em> (
                  {computedSelisih > 0 ? "OPNAME_MASUK" : "OPNAME_KELUAR"}), jejak audit, dan
                  indikasi anomali <strong>SELISIH_OPNAME</strong> akan dicatat otomatis.
                </span>
              </div>
            ) : null}

            <div className="flex justify-end gap-2 border-t border-line pt-4">
              <button
                type="button"
                onClick={() => setOpnameTarget(null)}
                className="kopdes-btn-ghost"
              >
                Batal
              </button>
              <button type="submit" disabled={savingOpname} className="kopdes-btn-primary">
                {savingOpname ? "Menyimpan Opname…" : "Simpan Hasil Opname"}
              </button>
            </div>
          </form>
        ) : null}
      </ModalDialog>

      {/* Slide-over Drawer Riwayat Mutasi Stok */}
      <SlideDrawer
        open={Boolean(mutasiTarget)}
        onClose={() => setMutasiTarget(null)}
        eyebrow={mutasiTarget ? `Mutasi Append-Only · ${mutasiTarget.kode_sku}` : undefined}
        title={mutasiTarget?.nama ?? "Riwayat Mutasi Stok"}
        description={
          mutasiTarget
            ? `Saldo saat ini: ${formatQty(mutasiTarget.saldo)} ${mutasiTarget.satuan} (min. ${formatQty(mutasiTarget.stok_minimum)} ${mutasiTarget.satuan})`
            : undefined
        }
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <label htmlFor="mut-jenis" className="text-xs font-semibold text-muted">
            Filter Jenis Mutasi
          </label>
          <select
            id="mut-jenis"
            value={mutasiJenis}
            onChange={(e) => setMutasiJenis(e.target.value as "ALL" | JenisMutasi)}
            className="kopdes-input max-w-[220px] py-1.5 text-xs"
          >
            <option value="ALL">Semua mutasi</option>
            {JENIS_MUTASI_VALUES.map((j) => (
              <option key={j} value={j}>
                {JENIS_MUTASI_LABELS[j]}
              </option>
            ))}
          </select>
        </div>

        {mutasiError ? (
          <div role="alert" className="kopdes-alert-error mb-4 p-3 text-xs">
            {mutasiError}
          </div>
        ) : null}

        {mutasiLoading ? (
          <div className="py-12 text-center text-xs text-muted">Memuat riwayat mutasi…</div>
        ) : mutasiRows.length === 0 ? (
          <div className="rounded-[10px] border border-line bg-elevated/55 py-12 text-center">
            <History className="mx-auto mb-2 h-6 w-6 text-subtle" aria-hidden="true" />
            <p className="text-xs font-semibold text-ink">Belum ada catatan mutasi</p>
            <p className="mt-1 text-[11px] text-muted">
              Mutasi tercatat otomatis saat opname, barang masuk, penjualan, atau void.
            </p>
          </div>
        ) : (
          <ol className="space-y-3">
            {mutasiRows.map((m) => {
              const isPlus = m.jumlah_delta >= 0;
              return (
                <li key={m.id} className="rounded-[10px] border border-line bg-card p-3.5 text-xs">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <span className="font-semibold text-ink">{JENIS_MUTASI_LABELS[m.jenis]}</span>
                      <span className="ml-2 rounded-[10px] border border-line px-1.5 py-0.5 font-mono text-[9px] text-muted uppercase">
                        {m.referensi_tipe}
                      </span>
                    </div>
                    <span
                      className={`font-mono text-sm font-bold tabular-nums ${
                        isPlus ? "text-[#2F4F2B]" : "text-[#8A2C1C]"
                      }`}
                    >
                      {isPlus ? `+${formatQty(m.jumlah_delta)}` : formatQty(m.jumlah_delta)}{" "}
                      {mutasiTarget?.satuan}
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
                    <span>
                      Saldo sesudah:{" "}
                      <strong className="font-mono text-ink tabular-nums">
                        {formatQty(m.saldo_sesudah)} {mutasiTarget?.satuan}
                      </strong>
                    </span>
                    <span className="tabular-nums">{formatTanggalKopdes(m.waktu, zonaWaktu)}</span>
                  </div>
                  {m.alasan ? (
                    <p className="mt-2 border-l-2 border-line pl-2.5 text-[11px] leading-relaxed text-muted">
                      {m.alasan}
                    </p>
                  ) : null}
                  <div className="mt-2 text-[10px] text-subtle">
                    Oleh: {m.dibuat_oleh_nama} ({m.dibuat_oleh_peran})
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </SlideDrawer>
    </AppShell>
  );
}
