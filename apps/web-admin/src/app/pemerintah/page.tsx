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
      eyebrow={`Pengawasan Pemerintah · ${scopeText}`}
      title="Dashboard Wilayah"
      subtitle="Daftar koperasi yang berada di bawah kewenangan wilayah Anda (BR-14). Monitoring anggaran, verifikasi bukti, anomali & kepatuhan aktif di Phase 4."
      bannerImage="/images/hero-malam-bromo.jpg"
    >
      <div className="mb-7 grid gap-px border border-white/10 bg-white/10 sm:grid-cols-2">
        <div className="bg-card p-6">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold tracking-[0.14em] text-muted uppercase">
              Kopdes dalam Wilayah
            </span>
            <Building2 className="h-4 w-4 text-brand" aria-hidden="true" />
          </div>
          <div className="font-display mt-3 text-6xl font-extrabold tabular-nums text-white">
            {loading ? "—" : String(kopdes.length).padStart(2, "0")}
          </div>
        </div>
        <div className="bg-card p-6">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold tracking-[0.14em] text-muted uppercase">
              Instansi Penugasan
            </span>
            <ShieldCheck className="h-4 w-4 text-[#60A5FA]" aria-hidden="true" />
          </div>
          <div className="font-display mt-4 text-3xl font-bold text-white uppercase">
            {user?.instansi ?? "Pemerintah / Dinas Koperasi"}
          </div>
          {user?.no_surat_tugas ? (
            <p className="mt-1.5 font-mono text-xs text-muted">
              No. Surat Tugas: {user.no_surat_tugas}
            </p>
          ) : null}
        </div>
      </div>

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
                <td colSpan={5} className="py-10 text-center text-xs text-muted">
                  Memuat data Kopdes…
                </td>
              </tr>
            ) : kopdes.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-10 text-center text-xs text-muted">
                  Belum ada Kopdes terdaftar pada wilayah kewenangan Anda.
                </td>
              </tr>
            ) : (
              kopdes.map((k) => (
                <tr key={k.id}>
                  <th scope="row">
                    <div>{k.nama}</div>
                    <div className="text-xs font-normal text-muted">
                      {k.desa_kelurahan}, Kec. {k.kecamatan}
                    </div>
                  </th>
                  <td data-label="Kode" className="font-mono text-xs tabular-nums text-white/85">
                    {k.kode}
                  </td>
                  <td data-label="Kab/Kota" className="text-slate-200">
                    {k.kab_kota_nama}
                  </td>
                  <td data-label="Provinsi" className="text-muted">
                    {k.provinsi_nama}
                  </td>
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
