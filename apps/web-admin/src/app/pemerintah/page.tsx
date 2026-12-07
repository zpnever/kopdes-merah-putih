"use client";

import { SCOPE_LEVEL_LABELS } from "@kopdes/ui/tokens";
import { Building2, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { AppShell } from "../../components/AppShell.tsx";
import { StatusBadge } from "../../components/Badges.tsx";
import { TableRegion } from "../../components/TableRegion.tsx";
import { apiRequest } from "../../lib/api.ts";
import { useAuth } from "../../lib/auth-context.tsx";
import type { KopdesDto } from "../../lib/types.ts";

export default function PemerintahHomePage() {
  const { user } = useAuth();
  const [kopdes, setKopdes] = useState<KopdesDto[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void (async () => {
      try {
        const res = await apiRequest<KopdesDto[]>("/kopdes?limit=50");
        setKopdes(res.data);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const scopeText =
    user?.scope_level === "NASIONAL"
      ? "Seluruh Indonesia (Nasional)"
      : user?.scope_level
        ? `${SCOPE_LEVEL_LABELS[user.scope_level]} · Kode ${user.scope_region_code}`
        : "—";

  return (
    <AppShell
      title="Dashboard Pengawasan Pemerintah"
      subtitle={`Cakupan wilayah aktif: ${scopeText}. Modul monitoring anggaran, verifikasi bukti, anomali & kepatuhan akan aktif pada Phase 4.`}
    >
      <div className="mb-6 grid gap-4 sm:grid-cols-2">
        <div className="rounded-2xl border border-line bg-card p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-muted">Kopdes dalam Wilayah Anda</span>
            <Building2 className="h-5 w-5 text-brand" aria-hidden="true" />
          </div>
          <div className="mt-2 text-3xl font-bold tabular-nums text-ink">
            {loading ? "…" : kopdes.length}
          </div>
        </div>
        <div className="rounded-2xl border border-line bg-card p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-muted">Instansi</span>
            <ShieldCheck className="h-5 w-5 text-[#1D4ED8]" aria-hidden="true" />
          </div>
          <div className="mt-2 text-base font-semibold text-ink">
            {user?.instansi ?? "Pemerintah / Dinas Koperasi"}
          </div>
          {user?.no_surat_tugas ? (
            <p className="mt-1 text-xs text-muted">No. Surat Tugas: {user.no_surat_tugas}</p>
          ) : null}
        </div>
      </div>

      {/* Daftar Kopdes dalam wilayah sebagai bukti live region-scoping BR-14 */}
      <TableRegion labelledBy="gov-kopdes-caption">
        <table className="kopdes-table">
          <caption id="gov-kopdes-caption" className="visually-hidden">
            Daftar Kopdes dalam wilayah pengawasan Anda
          </caption>
          <thead>
            <tr>
              <th>Nama Kopdes</th>
              <th>Kode</th>
              <th>Kab/Kota</th>
              <th>Provinsi</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={5} className="text-center text-muted">
                  Memuat data Kopdes…
                </td>
              </tr>
            ) : kopdes.length === 0 ? (
              <tr>
                <td colSpan={5} className="text-center text-muted">
                  Belum ada Kopdes terdaftar pada wilayah kewenangan Anda.
                </td>
              </tr>
            ) : (
              kopdes.map((k) => (
                <tr key={k.id}>
                  <th scope="row">{k.nama}</th>
                  <td data-label="Kode" className="font-mono text-xs tabular-nums">
                    {k.kode}
                  </td>
                  <td data-label="Kab/Kota">{k.kab_kota_nama}</td>
                  <td data-label="Provinsi">{k.provinsi_nama}</td>
                  <td data-label="Status">
                    <StatusBadge status={k.status} />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </TableRegion>
    </AppShell>
  );
}
