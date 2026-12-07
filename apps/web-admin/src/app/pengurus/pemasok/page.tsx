"use client";

import {
  AlertCircle,
  BadgeCheck,
  CheckCircle2,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  Search,
  Truck,
} from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { AppShell } from "../../../components/AppShell.tsx";
import { StatusBadge } from "../../../components/Badges.tsx";
import { ModalDialog } from "../../../components/ModalDialog.tsx";
import { TableRegion } from "../../../components/TableRegion.tsx";
import { ApiClientError, apiRequest } from "../../../lib/api.ts";
import { useAuth } from "../../../lib/auth-context.tsx";
import { type PemasokDto, extractFieldErrors } from "../../../lib/types.ts";

interface PemasokFormState {
  kode: string;
  nama: string;
  kontak: string;
  alamat: string;
  terverifikasi: boolean;
}

const EMPTY_FORM: PemasokFormState = {
  kode: "",
  nama: "",
  kontak: "",
  alamat: "",
  terverifikasi: true,
};

export default function PengurusPemasokPage() {
  const { user } = useAuth();
  const [rows, setRows] = useState<PemasokDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);
  const [pageSuccess, setPageSuccess] = useState<string | null>(null);

  // Filters
  const [searchInput, setSearchInput] = useState("");
  const [queryQ, setQueryQ] = useState("");
  const [aktifFilter, setAktifFilter] = useState<"all" | "true" | "false">("true");
  const [verifFilter, setVerifFilter] = useState<"all" | "true" | "false">("all");

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<PemasokDto | null>(null);
  const [form, setForm] = useState<PemasokFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const loadData = useCallback(async () => {
    setLoading(true);
    setPageError(null);
    try {
      const sp = new URLSearchParams({ limit: "100" });
      if (queryQ) sp.set("q", queryQ);
      if (aktifFilter !== "all") sp.set("aktif", aktifFilter);
      if (verifFilter !== "all") sp.set("terverifikasi", verifFilter);
      const res = await apiRequest<PemasokDto[]>(`/pemasok?${sp.toString()}`);
      setRows(res.data);
    } catch (err) {
      setPageError(err instanceof ApiClientError ? err.message : "Gagal memuat daftar pemasok.");
    } finally {
      setLoading(false);
    }
  }, [queryQ, aktifFilter, verifFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSearchSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setQueryQ(searchInput.trim());
  };

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setModalError(null);
    setFieldErrors({});
    setModalOpen(true);
  };

  const openEdit = (row: PemasokDto) => {
    setEditing(row);
    setForm({
      kode: row.kode,
      nama: row.nama,
      kontak: row.kontak ?? "",
      alamat: row.alamat ?? "",
      terverifikasi: row.terverifikasi,
    });
    setModalError(null);
    setFieldErrors({});
    setModalOpen(true);
  };

  const handleSave = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSaving(true);
    setModalError(null);
    setFieldErrors({});
    setPageSuccess(null);
    try {
      const payload = {
        kode: form.kode.trim().toUpperCase(),
        nama: form.nama.trim(),
        kontak: form.kontak.trim() || null,
        alamat: form.alamat.trim() || null,
        terverifikasi: form.terverifikasi,
      };
      if (editing) {
        await apiRequest(`/pemasok/${editing.id}`, { method: "PATCH", body: payload });
        setPageSuccess(`Data pemasok ${payload.nama} berhasil diperbarui.`);
      } else {
        await apiRequest("/pemasok", { method: "POST", body: payload });
        setPageSuccess(`Pemasok baru ${payload.nama} berhasil ditambahkan.`);
      }
      setModalOpen(false);
      await loadData();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setModalError(err.message);
        setFieldErrors(extractFieldErrors(err.details));
      } else {
        setModalError("Gagal menyimpan data pemasok.");
      }
    } finally {
      setSaving(false);
    }
  };

  const toggleAktif = async (row: PemasokDto) => {
    const next = !row.aktif;
    const actionLabel = next ? "Aktifkan kembali" : "Nonaktifkan";
    if (!window.confirm(`${actionLabel} pemasok ${row.nama} (${row.kode})?`)) return;
    setPageError(null);
    setPageSuccess(null);
    try {
      await apiRequest(`/pemasok/${row.id}`, { method: "PATCH", body: { aktif: next } });
      setPageSuccess(
        `Pemasok ${row.nama} berhasil ${next ? "diaktifkan kembali" : "dinonaktifkan"}.`,
      );
      await loadData();
    } catch (err) {
      setPageError(err instanceof ApiClientError ? err.message : "Gagal mengubah status pemasok.");
    }
  };

  const verifiedCount = rows.filter((r) => r.terverifikasi && r.aktif).length;

  return (
    <AppShell
      title="Master Pemasok"
      subtitle="Daftar pemasok mitra terverifikasi yang muncul pada dropdown Barang Masuk tablet POS. Kasir tidak dapat membuat pemasok baru."
      actions={
        <button type="button" onClick={openCreate} className="kopdes-btn-primary">
          <Plus className="h-4 w-4" aria-hidden="true" />
          Tambah Pemasok
        </button>
      }
    >
      {/* Ringkasan KPI */}
      <div className="mb-6 grid gap-px overflow-hidden rounded-[10px] border border-line bg-line sm:grid-cols-3">
        <div className="bg-card px-5 py-4">
          <div className="text-[10px] font-bold tracking-[0.16em] text-muted uppercase">
            Ditampilkan
          </div>
          <div className="font-display mt-1 text-4xl font-normal tabular-nums text-ink">
            {loading ? "—" : rows.length}
          </div>
        </div>
        <div className="bg-card px-5 py-4">
          <div className="text-[10px] font-bold tracking-[0.16em] text-muted uppercase">
            Mitra Terverifikasi Aktif
          </div>
          <div className="font-display mt-1 text-4xl font-normal tabular-nums text-[#2F4F2B]">
            {loading ? "—" : verifiedCount}
          </div>
        </div>
        <div className="bg-card px-5 py-4">
          <div className="text-[10px] font-bold tracking-[0.16em] text-muted uppercase">
            Nonaktif (Soft Delete)
          </div>
          <div className="font-display mt-1 text-4xl font-normal tabular-nums text-muted">
            {loading ? "—" : rows.filter((r) => !r.aktif).length}
          </div>
        </div>
      </div>

      {/* Filter bar */}
      <search className="mb-5 rounded-[10px] border border-line bg-card p-4">
        <form
          onSubmit={handleSearchSubmit}
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_180px_190px_auto]"
        >
          <div>
            <label htmlFor="pm-search" className="mb-1 block text-[11px] font-semibold text-muted">
              Cari Kode / Nama / Kontak
            </label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-subtle"
                aria-hidden="true"
              />
              <input
                id="pm-search"
                name="q"
                type="search"
                spellCheck={false}
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="mis. PM-SKM-2601-BLG, BULOG, 022..."
                className="kopdes-input pl-9"
              />
            </div>
          </div>

          <div>
            <label htmlFor="pm-aktif" className="mb-1 block text-[11px] font-semibold text-muted">
              Status Pemasok
            </label>
            <select
              id="pm-aktif"
              name="aktif"
              value={aktifFilter}
              onChange={(e) => setAktifFilter(e.target.value as "all" | "true" | "false")}
              className="kopdes-input"
            >
              <option value="true">Aktif saja</option>
              <option value="all">Semua status</option>
              <option value="false">Nonaktif</option>
            </select>
          </div>

          <div>
            <label htmlFor="pm-verif" className="mb-1 block text-[11px] font-semibold text-muted">
              Verifikasi Mitra
            </label>
            <select
              id="pm-verif"
              name="terverifikasi"
              value={verifFilter}
              onChange={(e) => setVerifFilter(e.target.value as "all" | "true" | "false")}
              className="kopdes-input"
            >
              <option value="all">Semua</option>
              <option value="true">Terverifikasi</option>
              <option value="false">Belum diverifikasi</option>
            </select>
          </div>

          <div className="flex items-end gap-2">
            <button type="submit" className="kopdes-btn-primary h-[41px]">
              Terapkan
            </button>
            <button
              type="button"
              onClick={() => {
                setSearchInput("");
                setQueryQ("");
                setAktifFilter("true");
                setVerifFilter("all");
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
          className="kopdes-alert-error mb-4 flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            {pageError}
          </span>
          <button type="button" onClick={() => void loadData()} className="kopdes-btn-ghost">
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Coba Lagi
          </button>
        </div>
      ) : null}

      <TableRegion labelledBy="pemasok-caption">
        <table className="kopdes-table">
          <caption id="pemasok-caption" className="visually-hidden">
            Daftar pemasok mitra Kopdes
          </caption>
          <thead>
            <tr>
              <th>Kode</th>
              <th>Nama Pemasok</th>
              <th>Kontak</th>
              <th>Alamat</th>
              <th>Verifikasi</th>
              <th>Status</th>
              <th className="text-right">Aksi</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={7} className="py-12 text-center text-sm text-muted">
                  Memuat daftar pemasok…
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-14 text-center">
                  <Truck className="mx-auto mb-3 h-7 w-7 text-subtle" aria-hidden="true" />
                  <p className="text-sm font-semibold text-ink">Belum ada pemasok ditemukan</p>
                  <p className="mt-1 text-xs text-muted">
                    Tambahkan pemasok resmi agar kasir dapat memilihnya saat mencatat Barang Masuk.
                  </p>
                  <button type="button" onClick={openCreate} className="kopdes-btn-primary mt-4">
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    Tambah Pemasok Pertama
                  </button>
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={row.id}>
                  <th scope="row" className="font-mono text-xs tabular-nums text-ink">
                    {row.kode}
                  </th>
                  <td data-label="Nama Pemasok" className="font-semibold text-ink">
                    {row.nama}
                  </td>
                  <td data-label="Kontak" className="font-mono text-xs tabular-nums text-muted">
                    {row.kontak ?? "—"}
                  </td>
                  <td data-label="Alamat" className="max-w-xs text-xs text-muted">
                    {row.alamat ?? "—"}
                  </td>
                  <td data-label="Verifikasi">
                    {row.terverifikasi ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-[#BDD0D9] bg-[#E3ECF0] px-2 py-0.5 text-[10px] font-bold tracking-[0.06em] text-[#284958] uppercase">
                        <BadgeCheck className="h-3 w-3" aria-hidden="true" />
                        Mitra Terverifikasi
                      </span>
                    ) : (
                      <span className="inline-flex items-center rounded-full border border-line px-2 py-0.5 text-[10px] font-semibold tracking-[0.06em] text-muted uppercase">
                        Belum Verifikasi
                      </span>
                    )}
                  </td>
                  <td data-label="Status">
                    <StatusBadge status={row.aktif ? "AKTIF" : "NONAKTIF"} />
                  </td>
                  <td data-label="Aksi" className="text-right">
                    <div className="inline-flex flex-wrap justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEdit(row)}
                        className="kopdes-btn-ghost"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => void toggleAktif(row)}
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
                          row.aktif
                            ? "border-[#E3BFB6] text-[#8A2C1C] hover:bg-[#EED5CE]"
                            : "border-[#C2D3BE] text-[#2F4F2B] hover:bg-[#DCE7D9]"
                        }`}
                      >
                        <Power className="h-3.5 w-3.5" aria-hidden="true" />
                        {row.aktif ? "Nonaktifkan" : "Aktifkan"}
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </TableRegion>

      <ModalDialog
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit Pemasok ${editing.kode}` : "Tambah Pemasok Mitra"}
        description="Pemasok aktif akan tersinkron ke perangkat tablet POS untuk pencatatan Barang Masuk."
      >
        {modalError ? (
          <div role="alert" className="kopdes-alert-error mb-4 p-3 text-sm">
            {modalError}
          </div>
        ) : null}

        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="f-pm-kode" className="mb-1 block text-xs font-semibold text-ink">
                Kode Pemasok *
              </label>
              <input
                id="f-pm-kode"
                name="kode"
                required
                minLength={2}
                maxLength={24}
                spellCheck={false}
                autoCapitalize="characters"
                value={form.kode}
                onChange={(e) => {
                  setFieldErrors((p) => ({ ...p, kode: "" }));
                  setForm((p) => ({
                    ...p,
                    kode: e.target.value.toUpperCase().replace(/[^A-Z0-9._-]/g, ""),
                  }));
                }}
                placeholder="PM-SKM-2604-KPR"
                aria-invalid={fieldErrors.kode ? "true" : "false"}
                aria-describedby={fieldErrors.kode ? "f-pm-kode-err" : "f-pm-kode-help"}
                className="kopdes-input font-mono uppercase"
              />
              {fieldErrors.kode ? (
                <p id="f-pm-kode-err" className="mt-1 text-xs text-[#8A2C1C]">
                  {fieldErrors.kode}
                </p>
              ) : (
                <p id="f-pm-kode-help" className="mt-1 text-[11px] text-subtle">
                  Unik di Kopdes Anda (2–24 karakter).
                </p>
              )}
            </div>

            <div>
              <label htmlFor="f-pm-kontak" className="mb-1 block text-xs font-semibold text-ink">
                No. Telepon / Kontak
              </label>
              <input
                id="f-pm-kontak"
                name="kontak"
                type="tel"
                autoComplete="tel"
                maxLength={64}
                value={form.kontak}
                onChange={(e) => setForm((p) => ({ ...p, kontak: e.target.value }))}
                placeholder="0812-3456-7890"
                className="kopdes-input font-mono"
              />
            </div>
          </div>

          <div>
            <label htmlFor="f-pm-nama" className="mb-1 block text-xs font-semibold text-ink">
              Nama Pemasok / Instansi *
            </label>
            <input
              id="f-pm-nama"
              name="nama"
              required
              minLength={2}
              maxLength={160}
              value={form.nama}
              onChange={(e) => {
                setFieldErrors((p) => ({ ...p, nama: "" }));
                setForm((p) => ({ ...p, nama: e.target.value }));
              }}
              placeholder="Perum BULOG Cabang Bandung"
              aria-invalid={fieldErrors.nama ? "true" : "false"}
              className="kopdes-input"
            />
            {fieldErrors.nama ? (
              <p className="mt-1 text-xs text-[#8A2C1C]">{fieldErrors.nama}</p>
            ) : null}
          </div>

          <div>
            <label htmlFor="f-pm-alamat" className="mb-1 block text-xs font-semibold text-ink">
              Alamat Pemasok
            </label>
            <textarea
              id="f-pm-alamat"
              name="alamat"
              rows={3}
              maxLength={500}
              autoComplete="street-address"
              value={form.alamat}
              onChange={(e) => setForm((p) => ({ ...p, alamat: e.target.value }))}
              placeholder="Alamat gudang atau kantor pemasok"
              className="kopdes-input"
            />
          </div>

          <div className="flex items-start gap-2.5 rounded-[10px] border border-line bg-elevated/55 p-3">
            <input
              id="f-pm-verif"
              name="terverifikasi"
              type="checkbox"
              checked={form.terverifikasi}
              onChange={(e) => setForm((p) => ({ ...p, terverifikasi: e.target.checked }))}
              className="mt-0.5 h-4 w-4 accent-brand"
            />
            <label htmlFor="f-pm-verif" className="cursor-pointer text-xs leading-relaxed text-ink">
              <strong className="block text-ink">Tandai sebagai Mitra Terverifikasi</strong>
              <span className="text-muted">
                Menampilkan lencana <em>Mitra Terverifikasi</em> pada layar penerimaan barang POS.
              </span>
            </label>
          </div>

          <div className="flex justify-end gap-2 border-t border-line pt-4">
            <button type="button" onClick={() => setModalOpen(false)} className="kopdes-btn-ghost">
              Batal
            </button>
            <button type="submit" disabled={saving} className="kopdes-btn-primary">
              {saving ? "Menyimpan…" : editing ? "Simpan Perubahan" : "Simpan Pemasok"}
            </button>
          </div>
        </form>
      </ModalDialog>
    </AppShell>
  );
}
