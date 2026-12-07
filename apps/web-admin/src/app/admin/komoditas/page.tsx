"use client";

import type { JenisHargaRef } from "@kopdes/shared/enums";
import { formatRupiah, formatTanggalKopdes } from "@kopdes/shared/format";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Package,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  Scale,
  Search,
  Upload,
} from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { AppShell } from "../../../components/AppShell.tsx";
import { HetBadge, StatusBadge } from "../../../components/Badges.tsx";
import { ImportHargaCsvModal } from "../../../components/ImportHargaCsvModal.tsx";
import { ModalDialog } from "../../../components/ModalDialog.tsx";
import { TableRegion } from "../../../components/TableRegion.tsx";
import { ApiClientError, apiRequest } from "../../../lib/api.ts";
import {
  type HargaReferensiDto,
  type KomoditasReferensiDto,
  type WilayahDto,
  extractFieldErrors,
} from "../../../lib/types.ts";

type ActiveTab = "komoditas" | "harga";

const KATEGORI_PRESET = [
  "Beras & Pangan",
  "Minyak & Gula",
  "Telur & Segar",
  "Sembako",
  "Bumbu Desa",
  "Subsidi",
];

const SATUAN_PRESET = ["kg", "liter", "butir", "tabung", "sak", "pouch", "bks"];

