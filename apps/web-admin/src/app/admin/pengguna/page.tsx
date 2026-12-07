"use client";

import type { EntityStatus, ScopeLevel, UserRole } from "@kopdes/shared/enums";
import { USER_ROLES } from "@kopdes/shared/enums";
import type { PaginationMeta } from "@kopdes/shared/schemas";
import { ROLE_LABELS } from "@kopdes/ui/tokens";
import { AlertCircle, KeyRound, Pencil, Plus, Power, Search } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { AppShell } from "../../../components/AppShell.tsx";
import { RoleBadge, ScopeLabel, StatusBadge } from "../../../components/Badges.tsx";
import { ModalDialog } from "../../../components/ModalDialog.tsx";
import { TableRegion } from "../../../components/TableRegion.tsx";
import { TempPasswordModal } from "../../../components/TempPasswordModal.tsx";
import { ApiClientError, apiRequest } from "../../../lib/api.ts";
import { useAuth } from "../../../lib/auth-context.tsx";
import {
  type KopdesDto,
  type UserDto,
  type WilayahDto,
  extractFieldErrors,
} from "../../../lib/types.ts";

interface UserFormState {
  nama: string;
  username: string;
  peran: UserRole;
  kopdes_id: string;
  scope_level: ScopeLevel;
  scope_region_code: string;
  instansi: string;
  no_surat_tugas: string;
  no_hp: string;
  password: string;
}

const EMPTY_FORM: UserFormState = {
  nama: "",
  username: "",
  peran: "PENGURUS",
  kopdes_id: "",
  scope_level: "KAB_KOTA",
  scope_region_code: "",
  instansi: "",
  no_surat_tugas: "",
  no_hp: "",
  password: "",
};

