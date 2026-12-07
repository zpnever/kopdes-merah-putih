"use client";

import { JENIS_PROMO_VALUES, type JenisPromo } from "@kopdes/shared/enums";
import { formatRupiah, formatTanggalKopdes } from "@kopdes/shared/format";
import { hitungPromoGrosir } from "@kopdes/shared/rules";
import {
  AlertCircle,
  CheckCircle2,
  History,
  ImagePlus,
  Lock,
  Package,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  Search,
  Sparkles,
  Tag,
  TrendingDown,
  TrendingUp,
  Upload,
} from "lucide-react";
import { useSearchParams } from "next/navigation";
import { type FormEvent, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppShell } from "../../../components/AppShell.tsx";
import {
  HetBadge,
  JENIS_PROMO_LABELS,
  KewajaranBadge,
  StatusBadge,
  StokStatusBadge,
  formatQty,
} from "../../../components/Badges.tsx";
import { ImportBarangCsvModal } from "../../../components/ImportBarangCsvModal.tsx";
import { ModalDialog } from "../../../components/ModalDialog.tsx";
import { TableRegion } from "../../../components/TableRegion.tsx";
import { ApiClientError, apiRequest } from "../../../lib/api.ts";
import { useAuth } from "../../../lib/auth-context.tsx";
import {
  type BarangDetailDto,
  type BarangDto,
  type KomoditasReferensiDto,
  type PromoDto,
  extractFieldErrors,
} from "../../../lib/types.ts";

type ActiveTab = "barang" | "promo";

const KATEGORI_PRESET = [
  "Beras & Pangan",
  "Minyak & Gula",
  "Telur & Segar",
  "Sembako",
  "Bumbu Desa",
  "Subsidi",
];

const SATUAN_PRESET = ["kg", "sak", "pouch", "liter", "bks", "btl", "karton", "pcs", "tabung"];

interface BarangFormState {
  kode_sku: string;
  barcode: string;
  nama: string;
  kategori: string;
  satuan: string;
  faktor_konversi_satuan: string;
  harga_beli: string;
  harga_jual: string;
  alasan_perubahan_harga: string;
  stok_awal: string;
  stok_minimum: string;
  komoditas_referensi_id: string;
  teregulasi: boolean;
  kena_ppn: boolean;
  tarif_ppn_persen: string;
  is_quick_sku: boolean;
}

const EMPTY_BARANG_FORM: BarangFormState = {
  kode_sku: "",
  barcode: "",
  nama: "",
  kategori: "Sembako",
  satuan: "pcs",
  faktor_konversi_satuan: "1",
  harga_beli: "",
  harga_jual: "",
  alasan_perubahan_harga: "",
  stok_awal: "0",
  stok_minimum: "5",
  komoditas_referensi_id: "",
  teregulasi: false,
  kena_ppn: false,
  tarif_ppn_persen: "0",
  is_quick_sku: false,
};

