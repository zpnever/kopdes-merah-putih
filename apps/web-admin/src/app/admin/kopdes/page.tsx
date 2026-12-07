"use client";

import { ZONA_WAKTU_LABELS } from "@kopdes/shared/constants";
import type { EntityStatus, ZonaWaktu } from "@kopdes/shared/enums";
import type { PaginationMeta } from "@kopdes/shared/schemas";
import { AlertCircle, Pencil, Plus, Power, Search } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { AppShell } from "../../../components/AppShell.tsx";
import { StatusBadge } from "../../../components/Badges.tsx";
import { ModalDialog } from "../../../components/ModalDialog.tsx";
import { TableRegion } from "../../../components/TableRegion.tsx";
import { ApiClientError, apiRequest } from "../../../lib/api.ts";
import { type KopdesDto, type WilayahDto, extractFieldErrors } from "../../../lib/types.ts";

interface KopdesFormState {
  kode: string;
  slug: string;
  nama: string;
  alamat: string;
  desa_kelurahan: string;
  kecamatan: string;
  provinsi_kode: string;
  kab_kota_kode: string;
  zona_waktu: ZonaWaktu;
  telepon: string;
  qris_nmid: string;
}

const EMPTY_FORM: KopdesFormState = {
  kode: "",
  slug: "",
  nama: "",
  alamat: "",
  desa_kelurahan: "",
  kecamatan: "",
  provinsi_kode: "",
  kab_kota_kode: "",
  zona_waktu: "Asia/Jakarta",
  telepon: "",
  qris_nmid: "",
};