export default function AdminUsersPage() {
  const { user: currentUser } = useAuth();
  const [rows, setRows] = useState<UserDto[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 20,
    total: 0,
    total_pages: 0,
  });
  const [kopdesList, setKopdesList] = useState<KopdesDto[]>([]);
  const [wilayah, setWilayah] = useState<WilayahDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [q, setQ] = useState("");
  const [filterRole, setFilterRole] = useState<"" | UserRole>("");
  const [filterStatus, setFilterStatus] = useState<"" | EntityStatus>("");
  const [page, setPage] = useState(1);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<UserDto | null>(null);
  const [form, setForm] = useState<UserFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const [tempPwInfo, setTempPwInfo] = useState<{
    username: string;
    password: string;
    title: string;
  } | null>(null);

  const wilayahByCode = useMemo(() => {
    const map = new Map<string, string>();
    for (const w of wilayah) map.set(w.kode, w.nama);
    return map;
  }, [wilayah]);

  const regionOptions = useMemo(
    () => wilayah.filter((w) => w.level === form.scope_level),
    [wilayah, form.scope_level],
  );

  useEffect(() => {
    void (async () => {
      try {
        const [k, w] = await Promise.all([
          apiRequest<KopdesDto[]>("/kopdes?limit=100"),
          apiRequest<WilayahDto[]>("/wilayah"),
        ]);
        setKopdesList(k.data);
        setWilayah(w.data);
      } catch {
        // handled on main fetch
      }
    })();
  }, []);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const sp = new URLSearchParams({ page: String(page), limit: "20" });
      if (q.trim()) sp.set("q", q.trim());
      if (filterRole) sp.set("peran", filterRole);
      if (filterStatus) sp.set("status", filterStatus);

      const res = await apiRequest<UserDto[]>(`/users?${sp.toString()}`);
      setRows(res.data);
      if (res.meta.pagination) setPagination(res.meta.pagination);
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : "Gagal memuat daftar pengguna.");
    } finally {
      setLoading(false);
    }
  }, [page, q, filterRole, filterStatus]);

  useEffect(() => {
    const t = setTimeout(() => void loadUsers(), 150);
    return () => clearTimeout(t);
  }, [loadUsers]);

  const openCreate = () => {
    setEditing(null);
    setForm({
      ...EMPTY_FORM,
      kopdes_id: kopdesList[0]?.id ?? "",
    });
    setFormError(null);
    setFieldErrors({});
    setModalOpen(true);
  };

  const openEdit = (row: UserDto) => {
    setEditing(row);
    setForm({
      nama: row.nama,
      username: row.username,
      peran: row.peran,
      kopdes_id: row.kopdes_id ?? "",
      scope_level: row.scope_level ?? "KAB_KOTA",
      scope_region_code: row.scope_region_code ?? "",
      instansi: row.instansi ?? "",
      no_surat_tugas: row.no_surat_tugas ?? "",
      no_hp: row.no_hp ?? "",
      password: "",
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

    const needsKopdes = form.peran === "PENGURUS" || form.peran === "KASIR";
    const isGov = form.peran === "PEMERINTAH";

    try {
      if (editing) {
        await apiRequest(`/users/${editing.id}`, {
          method: "PATCH",
          body: {
            nama: form.nama.trim(),
            peran: form.peran,
            kopdes_id: needsKopdes ? form.kopdes_id : null,
            scope_level: isGov ? form.scope_level : null,
            scope_region_code: isGov
              ? form.scope_level === "NASIONAL"
                ? "00"
                : form.scope_region_code
              : null,
            instansi: form.instansi.trim() || null,
            no_surat_tugas: isGov ? form.no_surat_tugas.trim() || null : null,
            no_hp: form.no_hp.trim() || null,
          },
        });
        setModalOpen(false);
      } else {
        const res = await apiRequest<{ user: UserDto; temporary_password?: string }>("/users", {
          method: "POST",
          body: {
            nama: form.nama.trim(),
            username: form.username.trim().toLowerCase(),
            peran: form.peran,
            kopdes_id: needsKopdes ? form.kopdes_id : null,
            scope_level: isGov ? form.scope_level : null,
            scope_region_code: isGov
              ? form.scope_level === "NASIONAL"
                ? "00"
                : form.scope_region_code
              : null,
            instansi: form.instansi.trim() || null,
            no_surat_tugas: isGov ? form.no_surat_tugas.trim() || null : null,
            no_hp: form.no_hp.trim() || null,
            ...(form.password.trim() ? { password: form.password } : {}),
          },
        });
        setModalOpen(false);
        if (res.data.temporary_password) {
          setTempPwInfo({
            username: res.data.user.username,
            password: res.data.temporary_password,
            title: "Akun Berhasil Dibuat",
          });
        }
      }
      await loadUsers();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setFormError(err.message);
        setFieldErrors(extractFieldErrors(err.details));
      } else {
        setFormError("Gagal menyimpan akun pengguna.");
      }
    } finally {
      setSaving(false);
    }
  };

  const handleResetPassword = async (row: UserDto) => {
    const ok = window.confirm(
      `Reset kata sandi untuk @${row.username}? Seluruh sesi aktif akun ini akan segera dicabut.`,
    );
    if (!ok) return;

    try {
      const res = await apiRequest<{ username: string; temporary_password: string }>(
        `/users/${row.id}/reset-password`,
        { method: "POST" },
      );
      setTempPwInfo({
        username: res.data.username,
        password: res.data.temporary_password,
        title: "Kata Sandi Berhasil Direset",
      });
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : "Gagal mereset kata sandi.");
    }
  };

  const toggleStatus = async (row: UserDto) => {
    const nextStatus: EntityStatus = row.status === "AKTIF" ? "NONAKTIF" : "AKTIF";
    const ok = window.confirm(
      `${nextStatus === "NONAKTIF" ? "Nonaktifkan" : "Aktifkan kembali"} akun @${row.username}?`,
    );
    if (!ok) return;

    try {
      await apiRequest(`/users/${row.id}`, {
        method: "PATCH",
        body: { status: nextStatus },
      });
      await loadUsers();
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : "Gagal mengubah status akun.");
    }
  };

  return (
    <AppShell
      title="Manajemen Pengguna"
      subtitle="Kelola akun Pengurus, Pemerintah / Dinas (dengan cakupan wilayah), Administrator, dan reset sandi (UC-29, TBD-03)."
      actions={
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex h-10 items-center gap-2 rounded-xl bg-brand px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Tambah Akun
        </button>
      }
    >
      <div className="mb-4 grid gap-3 rounded-2xl border border-line bg-card p-4 sm:grid-cols-3 lg:grid-cols-4">
        <div className="relative sm:col-span-2">
          <label htmlFor="search-user" className="sr-only">
            Cari pengguna
          </label>
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
            aria-hidden="true"
          />
          <input
            id="search-user"
            type="search"
            enterKeyHint="search"
            value={q}
            onChange={(e) => {
              setPage(1);
              setQ(e.target.value);
            }}
            placeholder="Cari nama, username, atau instansi…"
            className="kopdes-input pl-9"
          />
        </div>

        <select
          aria-label="Filter peran"
          value={filterRole}
          onChange={(e) => {
            setPage(1);
            setFilterRole(e.target.value as "" | UserRole);
          }}
          className="kopdes-input"
        >
          <option value="">Semua Peran</option>
          {USER_ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABELS[r]}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter status"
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

      {errorMsg ? (
        <div
          role="alert"
          className="mb-4 flex items-center justify-between rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            {errorMsg}
          </span>
          <button
            type="button"
            onClick={() => void loadUsers()}
            className="font-semibold underline"
          >
            Coba Lagi
          </button>
        </div>
      ) : null}

      <TableRegion labelledBy="users-table-caption">
        <table className="kopdes-table">
          <caption id="users-table-caption" className="visually-hidden">
            Daftar akun pengguna internal sistem
          </caption>
          <thead>
            <tr>
              <th>Pengguna</th>
              <th>Peran</th>
              <th>Kopdes / Wilayah</th>
              <th>Status</th>
              <th className="text-right">Aksi</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={5} className="py-10 text-center text-muted">
                  Memuat daftar pengguna…
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-10 text-center text-muted">
                  Tidak ada akun yang cocok dengan filter.
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={row.id}>
                  <th scope="row">
                    <div>{row.nama}</div>
                    <div className="font-mono text-xs font-normal text-muted">@{row.username}</div>
                  </th>
                  <td data-label="Peran">
                    <RoleBadge role={row.peran} />
                  </td>
                  <td data-label="Kopdes / Wilayah" className="text-xs">
                    {row.peran === "PEMERINTAH" ? (
                      <div>
                        <ScopeLabel
                          level={row.scope_level}
                          regionCode={row.scope_region_code}
                          regionName={
                            row.scope_region_code
                              ? wilayahByCode.get(row.scope_region_code)
                              : undefined
                          }
                        />
                        {row.instansi ? <div className="text-muted">{row.instansi}</div> : null}
                      </div>
                    ) : row.kopdes ? (
                      <div>
                        <div className="font-medium text-ink">{row.kopdes.nama}</div>
                        <div className="font-mono text-muted">{row.kopdes.kode}</div>
                      </div>
                    ) : (
                      <span className="text-muted">{row.instansi ?? "Global"}</span>
                    )}
                  </td>
                  <td data-label="Status">
                    <div className="flex flex-col items-end gap-1 sm:items-start">
                      <StatusBadge status={row.status} />
                      {row.wajib_ganti_sandi ? (
                        <span className="text-[11px] font-medium text-amber-700">
                          Wajib ganti sandi
                        </span>
                      ) : null}
                    </div>
                  </td>
                  <td data-label="Aksi" className="text-right">
                    <div className="inline-flex flex-wrap justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEdit(row)}
                        className="inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1.5 text-xs font-semibold text-ink hover:bg-slate-100"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleResetPassword(row)}
                        className="inline-flex items-center gap-1 rounded-lg border border-amber-200 px-2.5 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-50"
                      >
                        <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                        Reset
                      </button>
                      {currentUser?.id !== row.id ? (
                        <button
                          type="button"
                          onClick={() => void toggleStatus(row)}
                          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                            row.status === "AKTIF"
                              ? "border-red-200 text-red-700 hover:bg-red-50"
                              : "border-emerald-200 text-emerald-700 hover:bg-emerald-50"
                          }`}
                        >
                          <Power className="h-3.5 w-3.5" aria-hidden="true" />
                          {row.status === "AKTIF" ? "Nonaktif" : "Aktifkan"}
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

      {pagination.total_pages > 1 ? (
        <div className="mt-4 flex items-center justify-between text-xs text-muted">
          <span className="tabular-nums">
            Total {pagination.total} akun · Halaman {pagination.page} dari {pagination.total_pages}
          </span>
          <div className="flex gap-2">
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

      <ModalDialog
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit @${editing.username}` : "Tambah Akun Internal"}
        description={
          editing
            ? "Perubahan peran atau wilayah otomatis mencabut sesi login aktif pengguna."
            : "Kosongkan kata sandi untuk membuat kata sandi sementara otomatis (disarankan)."
        }
        maxWidthClass="max-w-xl"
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
            <label htmlFor="u-nama" className="mb-1 block text-xs font-semibold text-ink">
              Nama Lengkap *
            </label>
            <input
              id="u-nama"
              required
              autoComplete="name"
              value={form.nama}
              onChange={(e) => setForm((p) => ({ ...p, nama: e.target.value }))}
              className="kopdes-input"
            />
          </div>

          <div>
            <label htmlFor="u-username" className="mb-1 block text-xs font-semibold text-ink">
              Username *
            </label>
            <input
              id="u-username"
              required
              disabled={Boolean(editing)}
              spellCheck={false}
              autoCapitalize="none"
              value={form.username}
              onChange={(e) => setForm((p) => ({ ...p, username: e.target.value.toLowerCase() }))}
              aria-invalid={fieldErrors.username ? "true" : "false"}
              className="kopdes-input font-mono"
            />
            {fieldErrors.username ? (
              <p className="mt-1 text-xs text-red-700">{fieldErrors.username}</p>
            ) : null}
          </div>

          <div>
            <label htmlFor="u-peran" className="mb-1 block text-xs font-semibold text-ink">
              Peran (RBAC) *
            </label>
            <select
              id="u-peran"
              value={form.peran}
              onChange={(e) => setForm((p) => ({ ...p, peran: e.target.value as UserRole }))}
              className="kopdes-input"
            >
              {USER_ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </select>
          </div>

          {form.peran === "PENGURUS" || form.peran === "KASIR" ? (
            <div className="sm:col-span-2">
              <label htmlFor="u-kopdes" className="mb-1 block text-xs font-semibold text-ink">
                Kopdes Penugasan *
              </label>
              <select
                id="u-kopdes"
                required
                value={form.kopdes_id}
                onChange={(e) => setForm((p) => ({ ...p, kopdes_id: e.target.value }))}
                className="kopdes-input"
              >
                <option value="">Pilih Kopdes</option>
                {kopdesList.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.nama} ({k.kode})
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          {form.peran === "PEMERINTAH" ? (
            <>
              <div>
                <label htmlFor="u-scope" className="mb-1 block text-xs font-semibold text-ink">
                  Level Cakupan Wilayah *
                </label>
                <select
                  id="u-scope"
                  value={form.scope_level}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      scope_level: e.target.value as ScopeLevel,
                      scope_region_code: e.target.value === "NASIONAL" ? "00" : "",
                    }))
                  }
                  className="kopdes-input"
                >
                  <option value="NASIONAL">Nasional (Pemerintah Pusat)</option>
                  <option value="PROVINSI">Provinsi (Dinas Prov.)</option>
                  <option value="KAB_KOTA">Kabupaten / Kota (Dinas Kab/Kota)</option>
                </select>
              </div>

              <div>
                <label htmlFor="u-region" className="mb-1 block text-xs font-semibold text-ink">
                  Wilayah *
                </label>
                {form.scope_level === "NASIONAL" ? (
                  <input id="u-region" disabled value="00 — Nasional" className="kopdes-input" />
                ) : (
                  <select
                    id="u-region"
                    required
                    value={form.scope_region_code}
                    onChange={(e) => setForm((p) => ({ ...p, scope_region_code: e.target.value }))}
                    className="kopdes-input"
                  >
                    <option value="">Pilih Wilayah</option>
                    {regionOptions.map((w) => (
                      <option key={w.kode} value={w.kode}>
                        {w.nama} ({w.kode})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div>
                <label htmlFor="u-instansi" className="mb-1 block text-xs font-semibold text-ink">
                  Instansi
                </label>
                <input
                  id="u-instansi"
                  value={form.instansi}
                  onChange={(e) => setForm((p) => ({ ...p, instansi: e.target.value }))}
                  placeholder="Dinas Koperasi Kab. Bandung"
                  className="kopdes-input"
                />
              </div>

              <div>
                <label htmlFor="u-surat" className="mb-1 block text-xs font-semibold text-ink">
                  No. Surat Tugas (Opsional)
                </label>
                <input
                  id="u-surat"
                  value={form.no_surat_tugas}
                  onChange={(e) => setForm((p) => ({ ...p, no_surat_tugas: e.target.value }))}
                  placeholder="ST/001/DKUKM/2026"
                  className="kopdes-input"
                />
              </div>
            </>
          ) : null}

          <div>
            <label htmlFor="u-hp" className="mb-1 block text-xs font-semibold text-ink">
              No. HP (Opsional)
            </label>
            <input
              id="u-hp"
              type="tel"
              autoComplete="tel"
              value={form.no_hp}
              onChange={(e) => setForm((p) => ({ ...p, no_hp: e.target.value }))}
              placeholder="0812xxxxxxxx"
              className="kopdes-input"
            />
          </div>

          {!editing ? (
            <div>
              <label htmlFor="u-pw" className="mb-1 block text-xs font-semibold text-ink">
                Kata Sandi Awal (Opsional)
              </label>
              <input
                id="u-pw"
                type="password"
                autoComplete="new-password"
                value={form.password}
                onChange={(e) => setForm((p) => ({ ...p, password: e.target.value }))}
                placeholder="Kosongkan = generate otomatis"
                className="kopdes-input"
              />
              {fieldErrors.password ? (
                <p className="mt-1 text-xs text-red-700">{fieldErrors.password}</p>
              ) : null}
            </div>
          ) : null}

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
              {saving ? "Menyimpan…" : editing ? "Simpan Perubahan" : "Buat Akun"}
            </button>
          </div>
        </form>
      </ModalDialog>

      <TempPasswordModal
        open={Boolean(tempPwInfo)}
        onClose={() => setTempPwInfo(null)}
        username={tempPwInfo?.username ?? ""}
        temporaryPassword={tempPwInfo?.password ?? ""}
        title={tempPwInfo?.title}
      />
    </AppShell>
  );
}
