"use client";

import type { EntityStatus } from "@kopdes/shared/enums";
import { formatTanggalKopdes } from "@kopdes/shared/format";
import {
  AlertCircle,
  CheckCircle2,
  ImagePlus,
  KeyRound,
  Pencil,
  Plus,
  Power,
  QrCode,
  ShieldCheck,
  Tablet,
  Upload,
  Users,
} from "lucide-react";
import { useSearchParams } from "next/navigation";
import { type FormEvent, Suspense, useCallback, useEffect, useRef, useState } from "react";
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

  // Profil Kopdes terbatas & QRIS statis
  const [kopdesDetail, setKopdesDetail] = useState<KopdesDto | null>(null);
  const [profilForm, setProfilForm] = useState({ alamat: "", telepon: "", qris_nmid: "" });
  const [profilSuccess, setProfilSuccess] = useState<string | null>(null);
  const [qrisFile, setQrisFile] = useState<File | null>(null);
  const [qrisLocalPreview, setQrisLocalPreview] = useState<string | null>(null);
  const [uploadingQris, setUploadingQris] = useState(false);
  const [qrisError, setQrisError] = useState<string | null>(null);
  const [qrisSuccess, setQrisSuccess] = useState<string | null>(null);
  const qrisInputRef = useRef<HTMLInputElement | null>(null);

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

  useEffect(() => {
    return () => {
      if (qrisLocalPreview) {
        URL.revokeObjectURL(qrisLocalPreview);
      }
    };
  }, [qrisLocalPreview]);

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
      const res = await apiRequest<KopdesDto>(`/kopdes/${user.kopdes_id}`, {
        method: "PATCH",
        body: {
          alamat: profilForm.alamat.trim(),
          telepon: profilForm.telepon.trim() || null,
          qris_nmid: profilForm.qris_nmid.trim() || null,
        },
      });
      setKopdesDetail(res.data);
      setProfilSuccess("Profil Kopdes berhasil diperbarui.");
    } catch (err) {
      setPageError(err instanceof ApiClientError ? err.message : "Gagal memperbarui profil.");
    } finally {
      setSaving(false);
    }
  };

  const handleSelectQrisFile = (file: File | null) => {
    setQrisError(null);
    setQrisSuccess(null);
    if (qrisLocalPreview) {
      URL.revokeObjectURL(qrisLocalPreview);
      setQrisLocalPreview(null);
    }
    if (!file) {
      setQrisFile(null);
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setQrisError("Ukuran berkas QRIS melebihi batas maksimal 5 MB.");
      setQrisFile(null);
      return;
    }
    setQrisFile(file);
    setQrisLocalPreview(URL.createObjectURL(file));
  };

  const handleUploadQris = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!user?.kopdes_id) return;
    if (!qrisFile) {
      setQrisError("Pilih berkas gambar QRIS (JPEG, PNG, atau WebP) terlebih dahulu.");
      return;
    }
    setUploadingQris(true);
    setQrisError(null);
    setQrisSuccess(null);
    try {
      const fd = new FormData();
      fd.append("file", qrisFile);
      if (profilForm.qris_nmid.trim()) {
        fd.append("qris_nmid", profilForm.qris_nmid.trim());
      }
      const res = await apiRequest<KopdesDto>(`/kopdes/${user.kopdes_id}/qris`, {
        method: "POST",
        body: fd,
      });
      setKopdesDetail(res.data);
      setQrisFile(null);
      if (qrisLocalPreview) {
        URL.revokeObjectURL(qrisLocalPreview);
        setQrisLocalPreview(null);
      }
      if (qrisInputRef.current) {
        qrisInputRef.current.value = "";
      }
      setQrisSuccess(
        "Gambar QRIS statis berhasil diverifikasi (magic bytes) dan disimpan. POS tablet akan menyinkronkan versi terbaru otomatis.",
      );
    } catch (err) {
      setQrisError(
        err instanceof ApiClientError ? err.message : "Gagal mengunggah gambar QRIS statis.",
      );
    } finally {
      setUploadingQris(false);
    }
  };

  return (
    <AppShell
      title="Kasir, Perangkat & QRIS Statis"
      subtitle={`Pengelolaan akun kasir, tablet POS, serta profil & QRIS statis untuk ${user?.kopdes?.nama ?? "Kopdes Anda"}.`}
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
            className="kopdes-btn-primary"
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
          { id: "profil" as const, label: "Profil & QRIS Statis", icon: QrCode },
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
              {item.count !== undefined ? (
                <span
                  className={`rounded-full px-2 py-0.5 font-mono text-[10px] tabular-nums ${
                    active ? "bg-[#F6F1E9]/18 text-[#F6F1E9]" : "bg-elevated text-muted"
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
          className="kopdes-alert-error mb-4 flex items-center gap-2 px-4 py-3 text-sm"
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
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void resetKasirPw(row)}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#E2CCA4] px-2.5 py-1.5 text-xs font-semibold text-[#714A10] hover:bg-[#EFE0C3]"
                        >
                          <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                          Reset Sandi
                        </button>
                        <button
                          type="button"
                          onClick={() => void toggleKasirStatus(row)}
                          className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1.5 text-xs font-semibold ${
                            row.status === "AKTIF"
                              ? "border-[#E3BFB6] text-[#8A2C1C] hover:bg-[#EED5CE]"
                              : "border-[#C2D3BE] text-[#2F4F2B] hover:bg-[#DCE7D9]"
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
                    <td data-label="Sinkron Terakhir" className="text-xs text-muted tabular-nums">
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
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void toggleDeviceStatus(dev)}
                          className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1.5 text-xs font-semibold ${
                            dev.status === "AKTIF"
                              ? "border-[#E3BFB6] text-[#8A2C1C] hover:bg-[#EED5CE]"
                              : "border-[#C2D3BE] text-[#2F4F2B] hover:bg-[#DCE7D9]"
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
        <div className="grid gap-6 lg:grid-cols-2">
          {/* Profil Terbatas Koperasi */}
          <section className="rounded-[12px] border border-line bg-card p-6">
            <h2 className="font-display text-2xl font-medium tracking-[-0.01em] text-ink">
              Profil Gerai Terbatas
            </h2>
            <p className="mt-1 text-xs text-muted">
              Pengurus dapat mengubah alamat, telepon, dan NMID QRIS Kopdes sendiri. Identitas
              wilayah &amp; kode dikelola Administrator.
            </p>

            {profilSuccess ? (
              <output className="kopdes-alert-success mt-4 flex items-center gap-2 px-3.5 py-2.5 text-sm">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                {profilSuccess}
              </output>
            ) : null}

            <form onSubmit={handleSaveProfil} className="mt-5 space-y-4">
              <div className="rounded-[10px] border border-line bg-canvas p-3.5 text-xs text-muted">
                <div className="font-semibold text-ink">{kopdesDetail?.nama ?? "…"}</div>
                <div className="mt-1 font-mono text-[11px]">
                  Kode: <span className="text-ink">{kopdesDetail?.kode}</span> · Slug:{" "}
                  <span className="text-ink">/{kopdesDetail?.slug}</span>
                </div>
                <div className="mt-0.5">
                  {kopdesDetail?.desa_kelurahan}, Kec. {kopdesDetail?.kecamatan},{" "}
                  {kopdesDetail?.kab_kota_nama}, {kopdesDetail?.provinsi_nama}
                </div>
              </div>

              <div>
                <label htmlFor="p-alamat" className="mb-1 block text-xs font-semibold text-ink">
                  Alamat Gerai *
                </label>
                <textarea
                  id="p-alamat"
                  name="alamat"
                  required
                  minLength={5}
                  rows={2}
                  autoComplete="street-address"
                  value={profilForm.alamat}
                  onChange={(e) => setProfilForm((p) => ({ ...p, alamat: e.target.value }))}
                  className="kopdes-input"
                />
              </div>

              <div>
                <label htmlFor="p-tel" className="mb-1 block text-xs font-semibold text-ink">
                  Telepon Gerai
                </label>
                <input
                  id="p-tel"
                  name="telepon"
                  type="tel"
                  autoComplete="tel"
                  value={profilForm.telepon}
                  onChange={(e) => setProfilForm((p) => ({ ...p, telepon: e.target.value }))}
                  className="kopdes-input font-mono"
                />
              </div>

              <div>
                <label htmlFor="p-nmid" className="mb-1 block text-xs font-semibold text-ink">
                  NMID QRIS Statis Koperasi
                </label>
                <input
                  id="p-nmid"
                  name="qris_nmid"
                  spellCheck={false}
                  maxLength={64}
                  value={profilForm.qris_nmid}
                  onChange={(e) => setProfilForm((p) => ({ ...p, qris_nmid: e.target.value }))}
                  placeholder="ID1026004918273"
                  className="kopdes-input font-mono"
                />
              </div>

              <div className="flex justify-end border-t border-line pt-4">
                <button type="submit" disabled={saving} className="kopdes-btn-primary">
                  {saving ? "Menyimpan…" : "Simpan Profil"}
                </button>
              </div>
            </form>
          </section>

          {/* Unggah Gambar QRIS Statis */}
          <section className="rounded-[12px] border border-line bg-card p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-2xl font-medium tracking-[-0.01em] text-ink">
                  Gambar QRIS Statis
                </h2>
                <p className="mt-1 text-xs text-muted">
                  Ditampilkan di layar Checkout QRIS tablet POS (di-cache lokal untuk mode offline).
                </p>
              </div>
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#BDD0D9] bg-[#E3ECF0] px-2 py-1 text-[10px] font-bold tracking-[0.06em] text-[#284958] uppercase">
                <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                Signed URL
              </span>
            </div>

            {qrisSuccess ? (
              <output className="kopdes-alert-success mt-4 flex items-center gap-2 px-3.5 py-2.5 text-xs leading-relaxed">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                {qrisSuccess}
              </output>
            ) : null}

            {qrisError ? (
              <div
                role="alert"
                className="kopdes-alert-error mt-4 flex items-center gap-2 px-3.5 py-2.5 text-xs leading-relaxed"
              >
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                {qrisError}
              </div>
            ) : null}

            <div className="mt-5 flex flex-col items-center justify-center rounded-[10px] border border-dashed border-line bg-canvas p-5 text-center">
              {qrisLocalPreview ? (
                <>
                  <img
                    src={qrisLocalPreview}
                    alt="Pratinjau QRIS baru"
                    className="max-h-60 rounded-[10px] border border-line bg-white p-2.5 shadow-[0_2px_8px_rgba(26,41,53,0.06)] object-contain"
                  />
                  <span className="mt-2.5 text-[11px] font-semibold text-[#714A10]">
                    Pratinjau berkas baru (belum diunggah) · {qrisFile?.name}
                  </span>
                </>
              ) : kopdesDetail?.qris_signed_url ? (
                <>
                  <img
                    src={kopdesDetail.qris_signed_url}
                    alt={`QRIS Statis ${kopdesDetail.nama}`}
                    className="max-h-60 rounded-[10px] border border-line bg-white p-2.5 shadow-[0_2px_8px_rgba(26,41,53,0.06)] object-contain"
                  />
                  <span className="mt-2.5 text-[11px] text-[#2F4F2B]">
                    QRIS aktif terpasang · NMID: {kopdesDetail.qris_nmid ?? "Belum diisi"}
                  </span>
                  <span className="mt-0.5 text-[10px] text-subtle">
                    Diakses privat via tautan bertanda tangan HMAC (TTL 5 menit).
                  </span>
                </>
              ) : (
                <div className="py-8">
                  <ImagePlus className="mx-auto h-8 w-8 text-subtle" aria-hidden="true" />
                  <p className="mt-2 text-xs font-semibold text-ink">
                    Belum ada gambar QRIS statis terunggah
                  </p>
                  <p className="mt-1 text-[11px] text-muted">
                    Unggah poster/QR merchant resmi koperasi Anda (JPEG, PNG, WebP, maks. 5 MB).
                  </p>
                </div>
              )}
            </div>

            <form onSubmit={handleUploadQris} className="mt-4 space-y-3">
              <div>
                <label htmlFor="p-qris-file" className="mb-1 block text-xs font-semibold text-ink">
                  Pilih Berkas Gambar QRIS (JPEG / PNG / WebP, ≤ 5 MB)
                </label>
                <input
                  ref={qrisInputRef}
                  id="p-qris-file"
                  name="file"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => handleSelectQrisFile(e.target.files?.[0] ?? null)}
                  className="block w-full rounded-[10px] border border-line bg-canvas p-2 text-xs text-muted file:mr-3 file:cursor-pointer file:rounded-[10px] file:border file:border-line file:bg-elevated file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-ink hover:file:bg-line"
                />
                <p className="mt-1 text-[10px] text-subtle">
                  Isi berkas divalidasi via <em>magic bytes</em> &amp; SHA-256 checksum di luar
                  webroot. Tidak diekspos ke web publik.
                </p>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                {qrisFile ? (
                  <button
                    type="button"
                    onClick={() => {
                      handleSelectQrisFile(null);
                      if (qrisInputRef.current) qrisInputRef.current.value = "";
                    }}
                    className="kopdes-btn-ghost"
                  >
                    Batalkan Pilihan
                  </button>
                ) : null}
                <button
                  type="submit"
                  disabled={uploadingQris || !qrisFile}
                  className="kopdes-btn-primary"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  {uploadingQris
                    ? "Mengunggah…"
                    : kopdesDetail?.qris_has_image
                      ? "Ganti Gambar QRIS"
                      : "Unggah QRIS Statis"}
                </button>
              </div>
            </form>
          </section>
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
          <div role="alert" className="kopdes-alert-error mb-4 p-3 text-sm">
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
              <p className="mt-1 text-xs text-[#8A2C1C]">{fieldErrors.username}</p>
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
              className="kopdes-input font-mono"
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
          <div className="flex justify-end gap-2 border-t border-line pt-4">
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
        title={
          editingDevice ? `Edit Perangkat ${editingDevice.kode_perangkat}` : "Daftarkan Tablet POS"
        }
        description="Kode perangkat menjadi bagian nomor transaksi offline agar tidak bentrok antar tablet."
      >
        {modalError ? (
          <div role="alert" className="kopdes-alert-error mb-4 p-3 text-sm">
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
              <p className="mt-1 text-xs text-[#8A2C1C]">{fieldErrors.kode_perangkat}</p>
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
          <div className="flex justify-end gap-2 border-t border-line pt-4">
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
          Memuat halaman…
        </div>
      }
    >
      <PengurusPenggunaContent />
    </Suspense>
  );
}
