"use client";

import type { EntityStatus } from "@kopdes/shared/enums";
import { formatTanggalKopdes } from "@kopdes/shared/format";
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  Pencil,
  Plus,
  Power,
  QrCode,
  Tablet,
  Users,
} from "lucide-react";
import { useSearchParams } from "next/navigation";
import { type FormEvent, Suspense, useCallback, useEffect, useState } from "react";
import { AppShell } from "../../../components/AppShell.tsx";
import { StatusBadge } from "../../../components/Badges.tsx";
import { ModalDialog } from "../../../components/ModalDialog.tsx";
import { TableRegion } from "../../../components/TableRegion.tsx";
import { TempPasswordModal } from "../../../components/TempPasswordModal.tsx";
import { ApiClientError, apiRequest } from "../../../lib/api.ts";
import { useAuth } from "../../../lib/auth-context.tsx";
import {
  type KopdesDto,
  type PerangkatPosDto,
  type UserDto,
  extractFieldErrors,
} from "../../../lib/types.ts";

type ActiveTab = "kasir" | "perangkat" | "profil";

function PengurusPenggunaContent() {
  const { user } = useAuth();
  const searchParams = useSearchParams();
  const initialTab = (searchParams.get("tab") as ActiveTab | null) ?? "kasir";
  const [tab, setTab] = useState<ActiveTab>(
    initialTab === "perangkat" || initialTab === "profil" ? initialTab : "kasir",
  );

  // Kasir state
  const [kasirList, setKasirList] = useState<UserDto[]>([]);
  const [loadingKasir, setLoadingKasir] = useState(true);
  const [kasirModal, setKasirModal] = useState(false);
  const [editingKasir, setEditingKasir] = useState<UserDto | null>(null);
  const [kasirForm, setKasirForm] = useState({ nama: "", username: "", no_hp: "", password: "" });

  // Device state
  const [devices, setDevices] = useState<PerangkatPosDto[]>([]);
  const [loadingDevices, setLoadingDevices] = useState(true);
  const [deviceModal, setDeviceModal] = useState(false);
  const [editingDevice, setEditingDevice] = useState<PerangkatPosDto | null>(null);
  const [deviceForm, setDeviceForm] = useState({ kode_perangkat: "", nama: "" });

  // Profil Kopdes terbatas
  const [kopdesDetail, setKopdesDetail] = useState<KopdesDto | null>(null);
  const [profilForm, setProfilForm] = useState({ alamat: "", telepon: "", qris_nmid: "" });
  const [profilSuccess, setProfilSuccess] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [tempPwInfo, setTempPwInfo] = useState<{
    username: string;
    password: string;
    title: string;
  } | null>(null);

  const zonaWaktu = user?.kopdes?.zona_waktu ?? "Asia/Jakarta";

  const loadKasir = useCallback(async () => {
    setLoadingKasir(true);
    try {
      const res = await apiRequest<UserDto[]>("/users?limit=100");
      setKasirList(res.data);
    } catch (err) {
      setPageError(err instanceof ApiClientError ? err.message : "Gagal memuat daftar kasir.");
    } finally {
      setLoadingKasir(false);
    }
  }, []);

  const loadDevices = useCallback(async () => {
    setLoadingDevices(true);
    try {
      const res = await apiRequest<PerangkatPosDto[]>("/perangkat-pos");
      setDevices(res.data);
    } catch (err) {
      setPageError(err instanceof ApiClientError ? err.message : "Gagal memuat perangkat POS.");
    } finally {
      setLoadingDevices(false);
    }
  }, []);

  const loadProfil = useCallback(async () => {
    if (!user?.kopdes_id) return;
    try {
      const res = await apiRequest<KopdesDto>(`/kopdes/${user.kopdes_id}`);
      setKopdesDetail(res.data);
      setProfilForm({
        alamat: res.data.alamat,
        telepon: res.data.telepon ?? "",
        qris_nmid: res.data.qris_nmid ?? "",
      });
    } catch {
      // ignore
    }
  }, [user?.kopdes_id]);

  useEffect(() => {
    void loadKasir();
    void loadDevices();
    void loadProfil();
  }, [loadKasir, loadDevices, loadProfil]);

  const handleSaveKasir = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSaving(true);
    setModalError(null);
    setFieldErrors({});
    try {
      if (editingKasir) {
        await apiRequest(`/users/${editingKasir.id}`, {
          method: "PATCH",
          body: {
            nama: kasirForm.nama.trim(),
            no_hp: kasirForm.no_hp.trim() || null,
          },
        });
        setKasirModal(false);
      } else {
        const res = await apiRequest<{ user: UserDto; temporary_password?: string }>("/users", {
          method: "POST",
          body: {
            nama: kasirForm.nama.trim(),
            username: kasirForm.username.trim().toLowerCase(),
            peran: "KASIR",
            no_hp: kasirForm.no_hp.trim() || null,
            ...(kasirForm.password.trim() ? { password: kasirForm.password } : {}),
          },
        });
        setKasirModal(false);
        if (res.data.temporary_password) {
          setTempPwInfo({
            username: res.data.user.username,
            password: res.data.temporary_password,
            title: "Akun Kasir Berhasil Dibuat",
          });
        }
      }
      await loadKasir();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setModalError(err.message);
        setFieldErrors(extractFieldErrors(err.details));
      } else {
        setModalError("Gagal menyimpan akun kasir.");
      }
    } finally {
      setSaving(false);
    }
  };

  const resetKasirPw = async (row: UserDto) => {
    if (!window.confirm(`Reset kata sandi kasir @${row.username}?`)) return;
    try {
      const res = await apiRequest<{ username: string; temporary_password: string }>(
        `/users/${row.id}/reset-password`,
        { method: "POST" },
      );
      setTempPwInfo({
        username: res.data.username,
        password: res.data.temporary_password,
        title: "Kata Sandi Kasir Direset",
      });
    } catch (err) {
      setPageError(err instanceof ApiClientError ? err.message : "Gagal mereset kata sandi.");
    }
  };

  const toggleKasirStatus = async (row: UserDto) => {
    const next: EntityStatus = row.status === "AKTIF" ? "NONAKTIF" : "AKTIF";
    if (
      !window.confirm(`${next === "NONAKTIF" ? "Nonaktifkan" : "Aktifkan"} kasir @${row.username}?`)
    )
      return;
    try {
      await apiRequest(`/users/${row.id}`, { method: "PATCH", body: { status: next } });
      await loadKasir();
    } catch (err) {
      setPageError(err instanceof ApiClientError ? err.message : "Gagal mengubah status kasir.");
    }
  };

  const handleSaveDevice = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSaving(true);
    setModalError(null);
    setFieldErrors({});
    try {
      if (editingDevice) {
        await apiRequest(`/perangkat-pos/${editingDevice.id}`, {
          method: "PATCH",
          body: { nama: deviceForm.nama.trim() },
        });
      } else {
        await apiRequest("/perangkat-pos", {
          method: "POST",
          body: {
            kode_perangkat: deviceForm.kode_perangkat.trim().toUpperCase(),
            nama: deviceForm.nama.trim(),
          },
        });
      }
      setDeviceModal(false);
      await loadDevices();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setModalError(err.message);
        setFieldErrors(extractFieldErrors(err.details));
      } else {
        setModalError("Gagal menyimpan perangkat POS.");
      }
    } finally {
      setSaving(false);
    }
  };

  const toggleDeviceStatus = async (row: PerangkatPosDto) => {
    const next: EntityStatus = row.status === "AKTIF" ? "NONAKTIF" : "AKTIF";
    if (
      !window.confirm(
        `${next === "NONAKTIF" ? "Nonaktifkan" : "Aktifkan"} perangkat ${row.kode_perangkat}?`,
      )
    )
      return;
    try {
      await apiRequest(`/perangkat-pos/${row.id}`, { method: "PATCH", body: { status: next } });
      await loadDevices();
    } catch (err) {
      setPageError(
        err instanceof ApiClientError ? err.message : "Gagal mengubah status perangkat.",
      );
    }
  };

  const handleSaveProfil = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!user?.kopdes_id) return;
    setSaving(true);
    setPageError(null);
    setProfilSuccess(null);
    try {
      await apiRequest(`/kopdes/${user.kopdes_id}`, {
        method: "PATCH",
        body: {
          alamat: profilForm.alamat.trim(),
          telepon: profilForm.telepon.trim() || null,
          qris_nmid: profilForm.qris_nmid.trim() || null,
        },
      });
      setProfilSuccess("Profil Kopdes berhasil diperbarui.");
      await loadProfil();
    } catch (err) {
      setPageError(err instanceof ApiClientError ? err.message : "Gagal memperbarui profil.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppShell
      title="Kasir, Perangkat & Profil"
      subtitle={`Pengelolaan akun kasir dan tablet POS untuk ${user?.kopdes?.nama ?? "Kopdes Anda"} (UC-15).`}
      actions={
        tab === "kasir" ? (
          <button
            type="button"
            onClick={() => {
              setEditingKasir(null);
              setKasirForm({ nama: "", username: "", no_hp: "", password: "" });
              setModalError(null);
              setFieldErrors({});
              setKasirModal(true);
            }}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-brand px-4 text-sm font-semibold text-white hover:bg-brand-hover"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Tambah Kasir
          </button>
        ) : tab === "perangkat" ? (
          <button
            type="button"
            onClick={() => {
              setEditingDevice(null);
              setDeviceForm({ kode_perangkat: "", nama: "" });
              setModalError(null);
              setFieldErrors({});
              setDeviceModal(true);
            }}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-brand px-4 text-sm font-semibold text-white hover:bg-brand-hover"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Daftar Perangkat
          </button>
        ) : null
      }
    >
      {/* Tabs */}
      <div
        role="tablist"
        aria-label="Submenu pengelolaan Kopdes"
        className="mb-5 flex flex-wrap gap-2 border-b border-line pb-3"
      >
        {[
          { id: "kasir" as const, label: "Akun Kasir", icon: Users, count: kasirList.length },
          { id: "perangkat" as const, label: "Perangkat POS", icon: Tablet, count: devices.length },
          { id: "profil" as const, label: "Profil & QRIS", icon: QrCode },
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
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                active
                  ? "bg-brand text-white shadow-sm"
                  : "border border-line bg-card text-slate-700 hover:bg-slate-100"
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              {item.label}
              {item.count !== undefined ? (
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] tabular-nums ${
                    active ? "bg-white/20 text-white" : "bg-slate-100 text-muted"
                  }`}
                >
                  {item.count}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {pageError ? (
        <div
          role="alert"
          className="mb-4 flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          {pageError}
        </div>
      ) : null}

      {tab === "kasir" ? (
        <TableRegion labelledBy="kasir-caption">
          <table className="kopdes-table">
            <caption id="kasir-caption" className="visually-hidden">
              Daftar akun kasir Kopdes
            </caption>
            <thead>
              <tr>
                <th>Nama Kasir</th>
                <th>Username</th>
                <th>No. HP</th>
                <th>Status</th>
                <th className="text-right">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {loadingKasir ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-muted">
                    Memuat akun kasir…
                  </td>
                </tr>
              ) : kasirList.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-muted">
                    Belum ada akun kasir terdaftar.
                  </td>
                </tr>
              ) : (
                kasirList.map((row) => (
                  <tr key={row.id}>
                    <th scope="row">{row.nama}</th>
                    <td data-label="Username" className="font-mono text-xs text-muted">
                      @{row.username}
                    </td>
                    <td data-label="No. HP" className="text-xs tabular-nums">
                      {row.no_hp ?? "—"}
                    </td>
                    <td data-label="Status">
                      <StatusBadge status={row.status} />
                    </td>
                    <td data-label="Aksi" className="text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingKasir(row);
                            setKasirForm({
                              nama: row.nama,
                              username: row.username,
                              no_hp: row.no_hp ?? "",
                              password: "",
                            });
                            setModalError(null);
                            setFieldErrors({});
                            setKasirModal(true);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1.5 text-xs font-semibold text-ink hover:bg-slate-100"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void resetKasirPw(row)}
                          className="inline-flex items-center gap-1 rounded-lg border border-amber-200 px-2.5 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-50"
                        >
                          <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                          Reset Sandi
                        </button>
                        <button
                          type="button"
                          onClick={() => void toggleKasirStatus(row)}
                          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                            row.status === "AKTIF"
                              ? "border-red-200 text-red-700 hover:bg-red-50"
                              : "border-emerald-200 text-emerald-700 hover:bg-emerald-50"
                          }`}
                        >
                          <Power className="h-3.5 w-3.5" aria-hidden="true" />
                          {row.status === "AKTIF" ? "Nonaktif" : "Aktifkan"}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </TableRegion>
      ) : null}

      {tab === "perangkat" ? (
        <TableRegion labelledBy="device-caption">
          <table className="kopdes-table">
            <caption id="device-caption" className="visually-hidden">
              Daftar perangkat tablet POS Kopdes
            </caption>
            <thead>
              <tr>
                <th>Kode Perangkat</th>
                <th>Nama Tablet</th>
                <th>Sinkron Terakhir</th>
                <th>Status</th>
                <th className="text-right">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {loadingDevices ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-muted">
                    Memuat perangkat POS…
                  </td>
                </tr>
              ) : devices.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-muted">
                    Belum ada tablet POS terdaftar.
                  </td>
                </tr>
              ) : (
                devices.map((dev) => (
                  <tr key={dev.id}>
                    <th scope="row" className="font-mono text-xs tabular-nums">
                      {dev.kode_perangkat}
                    </th>
                    <td data-label="Nama Tablet">{dev.nama}</td>
                    <td data-label="Sinkron Terakhir" className="text-xs text-muted">
                      {dev.last_sync_at
                        ? formatTanggalKopdes(dev.last_sync_at, zonaWaktu)
                        : "Belum pernah sinkron"}
                    </td>
                    <td data-label="Status">
                      <StatusBadge status={dev.status} />
                    </td>
                    <td data-label="Aksi" className="text-right">
                      <div className="inline-flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingDevice(dev);
                            setDeviceForm({ kode_perangkat: dev.kode_perangkat, nama: dev.nama });
                            setModalError(null);
                            setFieldErrors({});
                            setDeviceModal(true);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1.5 text-xs font-semibold text-ink hover:bg-slate-100"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void toggleDeviceStatus(dev)}
                          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                            dev.status === "AKTIF"
                              ? "border-red-200 text-red-700 hover:bg-red-50"
                              : "border-emerald-200 text-emerald-700 hover:bg-emerald-50"
                          }`}
                        >
                          <Power className="h-3.5 w-3.5" aria-hidden="true" />
                          {dev.status === "AKTIF" ? "Nonaktif" : "Aktifkan"}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </TableRegion>
      ) : null}

      {tab === "profil" ? (
        <div className="max-w-xl rounded-2xl border border-line bg-card p-6 shadow-sm">
          {profilSuccess ? (
            <output className="mb-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              {profilSuccess}
            </output>
          ) : null}

          <form onSubmit={handleSaveProfil} className="space-y-4">
            <div className="rounded-xl bg-slate-50 p-3.5 text-xs text-muted">
              <div className="font-semibold text-ink">{kopdesDetail?.nama ?? "…"}</div>
              <div className="mt-0.5 font-mono">
                Kode: {kopdesDetail?.kode} · Slug: /{kopdesDetail?.slug}
              </div>
              <div className="mt-0.5">
                {kopdesDetail?.kab_kota_nama}, {kopdesDetail?.provinsi_nama}
              </div>
            </div>

            <div>
              <label htmlFor="p-alamat" className="mb-1 block text-xs font-semibold text-ink">
                Alamat Gerai *
              </label>
              <input
                id="p-alamat"
                required
                minLength={5}
                value={profilForm.alamat}
                onChange={(e) => setProfilForm((p) => ({ ...p, alamat: e.target.value }))}
                className="kopdes-input"
              />
            </div>

            <div>
              <label htmlFor="p-tel" className="mb-1 block text-xs font-semibold text-ink">
                Telepon
              </label>
              <input
                id="p-tel"
                type="tel"
                value={profilForm.telepon}
                onChange={(e) => setProfilForm((p) => ({ ...p, telepon: e.target.value }))}
                className="kopdes-input"
              />
            </div>

            <div>
              <label htmlFor="p-nmid" className="mb-1 block text-xs font-semibold text-ink">
                NMID QRIS Statis Koperasi
              </label>
              <input
                id="p-nmid"
                spellCheck={false}
                value={profilForm.qris_nmid}
                onChange={(e) => setProfilForm((p) => ({ ...p, qris_nmid: e.target.value }))}
                placeholder="ID1026004918273"
                className="kopdes-input font-mono"
              />
              <p className="mt-1 text-xs text-muted">
                Unggah berkas gambar QRIS statis akan diaktifkan pada <strong>Phase 2</strong>.
              </p>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-brand px-5 py-2 text-sm font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
              >
                {saving ? "Menyimpan…" : "Simpan Profil"}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {/* Modal Kasir */}
      <ModalDialog
        open={kasirModal}
        onClose={() => setKasirModal(false)}
        title={editingKasir ? `Edit Kasir @${editingKasir.username}` : "Tambah Akun Kasir"}
        description={
          editingKasir
            ? "Perbarui identitas dasar kasir."
            : "Kosongkan kata sandi untuk membuat kata sandi sementara otomatis."
        }
      >
        {modalError ? (
          <div
            role="alert"
            className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800"
          >
            {modalError}
          </div>
        ) : null}
        <form onSubmit={handleSaveKasir} className="space-y-4">
          <div>
            <label htmlFor="ksr-nama" className="mb-1 block text-xs font-semibold text-ink">
              Nama Lengkap *
            </label>
            <input
              id="ksr-nama"
              required
              value={kasirForm.nama}
              onChange={(e) => setKasirForm((p) => ({ ...p, nama: e.target.value }))}
              className="kopdes-input"
            />
          </div>
          <div>
            <label htmlFor="ksr-uname" className="mb-1 block text-xs font-semibold text-ink">
              Username *
            </label>
            <input
              id="ksr-uname"
              required
              disabled={Boolean(editingKasir)}
              spellCheck={false}
              autoCapitalize="none"
              value={kasirForm.username}
              onChange={(e) =>
                setKasirForm((p) => ({ ...p, username: e.target.value.toLowerCase() }))
              }
              aria-invalid={fieldErrors.username ? "true" : "false"}
              className="kopdes-input font-mono"
            />
            {fieldErrors.username ? (
              <p className="mt-1 text-xs text-red-700">{fieldErrors.username}</p>
            ) : null}
          </div>
          <div>
            <label htmlFor="ksr-hp" className="mb-1 block text-xs font-semibold text-ink">
              No. HP (Opsional)
            </label>
            <input
              id="ksr-hp"
              type="tel"
              value={kasirForm.no_hp}
              onChange={(e) => setKasirForm((p) => ({ ...p, no_hp: e.target.value }))}
              className="kopdes-input"
            />
          </div>
          {!editingKasir ? (
            <div>
              <label htmlFor="ksr-pw" className="mb-1 block text-xs font-semibold text-ink">
                Kata Sandi Awal (Opsional)
              </label>
              <input
                id="ksr-pw"
                type="password"
                autoComplete="new-password"
                value={kasirForm.password}
                onChange={(e) => setKasirForm((p) => ({ ...p, password: e.target.value }))}
                placeholder="Kosongkan = generate otomatis"
                className="kopdes-input"
              />
            </div>
          ) : null}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setKasirModal(false)}
              className="rounded-xl border border-line px-4 py-2 text-sm font-semibold text-ink hover:bg-slate-100"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-brand px-5 py-2 text-sm font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
            >
              {saving ? "Menyimpan…" : "Simpan"}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Modal Perangkat POS */}
      <ModalDialog
        open={deviceModal}
        onClose={() => setDeviceModal(false)}
        title={
          editingDevice ? `Edit Perangkat ${editingDevice.kode_perangkat}` : "Daftarkan Tablet POS"
        }
        description="Kode perangkat menjadi bagian nomor transaksi offline (BR-16) agar tidak bentrok antar tablet."
      >
        {modalError ? (
          <div
            role="alert"
            className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800"
          >
            {modalError}
          </div>
        ) : null}
        <form onSubmit={handleSaveDevice} className="space-y-4">
          <div>
            <label htmlFor="dev-kode" className="mb-1 block text-xs font-semibold text-ink">
              Kode Perangkat *
            </label>
            <input
              id="dev-kode"
              required
              disabled={Boolean(editingDevice)}
              spellCheck={false}
              value={deviceForm.kode_perangkat}
              onChange={(e) =>
                setDeviceForm((p) => ({
                  ...p,
                  kode_perangkat: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""),
                }))
              }
              placeholder="mis. TAB03"
              aria-invalid={fieldErrors.kode_perangkat ? "true" : "false"}
              className="kopdes-input font-mono uppercase"
            />
            {fieldErrors.kode_perangkat ? (
              <p className="mt-1 text-xs text-red-700">{fieldErrors.kode_perangkat}</p>
            ) : null}
          </div>
          <div>
            <label htmlFor="dev-nama" className="mb-1 block text-xs font-semibold text-ink">
              Nama Perangkat *
            </label>
            <input
              id="dev-nama"
              required
              value={deviceForm.nama}
              onChange={(e) => setDeviceForm((p) => ({ ...p, nama: e.target.value }))}
              placeholder="Tablet Kasir Meja 3"
              className="kopdes-input"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setDeviceModal(false)}
              className="rounded-xl border border-line px-4 py-2 text-sm font-semibold text-ink hover:bg-slate-100"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-brand px-5 py-2 text-sm font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
            >
              {saving ? "Menyimpan…" : "Simpan"}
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

export default function PengurusPenggunaPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-canvas text-sm text-muted">
          Memuat…
        </div>
      }
    >
      <PengurusPenggunaContent />
    </Suspense>
  );
}
