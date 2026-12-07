"use client";

import {
  STATUS_ANOMALI_VALUES,
  type StatusAnomali,
  TINGKAT_KEPARAHAN_VALUES,
  type TingkatKeparahan,
} from "@kopdes/shared/enums";
import { ArrowRight, Clock } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { AppShell } from "../../../components/AppShell.tsx";
import {
  DisclaimerBanner,
  JENIS_ANOMALI_LABELS,
  KeparahanBadge,
  StatusAnomaliBadge,
} from "../../../components/Badges.tsx";
import { TableRegion } from "../../../components/TableRegion.tsx";
import { apiRequest } from "../../../lib/api.ts";
import type { AnomaliDto, AnomaliRingkasanDto, KopdesDto } from "../../../lib/types.ts";

const TABS = [
  { key: "ALL", label: "Semua" },
  { key: "HARGA", label: "Harga" },
  { key: "ANGGARAN", label: "Anggaran" },
  { key: "STOK", label: "Stok" },
  { key: "BUKTI", label: "Bukti" },
  { key: "OVERRIDE", label: "Override" },
] as const;

export default function PemerintahAnomaliPage() {
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("ALL");
  const [keparahan, setKeparahan] = useState<"" | TingkatKeparahan>("");
  const [status, setStatus] = useState<"" | StatusAnomali>("");
  const [kopdesId, setKopdesId] = useState("");
  const [kopdesList, setKopdesList] = useState<KopdesDto[]>([]);
  const [summary, setSummary] = useState<AnomaliRingkasanDto | null>(null);
  const [rows, setRows] = useState<AnomaliDto[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void (async () => {
      try {
        const [kRes, sRes] = await Promise.all([
          apiRequest<KopdesDto[]>("/kopdes?limit=100"),
          apiRequest<AnomaliRingkasanDto>("/anomali/ringkasan"),
        ]);
        setKopdesList(kRes.data);
        setSummary(sRes.data);
      } catch {
        // ignore
      }
    })();
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const sp = new URLSearchParams({ tab, limit: "50" });
      if (keparahan) sp.set("keparahan", keparahan);
      if (status) sp.set("status", status);
      if (kopdesId) sp.set("kopdes_id", kopdesId);
      const res = await apiRequest<AnomaliDto[]>(`/anomali?${sp.toString()}`);
      setRows(res.data);
    } finally {
      setLoading(false);
    }
  }, [tab, keparahan, status, kopdesId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  return (
    <AppShell
      title="Deteksi & Investigasi Anomali"
      subtitle="Pusat temuan otomatis lintas kategori (Harga, Anggaran, Stok, Bukti, Override) dalam wilayah kewenangan Anda."
    >
      <div className="mb-5">
        <DisclaimerBanner />
      </div>

      {/* Single-row scrollable accessible tablist */}
      <div
        role="tablist"
        aria-label="Tab kategori anomali"
        className="mb-5 flex gap-1 overflow-x-auto border-b border-line"
      >
        {TABS.map((t) => {
          const countVal = summary?.by_tab[t.key] ?? null;
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={tab === t.key}
              onClick={() => setTab(t.key)}
              className={`relative flex shrink-0 cursor-pointer items-center gap-1.5 px-4 py-2.5 text-sm font-medium ${
                tab === t.key ? "text-ink" : "text-muted hover:text-ink"
              }`}
            >
              {t.label}
              {countVal !== null ? (
                <span className="rounded-full bg-elevated px-2 py-0.5 font-mono text-[10px] tabular-nums text-muted">
                  {countVal}
                </span>
              ) : null}
              {tab === t.key ? (
                <span className="absolute right-0 bottom-0 left-0 border-b-[2.5px] border-brand" />
              ) : null}
            </button>
          );
        })}
      </div>

      {/* Filters */}
      <div className="mb-5 grid gap-3 rounded-[10px] border border-line bg-card p-4 sm:grid-cols-3">
        <div>
          <label htmlFor="anm-kopdes" className="mb-1 block text-[11px] font-semibold text-muted">
            Kopdes
          </label>
          <select
            id="anm-kopdes"
            value={kopdesId}
            onChange={(e) => setKopdesId(e.target.value)}
            className="kopdes-input w-full text-xs"
          >
            <option value="">Semua Kopdes Wilayah</option>
            {kopdesList.map((k) => (
              <option key={k.id} value={k.id}>
                {k.kode} — {k.nama}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="anm-sev" className="mb-1 block text-[11px] font-semibold text-muted">
            Keparahan
          </label>
          <select
            id="anm-sev"
            value={keparahan}
            onChange={(e) => setKeparahan(e.target.value as "" | TingkatKeparahan)}
            className="kopdes-input w-full text-xs"
          >
            <option value="">Semua Keparahan</option>
            {TINGKAT_KEPARAHAN_VALUES.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="anm-stat" className="mb-1 block text-[11px] font-semibold text-muted">
            Status Investigasi
          </label>
          <select
            id="anm-stat"
            value={status}
            onChange={(e) => setStatus(e.target.value as "" | StatusAnomali)}
            className="kopdes-input w-full text-xs"
          >
            <option value="">Semua Status</option>
            {STATUS_ANOMALI_VALUES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
      </div>

      <TableRegion labelledBy="gov-anomali-caption">
        <table className="kopdes-table">
          <caption id="gov-anomali-caption" className="visually-hidden">
            Daftar temuan anomali terpadu
          </caption>
          <thead>
            <tr>
              <th>Waktu &amp; Kopdes</th>
              <th>Jenis &amp; Temuan</th>
              <th>Keparahan</th>
              <th>Status</th>
              <th>Tindak Lanjut</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={5} className="py-10 text-center text-xs text-muted">
                  Memuat daftar anomali…
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-10 text-center text-xs text-muted">
                  Tidak ada temuan anomali pada filter ini.
                </td>
              </tr>
            ) : (
              rows.map((a) => (
                <tr key={a.id}>
                  <td data-label="Kopdes">
                    <div className="font-semibold text-ink">{a.kopdes_nama}</div>
                    <div className="font-mono text-[10px] text-subtle">
                      {a.kab_kota_nama} · {new Date(a.waktu_deteksi).toLocaleString("id-ID")}
                    </div>
                  </td>
                  <td data-label="Temuan">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-[11px] font-semibold text-muted">
                        {JENIS_ANOMALI_LABELS[a.jenis]}
                      </span>
                      {a.keandalan_rendah ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-[#E2CCA4] bg-[#F7ECD9] px-2 py-0.5 text-[10px] font-semibold text-[#714A10]">
                          <Clock className="h-2.5 w-2.5" aria-hidden="true" /> Keandalan Rendah
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-0.5 text-sm font-medium text-ink">{a.judul}</div>
                  </td>
                  <td data-label="Keparahan">
                    <KeparahanBadge keparahan={a.keparahan} />
                  </td>
                  <td data-label="Status">
                    <StatusAnomaliBadge status={a.status} />
                  </td>
                  <td data-label="Aksi">
                    <Link
                      href={`/pemerintah/anomali/${a.id}`}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-brand hover:underline"
                    >
                      Investigasi <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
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
