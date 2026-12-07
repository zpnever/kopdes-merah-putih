"use client";

import { KATEGORI_PENGELUARAN_VALUES, type KategoriPengeluaran } from "@kopdes/shared/enums";
import { formatRupiah } from "@kopdes/shared/format";
import { CheckCircle2, Lock, Save } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { AppShell } from "../../../components/AppShell.tsx";
import {
  KATEGORI_PENGELUARAN_LABELS,
  getCurrentPeriodeClient,
} from "../../../components/Badges.tsx";
import { ApiClientError, apiRequest } from "../../../lib/api.ts";
import type { RabPeriodeDto } from "../../../lib/types.ts";

export default function PengurusRabPage() {
  const [periode, setPeriode] = useState(getCurrentPeriodeClient);
  const [rab, setRab] = useState<RabPeriodeDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [values, setValues] = useState<
    Record<KategoriPengeluaran, { nominal: string; catatan: string }>
  >({
    PEMBELIAN_BARANG: { nominal: "0", catatan: "" },
    OPERASIONAL: { nominal: "0", catatan: "" },
    TRANSPORTASI: { nominal: "0", catatan: "" },
    GAJI: { nominal: "0", catatan: "" },
    LAIN_LAIN: { nominal: "0", catatan: "" },
  });

  const loadRab = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<RabPeriodeDto>(`/keuangan/rab?periode=${periode}`);
      setRab(res.data);
      const next = {
        PEMBELIAN_BARANG: { nominal: "0", catatan: "" },
        OPERASIONAL: { nominal: "0", catatan: "" },
        TRANSPORTASI: { nominal: "0", catatan: "" },
        GAJI: { nominal: "0", catatan: "" },
        LAIN_LAIN: { nominal: "0", catatan: "" },
      };
      for (const item of res.data.items) {
        next[item.kategori] = {
          nominal: String(item.nominal),
          catatan: item.catatan ?? "",
        };
      }
      setValues(next);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Gagal memuat data RAB.");
    } finally {
      setLoading(false);
    }
  }, [periode]);

  useEffect(() => {
    void loadRab();
  }, [loadRab]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSuccessMsg(null);
    try {
      await apiRequest("/keuangan/rab", {
        method: "PUT",
        body: {
          periode,
          items: KATEGORI_PENGELUARAN_VALUES.map((k) => ({
            kategori: k,
            nominal: Math.max(0, Number(values[k].nominal || 0)),
            catatan: values[k].catatan.trim() || null,
          })),
        },
      });
      setSuccessMsg(`Draf RAB periode ${periode} berhasil disimpan.`);
      await loadRab();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Gagal menyimpan draf RAB.");
    } finally {
      setSaving(false);
    }
  };

  const totalDraft = KATEGORI_PENGELUARAN_VALUES.reduce(
    (sum, k) => sum + Math.max(0, Number(values[k].nominal || 0)),
    0,
  );

  return (
    <AppShell
      title="Rencana Anggaran Biaya (RAB)"
      subtitle="Susun draf RAB bulanan per kategori. Setelah disetujui dan dikunci oleh Pemerintah, draf tidak dapat diubah."
      actions={
        <div className="flex items-center gap-2">
          <label htmlFor="rab-periode" className="font-mono text-xs text-muted">
            Periode:
          </label>
          <input
            id="rab-periode"
            type="month"
            value={periode}
            onChange={(e) => {
              setPeriode(e.target.value);
              setSuccessMsg(null);
            }}
            className="kopdes-input bg-card font-mono text-xs"
          />
        </div>
      }
    >
      {error ? (
        <div
          role="alert"
          className="mb-4 rounded-[10px] border border-[#E3BFB6] bg-[#F5E2DD] px-4 py-3 text-sm text-[#8A2C1C]"
        >
          {error}
        </div>
      ) : null}
      {successMsg ? (
        <output className="mb-4 flex items-center gap-2 rounded-[10px] border border-[#C2D3BE] bg-[#E6EDE4] px-4 py-3 text-sm text-[#2F4F2B]">
          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
          {successMsg}
        </output>
      ) : null}

      {/* Status Header */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-[12px] border border-line bg-card p-5">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs text-muted">Status RAB {periode}</span>
            {rab?.terkunci ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-[#BDD0D9] bg-[#E3ECF0] px-2.5 py-0.5 text-xs font-semibold text-[#284958]">
                <Lock className="h-3 w-3" aria-hidden="true" />
                Dikunci Pemerintah
              </span>
            ) : (
              <span className="inline-flex items-center rounded-full border border-[#E2CCA4] bg-[#F7ECD9] px-2.5 py-0.5 text-xs font-semibold text-[#714A10]">
                Draf (Bisa Diedit)
              </span>
            )}
          </div>
          <p className="mt-1.5 text-xs text-muted">
            {rab?.terkunci
              ? `Dikunci oleh ${rab.dikunci_oleh_nama ?? "Pemerintah"} pada ${rab.dikunci_pada ? new Date(rab.dikunci_pada).toLocaleString("id-ID") : "—"}.`
              : "Anda masih dapat mengubah nominal alokasi hingga Pemerintah mengunci periode ini."}
          </p>
        </div>

        <div className="flex flex-wrap gap-6 text-right">
          <div>
            <div className="font-mono text-[11px] text-muted">Total RAB</div>
            <div className="font-display text-2xl font-medium tabular-nums text-ink">
              {formatRupiah(totalDraft)}
            </div>
          </div>
          <div>
            <div className="font-mono text-[11px] text-muted">Realisasi Aktual</div>
            <div className="font-display text-2xl font-medium tabular-nums text-ink">
              {rab ? formatRupiah(rab.total_pengeluaran) : "—"}
              {rab?.realisasi_persen !== null && rab?.realisasi_persen !== undefined ? (
                <span className="ml-2 font-mono text-xs text-muted">({rab.realisasi_persen}%)</span>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      {/* Form 5 Kategori + Progress Bar */}
      <form onSubmit={handleSave} className="space-y-4">
        {loading ? (
          <div className="rounded-[12px] border border-line bg-card p-8 text-center text-xs text-muted">
            Memuat RAB periode {periode}…
          </div>
        ) : (
          KATEGORI_PENGELUARAN_VALUES.map((kat) => {
            const item = rab?.items.find((i) => i.kategori === kat);
            const pct = item?.realisasi_persen ?? null;
            const barWidth = pct !== null ? Math.min(100, Math.max(0, pct)) : 0;
            const barColor =
              pct !== null && pct > 100
                ? "bg-brand"
                : pct !== null && pct >= 85
                  ? "bg-[#C1862A]"
                  : "bg-[#5E7E57]";

            return (
              <div key={kat} className="rounded-[12px] border border-line bg-card p-5">
                <div className="grid gap-4 md:grid-cols-12 md:items-center">
                  <div className="md:col-span-4">
                    <h3 className="font-semibold text-ink">{KATEGORI_PENGELUARAN_LABELS[kat]}</h3>
                    <div className="mt-1 font-mono text-xs text-muted">
                      Aktual: {formatRupiah(item?.pengeluaran_neto ?? 0)}
                      {pct !== null ? ` (${pct}%)` : " · RAB belum ditetapkan"}
                    </div>
                    <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-elevated">
                      <div
                        className={`h-full rounded-full transition-all ${barColor}`}
                        style={{ width: `${barWidth}%` }}
                      />
                    </div>
                  </div>

                  <div className="md:col-span-4">
                    <label
                      htmlFor={`rab-nom-${kat}`}
                      className="mb-1 block text-[11px] font-semibold text-muted"
                    >
                      Alokasi RAB (Rp)
                    </label>
                    <input
                      id={`rab-nom-${kat}`}
                      type="number"
                      min={0}
                      step={10000}
                      disabled={Boolean(rab?.terkunci)}
                      value={values[kat].nominal}
                      onChange={(e) =>
                        setValues((prev) => ({
                          ...prev,
                          [kat]: { ...prev[kat], nominal: e.target.value },
                        }))
                      }
                      className="kopdes-input w-full tabular-nums disabled:opacity-60"
                    />
                  </div>

                  <div className="md:col-span-4">
                    <label
                      htmlFor={`rab-cat-${kat}`}
                      className="mb-1 block text-[11px] font-semibold text-muted"
                    >
                      Catatan (opsional)
                    </label>
                    <input
                      id={`rab-cat-${kat}`}
                      type="text"
                      disabled={Boolean(rab?.terkunci)}
                      value={values[kat].catatan}
                      onChange={(e) =>
                        setValues((prev) => ({
                          ...prev,
                          [kat]: { ...prev[kat], catatan: e.target.value },
                        }))
                      }
                      placeholder="Rincian singkat penggunaan dana…"
                      className="kopdes-input w-full text-xs disabled:opacity-60"
                    />
                  </div>
                </div>
              </div>
            );
          })
        )}

        {!rab?.terkunci ? (
          <div className="flex justify-end pt-2">
            <button type="submit" disabled={saving || loading} className="kopdes-btn-primary">
              <Save className="h-4 w-4" aria-hidden="true" />
              {saving ? "Menyimpan Draf…" : "Simpan Draf RAB"}
            </button>
          </div>
        ) : null}
      </form>
    </AppShell>
  );
}