function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/kopdes(kel)?\s+merah\s+putih\s*/gi, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export default function AdminKopdesPage() {
  const [rows, setRows] = useState<KopdesDto[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 20,
    total: 0,
    total_pages: 0,
  });
  const [wilayah, setWilayah] = useState<WilayahDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Filters
  const [q, setQ] = useState("");
  const [filterProv, setFilterProv] = useState("");
  const [filterStatus, setFilterStatus] = useState<"" | EntityStatus>("");
  const [page, setPage] = useState(1);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<KopdesDto | null>(null);
  const [form, setForm] = useState<KopdesFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const provinsiList = useMemo(() => wilayah.filter((w) => w.level === "PROVINSI"), [wilayah]);
  const kabListForForm = useMemo(
    () => wilayah.filter((w) => w.level === "KAB_KOTA" && w.parent_kode === form.provinsi_kode),
    [wilayah, form.provinsi_kode],
  );

  const loadWilayah = useCallback(async () => {
    try {
      const res = await apiRequest<WilayahDto[]>("/wilayah");
      setWilayah(res.data);
    } catch {
      // Abaikan sementara; error akan muncul pada fetch utama
    }
  }, []);

  const loadKopdes = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const sp = new URLSearchParams({ page: String(page), limit: "20" });
      if (q.trim()) sp.set("q", q.trim());
      if (filterProv) sp.set("provinsi_kode", filterProv);
      if (filterStatus) sp.set("status", filterStatus);

      const res = await apiRequest<KopdesDto[]>(`/kopdes?${sp.toString()}`);
      setRows(res.data);
      if (res.meta.pagination) setPagination(res.meta.pagination);
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : "Gagal memuat daftar Kopdes.");
    } finally {
      setLoading(false);
    }
  }, [page, q, filterProv, filterStatus]);

  useEffect(() => {
    void loadWilayah();
  }, [loadWilayah]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadKopdes();
    }, 150);
    return () => clearTimeout(t);
  }, [loadKopdes]);

  const openCreate = () => {
    setEditing(null);
    setForm({
      ...EMPTY_FORM,
      provinsi_kode: provinsiList[0]?.kode ?? "",
    });
    setFormError(null);
    setFieldErrors({});
    setModalOpen(true);
  };

  const openEdit = (row: KopdesDto) => {
    setEditing(row);
    setForm({
      kode: row.kode,
      slug: row.slug,
      nama: row.nama,
      alamat: row.alamat,
      desa_kelurahan: row.desa_kelurahan,
      kecamatan: row.kecamatan,
      provinsi_kode: row.provinsi_kode,
      kab_kota_kode: row.kab_kota_kode,
      zona_waktu: row.zona_waktu,
      telepon: row.telepon ?? "",
      qris_nmid: row.qris_nmid ?? "",
    });
    setFormError(null);
    setFieldErrors({});
    setModalOpen(true);
  };

  const handleSave = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    setFieldErrors({});

    try {
      if (editing) {
        await apiRequest(`/kopdes/${editing.id}`, {
          method: "PATCH",
          body: {
            nama: form.nama.trim(),
            slug: form.slug.trim().toLowerCase(),
            alamat: form.alamat.trim(),
            desa_kelurahan: form.desa_kelurahan.trim(),
            kecamatan: form.kecamatan.trim(),
            provinsi_kode: form.provinsi_kode,
            kab_kota_kode: form.kab_kota_kode,
            zona_waktu: form.zona_waktu,
            telepon: form.telepon.trim() || null,
            qris_nmid: form.qris_nmid.trim() || null,
          },
        });
      } else {
        await apiRequest("/kopdes", {
          method: "POST",
          body: {
            kode: form.kode.trim().toUpperCase(),
            slug: form.slug.trim().toLowerCase(),
            nama: form.nama.trim(),
            alamat: form.alamat.trim(),
            desa_kelurahan: form.desa_kelurahan.trim(),
            kecamatan: form.kecamatan.trim(),
            provinsi_kode: form.provinsi_kode,
            kab_kota_kode: form.kab_kota_kode,
            zona_waktu: form.zona_waktu,
            telepon: form.telepon.trim() || null,
            qris_nmid: form.qris_nmid.trim() || null,
          },
        });
      }
      setModalOpen(false);
      await loadKopdes();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setFormError(err.message);
        setFieldErrors(extractFieldErrors(err.details));
      } else {
        setFormError("Gagal menyimpan data Kopdes.");
      }
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async (row: KopdesDto) => {
    const nextStatus: EntityStatus = row.status === "AKTIF" ? "NONAKTIF" : "AKTIF";
    const confirmed = window.confirm(
      `${nextStatus === "NONAKTIF" ? "Nonaktifkan" : "Aktifkan kembali"} ${row.nama}?`,
    );
    if (!confirmed) return;

    try {
      await apiRequest(`/kopdes/${row.id}`, {
        method: "PATCH",
        body: { status: nextStatus },
      });
      await loadKopdes();
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : "Gagal mengubah status Kopdes.");
    }
  };

  return (
    <AppShell
      title="Manajemen Kopdes"
      subtitle="Kelola entitas Koperasi Desa/Kelurahan Merah Putih, wilayah, zona waktu, dan status aktif (UC-29)."
      actions={
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex h-10 items-center gap-2 rounded-xl bg-brand px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Tambah Kopdes
        </button>
      }
    >
      {/* Bar Filter */}
      <div className="mb-4 grid gap-3 rounded-2xl border border-line bg-card p-4 sm:grid-cols-3 lg:grid-cols-4">
        <div className="relative sm:col-span-2 lg:col-span-2">
          <label htmlFor="search-kopdes" className="sr-only">
            Cari Kopdes
          </label>
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
            aria-hidden="true"
          />
          <input
            id="search-kopdes"
            type="search"
            enterKeyHint="search"
            value={q}
            onChange={(e) => {
              setPage(1);
              setQ(e.target.value);
            }}
            placeholder="Cari nama, kode, desa, atau kecamatan…"
            className="kopdes-input pl-9"
          />
        </div>

        <div>
          <label htmlFor="filter-prov" className="sr-only">
            Filter Provinsi
          </label>
          <select
            id="filter-prov"
            value={filterProv}
            onChange={(e) => {
              setPage(1);
              setFilterProv(e.target.value);
            }}
            className="kopdes-input"
          >
            <option value="">Semua Provinsi</option>
            {provinsiList.map((p) => (
              <option key={p.kode} value={p.kode}>
                {p.nama}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="filter-status" className="sr-only">
            Filter Status
          </label>
          <select
            id="filter-status"
            value={filterStatus}
            onChange={(e) => {
              setPage(1);
              setFilterStatus(e.target.value as "" | EntityStatus);
            }}
            className="kopdes-input"
          >
            <option value="">Semua Status</option>
            <option value="AKTIF">Aktif</option>
            <option value="NONAKTIF">Nonaktif</option>
          </select>
        </div>
      </div>

      {errorMsg ? (
        <div
          role="alert"
          className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            {errorMsg}
          </span>
          <button
            type="button"
            onClick={() => void loadKopdes()}
            className="font-semibold underline hover:no-underline"
          >
            Coba Lagi
          </button>
        </div>
      ) : null}

      {/* Tabel Responsif */}
      <TableRegion labelledBy="kopdes-table-caption">
        <table className="kopdes-table">
          <caption id="kopdes-table-caption" className="visually-hidden">
            Daftar Kopdes Merah Putih terdaftar
          </caption>
          <thead>
            <tr>
              <th>Nama Kopdes</th>
              <th>Kode &amp; Slug</th>
              <th>Wilayah</th>
              <th>Zona</th>
              <th>Status</th>
              <th className="text-right">Aksi</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} className="py-10 text-center text-muted">
                  Memuat daftar Kopdes…
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-10 text-center text-muted">
                  Tidak ada Kopdes yang cocok dengan filter saat ini.
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={row.id}>
                  <th scope="row">
                    <div>{row.nama}</div>
                    <div className="text-xs font-normal text-muted">
                      {row.desa_kelurahan}, Kec. {row.kecamatan}
                    </div>
                  </th>
                  <td data-label="Kode & Slug">
                    <div className="font-mono text-xs font-semibold tabular-nums text-ink">
                      {row.kode}
                    </div>
                    <div className="font-mono text-[11px] text-muted">/{row.slug}</div>
                  </td>
                  <td data-label="Wilayah">
                    <div className="text-ink">{row.kab_kota_nama}</div>
                    <div className="text-xs text-muted">{row.provinsi_nama}</div>
                  </td>
                  <td data-label="Zona" className="text-xs font-medium text-muted">
                    {ZONA_WAKTU_LABELS[row.zona_waktu]}
                  </td>
                  <td data-label="Status">
                    <StatusBadge status={row.status} />
                  </td>
                  <td data-label="Aksi" className="text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEdit(row)}
                        className="inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1.5 text-xs font-semibold text-ink transition hover:bg-slate-100"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => void toggleStatus(row)}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                          row.status === "AKTIF"
                            ? "border-red-200 text-red-700 hover:bg-red-50"
                            : "border-emerald-200 text-emerald-700 hover:bg-emerald-50"
                        }`}
                      >
                        <Power className="h-3.5 w-3.5" aria-hidden="true" />
                        {row.status === "AKTIF" ? "Nonaktifkan" : "Aktifkan"}
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </TableRegion>

      {/* Pagination */}
      {pagination.total_pages > 1 ? (
        <div className="mt-4 flex items-center justify-between text-xs text-muted">
          <span className="tabular-nums">
            Total {pagination.total} Kopdes · Halaman {pagination.page} dari{" "}
            {pagination.total_pages}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
              className="rounded-lg border border-line bg-card px-3 py-1.5 font-semibold text-ink disabled:opacity-40"
            >
              Sebelumnya
            </button>
            <button
              type="button"
              disabled={page >= pagination.total_pages}
              onClick={() => setPage((p) => p + 1)}
              className="rounded-lg border border-line bg-card px-3 py-1.5 font-semibold text-ink disabled:opacity-40"
            >
              Berikutnya
            </button>
          </div>
        </div>
      ) : null}

      {/* Modal Tambah / Edit Kopdes */}
      <ModalDialog
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit ${editing.nama}` : "Tambah Kopdes Baru"}
        description="Kode Kopdes digunakan dalam format nomor transaksi POS (BR-16) dan tidak dapat diubah setelah dibuat."
        maxWidthClass="max-w-2xl"
      >
        {formError ? (
          <div
            role="alert"
            className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
          >
            {formError}
          </div>
        ) : null}

        <form onSubmit={handleSave} className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor="k-nama" className="mb-1 block text-xs font-semibold text-ink">
              Nama Resmi Kopdes *
            </label>
            <input
              id="k-nama"
              required
              minLength={3}
              value={form.nama}
              onChange={(e) => {
                const nama = e.target.value;
                setForm((prev) => ({
                  ...prev,
                  nama,
                  slug: editing ? prev.slug : slugify(nama),
                }));
              }}
              placeholder="Kopdeskel Merah Putih Sukamaju"
              className="kopdes-input"
            />
            {fieldErrors.nama ? (
              <p className="mt-1 text-xs text-red-700">{fieldErrors.nama}</p>
            ) : null}
          </div>

          <div>
            <label htmlFor="k-kode" className="mb-1 block text-xs font-semibold text-ink">
              Kode Unik (BR-16) *
            </label>
            <input
              id="k-kode"
              required
              disabled={Boolean(editing)}
              spellCheck={false}
              value={form.kode}
              onChange={(e) =>
                setForm((p) => ({
                  ...p,
                  kode: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""),
                }))
              }
              placeholder="mis. KMPSKM"
              aria-invalid={fieldErrors.kode ? "true" : "false"}
              className="kopdes-input font-mono uppercase"
            />
            {fieldErrors.kode ? (
              <p className="mt-1 text-xs text-red-700">{fieldErrors.kode}</p>
            ) : null}
          </div>

          <div>
            <label htmlFor="k-slug" className="mb-1 block text-xs font-semibold text-ink">
              Slug URL Publik *
            </label>
            <input
              id="k-slug"
              required
              spellCheck={false}
              value={form.slug}
              onChange={(e) => setForm((p) => ({ ...p, slug: e.target.value.toLowerCase() }))}
              placeholder="mis. sukamaju"
              aria-invalid={fieldErrors.slug ? "true" : "false"}
              className="kopdes-input font-mono"
            />
            {fieldErrors.slug ? (
              <p className="mt-1 text-xs text-red-700">{fieldErrors.slug}</p>
            ) : null}
          </div>

          <div>
            <label htmlFor="k-prov" className="mb-1 block text-xs font-semibold text-ink">
              Provinsi *
            </label>
            <select
              id="k-prov"
              required
              value={form.provinsi_kode}
              onChange={(e) =>
                setForm((p) => ({ ...p, provinsi_kode: e.target.value, kab_kota_kode: "" }))
              }
              className="kopdes-input"
            >
              <option value="">Pilih Provinsi</option>
              {provinsiList.map((p) => (
                <option key={p.kode} value={p.kode}>
                  {p.nama}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="k-kab" className="mb-1 block text-xs font-semibold text-ink">
              Kabupaten / Kota *
            </label>
            <select
              id="k-kab"
              required
              disabled={!form.provinsi_kode}
              value={form.kab_kota_kode}
              onChange={(e) => setForm((p) => ({ ...p, kab_kota_kode: e.target.value }))}
              className="kopdes-input"
            >
              <option value="">Pilih Kab/Kota</option>
              {kabListForForm.map((k) => (
                <option key={k.kode} value={k.kode}>
                  {k.nama}
                </option>
              ))}
            </select>
            {fieldErrors.kab_kota_kode ? (
              <p className="mt-1 text-xs text-red-700">{fieldErrors.kab_kota_kode}</p>
            ) : null}
          </div>

          <div>
            <label htmlFor="k-kec" className="mb-1 block text-xs font-semibold text-ink">
              Kecamatan *
            </label>
            <input
              id="k-kec"
              required
              value={form.kecamatan}
              onChange={(e) => setForm((p) => ({ ...p, kecamatan: e.target.value }))}
              className="kopdes-input"
            />
          </div>

          <div>
            <label htmlFor="k-desa" className="mb-1 block text-xs font-semibold text-ink">
              Desa / Kelurahan *
            </label>
            <input
              id="k-desa"
              required
              value={form.desa_kelurahan}
              onChange={(e) => setForm((p) => ({ ...p, desa_kelurahan: e.target.value }))}
              className="kopdes-input"
            />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="k-alamat" className="mb-1 block text-xs font-semibold text-ink">
              Alamat Lengkap *
            </label>
            <input
              id="k-alamat"
              required
              minLength={5}
              value={form.alamat}
              onChange={(e) => setForm((p) => ({ ...p, alamat: e.target.value }))}
              className="kopdes-input"
            />
          </div>

          <div>
            <label htmlFor="k-tz" className="mb-1 block text-xs font-semibold text-ink">
              Zona Waktu *
            </label>
            <select
              id="k-tz"
              value={form.zona_waktu}
              onChange={(e) => setForm((p) => ({ ...p, zona_waktu: e.target.value as ZonaWaktu }))}
              className="kopdes-input"
            >
              <option value="Asia/Jakarta">WIB (Asia/Jakarta)</option>
              <option value="Asia/Makassar">WITA (Asia/Makassar)</option>
              <option value="Asia/Jayapura">WIT (Asia/Jayapura)</option>
            </select>
          </div>

          <div>
            <label htmlFor="k-tel" className="mb-1 block text-xs font-semibold text-ink">
              Telepon (Opsional)
            </label>
            <input
              id="k-tel"
              type="tel"
              autoComplete="tel"
              value={form.telepon}
              onChange={(e) => setForm((p) => ({ ...p, telepon: e.target.value }))}
              placeholder="022-5950112"
              className="kopdes-input"
            />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="k-nmid" className="mb-1 block text-xs font-semibold text-ink">
              NMID QRIS Statis (Opsional)
            </label>
            <input
              id="k-nmid"
              spellCheck={false}
              value={form.qris_nmid}
              onChange={(e) => setForm((p) => ({ ...p, qris_nmid: e.target.value }))}
              placeholder="ID1026004918273"
              className="kopdes-input font-mono"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 sm:col-span-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-xl border border-line px-4 py-2 text-sm font-semibold text-ink hover:bg-slate-100"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-brand px-5 py-2 text-sm font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
            >
              {saving ? "Menyimpan…" : editing ? "Simpan Perubahan" : "Simpan Kopdes"}
            </button>
          </div>
        </form>
      </ModalDialog>
    </AppShell>
  );
}