function toDatetimeLocalValue(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function PengurusBarangContent() {
  const { user } = useAuth();
  const zonaWaktu = user?.kopdes?.zona_waktu ?? "Asia/Jakarta";
  const searchParams = useSearchParams();
  const [tab, setTab] = useState<ActiveTab>(
    searchParams.get("tab") === "promo" ? "promo" : "barang",
  );

  // Katalog barang state
  const [barangRows, setBarangRows] = useState<BarangDto[]>([]);
  const [allBarangForPromo, setAllBarangForPromo] = useState<BarangDto[]>([]);
  const [komoditasList, setKomoditasList] = useState<KomoditasReferensiDto[]>([]);
  const [loadingBarang, setLoadingBarang] = useState(true);

  // Barang filters
  const [searchInput, setSearchInput] = useState("");
  const [queryQ, setQueryQ] = useState("");
  const [kategoriFilter, setKategoriFilter] = useState("");
  const [hetFilter, setHetFilter] = useState<"all" | "true" | "false">("all");
  const [aktifFilter, setAktifFilter] = useState<"true" | "all" | "false">("true");
  const [stokRendahOnly, setStokRendahOnly] = useState(false);

  // Promo state
  const [promoRows, setPromoRows] = useState<PromoDto[]>([]);
  const [loadingPromo, setLoadingPromo] = useState(true);
  const [promoSearch, setPromoSearch] = useState("");
  const [promoQueryQ, setPromoQueryQ] = useState("");
  const [promoAktifFilter, setPromoAktifFilter] = useState<"all" | "true" | "false">("true");

  // Alerts
  const [pageError, setPageError] = useState<string | null>(null);
  const [pageSuccess, setPageSuccess] = useState<string | null>(null);

  // Modal Barang
  const [barangModal, setBarangModal] = useState(false);
  const [editingBarang, setEditingBarang] = useState<BarangDto | null>(null);
  const [barangForm, setBarangForm] = useState<BarangFormState>(EMPTY_BARANG_FORM);
  const [fotoFile, setFotoFile] = useState<File | null>(null);
  const [fotoPreviewUrl, setFotoPreviewUrl] = useState<string | null>(null);
  const fotoInputRef = useRef<HTMLInputElement | null>(null);

  // Modal Impor CSV Barang (FR-BRG-06 — Phase 6)
  const [importCsvModal, setImportCsvModal] = useState(false);

  // Modal Riwayat Harga & Detail
  const [detailModalOpen, setDetailModalOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailData, setDetailData] = useState<BarangDetailDto | null>(null);

  // Modal Promo
  const [promoModal, setPromoModal] = useState(false);
  const [editingPromo, setEditingPromo] = useState<PromoDto | null>(null);
  const [promoForm, setPromoForm] = useState({
    barang_id: "",
    nama_label: "",
    jenis: "GROSIR_BERTINGKAT" as JenisPromo,
    min_qty: "3",
    nilai: "",
    berlaku_mulai: toDatetimeLocalValue(new Date().toISOString()),
    berlaku_selesai: "",
  });

  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const loadBarang = useCallback(async () => {
    setLoadingBarang(true);
    setPageError(null);
    try {
      const sp = new URLSearchParams({ limit: "100" });
      if (queryQ) sp.set("q", queryQ);
      if (kategoriFilter) sp.set("kategori", kategoriFilter);
      if (hetFilter !== "all") sp.set("teregulasi", hetFilter);
      if (aktifFilter !== "all") sp.set("aktif", aktifFilter);
      if (stokRendahOnly) sp.set("stok_rendah", "true");
      const res = await apiRequest<BarangDto[]>(`/barang?${sp.toString()}`);
      setBarangRows(res.data);
    } catch (err) {
      setPageError(err instanceof ApiClientError ? err.message : "Gagal memuat katalog barang.");
    } finally {
      setLoadingBarang(false);
    }
  }, [queryQ, kategoriFilter, hetFilter, aktifFilter, stokRendahOnly]);

  const loadAllBarangRef = useCallback(async () => {
    try {
      const res = await apiRequest<BarangDto[]>("/barang?aktif=true&limit=100");
      setAllBarangForPromo(res.data);
    } catch {
      // ignore
    }
  }, []);

  const loadPromo = useCallback(async () => {
    setLoadingPromo(true);
    setPageError(null);
    try {
      const sp = new URLSearchParams({ limit: "100" });
      if (promoQueryQ) sp.set("q", promoQueryQ);
      if (promoAktifFilter !== "all") sp.set("aktif", promoAktifFilter);
      const res = await apiRequest<PromoDto[]>(`/promo?${sp.toString()}`);
      setPromoRows(res.data);
    } catch (err) {
      setPageError(
        err instanceof ApiClientError ? err.message : "Gagal memuat daftar promo & grosir.",
      );
    } finally {
      setLoadingPromo(false);
    }
  }, [promoQueryQ, promoAktifFilter]);

  useEffect(() => {
    void loadBarang();
  }, [loadBarang]);

  useEffect(() => {
    void loadPromo();
  }, [loadPromo]);

  useEffect(() => {
    void loadAllBarangRef();
    void (async () => {
      try {
        const res = await apiRequest<KomoditasReferensiDto[]>(
          "/komoditas-referensi?aktif=true&limit=100",
        );
        setKomoditasList(res.data);
      } catch {
        setKomoditasList([]);
      }
    })();
  }, [loadAllBarangRef]);

  useEffect(() => {
    return () => {
      if (fotoPreviewUrl?.startsWith("blob:")) {
        URL.revokeObjectURL(fotoPreviewUrl);
      }
    };
  }, [fotoPreviewUrl]);

  const openCreateBarang = () => {
    setEditingBarang(null);
    setBarangForm(EMPTY_BARANG_FORM);
    setFotoFile(null);
    setFotoPreviewUrl(null);
    setModalError(null);
    setFieldErrors({});
    setBarangModal(true);
  };

  const openEditBarang = (row: BarangDto) => {
    setEditingBarang(row);
    setBarangForm({
      kode_sku: row.kode_sku,
      barcode: row.barcode ?? "",
      nama: row.nama,
      kategori: row.kategori,
      satuan: row.satuan,
      faktor_konversi_satuan: String(row.faktor_konversi_satuan),
      harga_beli: String(row.harga_beli),
      harga_jual: String(row.harga_jual),
      alasan_perubahan_harga: "",
      stok_awal: String(row.stok_saldo),
      stok_minimum: String(row.stok_minimum),
      komoditas_referensi_id: row.komoditas_referensi_id ?? "",
      teregulasi: row.teregulasi,
      kena_ppn: row.kena_ppn,
      tarif_ppn_persen: String(row.tarif_ppn_persen),
      is_quick_sku: row.is_quick_sku,
    });
    setFotoFile(null);
    setFotoPreviewUrl(row.foto_url);
    setModalError(null);
    setFieldErrors({});
    setBarangModal(true);
  };

  const handlePickFoto = (file: File | null) => {
    if (fotoPreviewUrl?.startsWith("blob:")) {
      URL.revokeObjectURL(fotoPreviewUrl);
    }
    if (!file) {
      setFotoFile(null);
      setFotoPreviewUrl(editingBarang?.foto_url ?? null);
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setModalError("Ukuran foto produk melebihi batas maksimal 5 MB.");
      return;
    }
    setModalError(null);
    setFotoFile(file);
    setFotoPreviewUrl(URL.createObjectURL(file));
  };

  const handleSaveBarang = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSaving(true);
    setModalError(null);
    setFieldErrors({});
    setPageSuccess(null);
    try {
      const common = {
        kode_sku: barangForm.kode_sku.trim().toUpperCase(),
        barcode: barangForm.barcode.trim() || null,
        nama: barangForm.nama.trim(),
        kategori: barangForm.kategori.trim(),
        satuan: barangForm.satuan.trim(),
        faktor_konversi_satuan: Number(barangForm.faktor_konversi_satuan),
        harga_beli: Number(barangForm.harga_beli),
        harga_jual: Number(barangForm.harga_jual),
        stok_minimum: Number(barangForm.stok_minimum),
        komoditas_referensi_id: barangForm.komoditas_referensi_id || null,
        teregulasi: barangForm.teregulasi,
        kena_ppn: barangForm.kena_ppn,
        tarif_ppn_persen: barangForm.kena_ppn ? Number(barangForm.tarif_ppn_persen || 11) : 0,
        is_quick_sku: barangForm.is_quick_sku,
      };

      let targetBarangId: string;
      let extraMsg = "";

      if (editingBarang) {
        const priceChanged = Number(barangForm.harga_jual) !== editingBarang.harga_jual;
        const res = await apiRequest<
          BarangDto & { price_history_recorded?: boolean; deactivated_promo_count?: number }
        >(`/barang/${editingBarang.id}`, {
          method: "PATCH",
          body: {
            ...common,
            ...(priceChanged && barangForm.alasan_perubahan_harga.trim()
              ? { alasan_perubahan_harga: barangForm.alasan_perubahan_harga.trim() }
              : {}),
          },
        });
        targetBarangId = editingBarang.id;
        if (res.data.price_history_recorded) {
          extraMsg += " Riwayat perubahan harga jual otomatis dicatat.";
        }
        if (res.data.deactivated_promo_count && res.data.deactivated_promo_count > 0) {
          extraMsg += ` ${res.data.deactivated_promo_count} promo dinonaktifkan karena status HET.`;
        }
      } else {
        const res = await apiRequest<BarangDto>("/barang", {
          method: "POST",
          body: {
            ...common,
            stok_awal: Number(barangForm.stok_awal || 0),
          },
        });
        targetBarangId = res.data.id;
      }

      if (fotoFile) {
        const fd = new FormData();
        fd.append("file", fotoFile);
        await apiRequest(`/barang/${targetBarangId}/foto`, {
          method: "POST",
          body: fd,
        });
      }

      setPageSuccess(
        `${editingBarang ? "Perubahan" : "Barang baru"} ${common.nama} berhasil disimpan.${extraMsg}`,
      );
      setBarangModal(false);
      await Promise.all([loadBarang(), loadAllBarangRef(), loadPromo()]);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setModalError(err.message);
        setFieldErrors(extractFieldErrors(err.details));
      } else {
        setModalError("Gagal menyimpan data barang.");
      }
    } finally {
      setSaving(false);
    }
  };

  const toggleBarangAktif = async (row: BarangDto) => {
    setPageError(null);
    setPageSuccess(null);
    if (row.aktif) {
      if (
        !window.confirm(
          `Nonaktifkan barang ${row.nama} (${row.kode_sku})? Barang nonaktif tidak tampil di katalog kasir POS, namun riwayat transaksi tetap utuh.`,
        )
      )
        return;
      try {
        await apiRequest(`/barang/${row.id}`, { method: "DELETE" });
        setPageSuccess(`Barang ${row.nama} berhasil dinonaktifkan (soft delete).`);
        await Promise.all([loadBarang(), loadAllBarangRef()]);
      } catch (err) {
        setPageError(err instanceof ApiClientError ? err.message : "Gagal menonaktifkan barang.");
      }
    } else {
      if (!window.confirm(`Aktifkan kembali barang ${row.nama} (${row.kode_sku})?`)) return;
      try {
        await apiRequest(`/barang/${row.id}`, { method: "PATCH", body: { aktif: true } });
        setPageSuccess(`Barang ${row.nama} berhasil diaktifkan kembali.`);
        await Promise.all([loadBarang(), loadAllBarangRef()]);
      } catch (err) {
        setPageError(err instanceof ApiClientError ? err.message : "Gagal mengaktifkan barang.");
      }
    }
  };

  const openDetailRiwayat = async (row: BarangDto) => {
    setDetailData(null);
    setDetailLoading(true);
    setDetailModalOpen(true);
    try {
      const res = await apiRequest<BarangDetailDto>(`/barang/${row.id}`);
      setDetailData(res.data);
    } catch (err) {
      setDetailModalOpen(false);
      setPageError(err instanceof ApiClientError ? err.message : "Gagal memuat riwayat harga.");
    } finally {
      setDetailLoading(false);
    }
  };

  // Promo actions
  const openCreatePromo = () => {
    const firstNonHet = allBarangForPromo.find((b) => !b.teregulasi);
    setEditingPromo(null);
    setPromoForm({
      barang_id: firstNonHet?.id ?? "",
      nama_label: "",
      jenis: "GROSIR_BERTINGKAT",
      min_qty: "3",
      nilai: "",
      berlaku_mulai: toDatetimeLocalValue(new Date().toISOString()),
      berlaku_selesai: "",
    });
    setModalError(null);
    setFieldErrors({});
    setPromoModal(true);
  };

  const openEditPromo = (row: PromoDto) => {
    setEditingPromo(row);
    setPromoForm({
      barang_id: row.barang_id,
      nama_label: row.nama_label,
      jenis: row.jenis,
      min_qty: String(row.min_qty),
      nilai: String(row.nilai),
      berlaku_mulai: toDatetimeLocalValue(row.berlaku_mulai),
      berlaku_selesai: toDatetimeLocalValue(row.berlaku_selesai),
    });
    setModalError(null);
    setFieldErrors({});
    setPromoModal(true);
  };

  const selectedPromoBarang = useMemo(
    () => allBarangForPromo.find((b) => b.id === promoForm.barang_id) ?? null,
    [allBarangForPromo, promoForm.barang_id],
  );

  const promoPreview = useMemo(() => {
    const hargaStandar = selectedPromoBarang?.harga_jual ?? editingPromo?.barang_harga_jual ?? 0;
    const satuan = selectedPromoBarang?.satuan ?? editingPromo?.barang_satuan ?? "unit";
    const teregulasi = selectedPromoBarang?.teregulasi ?? editingPromo?.barang_teregulasi ?? false;
    const minQty = Number(promoForm.min_qty);
    const nilai = Number(promoForm.nilai);
    if (
      !hargaStandar ||
      !Number.isFinite(minQty) ||
      minQty <= 0 ||
      !Number.isFinite(nilai) ||
      nilai <= 0
    ) {
      return null;
    }
    const now = new Date();
    return hitungPromoGrosir({
      hargaStandar,
      jumlah: minQty,
      teregulasi,
      satuan,
      promos: [
        {
          id: "preview",
          namaLabel: promoForm.nama_label || "Promo",
          jenis: promoForm.jenis,
          minQty,
          nilai: Math.round(nilai),
          berlakuMulai: new Date(now.getTime() - 1000),
          berlakuSelesai: null,
          aktif: true,
        },
      ],
      now,
    });
  }, [selectedPromoBarang, editingPromo, promoForm]);

  const handleSavePromo = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSaving(true);
    setModalError(null);
    setFieldErrors({});
    setPageSuccess(null);
    try {
      const startIso = new Date(promoForm.berlaku_mulai).toISOString();
      const endIso = promoForm.berlaku_selesai
        ? new Date(promoForm.berlaku_selesai).toISOString()
        : null;

      if (editingPromo) {
        await apiRequest(`/promo/${editingPromo.id}`, {
          method: "PATCH",
          body: {
            nama_label: promoForm.nama_label.trim(),
            jenis: promoForm.jenis,
            min_qty: Number(promoForm.min_qty),
            nilai: Number(promoForm.nilai),
            berlaku_mulai: startIso,
            berlaku_selesai: endIso,
          },
        });
        setPageSuccess(`Aturan promo "${promoForm.nama_label}" berhasil diperbarui.`);
      } else {
        await apiRequest("/promo", {
          method: "POST",
          body: {
            barang_id: promoForm.barang_id,
            nama_label: promoForm.nama_label.trim(),
            jenis: promoForm.jenis,
            min_qty: Number(promoForm.min_qty),
            nilai: Number(promoForm.nilai),
            berlaku_mulai: startIso,
            berlaku_selesai: endIso,
          },
        });
        setPageSuccess(`Promo baru "${promoForm.nama_label}" berhasil dibuat.`);
      }
      setPromoModal(false);
      await Promise.all([loadPromo(), loadBarang()]);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setModalError(err.message);
        setFieldErrors(extractFieldErrors(err.details));
      } else {
        setModalError("Gagal menyimpan aturan promo.");
      }
    } finally {
      setSaving(false);
    }
  };

  const togglePromoAktif = async (row: PromoDto) => {
    setPageError(null);
    setPageSuccess(null);
    try {
      if (row.aktif) {
        if (!window.confirm(`Nonaktifkan promo "${row.nama_label}" untuk ${row.barang_nama}?`))
          return;
        await apiRequest(`/promo/${row.id}`, { method: "DELETE" });
        setPageSuccess(`Promo "${row.nama_label}" dinonaktifkan.`);
      } else {
        await apiRequest(`/promo/${row.id}`, { method: "PATCH", body: { aktif: true } });
        setPageSuccess(`Promo "${row.nama_label}" diaktifkan kembali.`);
      }
      await Promise.all([loadPromo(), loadBarang()]);
    } catch (err) {
      setPageError(err instanceof ApiClientError ? err.message : "Gagal mengubah status promo.");
    }
  };

  const isHargaChangedInEdit =
    Boolean(editingBarang) &&
    barangForm.harga_jual.trim() !== "" &&
    Number(barangForm.harga_jual) !== editingBarang?.harga_jual;

  const uniqueCategories = useMemo(() => {
    const set = new Set<string>(KATEGORI_PRESET);
    for (const b of allBarangForPromo) set.add(b.kategori);
    return [...set].sort((a, b) => a.localeCompare(b, "id"));
  }, [allBarangForPromo]);

  const hetCount = barangRows.filter((b) => b.teregulasi).length;
  const lowCount = barangRows.filter((b) => b.stok_status !== "AMAN").length;

  return (
    <AppShell
      title="Barang, HET & Promo"
      subtitle="Kelola master barang, riwayat perubahan harga jual, kunci komoditas teregulasi (HET), serta promo & harga grosir otomatis tanpa tumpang tindih."
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {tab === "barang" ? (
            <>
              <button
                type="button"
                onClick={() => setImportCsvModal(true)}
                className="kopdes-btn-secondary"
              >
                <Upload className="h-4 w-4" aria-hidden="true" />
                Impor CSV
              </button>
              <button type="button" onClick={openCreateBarang} className="kopdes-btn-primary">
                <Plus className="h-4 w-4" aria-hidden="true" />
                Tambah Barang
              </button>
            </>
          ) : (
            <button type="button" onClick={openCreatePromo} className="kopdes-btn-primary">
              <Plus className="h-4 w-4" aria-hidden="true" />
              Tambah Promo / Grosir
            </button>
          )}
        </div>
      }
    >
      {/* Tabs */}
      <div
        role="tablist"
        aria-label="Submenu master barang dan promo"
        className="mb-5 flex flex-wrap gap-2 border-b border-line pb-3"
      >
        {[
          {
            id: "barang" as const,
            label: "Katalog Barang",
            icon: Package,
            count: barangRows.length,
          },
          {
            id: "promo" as const,
            label: "Promo & Harga Grosir",
            icon: Tag,
            count: promoRows.length,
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

      {pageSuccess ? (
        <output className="kopdes-alert-success mb-4 flex items-center gap-2 px-4 py-3 text-sm">
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          {pageSuccess}
        </output>
      ) : null}

      {pageError ? (
        <div
          role="alert"
          className="kopdes-alert-error mb-4 flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            {pageError}
          </span>
          <button
            type="button"
            onClick={() => void (tab === "barang" ? loadBarang() : loadPromo())}
            className="kopdes-btn-ghost"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Coba Lagi
          </button>
        </div>
      ) : null}

      {tab === "barang" ? (
        <>
          {/* KPI Bar */}
          <div className="mb-5 grid gap-px overflow-hidden rounded-[10px] border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
            <div className="bg-card px-5 py-3.5">
              <div className="text-[10px] font-bold tracking-[0.16em] text-muted uppercase">
                SKU Ditampilkan
              </div>
              <div className="font-display mt-1 text-3xl font-normal tabular-nums text-ink">
                {loadingBarang ? "—" : barangRows.length}
              </div>
            </div>
            <div className="bg-card px-5 py-3.5">
              <div className="text-[10px] font-bold tracking-[0.16em] text-muted uppercase">
                Terkunci HET Resmi
              </div>
              <div className="font-display mt-1 text-3xl font-normal tabular-nums text-[#284958]">
                {loadingBarang ? "—" : hetCount}
              </div>
            </div>
            <div className="bg-card px-5 py-3.5">
              <div className="text-[10px] font-bold tracking-[0.16em] text-muted uppercase">
                Perlu Restok (Rendah/Habis)
              </div>
              <div className="font-display mt-1 text-3xl font-normal tabular-nums text-[#714A10]">
                {loadingBarang ? "—" : lowCount}
              </div>
            </div>
            <div className="bg-card px-5 py-3.5">
              <div className="text-[10px] font-bold tracking-[0.16em] text-muted uppercase">
                Total Promo Aktif
              </div>
              <div className="font-display mt-1 text-3xl font-normal tabular-nums text-[#2F4F2B]">
                {loadingPromo ? "—" : promoRows.filter((p) => p.aktif).length}
              </div>
            </div>
          </div>

          {/* Search & Filters */}
          <search className="mb-5 rounded-[10px] border border-line bg-card p-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setQueryQ(searchInput.trim());
              }}
              className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_170px_145px_135px_auto]"
            >
              <div>
                <label htmlFor="bg-q" className="mb-1 block text-[11px] font-semibold text-muted">
                  Cari Nama / SKU / Barcode
                </label>
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-subtle"
                    aria-hidden="true"
                  />
                  <input
                    id="bg-q"
                    type="search"
                    spellCheck={false}
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="mis. BRS-001, Beras, 8992761..."
                    className="kopdes-input pl-9"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="bg-kat" className="mb-1 block text-[11px] font-semibold text-muted">
                  Kategori
                </label>
                <select
                  id="bg-kat"
                  value={kategoriFilter}
                  onChange={(e) => setKategoriFilter(e.target.value)}
                  className="kopdes-input"
                >
                  <option value="">Semua kategori</option>
                  {uniqueCategories.map((k) => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="bg-het" className="mb-1 block text-[11px] font-semibold text-muted">
                  Regulasi HET
                </label>
                <select
                  id="bg-het"
                  value={hetFilter}
                  onChange={(e) => setHetFilter(e.target.value as "all" | "true" | "false")}
                  className="kopdes-input"
                >
                  <option value="all">Semua</option>
                  <option value="true">HET Resmi</option>
                  <option value="false">Non-HET</option>
                </select>
              </div>
              <div>
                <label htmlFor="bg-akt" className="mb-1 block text-[11px] font-semibold text-muted">
                  Status
                </label>
                <select
                  id="bg-akt"
                  value={aktifFilter}
                  onChange={(e) => setAktifFilter(e.target.value as "true" | "all" | "false")}
                  className="kopdes-input"
                >
                  <option value="true">Aktif</option>
                  <option value="all">Semua</option>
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
                    setKategoriFilter("");
                    setHetFilter("all");
                    setAktifFilter("true");
                    setStokRendahOnly(false);
                  }}
                  className="kopdes-btn-ghost h-[41px]"
                >
                  Reset
                </button>
              </div>
            </form>
            <div className="mt-3 flex items-center gap-2 border-t border-line-subtle pt-3">
              <input
                id="bg-low"
                type="checkbox"
                checked={stokRendahOnly}
                onChange={(e) => setStokRendahOnly(e.target.checked)}
                className="h-3.5 w-3.5 accent-brand"
              />
              <label htmlFor="bg-low" className="cursor-pointer text-xs text-muted">
                Tampilkan hanya barang dengan stok rendah atau habis (saldo ≤ stok minimum)
              </label>
            </div>
          </search>

          <TableRegion labelledBy="barang-caption">
            <table className="kopdes-table">
              <caption id="barang-caption" className="visually-hidden">
                Daftar master barang Kopdes
              </caption>
              <thead>
                <tr>
                  <th>Produk &amp; SKU</th>
                  <th>Kategori / Ref</th>
                  <th>Regulasi</th>
                  <th>Harga Beli</th>
                  <th>Harga Jual</th>
                  <th>Stok</th>
                  <th>Status</th>
                  <th className="text-right">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {loadingBarang ? (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-sm text-muted">
                      Memuat katalog barang…
                    </td>
                  </tr>
                ) : barangRows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-14 text-center">
                      <Package className="mx-auto mb-3 h-7 w-7 text-subtle" aria-hidden="true" />
                      <p className="text-sm font-semibold text-ink">Tidak ada barang ditemukan</p>
                      <p className="mt-1 text-xs text-muted">
                        Tambahkan barang baru atau sesuaikan filter pencarian.
                      </p>
                      <button
                        type="button"
                        onClick={openCreateBarang}
                        className="kopdes-btn-primary mt-4"
                      >
                        <Plus className="h-4 w-4" aria-hidden="true" />
                        Tambah Barang
                      </button>
                    </td>
                  </tr>
                ) : (
                  barangRows.map((row) => {
                    const margin = row.harga_jual - row.harga_beli;
                    return (
                      <tr key={row.id}>
                        <th scope="row">
                          <div className="flex items-center gap-3">
                            {row.foto_url ? (
                              <img
                                src={row.foto_url}
                                alt={row.nama}
                                className="h-10 w-10 shrink-0 rounded-[10px] border border-line object-cover"
                              />
                            ) : (
                              <div
                                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] border border-line bg-canvas font-mono text-[10px] font-bold text-subtle"
                                aria-hidden="true"
                              >
                                {row.kode_sku.slice(0, 3)}
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-semibold text-ink">{row.nama}</span>
                                {row.is_quick_sku ? (
                                  <span className="rounded-[10px] border border-brand/35 bg-brand-soft px-1 py-0.5 text-[9px] font-bold text-[#8A2C1C] uppercase">
                                    Cepat
                                  </span>
                                ) : null}
                              </div>
                              <div className="mt-0.5 font-mono text-[11px] text-muted">
                                {row.kode_sku}
                                {row.barcode ? ` · ${row.barcode}` : ""}
                              </div>
                            </div>
                          </div>
                        </th>
                        <td data-label="Kategori" className="text-xs">
                          <div className="text-ink">{row.kategori}</div>
                          {row.komoditas_referensi ? (
                            <div className="font-mono text-[10px] text-muted">
                              Ref: {row.komoditas_referensi.kode}
                            </div>
                          ) : (
                            <div className="text-[10px] text-subtle">Tanpa mapping</div>
                          )}
                        </td>
                        <td data-label="Regulasi">
                          <div className="flex flex-col items-start gap-1">
                            <HetBadge teregulasi={row.teregulasi} />
                            {!row.teregulasi && (row.promo_aktif_count ?? 0) > 0 ? (
                              <span className="inline-flex items-center gap-1 rounded-full border border-[#C2D3BE] bg-[#E6EDE4] px-1.5 py-0.5 text-[9px] font-bold text-[#2F4F2B] uppercase">
                                <Tag className="h-2.5 w-2.5" aria-hidden="true" />
                                {row.promo_aktif_count} promo
                              </span>
                            ) : null}
                          </div>
                        </td>
                        <td
                          data-label="Harga Beli"
                          className="font-mono text-xs tabular-nums text-muted"
                        >
                          {formatRupiah(row.harga_beli)}
                        </td>
                        <td data-label="Harga Jual">
                          <div className="font-mono text-sm font-bold tabular-nums text-ink">
                            {formatRupiah(row.harga_jual)}
                            <span className="font-sans text-[11px] font-normal text-muted">
                              /{row.satuan}
                            </span>
                          </div>
                          <div className="text-[10px] text-subtle tabular-nums">
                            Margin {formatRupiah(margin)}
                            {row.kena_ppn ? ` · PPN ${row.tarif_ppn_persen}%` : " · PPN 0%"}
                          </div>
                        </td>
                        <td data-label="Stok">
                          <div className="font-mono text-xs font-bold tabular-nums text-ink">
                            {formatQty(row.stok_saldo)} {row.satuan}
                          </div>
                          <div className="mt-1">
                            <StokStatusBadge status={row.stok_status} saldo={row.stok_saldo} />
                          </div>
                        </td>
                        <td data-label="Status">
                          <StatusBadge status={row.aktif ? "AKTIF" : "NONAKTIF"} />
                        </td>
                        <td data-label="Aksi" className="text-right">
                          <div className="inline-flex flex-wrap justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => void openDetailRiwayat(row)}
                              className="kopdes-btn-ghost"
                              title="Lihat riwayat perubahan harga & perbandingan"
                            >
                              <History className="h-3.5 w-3.5" aria-hidden="true" />
                              Riwayat
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditBarang(row)}
                              className="kopdes-btn-ghost"
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => void toggleBarangAktif(row)}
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
                    );
                  })
                )}
              </tbody>
            </table>
          </TableRegion>
        </>
      ) : (
        <>
          <div className="kopdes-alert-info mb-5 flex items-start gap-2.5 px-4 py-3 text-xs leading-relaxed">
            <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div>
              <strong className="text-ink">Aturan Kunci HET &amp; Promo:</strong> Barang dengan
              status <strong>teregulasi (HET Resmi)</strong> tidak dapat diberikan promo atau harga
              grosir — terkunci di UI dan ditolak server (
              <code className="font-mono">422 HET_PROMO_FORBIDDEN</code>). Untuk barang non-HET,
              bila lebih dari satu promo berlaku, POS otomatis menerapkan{" "}
              <strong>satu aturan dengan harga satuan termurah</strong> (<em>non-stackable</em>).
            </div>
          </div>

          <search className="mb-5 rounded-[10px] border border-line bg-card p-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setPromoQueryQ(promoSearch.trim());
              }}
              className="grid gap-3 sm:grid-cols-[1fr_180px_auto]"
            >
              <div>
                <label htmlFor="pr-q" className="mb-1 block text-[11px] font-semibold text-muted">
                  Cari Label Promo / Barang / SKU
                </label>
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-subtle"
                    aria-hidden="true"
                  />
                  <input
                    id="pr-q"
                    type="search"
                    spellCheck={false}
                    value={promoSearch}
                    onChange={(e) => setPromoSearch(e.target.value)}
                    placeholder="mis. GROSIR x3, Gula..."
                    className="kopdes-input pl-9"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="pr-akt" className="mb-1 block text-[11px] font-semibold text-muted">
                  Status
                </label>
                <select
                  id="pr-akt"
                  value={promoAktifFilter}
                  onChange={(e) => setPromoAktifFilter(e.target.value as "all" | "true" | "false")}
                  className="kopdes-input"
                >
                  <option value="true">Aktif saja</option>
                  <option value="all">Semua</option>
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
                    setPromoSearch("");
                    setPromoQueryQ("");
                    setPromoAktifFilter("true");
                  }}
                  className="kopdes-btn-ghost h-[41px]"
                >
                  Reset
                </button>
              </div>
            </form>
          </search>

          <TableRegion labelledBy="promo-caption">
            <table className="kopdes-table">
              <caption id="promo-caption" className="visually-hidden">
                Daftar aturan promo dan harga grosir Kopdes
              </caption>
              <thead>
                <tr>
                  <th>Label &amp; Barang</th>
                  <th>Jenis Aturan</th>
                  <th>Min. Qty</th>
                  <th>Harga Efektif</th>
                  <th>Masa Berlaku</th>
                  <th>Status</th>
                  <th className="text-right">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {loadingPromo ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-sm text-muted">
                      Memuat daftar promo…
                    </td>
                  </tr>
                ) : promoRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-14 text-center">
                      <Tag className="mx-auto mb-3 h-7 w-7 text-subtle" aria-hidden="true" />
                      <p className="text-sm font-semibold text-ink">Belum ada promo aktif</p>
                      <p className="mt-1 text-xs text-muted">
                        Buat promo atau harga grosir bertingkat untuk barang non-HET.
                      </p>
                      <button
                        type="button"
                        onClick={openCreatePromo}
                        className="kopdes-btn-primary mt-4"
                      >
                        <Plus className="h-4 w-4" aria-hidden="true" />
                        Tambah Promo Pertama
                      </button>
                    </td>
                  </tr>
                ) : (
                  promoRows.map((p) => (
                    <tr key={p.id}>
                      <th scope="row">
                        <div className="inline-flex items-center gap-2">
                          <span className="rounded-[10px] border border-[#C2D3BE] bg-[#E6EDE4] px-2 py-0.5 text-[10px] font-bold tracking-[0.06em] text-[#2F4F2B] uppercase">
                            {p.nama_label}
                          </span>
                        </div>
                        <div className="mt-1 text-sm font-semibold text-ink">{p.barang_nama}</div>
                        <div className="font-mono text-[11px] text-muted">{p.barang_kode_sku}</div>
                      </th>
                      <td data-label="Jenis" className="text-xs text-ink">
                        <div>{JENIS_PROMO_LABELS[p.jenis]}</div>
                        <div className="font-mono text-[11px] text-muted">
                          {p.jenis === "DISKON_PERSEN"
                            ? `-${p.nilai}%`
                            : p.jenis === "DISKON_NOMINAL"
                              ? `-${formatRupiah(p.nilai)}/${p.barang_satuan}`
                              : `${formatRupiah(p.nilai)}/${p.barang_satuan}`}
                        </div>
                      </td>
                      <td
                        data-label="Min. Qty"
                        className="font-mono text-xs font-bold tabular-nums text-ink"
                      >
                        ≥ {formatQty(p.min_qty)} {p.barang_satuan}
                      </td>
                      <td data-label="Harga Efektif">
                        <div className="font-mono text-xs text-subtle line-through tabular-nums">
                          {formatRupiah(p.barang_harga_jual)}
                        </div>
                        <div className="font-mono text-sm font-bold text-[#2F4F2B] tabular-nums">
                          {formatRupiah(p.harga_efektif_satuan)}/{p.barang_satuan}
                        </div>
                        <div className="text-[10px] text-[#2F4F2B] tabular-nums">
                          Hemat {formatRupiah(p.diskon_satuan)}/{p.barang_satuan}
                        </div>
                      </td>
                      <td data-label="Berlaku" className="text-xs tabular-nums text-muted">
                        <div>{formatTanggalKopdes(p.berlaku_mulai, zonaWaktu, false)}</div>
                        <div className="text-[10px] text-subtle">
                          s.d.{" "}
                          {p.berlaku_selesai
                            ? formatTanggalKopdes(p.berlaku_selesai, zonaWaktu, false)
                            : "Dinonaktifkan"}
                        </div>
                      </td>
                      <td data-label="Status">
                        <StatusBadge status={p.aktif ? "AKTIF" : "NONAKTIF"} />
                      </td>
                      <td data-label="Aksi" className="text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditPromo(p)}
                            className="kopdes-btn-ghost"
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => void togglePromoAktif(p)}
                            disabled={!p.aktif && p.barang_teregulasi}
                            className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-1.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-40 ${
                              p.aktif
                                ? "border-[#E3BFB6] text-[#8A2C1C] hover:bg-[#EED5CE]"
                                : "border-[#C2D3BE] text-[#2F4F2B] hover:bg-[#DCE7D9]"
                            }`}
                          >
                            <Power className="h-3.5 w-3.5" aria-hidden="true" />
                            {p.aktif ? "Nonaktif" : "Aktif"}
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
      )}

      {/* Modal Tambah / Edit Barang */}
      <ModalDialog
        open={barangModal}
        onClose={() => setBarangModal(false)}
        title={editingBarang ? `Edit Barang · ${editingBarang.kode_sku}` : "Tambah Barang Master"}
        description={
          editingBarang
            ? "Perubahan harga jual otomatis tercatat pada riwayat harga dan jejak audit."
            : "Saldo stok akan diinisialisasi otomatis saat barang disimpan."
        }
        maxWidthClass="max-w-2xl"
      >
        {modalError ? (
          <div role="alert" className="kopdes-alert-error mb-4 p-3 text-sm">
            {modalError}
          </div>
        ) : null}

        <form onSubmit={handleSaveBarang} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="fb-sku" className="mb-1 block text-xs font-semibold text-ink">
                Kode SKU *
              </label>
              <input
                id="fb-sku"
                required
                minLength={2}
                maxLength={40}
                spellCheck={false}
                value={barangForm.kode_sku}
                onChange={(e) => {
                  setFieldErrors((p) => ({ ...p, kode_sku: "" }));
                  setBarangForm((p) => ({
                    ...p,
                    kode_sku: e.target.value.toUpperCase().replace(/[^A-Z0-9._-]/g, ""),
                  }));
                }}
                placeholder="BRS-007"
                aria-invalid={fieldErrors.kode_sku ? "true" : "false"}
                className="kopdes-input font-mono uppercase"
              />
              {fieldErrors.kode_sku ? (
                <p className="mt-1 text-xs text-[#8A2C1C]">{fieldErrors.kode_sku}</p>
              ) : null}
            </div>
            <div>
              <label htmlFor="fb-bc" className="mb-1 block text-xs font-semibold text-ink">
                Barcode EAN-13 / Code128 (Opsional)
              </label>
              <input
                id="fb-bc"
                maxLength={64}
                spellCheck={false}
                value={barangForm.barcode}
                onChange={(e) => {
                  setFieldErrors((p) => ({ ...p, barcode: "" }));
                  setBarangForm((p) => ({ ...p, barcode: e.target.value.trim() }));
                }}
                placeholder="8992761145099"
                aria-invalid={fieldErrors.barcode ? "true" : "false"}
                className="kopdes-input font-mono"
              />
              {fieldErrors.barcode ? (
                <p className="mt-1 text-xs text-[#8A2C1C]">{fieldErrors.barcode}</p>
              ) : null}
            </div>
          </div>

          <div>
            <label htmlFor="fb-nama" className="mb-1 block text-xs font-semibold text-ink">
              Nama Barang *
            </label>
            <input
              id="fb-nama"
              required
              minLength={2}
              maxLength={160}
              value={barangForm.nama}
              onChange={(e) => setBarangForm((p) => ({ ...p, nama: e.target.value }))}
              placeholder="Beras SPHP Bulog 5kg"
              className="kopdes-input"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="fb-kat" className="mb-1 block text-xs font-semibold text-ink">
                Kategori *
              </label>
              <input
                id="fb-kat"
                list="brg-kategori-list"
                required
                value={barangForm.kategori}
                onChange={(e) => setBarangForm((p) => ({ ...p, kategori: e.target.value }))}
                className="kopdes-input"
              />
              <datalist id="brg-kategori-list">
                {uniqueCategories.map((k) => (
                  <option key={k} value={k} />
                ))}
              </datalist>
            </div>
            <div>
              <label htmlFor="fb-sat" className="mb-1 block text-xs font-semibold text-ink">
                Satuan Jual *
              </label>
              <input
                id="fb-sat"
                list="brg-satuan-list"
                required
                spellCheck={false}
                value={barangForm.satuan}
                onChange={(e) => setBarangForm((p) => ({ ...p, satuan: e.target.value }))}
                placeholder="sak / pouch / kg"
                className="kopdes-input"
              />
              <datalist id="brg-satuan-list">
                {SATUAN_PRESET.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </div>
            <div>
              <label htmlFor="fb-konv" className="mb-1 block text-xs font-semibold text-ink">
                Konversi ke Satuan Baku *
              </label>
              <input
                id="fb-konv"
                type="number"
                step="0.0001"
                min="0.0001"
                required
                inputMode="decimal"
                value={barangForm.faktor_konversi_satuan}
                onChange={(e) =>
                  setBarangForm((p) => ({ ...p, faktor_konversi_satuan: e.target.value }))
                }
                aria-describedby="fb-konv-help"
                className="kopdes-input font-mono tabular-nums"
              />
              <p id="fb-konv-help" className="mt-1 text-[10px] text-subtle">
                mis. <code className="font-mono">5</code> untuk sak 5 kg → kg.
              </p>
            </div>
          </div>

          <div>
            <label htmlFor="fb-kom" className="mb-1 block text-xs font-semibold text-ink">
              Pemetaan Komoditas Referensi (PIHPS / HET)
            </label>
            <select
              id="fb-kom"
              value={barangForm.komoditas_referensi_id}
              onChange={(e) => {
                const nextId = e.target.value;
                const ref = komoditasList.find((k) => k.id === nextId);
                setBarangForm((p) => ({
                  ...p,
                  komoditas_referensi_id: nextId,
                  ...(!editingBarang && ref
                    ? { teregulasi: ref.is_komoditas_teregulasi_default }
                    : {}),
                }));
              }}
              className="kopdes-input"
            >
              <option value="">— Tanpa pemetaan komoditas —</option>
              {komoditasList.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.nama_baku} ({k.kode} · per {k.satuan_baku}
                  {k.het_nasional_terkini
                    ? ` · HET ${formatRupiah(k.het_nasional_terkini.harga)}`
                    : ""}
                  )
                </option>
              ))}
            </select>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="fb-beli" className="mb-1 block text-xs font-semibold text-ink">
                Harga Beli / HPP (Rp) *
              </label>
              <input
                id="fb-beli"
                type="number"
                inputMode="numeric"
                min={0}
                step={1}
                required
                value={barangForm.harga_beli}
                onChange={(e) => setBarangForm((p) => ({ ...p, harga_beli: e.target.value }))}
                placeholder="14500"
                className="kopdes-input font-mono tabular-nums"
              />
              <p className="mt-1 text-[10px] text-subtle">
                Internal — tidak pernah ditampilkan ke publik.
              </p>
            </div>
            <div>
              <label htmlFor="fb-jual" className="mb-1 block text-xs font-semibold text-ink">
                Harga Jual Toko (Rp) *
              </label>
              <input
                id="fb-jual"
                type="number"
                inputMode="numeric"
                min={1}
                step={1}
                required
                value={barangForm.harga_jual}
                onChange={(e) => setBarangForm((p) => ({ ...p, harga_jual: e.target.value }))}
                placeholder="17500"
                className="kopdes-input font-mono tabular-nums"
              />
            </div>
          </div>

          {isHargaChangedInEdit ? (
            <div className="rounded-[10px] border border-[#E2CCA4] bg-[#F7ECD9] p-3">
              <label
                htmlFor="fb-alasan-hrg"
                className="mb-1 block text-xs font-semibold text-[#714A10]"
              >
                Alasan Perubahan Harga Jual ({formatRupiah(editingBarang?.harga_jual ?? 0)} →{" "}
                {formatRupiah(Number(barangForm.harga_jual))})
              </label>
              <input
                id="fb-alasan-hrg"
                maxLength={500}
                value={barangForm.alasan_perubahan_harga}
                onChange={(e) =>
                  setBarangForm((p) => ({ ...p, alasan_perubahan_harga: e.target.value }))
                }
                placeholder="mis. Penyesuaian harga tebus dari BULOG / pemasok"
                className="kopdes-input"
              />
            </div>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            {!editingBarang ? (
              <div>
                <label htmlFor="fb-sawal" className="mb-1 block text-xs font-semibold text-ink">
                  Stok Awal
                </label>
                <input
                  id="fb-sawal"
                  type="number"
                  step="0.001"
                  min={0}
                  inputMode="decimal"
                  value={barangForm.stok_awal}
                  onChange={(e) => setBarangForm((p) => ({ ...p, stok_awal: e.target.value }))}
                  className="kopdes-input font-mono tabular-nums"
                />
              </div>
            ) : null}
            <div>
              <label htmlFor="fb-smin" className="mb-1 block text-xs font-semibold text-ink">
                Stok Minimum (Ambang Rendah) *
              </label>
              <input
                id="fb-smin"
                type="number"
                step="0.001"
                min={0}
                required
                inputMode="decimal"
                value={barangForm.stok_minimum}
                onChange={(e) => setBarangForm((p) => ({ ...p, stok_minimum: e.target.value }))}
                className="kopdes-input font-mono tabular-nums"
              />
            </div>
          </div>

          <fieldset className="space-y-2.5 rounded-[10px] border border-line bg-elevated/55 p-3.5">
            <legend className="px-1 text-[10px] font-bold tracking-[0.14em] text-muted uppercase">
              Regulasi, Pajak &amp; POS
            </legend>
            <div className="flex items-start gap-2.5">
              <input
                id="fb-reg"
                type="checkbox"
                checked={barangForm.teregulasi}
                onChange={(e) => setBarangForm((p) => ({ ...p, teregulasi: e.target.checked }))}
                className="mt-0.5 h-4 w-4 accent-brand"
              />
              <label htmlFor="fb-reg" className="cursor-pointer text-xs text-ink">
                <strong className="text-[#284958]">Komoditas Teregulasi (Kunci HET Resmi)</strong>
                <span className="block text-[11px] text-muted">
                  Mengunci barang dari promo/grosir &amp; ubah harga manual oleh kasir.
                  {editingBarang && !editingBarang.teregulasi && barangForm.teregulasi
                    ? " Promo aktif barang ini akan otomatis dinonaktifkan."
                    : ""}
                </span>
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <input
                  id="fb-ppn"
                  type="checkbox"
                  checked={barangForm.kena_ppn}
                  onChange={(e) =>
                    setBarangForm((p) => ({
                      ...p,
                      kena_ppn: e.target.checked,
                      tarif_ppn_persen: e.target.checked ? "11" : "0",
                    }))
                  }
                  className="h-4 w-4 accent-brand"
                />
                <label htmlFor="fb-ppn" className="cursor-pointer text-xs text-ink">
                  Kena PPN (default 0% untuk sembako pokok)
                </label>
              </div>
              {barangForm.kena_ppn ? (
                <div className="flex items-center gap-1.5">
                  <label htmlFor="fb-ppn-rate" className="text-[11px] text-muted">
                    Tarif %
                  </label>
                  <input
                    id="fb-ppn-rate"
                    type="number"
                    step="0.01"
                    min={0}
                    max={100}
                    value={barangForm.tarif_ppn_persen}
                    onChange={(e) =>
                      setBarangForm((p) => ({ ...p, tarif_ppn_persen: e.target.value }))
                    }
                    className="kopdes-input w-20 py-1 text-right font-mono text-xs"
                  />
                </div>
              ) : null}
            </div>

            <div className="flex items-center gap-2.5">
              <input
                id="fb-quick"
                type="checkbox"
                checked={barangForm.is_quick_sku}
                onChange={(e) => setBarangForm((p) => ({ ...p, is_quick_sku: e.target.checked }))}
                className="h-4 w-4 accent-brand"
              />
              <label htmlFor="fb-quick" className="cursor-pointer text-xs text-ink">
                Tampilkan sebagai <strong>SKU Cepat</strong> di layar pemindai barcode POS
              </label>
            </div>
          </fieldset>

          {/* Upload foto katalog produk (opsional -> /uploads/public-assets) */}
          <div className="rounded-[10px] border border-line bg-elevated/55 p-3.5">
            <div className="flex flex-wrap items-center gap-4">
              {fotoPreviewUrl ? (
                <img
                  src={fotoPreviewUrl}
                  alt="Pratinjau foto produk"
                  className="h-16 w-16 rounded-[10px] border border-line object-cover"
                />
              ) : (
                <div className="flex h-16 w-16 items-center justify-center rounded-[10px] border border-dashed border-line-strong bg-canvas text-subtle">
                  <ImagePlus className="h-5 w-5" aria-hidden="true" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <label htmlFor="fb-foto" className="block text-xs font-semibold text-ink">
                  Foto Katalog Produk (Opsional)
                </label>
                <p className="mt-0.5 text-[11px] text-muted">
                  JPEG, PNG, atau WebP · maks. 5 MB · disimpan di aset katalog publik terpisah.
                </p>
                <input
                  ref={fotoInputRef}
                  id="fb-foto"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => handlePickFoto(e.target.files?.[0] ?? null)}
                  className="mt-2 block w-full text-xs text-muted file:mr-3 file:cursor-pointer file:rounded-[10px] file:border file:border-line file:bg-elevated file:px-3 file:py-1 file:text-xs file:font-semibold file:text-ink hover:file:bg-line"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-line pt-4">
            <button
              type="button"
              onClick={() => setBarangModal(false)}
              className="kopdes-btn-ghost"
            >
              Batal
            </button>
            <button type="submit" disabled={saving} className="kopdes-btn-primary">
              {saving ? "Menyimpan…" : editingBarang ? "Simpan Perubahan" : "Simpan Barang"}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Modal Detail & Riwayat Harga */}
      <ModalDialog
        open={detailModalOpen}
        onClose={() => setDetailModalOpen(false)}
        title={detailData ? `Riwayat Harga · ${detailData.kode_sku}` : "Riwayat Harga Barang"}
        description={detailData?.nama}
        maxWidthClass="max-w-2xl"
      >
        {detailLoading || !detailData ? (
          <div className="py-10 text-center text-sm text-muted">Memuat riwayat harga…</div>
        ) : (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-px overflow-hidden rounded-[10px] border border-line bg-line sm:grid-cols-3">
              <div className="bg-canvas p-3">
                <div className="text-[10px] font-bold tracking-[0.12em] text-muted uppercase">
                  Harga Beli
                </div>
                <div className="font-mono mt-1 text-lg font-bold tabular-nums text-ink">
                  {formatRupiah(detailData.harga_beli)}
                </div>
              </div>
              <div className="bg-canvas p-3">
                <div className="text-[10px] font-bold tracking-[0.12em] text-muted uppercase">
                  Harga Jual Kini
                </div>
                <div className="font-mono mt-1 text-lg font-bold tabular-nums text-ink">
                  {formatRupiah(detailData.harga_jual)}/{detailData.satuan}
                </div>
              </div>
              <div className="col-span-2 bg-canvas p-3 sm:col-span-1">
                <div className="text-[10px] font-bold tracking-[0.12em] text-muted uppercase">
                  Status Regulasi
                </div>
                <div className="mt-1.5">
                  <HetBadge teregulasi={detailData.teregulasi} />
                </div>
              </div>
            </div>

            {detailData.perbandingan_terkini ? (
              <div className="rounded-[10px] border border-line bg-elevated/55 p-3.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[10px] font-bold tracking-[0.12em] text-muted uppercase">
                    Snapshot Perbandingan ({detailData.perbandingan_terkini.tanggal})
                  </span>
                  <KewajaranBadge status={detailData.perbandingan_terkini.status_kewajaran} />
                </div>
                <div className="mt-2.5 grid grid-cols-3 gap-3 font-mono tabular-nums">
                  <div>
                    <div className="font-sans text-[10px] text-subtle">Kopdes (baku)</div>
                    <div className="font-bold text-ink">
                      {formatRupiah(detailData.perbandingan_terkini.harga_kopdes_baku)}
                    </div>
                  </div>
                  <div>
                    <div className="font-sans text-[10px] text-subtle">Pasar PIHPS</div>
                    <div className="text-ink">
                      {detailData.perbandingan_terkini.harga_pasar !== null
                        ? `${formatRupiah(detailData.perbandingan_terkini.harga_pasar)} (${detailData.perbandingan_terkini.selisih_pasar_persen ?? 0}%)`
                        : "—"}
                    </div>
                  </div>
                  <div>
                    <div className="font-sans text-[10px] text-subtle">HET Resmi</div>
                    <div className="text-[#284958]">
                      {detailData.perbandingan_terkini.harga_acuan !== null
                        ? `${formatRupiah(detailData.perbandingan_terkini.harga_acuan)} (${detailData.perbandingan_terkini.selisih_acuan_persen ?? 0}%)`
                        : "—"}
                    </div>
                  </div>
                </div>
              </div>
            ) : null}

            <div>
              <h3 className="mb-2.5 text-[11px] font-bold tracking-[0.14em] text-muted uppercase">
                Kronologi Perubahan Harga Jual ({detailData.riwayat_harga.length})
              </h3>
              {detailData.riwayat_harga.length === 0 ? (
                <p className="rounded-[10px] border border-line bg-elevated/55 py-8 text-center text-xs text-muted">
                  Belum ada perubahan harga jual sejak barang ini didaftarkan.
                </p>
              ) : (
                <ol className="space-y-2.5">
                  {detailData.riwayat_harga.map((h) => {
                    const isUp = h.selisih > 0;
                    const pct =
                      h.harga_lama > 0 ? ((h.selisih / h.harga_lama) * 100).toFixed(1) : "0.0";
                    return (
                      <li
                        key={h.id}
                        className="rounded-[10px] border border-line bg-canvas p-3 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 font-mono tabular-nums">
                            <span className="text-muted line-through">
                              {formatRupiah(h.harga_lama)}
                            </span>
                            <span className="text-subtle">→</span>
                            <span className="font-bold text-ink">{formatRupiah(h.harga_baru)}</span>
                          </div>
                          <span
                            className={`inline-flex items-center gap-1 font-mono text-[11px] font-bold tabular-nums ${
                              isUp ? "text-[#8A2C1C]" : "text-[#2F4F2B]"
                            }`}
                          >
                            {isUp ? (
                              <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : (
                              <TrendingDown className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            {isUp ? `+${formatRupiah(h.selisih)}` : formatRupiah(h.selisih)} (
                            {isUp ? `+${pct}` : pct}%)
                          </span>
                        </div>
                        {h.alasan ? (
                          <p className="mt-1.5 border-l-2 border-line pl-2.5 text-[11px] text-muted">
                            {h.alasan}
                          </p>
                        ) : null}
                        <div className="mt-1.5 flex items-center justify-between text-[10px] text-subtle">
                          <span>Diubah oleh: {h.diubah_oleh_nama}</span>
                          <span className="tabular-nums">
                            {formatTanggalKopdes(h.waktu, zonaWaktu)}
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>
          </div>
        )}
      </ModalDialog>

      {/* Modal Tambah / Edit Promo */}
      <ModalDialog
        open={promoModal}
        onClose={() => setPromoModal(false)}
        title={editingPromo ? `Edit Promo · ${editingPromo.nama_label}` : "Tambah Promo / Grosir"}
        description="Hanya berlaku untuk barang non-HET. Hanya satu promo terbaik yang aktif secara otomatis."
      >
        {modalError ? (
          <div role="alert" className="kopdes-alert-error mb-4 p-3 text-sm">
            {modalError}
          </div>
        ) : null}

        <form onSubmit={handleSavePromo} className="space-y-4">
          <div>
            <label htmlFor="fp-brg" className="mb-1 block text-xs font-semibold text-ink">
              Pilih Barang (Non-HET) *
            </label>
            <select
              id="fp-brg"
              required
              disabled={Boolean(editingPromo)}
              value={promoForm.barang_id}
              onChange={(e) => setPromoForm((p) => ({ ...p, barang_id: e.target.value }))}
              aria-invalid={fieldErrors.barang_id ? "true" : "false"}
              className="kopdes-input"
            >
              <option value="">Pilih barang…</option>
              {allBarangForPromo.map((b) => (
                <option key={b.id} value={b.id} disabled={b.teregulasi}>
                  {b.teregulasi ? "🔒 [HET Terkunci] " : ""}
                  {b.nama} ({b.kode_sku} · {formatRupiah(b.harga_jual)}/{b.satuan})
                </option>
              ))}
            </select>
            {fieldErrors.barang_id ? (
              <p className="mt-1 text-xs text-[#8A2C1C]">{fieldErrors.barang_id}</p>
            ) : (
              <p className="mt-1 text-[10px] text-subtle">
                Barang bertanda 🔒 HET Resmi dinonaktifkan dari promo sesuai ketentuan harga acuan.
              </p>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="fp-label" className="mb-1 block text-xs font-semibold text-ink">
                Label Promo (Tampil di Struk &amp; POS) *
              </label>
              <input
                id="fp-label"
                required
                minLength={2}
                maxLength={80}
                value={promoForm.nama_label}
                onChange={(e) => setPromoForm((p) => ({ ...p, nama_label: e.target.value }))}
                placeholder="GROSIR x3 / PROMO -2rb"
                className="kopdes-input"
              />
            </div>
            <div>
              <label htmlFor="fp-jenis" className="mb-1 block text-xs font-semibold text-ink">
                Jenis Aturan *
              </label>
              <select
                id="fp-jenis"
                required
                value={promoForm.jenis}
                onChange={(e) =>
                  setPromoForm((p) => ({ ...p, jenis: e.target.value as JenisPromo }))
                }
                className="kopdes-input"
              >
                {JENIS_PROMO_VALUES.map((j) => (
                  <option key={j} value={j}>
                    {JENIS_PROMO_LABELS[j]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="fp-qty" className="mb-1 block text-xs font-semibold text-ink">
                Minimal Qty ({selectedPromoBarang?.satuan ?? "unit"}) *
              </label>
              <input
                id="fp-qty"
                type="number"
                step="0.001"
                min="0.001"
                required
                inputMode="decimal"
                value={promoForm.min_qty}
                onChange={(e) => setPromoForm((p) => ({ ...p, min_qty: e.target.value }))}
                className="kopdes-input font-mono tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="fp-nilai" className="mb-1 block text-xs font-semibold text-ink">
                {promoForm.jenis === "DISKON_PERSEN"
                  ? "Persentase Diskon (1–100%) *"
                  : promoForm.jenis === "DISKON_NOMINAL"
                    ? "Potongan per Unit (Rp) *"
                    : "Harga Satuan Final (Rp) *"}
              </label>
              <input
                id="fp-nilai"
                type="number"
                inputMode="numeric"
                min={1}
                max={promoForm.jenis === "DISKON_PERSEN" ? 100 : undefined}
                step={1}
                required
                value={promoForm.nilai}
                onChange={(e) => setPromoForm((p) => ({ ...p, nilai: e.target.value }))}
                placeholder={promoForm.jenis === "DISKON_PERSEN" ? "10" : "16000"}
                aria-invalid={fieldErrors.nilai ? "true" : "false"}
                className="kopdes-input font-mono tabular-nums"
              />
              {fieldErrors.nilai ? (
                <p className="mt-1 text-xs text-[#8A2C1C]">{fieldErrors.nilai}</p>
              ) : null}
            </div>
          </div>

          {promoPreview ? (
            <div className="flex items-center justify-between gap-3 rounded-[10px] border border-[#C2D3BE] bg-[#E6EDE4] px-3.5 py-2.5 text-xs">
              <span className="flex items-center gap-2 text-[#2F4F2B]">
                <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Simulasi di qty {promoForm.min_qty}:
              </span>
              <span className="font-mono font-bold tabular-nums text-ink">
                <span className="mr-2 font-normal text-muted line-through">
                  {formatRupiah(promoPreview.hargaStandar)}
                </span>
                {formatRupiah(promoPreview.hargaFinalSatuan)}
                <span className="ml-1.5 text-[10px] text-[#2F4F2B]">
                  (hemat {formatRupiah(promoPreview.diskonSatuan)}/unit)
                </span>
              </span>
            </div>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="fp-start" className="mb-1 block text-xs font-semibold text-ink">
                Berlaku Mulai *
              </label>
              <input
                id="fp-start"
                type="datetime-local"
                required
                value={promoForm.berlaku_mulai}
                onChange={(e) => setPromoForm((p) => ({ ...p, berlaku_mulai: e.target.value }))}
                className="kopdes-input font-mono text-xs"
              />
            </div>
            <div>
              <label htmlFor="fp-end" className="mb-1 block text-xs font-semibold text-ink">
                Berlaku Selesai (Opsional)
              </label>
              <input
                id="fp-end"
                type="datetime-local"
                value={promoForm.berlaku_selesai}
                onChange={(e) => setPromoForm((p) => ({ ...p, berlaku_selesai: e.target.value }))}
                aria-invalid={fieldErrors.berlaku_selesai ? "true" : "false"}
                className="kopdes-input font-mono text-xs"
              />
              {fieldErrors.berlaku_selesai ? (
                <p className="mt-1 text-xs text-[#8A2C1C]">{fieldErrors.berlaku_selesai}</p>
              ) : (
                <p className="mt-1 text-[10px] text-subtle">Kosong = sampai dinonaktifkan.</p>
              )}
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-line pt-4">
            <button type="button" onClick={() => setPromoModal(false)} className="kopdes-btn-ghost">
              Batal
            </button>
            <button type="submit" disabled={saving} className="kopdes-btn-primary">
              {saving ? "Menyimpan…" : editingPromo ? "Simpan Perubahan" : "Simpan Promo"}
            </button>
          </div>
        </form>
      </ModalDialog>

      <ImportBarangCsvModal
        open={importCsvModal}
        onClose={() => setImportCsvModal(false)}
        onImported={(res) => {
          if (res.imported > 0) {
            setPageSuccess(
              `Berhasil mengimpor ${res.imported} barang dari CSV${
                res.skipped > 0 ? ` (${res.skipped} baris dilewati)` : ""
              }.`,
            );
            void loadBarang();
            void loadAllBarangRef();
          }
        }}
      />
    </AppShell>
  );
}

export default function PengurusBarangPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-canvas text-xs tracking-[0.14em] text-muted uppercase">
          Memuat katalog…
        </div>
      }
    >
      <PengurusBarangContent />
    </Suspense>
  );
}
