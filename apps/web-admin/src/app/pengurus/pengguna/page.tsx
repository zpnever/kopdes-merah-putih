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
const LABEL_CLS = "mb-1.5 block text-[11px] font-bold tracking-[0.12em] text-white/80 uppercase";

function PengurusPenggunaContent() {
  const { user } = useAuth();
  const searchParams = useSearchParams();
  const initialTab = (searchParams.get("tab") as ActiveTab | null) ?? "kasir";
  const [tab, setTab] = useState<ActiveTab>(
    initialTab === "perangkat" || initialTab === "profil" ? initialTab : "kasir",
  );

  const [kasirList, setKasirList] = useState<UserDto[]>([]);
  const [loadingKasir, setLoadingKasir] = useState(true);
  const [kasirModal, setKasirModal] = useState(false);
  const [editingKasir, setEditingKasir] = useState<UserDto | null>(null);
  const [kasirForm, setKasirForm] = useState({ nama: "", username: "", no_hp: "", password: "" });

  const [devices, setDevices] = useState<PerangkatPosDto[]>([]);
  const [loadingDevices, setLoadingDevices] = useState(true);
  const [deviceModal, setDeviceModal] = useState(false);
  const [editingDevice, setEditingDevice] = useState<PerangkatPosDto | null>(null);
  const [deviceForm, setDeviceForm] = useState({ kode_perangkat: "", nama: "" });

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
            title: "Akun Kasir Dibuat",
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
        title: "Sandi Kasir Direset",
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
      eyebrow={`02 · UC-15 · ${user?.kopdes?.kode ?? "KOPDES"}`}
      title="Kasir, Perangkat & Profil"
      subtitle={`Pengelolaan akun kasir dan tablet POS untuk ${user?.kopdes?.nama ?? "Kopdes Anda"}.`}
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
            className="kopdes-btn-primary"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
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
            className="kopdes-btn-primary"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Daftar Perangkat
          </button>
        ) : null
      }
    >
      {/* Editorial Underline Tabs (mengikuti gaya navbar _ (32).jpeg) */}
      <div
        role="tablist"
        aria-label="Submenu pengelolaan Kopdes"
        className="mb-6 flex flex-wrap gap-6 border-b border-white/10"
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
              className={`relative inline-flex cursor-pointer items-center gap-2 pb-3 text-[11px] font-bold tracking-[0.14em] uppercase transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                active ? "text-white" : "text-muted hover:text-white/85"
              }`}
            >
              <Icon className={`h-3.5 w-3.5 ${active ? "text-brand" : ""}`} aria-hidden="true" />
              {item.label}
              {item.count !== undefined ? (
                <span className="font-mono text-[10px] tabular-nums text-subtle">
                  [{String(item.count).padStart(2, "0")}]
                </span>
              ) : null}
              {active ? (
                <span
                  className="absolute bottom-[-1px] left-0 h-[2px] w-full bg-brand"
                  aria-hidden="true"
                />
              ) : null}
            </button>
          );
        })}
      </div>

      {pageError ? (
        <div
          role="alert"
          className="mb-4 flex items-center gap-2 rounded-[2px] border border-[#F87171]/35 bg-[#EF4444]/12 px-4 py-3 text-xs text-[#FECACA]"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-[#F87171]" aria-hidden="true" />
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
                  <td colSpan={5} className="py-12 text-center text-xs text-muted">
                    Memuat akun kasir…
                  </td>
                </tr>
              ) : kasirList.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-xs text-muted">
                    Belum ada akun kasir terdaftar.
                  </td>
                </tr>
              ) : (
                kasirList.map((row) => (
                  <tr key={row.id}>
                    <th scope="row" className="text-white">
                      {row.nama}
                    </th>
                    <td data-label="Username" className="font-mono text-xs text-subtle">
                      @{row.username}
                    </td>
                    <td data-label="No. HP" className="font-mono text-xs tabular-nums text-muted">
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
                          className="kopdes-btn-ghost"
                        >
                          <Pencil className="h-3 w-3" aria-hidden="true" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void resetKasirPw(row)}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-[2px] border border-[#FBBF24]/30 px-2.5 py-1.5 text-xs font-semibold text-[#FCD34D] hover:bg-[#F59E0B]/12"
                        >
                          <KeyRound className="h-3 w-3" aria-hidden="true" />
                          Reset
                        </button>
                        <button
                          type="button"
                          onClick={() => void toggleKasirStatus(row)}
                          className={`inline-flex cursor-pointer items-center gap-1 rounded-[2px] border px-2.5 py-1.5 text-xs font-semibold ${
                            row.status === "AKTIF"
                              ? "border-[#F87171]/30 text-[#FCA5A5] hover:bg-[#EF4444]/12"
                              : "border-[#4ADE80]/30 text-[#86EFAC] hover:bg-[#22C55E]/12"
                          }`}
                        >
                          <Power className="h-3 w-3" aria-hidden="true" />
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
                  <td colSpan={5} className="py-12 text-center text-xs text-muted">
                    Memuat perangkat POS…
                  </td>
                </tr>
              ) : devices.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-xs text-muted">
                    Belum ada tablet POS terdaftar.
                  </td>
                </tr>
              ) : (
                devices.map((dev) => (
                  <tr key={dev.id}>
                    <th scope="row" className="font-mono text-xs tabular-nums text-white">
                      {dev.kode_perangkat}
                    </th>
                    <td data-label="Nama Tablet" className="text-slate-200">
                      {dev.nama}
                    </td>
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
                          className="kopdes-btn-ghost"
                        >
                          <Pencil className="h-3 w-3" aria-hidden="true" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void toggleDeviceStatus(dev)}
                          className={`inline-flex cursor-pointer items-center gap-1 rounded-[2px] border px-2.5 py-1.5 text-xs font-semibold ${
                            dev.status === "AKTIF"
                              ? "border-[#F87171]/30 text-[#FCA5A5] hover:bg-[#EF4444]/12"
                              : "border-[#4ADE80]/30 text-[#86EFAC] hover:bg-[#22C55E]/12"
                          }`}
                        >
                          <Power className="h-3 w-3" aria-hidden="true" />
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
        <div className="relative max-w-xl rounded-[2px] border border-white/10 bg-card p-6">
          <span className="absolute left-0 top-0 h-[2px] w-16 bg-brand" aria-hidden="true" />

          {profilSuccess ? (
            <output className="mb-4 flex items-center gap-2 rounded-[2px] border border-[#4ADE80]/30 bg-[#22C55E]/10 px-3.5 py-2.5 text-xs text-[#BBF7D0]">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#4ADE80]" aria-hidden="true" />
              {profilSuccess}
            </output>
          ) : null}

          <form onSubmit={handleSaveProfil} className="space-y-4">
            <div className="rounded-[2px] border border-white/10 bg-[#0c1218] p-4 text-xs text-muted">
              <div className="font-display text-xl font-bold text-white uppercase">
                {kopdesDetail?.nama ?? "…"}
              </div>
              <div className="mt-1 font-mono text-[11px]">
                Kode: <span className="text-white">{kopdesDetail?.kode}</span> · Slug:{" "}
                <span className="text-white">/{kopdesDetail?.slug}</span>
              </div>
              <div className="mt-0.5">
                {kopdesDetail?.kab_kota_nama}, {kopdesDetail?.provinsi_nama}
              </div>
            </div>

            <div>
              <label htmlFor="p-alamat" className={LABEL_CLS}>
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
              <label htmlFor="p-tel" className={LABEL_CLS}>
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
              <label htmlFor="p-nmid" className={LABEL_CLS}>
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
              <p className="mt-1.5 text-xs text-subtle">
                Unggah berkas gambar QRIS statis akan diaktifkan pada{" "}
                <strong className="text-muted">Phase 2</strong>.
              </p>
            </div>

            <div className="flex justify-end border-t border-white/10 pt-4">
              <button type="submit" disabled={saving} className="kopdes-btn-primary">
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
        title={editingKasir ? `Edit @${editingKasir.username}` : "Tambah Akun Kasir"}
        description={
          editingKasir
            ? "Perbarui identitas dasar kasir."
            : "Kosongkan kata sandi untuk membuat kata sandi sementara otomatis."
        }
      >
        {modalError ? (
          <div
            role="alert"
            className="mb-4 rounded-[2px] border border-[#F87171]/35 bg-[#EF4444]/12 p-3 text-xs text-[#FECACA]"
          >
            {modalError}
          </div>
        ) : null}
        <form onSubmit={handleSaveKasir} className="space-y-4">
          <div>
            <label htmlFor="ksr-nama" className={LABEL_CLS}>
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
            <label htmlFor="ksr-uname" className={LABEL_CLS}>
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
              <p className="mt-1 text-xs text-[#F87171]">{fieldErrors.username}</p>
            ) : null}
          </div>
          <div>
            <label htmlFor="ksr-hp" className={LABEL_CLS}>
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
              <label htmlFor="ksr-pw" className={LABEL_CLS}>
                Kata Sandi Awal (Opsional)
              </label>
              <input
                id="ksr-pw"
                type="password"
                autoComplete="new-password"
                value={kasirForm.password}
                onChange={(e) => setKasirForm((p) => ({ ...p, password: e.target.value }))}
                placeholder="Kosongkan = auto-generate"
                className="kopdes-input"
              />
            </div>
          ) : null}
          <div className="flex justify-end gap-2 border-t border-white/10 pt-4">
            <button type="button" onClick={() => setKasirModal(false)} className="kopdes-btn-ghost">
              Batal
            </button>
            <button type="submit" disabled={saving} className="kopdes-btn-primary">
              {saving ? "Menyimpan…" : "Simpan"}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Modal Perangkat POS */}
      <ModalDialog
        open={deviceModal}
        onClose={() => setDeviceModal(false)}
        title={editingDevice ? `Edit ${editingDevice.kode_perangkat}` : "Daftarkan Tablet POS"}
        description="Kode perangkat menjadi bagian nomor transaksi offline (BR-16) agar tidak bentrok antar tablet."
      >
        {modalError ? (
          <div
            role="alert"
            className="mb-4 rounded-[2px] border border-[#F87171]/35 bg-[#EF4444]/12 p-3 text-xs text-[#FECACA]"
          >
            {modalError}
          </div>
        ) : null}
        <form onSubmit={handleSaveDevice} className="space-y-4">
          <div>
            <label htmlFor="dev-kode" className={LABEL_CLS}>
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
              <p className="mt-1 text-xs text-[#F87171]">{fieldErrors.kode_perangkat}</p>
            ) : null}
          </div>
          <div>
            <label htmlFor="dev-nama" className={LABEL_CLS}>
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
          <div className="flex justify-end gap-2 border-t border-white/10 pt-4">
            <button
              type="button"
              onClick={() => setDeviceModal(false)}
              className="kopdes-btn-ghost"
            >
              Batal
            </button>
            <button type="submit" disabled={saving} className="kopdes-btn-primary">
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
        <div className="flex min-h-dvh items-center justify-center bg-canvas text-xs tracking-[0.14em] text-muted uppercase">
          Memuat…
        </div>
      }
    >
      <PengurusPenggunaContent />
    </Suspense>
  );
}