export default function AdminKomoditasPage() {
  const [tab, setTab] = useState<ActiveTab>("komoditas");

  // Komoditas state
  const [komoditas, setKomoditas] = useState<KomoditasReferensiDto[]>([]);
  const [loadingKom, setLoadingKom] = useState(true);
  const [searchInput, setSearchInput] = useState("");
  const [queryQ, setQueryQ] = useState("");
  const [aktifFilter, setAktifFilter] = useState<"all" | "true" | "false">("all");

  // Harga referensi state
  const [hargaRows, setHargaRows] = useState<HargaReferensiDto[]>([]);
  const [loadingHarga, setLoadingHarga] = useState(true);
  const [filterKomId, setFilterKomId] = useState("");
  const [filterJenis, setFilterJenis] = useState<"ALL" | JenisHargaRef>("ALL");
  const [filterWilayah, setFilterWilayah] = useState("");
  const [wilayahList, setWilayahList] = useState<WilayahDto[]>([]);

  // Feedback
  const [pageError, setPageError] = useState<string | null>(null);
  const [pageSuccess, setPageSuccess] = useState<string | null>(null);

  // Modal Komoditas
  const [komModal, setKomModal] = useState(false);
  const [editingKom, setEditingKom] = useState<KomoditasReferensiDto | null>(null);
  const [komForm, setKomForm] = useState({
    kode: "",
    nama_baku: "",
    kategori: "Sembako",
    satuan_baku: "kg",
    kode_pihps: "",
    kode_harga_acuan: "",
    is_komoditas_teregulasi_default: false,
  });

  // Modal Input Harga Referensi
  const [hargaModal, setHargaModal] = useState(false);
  const [csvModalOpen, setCsvModalOpen] = useState(false);
  const [hargaForm, setHargaForm] = useState({
    komoditas_id: "",
    jenis: "HARGA_ACUAN_HET" as JenisHargaRef,
    wilayah_kode: "00",
    tanggal: new Date().toISOString().slice(0, 10),
    berlaku_selesai: "",
    harga: "",
    sumber: "Badan Pangan Nasional (Bapanas)",
    no_regulasi: "",
    sumber_url: "",
  });

  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const loadKomoditas = useCallback(async () => {
    setLoadingKom(true);
    setPageError(null);
    try {
      const sp = new URLSearchParams({ limit: "100" });
      if (queryQ) sp.set("q", queryQ);
      if (aktifFilter !== "all") sp.set("aktif", aktifFilter);
      const res = await apiRequest<KomoditasReferensiDto[]>(
        `/komoditas-referensi?${sp.toString()}`,
      );
      setKomoditas(res.data);
    } catch (err) {
      setPageError(
        err instanceof ApiClientError ? err.message : "Gagal memuat master komoditas referensi.",
      );
    } finally {
      setLoadingKom(false);
    }
  }, [queryQ, aktifFilter]);

  const loadHargaRef = useCallback(async () => {
    setLoadingHarga(true);
    setPageError(null);
    try {
      const sp = new URLSearchParams({ limit: "100" });
      if (filterKomId) sp.set("komoditas_id", filterKomId);
      if (filterJenis !== "ALL") sp.set("jenis", filterJenis);
      if (filterWilayah) sp.set("wilayah_kode", filterWilayah);
      const res = await apiRequest<HargaReferensiDto[]>(`/harga-referensi?${sp.toString()}`);
      setHargaRows(res.data);
    } catch (err) {
      setPageError(
        err instanceof ApiClientError ? err.message : "Gagal memuat riwayat harga referensi.",
      );
    } finally {
      setLoadingHarga(false);
    }
  }, [filterKomId, filterJenis, filterWilayah]);

  useEffect(() => {
    void loadKomoditas();
  }, [loadKomoditas]);

  useEffect(() => {
    void loadHargaRef();
  }, [loadHargaRef]);

  useEffect(() => {
    void (async () => {
      try {
        const res = await apiRequest<WilayahDto[]>("/wilayah");
        setWilayahList(res.data);
      } catch {
        setWilayahList([]);
      }
    })();
  }, []);

  const openCreateKom = () => {
    setEditingKom(null);
    setKomForm({
      kode: "",
      nama_baku: "",
      kategori: "Beras & Pangan",
      satuan_baku: "kg",
      kode_pihps: "",
      kode_harga_acuan: "",
      is_komoditas_teregulasi_default: false,
    });
    setModalError(null);
    setFieldErrors({});
    setKomModal(true);
  };

  const openEditKom = (row: KomoditasReferensiDto) => {
    setEditingKom(row);
    setKomForm({
      kode: row.kode,
      nama_baku: row.nama_baku,
      kategori: row.kategori,
      satuan_baku: row.satuan_baku,
      kode_pihps: row.kode_pihps ?? "",
      kode_harga_acuan: row.kode_harga_acuan ?? "",
      is_komoditas_teregulasi_default: row.is_komoditas_teregulasi_default,
    });
    setModalError(null);
    setFieldErrors({});
    setKomModal(true);
  };

  const handleSaveKom = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSaving(true);
    setModalError(null);
    setFieldErrors({});
    setPageSuccess(null);
    try {
      if (editingKom) {
        await apiRequest(`/komoditas-referensi/${editingKom.id}`, {
          method: "PATCH",
          body: {
            nama_baku: komForm.nama_baku.trim(),
            kategori: komForm.kategori.trim(),
            satuan_baku: komForm.satuan_baku.trim(),
            kode_pihps: komForm.kode_pihps.trim() || null,
            kode_harga_acuan: komForm.kode_harga_acuan.trim() || null,
            is_komoditas_teregulasi_default: komForm.is_komoditas_teregulasi_default,
          },
        });
        setPageSuccess(`Komoditas ${komForm.nama_baku} berhasil diperbarui.`);
      } else {
        await apiRequest("/komoditas-referensi", {
          method: "POST",
          body: {
            kode: komForm.kode.trim().toUpperCase(),
            nama_baku: komForm.nama_baku.trim(),
            kategori: komForm.kategori.trim(),
            satuan_baku: komForm.satuan_baku.trim(),
            kode_pihps: komForm.kode_pihps.trim() || null,
            kode_harga_acuan: komForm.kode_harga_acuan.trim() || null,
            is_komoditas_teregulasi_default: komForm.is_komoditas_teregulasi_default,
          },
        });
        setPageSuccess(`Komoditas baru ${komForm.nama_baku} berhasil ditambahkan.`);
      }
      setKomModal(false);
      await loadKomoditas();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setModalError(err.message);
        setFieldErrors(extractFieldErrors(err.details));
      } else {
        setModalError("Gagal menyimpan komoditas referensi.");
      }
    } finally {
      setSaving(false);
    }
  };

  const toggleKomAktif = async (row: KomoditasReferensiDto) => {
    const next = !row.aktif;
    if (
      !window.confirm(
        `${next ? "Aktifkan" : "Nonaktifkan"} komoditas ${row.nama_baku} (${row.kode})?`,
      )
    )
      return;
    setPageError(null);
    setPageSuccess(null);
    try {
      await apiRequest(`/komoditas-referensi/${row.id}`, {
        method: "PATCH",
        body: { aktif: next },
      });
      setPageSuccess(
        `Komoditas ${row.nama_baku} berhasil ${next ? "diaktifkan" : "dinonaktifkan"}.`,
      );
      await loadKomoditas();
    } catch (err) {
      setPageError(
        err instanceof ApiClientError ? err.message : "Gagal mengubah status komoditas.",
      );
    }
  };

  const openCreateHarga = (preselectKomId?: string) => {
    setHargaForm({
      komoditas_id: preselectKomId ?? komoditas[0]?.id ?? "",
      jenis: "HARGA_ACUAN_HET",
      wilayah_kode: "00",
      tanggal: new Date().toISOString().slice(0, 10),
      berlaku_selesai: "",
      harga: "",
      sumber: "Badan Pangan Nasional (Bapanas)",
      no_regulasi: "",
      sumber_url: "",
    });
    setModalError(null);
    setFieldErrors({});
    setHargaModal(true);
  };

  const handleSaveHarga = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSaving(true);
    setModalError(null);
    setFieldErrors({});
    setPageSuccess(null);
    try {
      await apiRequest("/harga-referensi", {
        method: "POST",
        body: {
          komoditas_id: hargaForm.komoditas_id,
          jenis: hargaForm.jenis,
          wilayah_kode: hargaForm.wilayah_kode,
          tanggal: hargaForm.tanggal,
          berlaku_selesai: hargaForm.berlaku_selesai || null,
          harga: Number(hargaForm.harga),
          sumber: hargaForm.sumber.trim(),
          no_regulasi: hargaForm.no_regulasi.trim() || null,
          sumber_url: hargaForm.sumber_url.trim() || null,
        },
      });
      setPageSuccess(
        "Harga referensi terverifikasi berhasil disimpan & snapshot perbandingan barang diperbarui.",
      );
      setHargaModal(false);
      await Promise.all([loadHargaRef(), loadKomoditas()]);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setModalError(err.message);
        setFieldErrors(extractFieldErrors(err.details));
      } else {
        setModalError("Gagal menyimpan harga referensi.");
      }
    } finally {
      setSaving(false);
    }
  };

  const selectedKomForHarga = komoditas.find((k) => k.id === hargaForm.komoditas_id);

  return (
    <AppShell
      title="Komoditas & Harga Acuan HET"
      subtitle="Kelola master komoditas baku (pemetaan PIHPS/HET) serta riwayat harga acuan pemerintah HET/HAP terverifikasi."
      actions={
        tab === "komoditas" ? (
          <button type="button" onClick={openCreateKom} className="kopdes-btn-primary">
            <Plus className="h-4 w-4" aria-hidden="true" />
            Tambah Komoditas
          </button>
        ) : (
          <button type="button" onClick={() => openCreateHarga()} className="kopdes-btn-primary">
            <Plus className="h-4 w-4" aria-hidden="true" />
            Input HET / Harga Ref
          </button>
        )
      }
    >
      {/* Tabs */}
      <div
        role="tablist"
        aria-label="Submenu komoditas dan harga referensi"
        className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3"
      >
        <div className="flex flex-wrap gap-2">
          {[
            {
              id: "komoditas" as const,
              label: "Komoditas Referensi",
              icon: Package,
              count: komoditas.length,
            },
            {
              id: "harga" as const,
              label: "Riwayat Harga HET & PIHPS",
              icon: Scale,
              count: hargaRows.length,
            },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setPageError(null);
                  setTab(item.id);
                }}
                className={`inline-flex cursor-pointer items-center gap-2 rounded-full border px-4 py-2 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                  active
                    ? "border-ink bg-ink text-[#F6F1E9]"
                    : "border-line bg-card text-muted hover:bg-elevated hover:text-ink"
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                {item.label}
                <span
                  className={`rounded-full px-2 py-0.5 font-mono text-[10px] tabular-nums ${
                    active ? "bg-[#F6F1E9]/18 text-[#F6F1E9]" : "bg-elevated text-muted"
                  }`}
                >
                  {item.count}
                </span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setCsvModalOpen(true)}
          className="kopdes-btn-ghost text-xs"
        >
          <Upload className="h-3.5 w-3.5" aria-hidden="true" />
          Impor CSV Harga
        </button>
      </div>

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
          <button
            type="button"
            onClick={() => void (tab === "komoditas" ? loadKomoditas() : loadHargaRef())}
            className="kopdes-btn-ghost"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Coba Lagi
          </button>
        </div>
      ) : null}

      {tab === "komoditas" ? (
        <>
          <search className="mb-5 rounded-[10px] border border-line bg-card p-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setQueryQ(searchInput.trim());
              }}
              className="grid gap-3 sm:grid-cols-[1fr_180px_auto]"
            >
              <div>
                <label htmlFor="km-q" className="mb-1 block text-[11px] font-semibold text-muted">
                  Cari Kode / Nama Baku / Kode PIHPS
                </label>
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-subtle"
                    aria-hidden="true"
                  />
                  <input
                    id="km-q"
                    type="search"
                    spellCheck={false}
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="mis. BERAS_SPHP, MINYAKITA..."
                    className="kopdes-input pl-9"
                  />
                </div>
              </div>
              <div>
                <label
                  htmlFor="km-aktif"
                  className="mb-1 block text-[11px] font-semibold text-muted"
                >
                  Status
                </label>
                <select
                  id="km-aktif"
                  value={aktifFilter}
                  onChange={(e) => setAktifFilter(e.target.value as "all" | "true" | "false")}
                  className="kopdes-input"
                >
                  <option value="all">Semua</option>
                  <option value="true">Aktif</option>
                  <option value="false">Nonaktif</option>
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
                    setAktifFilter("all");
                  }}
                  className="kopdes-btn-ghost h-[41px]"
                >
                  Reset
                </button>
              </div>
            </form>
          </search>

          <TableRegion labelledBy="komoditas-caption">
            <table className="kopdes-table">
              <caption id="komoditas-caption" className="visually-hidden">
                Daftar master komoditas referensi
              </caption>
              <thead>
                <tr>
                  <th>Kode &amp; Nama Baku</th>
                  <th>Kategori</th>
                  <th>Satuan Baku</th>
                  <th>Mapping PIHPS / HET</th>
                  <th>Default Regulasi</th>
                  <th>HET Nasional Terkini</th>
                  <th>Status</th>
                  <th className="text-right">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {loadingKom ? (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-sm text-muted">
                      Memuat master komoditas…
                    </td>
                  </tr>
                ) : komoditas.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-14 text-center text-sm text-muted">
                      Belum ada komoditas referensi ditemukan.
                    </td>
                  </tr>
                ) : (
                  komoditas.map((row) => (
                    <tr key={row.id}>
                      <th scope="row">
                        <div className="font-semibold text-ink">{row.nama_baku}</div>
                        <div className="font-mono text-[11px] text-muted">{row.kode}</div>
                      </th>
                      <td data-label="Kategori" className="text-xs text-muted">
                        {row.kategori}
                      </td>
                      <td data-label="Satuan Baku" className="font-mono text-xs text-ink">
                        {row.satuan_baku}
                      </td>
                      <td data-label="Mapping" className="font-mono text-[11px] text-muted">
                        <div>PIHPS: {row.kode_pihps ?? "—"}</div>
                        <div>HET: {row.kode_harga_acuan ?? "—"}</div>
                      </td>
                      <td data-label="Regulasi">
                        <HetBadge teregulasi={row.is_komoditas_teregulasi_default} />
                      </td>
                      <td data-label="HET Terkini">
                        {row.het_nasional_terkini ? (
                          <div>
                            <div className="font-mono text-xs font-bold tabular-nums text-[#284958]">
                              {formatRupiah(row.het_nasional_terkini.harga)}/{row.satuan_baku}
                            </div>
                            <div className="text-[10px] text-subtle">
                              {row.het_nasional_terkini.no_regulasi ??
                                row.het_nasional_terkini.tanggal}
                            </div>
                          </div>
                        ) : (
                          <span className="text-xs text-subtle">Belum ditetapkan</span>
                        )}
                      </td>
                      <td data-label="Status">
                        <StatusBadge status={row.aktif ? "AKTIF" : "NONAKTIF"} />
                      </td>
                      <td data-label="Aksi" className="text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openCreateHarga(row.id)}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#BDD0D9] bg-[#E3ECF0] px-2 py-1.5 text-xs font-semibold text-[#284958] hover:bg-[#D3E2E8]"
                          >
                            <Scale className="h-3.5 w-3.5" aria-hidden="true" />
                            +HET
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditKom(row)}
                            className="kopdes-btn-ghost"
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => void toggleKomAktif(row)}
                            className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-1.5 text-xs font-semibold ${
                              row.aktif
                                ? "border-[#E3BFB6] text-[#8A2C1C] hover:bg-[#EED5CE]"
                                : "border-[#C2D3BE] text-[#2F4F2B] hover:bg-[#DCE7D9]"
                            }`}
                          >
                            <Power className="h-3.5 w-3.5" aria-hidden="true" />
                            {row.aktif ? "Nonaktif" : "Aktif"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </TableRegion>
        </>
      ) : (
        <>
          <search className="mb-5 rounded-[10px] border border-line bg-card p-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void loadHargaRef();
              }}
              className="grid gap-3 sm:grid-cols-3 lg:grid-cols-[1fr_190px_220px_auto]"
            >
              <div>
                <label htmlFor="hr-kom" className="mb-1 block text-[11px] font-semibold text-muted">
                  Komoditas
                </label>
                <select
                  id="hr-kom"
                  value={filterKomId}
                  onChange={(e) => setFilterKomId(e.target.value)}
                  className="kopdes-input"
                >
                  <option value="">Semua komoditas</option>
                  {komoditas.map((k) => (
                    <option key={k.id} value={k.id}>
                      {k.nama_baku} ({k.kode})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="hr-jenis"
                  className="mb-1 block text-[11px] font-semibold text-muted"
                >
                  Jenis Referensi
                </label>
                <select
                  id="hr-jenis"
                  value={filterJenis}
                  onChange={(e) => setFilterJenis(e.target.value as "ALL" | JenisHargaRef)}
                  className="kopdes-input"
                >
                  <option value="ALL">Semua jenis</option>
                  <option value="HARGA_ACUAN_HET">HET / HAP Resmi</option>
                  <option value="PASAR_PIHPS">Harga Pasar PIHPS</option>
                </select>
              </div>
              <div>
                <label htmlFor="hr-wil" className="mb-1 block text-[11px] font-semibold text-muted">
                  Wilayah
                </label>
                <select
                  id="hr-wil"
                  value={filterWilayah}
                  onChange={(e) => setFilterWilayah(e.target.value)}
                  className="kopdes-input"
                >
                  <option value="">Semua wilayah</option>
                  {wilayahList.map((w) => (
                    <option key={w.kode} value={w.kode}>
                      {w.kode} · {w.nama}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-end">
                <button
                  type="button"
                  onClick={() => {
                    setFilterKomId("");
                    setFilterJenis("ALL");
                    setFilterWilayah("");
                  }}
                  className="kopdes-btn-ghost h-[41px]"
                >
                  Reset
                </button>
              </div>
            </form>
          </search>

          <TableRegion labelledBy="harga-ref-caption">
            <table className="kopdes-table">
              <caption id="harga-ref-caption" className="visually-hidden">
                Riwayat harga referensi HET dan PIHPS
              </caption>
              <thead>
                <tr>
                  <th>Komoditas</th>
                  <th>Jenis</th>
                  <th>Wilayah</th>
                  <th>Harga / Satuan</th>
                  <th>Tanggal Berlaku</th>
                  <th>Sumber &amp; No. Regulasi</th>
                  <th>Verifikator</th>
                </tr>
              </thead>
              <tbody>
                {loadingHarga ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-sm text-muted">
                      Memuat riwayat harga referensi…
                    </td>
                  </tr>
                ) : hargaRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-14 text-center text-sm text-muted">
                      Belum ada entri harga referensi yang cocok.
                    </td>
                  </tr>
                ) : (
                  hargaRows.map((row) => (
                    <tr key={row.id}>
                      <th scope="row">
                        <div className="font-semibold text-ink">{row.komoditas_nama}</div>
                        <div className="font-mono text-[11px] text-muted">{row.komoditas_kode}</div>
                      </th>
                      <td data-label="Jenis">
                        {row.jenis === "HARGA_ACUAN_HET" ? (
                          <span className="inline-flex items-center rounded-full border border-[#BDD0D9] bg-[#E3ECF0] px-2 py-0.5 text-xs font-semibold text-[#284958]">
                            HET / HAP
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded-full border border-line bg-elevated px-2 py-0.5 text-xs font-semibold text-ink">
                            Pasar PIHPS
                          </span>
                        )}
                      </td>
                      <td data-label="Wilayah" className="text-xs text-ink">
                        <span className="font-mono text-muted">{row.wilayah_kode}</span> ·{" "}
                        {row.wilayah_nama}
                      </td>
                      <td
                        data-label="Harga"
                        className="font-mono text-sm font-bold tabular-nums text-ink"
                      >
                        {formatRupiah(row.harga)}
                        <span className="font-sans text-xs font-normal text-muted">
                          /{row.satuan_baku}
                        </span>
                      </td>
                      <td data-label="Tanggal" className="text-xs tabular-nums text-muted">
                        <div>{row.tanggal}</div>
                        {row.berlaku_selesai ? (
                          <div className="text-[10px]">s.d. {row.berlaku_selesai}</div>
                        ) : null}
                        {row.is_stale ? (
                          <span className="mt-1 inline-flex items-center gap-1 rounded-full border border-[#E2CCA4] bg-[#F7ECD9] px-2 py-0.5 text-[11px] font-semibold text-[#714A10]">
                            <AlertTriangle className="h-2.5 w-2.5" aria-hidden="true" />
                            Data usang
                          </span>
                        ) : null}
                        {row.is_expired ? (
                          <span className="mt-1 inline-flex items-center rounded-full border border-[#E3BFB6] bg-[#F5E2DD] px-2 py-0.5 text-[11px] font-semibold text-[#8A2C1C]">
                            Berakhir
                          </span>
                        ) : null}
                      </td>
                      <td data-label="Sumber" className="max-w-xs text-xs text-muted">
                        <div className="text-ink">{row.sumber}</div>
                        {row.no_regulasi ? (
                          <div className="font-mono text-[10px] text-[#284958]">
                            {row.no_regulasi}
                          </div>
                        ) : null}
                      </td>
                      <td data-label="Verifikator" className="text-xs text-muted">
                        <div>{row.diverifikasi_oleh_nama ?? "Sistem / Seed"}</div>
                        <div className="text-[10px] text-subtle tabular-nums">
                          {formatTanggalKopdes(row.waktu_ambil, "Asia/Jakarta")}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </TableRegion>
        </>
      )}

      {/* Modal Komoditas Referensi */}
      <ModalDialog
        open={komModal}
        onClose={() => setKomModal(false)}
        title={editingKom ? `Edit Komoditas ${editingKom.kode}` : "Tambah Komoditas Referensi"}
        description="Digunakan untuk menormalisasi perbandingan harga Kopdes terhadap PIHPS dan HET resmi."
      >
        {modalError ? (
          <div role="alert" className="kopdes-alert-error mb-4 p-3 text-sm">
            {modalError}
          </div>
        ) : null}
        <form onSubmit={handleSaveKom} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="fk-kode" className="mb-1 block text-xs font-semibold text-ink">
                Kode Komoditas *
              </label>
              <input
                id="fk-kode"
                required
                disabled={Boolean(editingKom)}
                spellCheck={false}
                value={komForm.kode}
                onChange={(e) =>
                  setKomForm((p) => ({
                    ...p,
                    kode: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, ""),
                  }))
                }
                placeholder="BERAS_PREMIUM"
                aria-invalid={fieldErrors.kode ? "true" : "false"}
                className="kopdes-input font-mono uppercase"
              />
              {fieldErrors.kode ? (
                <p className="mt-1 text-xs text-[#8A2C1C]">{fieldErrors.kode}</p>
              ) : null}
            </div>
            <div>
              <label htmlFor="fk-satuan" className="mb-1 block text-xs font-semibold text-ink">
                Satuan Baku *
              </label>
              <input
                id="fk-satuan"
                list="satuan-baku-list"
                required
                spellCheck={false}
                value={komForm.satuan_baku}
                onChange={(e) => setKomForm((p) => ({ ...p, satuan_baku: e.target.value }))}
                placeholder="kg"
                className="kopdes-input font-mono"
              />
              <datalist id="satuan-baku-list">
                {SATUAN_PRESET.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </div>
          </div>

          <div>
            <label htmlFor="fk-nama" className="mb-1 block text-xs font-semibold text-ink">
              Nama Baku Komoditas *
            </label>
            <input
              id="fk-nama"
              required
              minLength={2}
              value={komForm.nama_baku}
              onChange={(e) => setKomForm((p) => ({ ...p, nama_baku: e.target.value }))}
              placeholder="Beras Premium Nasional"
              className="kopdes-input"
            />
          </div>

          <div>
            <label htmlFor="fk-kat" className="mb-1 block text-xs font-semibold text-ink">
              Kategori *
            </label>
            <input
              id="fk-kat"
              list="kategori-kom-list"
              required
              value={komForm.kategori}
              onChange={(e) => setKomForm((p) => ({ ...p, kategori: e.target.value }))}
              className="kopdes-input"
            />
            <datalist id="kategori-kom-list">
              {KATEGORI_PRESET.map((k) => (
                <option key={k} value={k} />
              ))}
            </datalist>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="fk-pihps" className="mb-1 block text-xs font-semibold text-ink">
                Kode Mapping PIHPS
              </label>
              <input
                id="fk-pihps"
                spellCheck={false}
                value={komForm.kode_pihps}
                onChange={(e) => setKomForm((p) => ({ ...p, kode_pihps: e.target.value }))}
                placeholder="PIHPS_BERAS_PREM"
                className="kopdes-input font-mono"
              />
            </div>
            <div>
              <label htmlFor="fk-het" className="mb-1 block text-xs font-semibold text-ink">
                Kode Mapping HET / HAP
              </label>
              <input
                id="fk-het"
                spellCheck={false}
                value={komForm.kode_harga_acuan}
                onChange={(e) => setKomForm((p) => ({ ...p, kode_harga_acuan: e.target.value }))}
                placeholder="HET_BERAS_PREM"
                className="kopdes-input font-mono"
              />
            </div>
          </div>

          <div className="flex items-start gap-2.5 rounded-[10px] border border-line bg-elevated/55 p-3">
            <input
              id="fk-reg"
              type="checkbox"
              checked={komForm.is_komoditas_teregulasi_default}
              onChange={(e) =>
                setKomForm((p) => ({ ...p, is_komoditas_teregulasi_default: e.target.checked }))
              }
              className="mt-0.5 h-4 w-4 accent-brand"
            />
            <label htmlFor="fk-reg" className="cursor-pointer text-xs leading-relaxed text-ink">
              <strong className="block text-ink">Default Teregulasi (HET Resmi)</strong>
              <span className="text-muted">
                Otomatis menyarankan status kunci HET ketika Pengurus memetakan barang ke komoditas
                ini.
              </span>
            </label>
          </div>

          <div className="flex justify-end gap-2 border-t border-line pt-4">
            <button type="button" onClick={() => setKomModal(false)} className="kopdes-btn-ghost">
              Batal
            </button>
            <button type="submit" disabled={saving} className="kopdes-btn-primary">
              {saving ? "Menyimpan…" : "Simpan Komoditas"}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Modal Input Harga Referensi */}
      <ModalDialog
        open={hargaModal}
        onClose={() => setHargaModal(false)}
        title="Input Harga Referensi Terverifikasi"
        description="Menambahkan baris riwayat baru tanpa menimpa data historis."
      >
        {modalError ? (
          <div role="alert" className="kopdes-alert-error mb-4 p-3 text-sm">
            {modalError}
          </div>
        ) : null}
        <form onSubmit={handleSaveHarga} className="space-y-4">
          <div>
            <label htmlFor="fh-kom" className="mb-1 block text-xs font-semibold text-ink">
              Komoditas Referensi *
            </label>
            <select
              id="fh-kom"
              required
              value={hargaForm.komoditas_id}
              onChange={(e) => setHargaForm((p) => ({ ...p, komoditas_id: e.target.value }))}
              className="kopdes-input"
            >
              <option value="">Pilih komoditas…</option>
              {komoditas.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.nama_baku} ({k.kode} · per {k.satuan_baku})
                </option>
              ))}
            </select>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="fh-jenis" className="mb-1 block text-xs font-semibold text-ink">
                Jenis Harga *
              </label>
              <select
                id="fh-jenis"
                required
                value={hargaForm.jenis}
                onChange={(e) =>
                  setHargaForm((p) => ({ ...p, jenis: e.target.value as JenisHargaRef }))
                }
                className="kopdes-input"
              >
                <option value="HARGA_ACUAN_HET">Harga Acuan Pemerintah (HET/HAP)</option>
                <option value="PASAR_PIHPS">Harga Pasar (PIHPS)</option>
              </select>
            </div>
            <div>
              <label htmlFor="fh-wil" className="mb-1 block text-xs font-semibold text-ink">
                Wilayah Berlaku *
              </label>
              <select
                id="fh-wil"
                required
                value={hargaForm.wilayah_kode}
                onChange={(e) => setHargaForm((p) => ({ ...p, wilayah_kode: e.target.value }))}
                className="kopdes-input"
              >
                {wilayahList.map((w) => (
                  <option key={w.kode} value={w.kode}>
                    {w.kode} · {w.nama} ({w.level})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="fh-harga" className="mb-1 block text-xs font-semibold text-ink">
                Harga (Rp / {selectedKomForHarga?.satuan_baku ?? "unit"}) *
              </label>
              <input
                id="fh-harga"
                type="number"
                inputMode="numeric"
                min={1}
                step={1}
                required
                value={hargaForm.harga}
                onChange={(e) => setHargaForm((p) => ({ ...p, harga: e.target.value }))}
                placeholder="12500"
                className="kopdes-input font-mono tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="fh-tgl" className="mb-1 block text-xs font-semibold text-ink">
                Tanggal Berlaku *
              </label>
              <input
                id="fh-tgl"
                type="date"
                required
                value={hargaForm.tanggal}
                onChange={(e) => setHargaForm((p) => ({ ...p, tanggal: e.target.value }))}
                className="kopdes-input font-mono"
              />
            </div>
            <div>
              <label htmlFor="fh-end" className="mb-1 block text-xs font-semibold text-ink">
                Berlaku Selesai
              </label>
              <input
                id="fh-end"
                type="date"
                value={hargaForm.berlaku_selesai}
                onChange={(e) => setHargaForm((p) => ({ ...p, berlaku_selesai: e.target.value }))}
                aria-invalid={fieldErrors.berlaku_selesai ? "true" : "false"}
                className="kopdes-input font-mono"
              />
              {fieldErrors.berlaku_selesai ? (
                <p className="mt-1 text-xs text-[#8A2C1C]">{fieldErrors.berlaku_selesai}</p>
              ) : null}
            </div>
          </div>

          <div>
            <label htmlFor="fh-sumber" className="mb-1 block text-xs font-semibold text-ink">
              Sumber Resmi *
            </label>
            <input
              id="fh-sumber"
              required
              minLength={2}
              value={hargaForm.sumber}
              onChange={(e) => setHargaForm((p) => ({ ...p, sumber: e.target.value }))}
              placeholder="Perbadan No. 5 Tahun 2026 / PIHPS BI"
              className="kopdes-input"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="fh-reg" className="mb-1 block text-xs font-semibold text-ink">
                Nomor Regulasi (HET/HAP)
              </label>
              <input
                id="fh-reg"
                spellCheck={false}
                value={hargaForm.no_regulasi}
                onChange={(e) => setHargaForm((p) => ({ ...p, no_regulasi: e.target.value }))}
                placeholder="Perbadan No. 5/2026"
                className="kopdes-input font-mono"
              />
            </div>
            <div>
              <label htmlFor="fh-url" className="mb-1 block text-xs font-semibold text-ink">
                URL Referensi (Opsional)
              </label>
              <input
                id="fh-url"
                type="url"
                spellCheck={false}
                value={hargaForm.sumber_url}
                onChange={(e) => setHargaForm((p) => ({ ...p, sumber_url: e.target.value }))}
                placeholder="https://badanpangan.go.id/..."
                className="kopdes-input"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-line pt-4">
            <button type="button" onClick={() => setHargaModal(false)} className="kopdes-btn-ghost">
              Batal
            </button>
            <button type="submit" disabled={saving} className="kopdes-btn-primary">
              {saving ? "Menyimpan…" : "Simpan Harga Referensi"}
            </button>
          </div>
        </form>
      </ModalDialog>

      <ImportHargaCsvModal
        open={csvModalOpen}
        onClose={() => setCsvModalOpen(false)}
        defaultJenis="HARGA_ACUAN_HET"
        onImported={(res) => {
          setPageSuccess(
            `Impor CSV selesai: ${res.imported} entri harga referensi tersimpan (${res.skipped} dilewati, ${res.recomputed_comparisons} perbandingan diperbarui).`,
          );
          void loadHargaRef();
          void loadKomoditas();
        }}
      />
    </AppShell>
  );
}
