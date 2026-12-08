"use client";

import { formatTanggalKopdes } from "@kopdes/shared/format";
import {
  AlertCircle,
  Database,
  Package,
  Scale,
  ShieldCheck,
  TrendingUp,
  Wallet,
  X,
} from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useId, useState } from "react";
import { AccessibleTabs, type TabDefinition } from "../../../components/AccessibleTabs.tsx";
import { AppShell } from "../../../components/AppShell.tsx";
import { ModalDialog } from "../../../components/ModalDialog.tsx";
import { TableRegion } from "../../../components/TableRegion.tsx";
import {
  AnalyticsFilterBar,
  AnalyticsLoadingGrid,
  type DatePresetKey,
  computePresetRangeWib,
  downloadAnalyticsExport,
  useAutoRefresh,
} from "../../../components/analytics/AnalyticsShared.tsx";
import {
  AnomalyCompliancePanel,
  FinanceRabPanel,
  PriceCompliancePanel,
} from "../../../components/analytics/FinanceGovViews.tsx";
import { ProductAnalyticsPanel } from "../../../components/analytics/ProductAndPurchaseViews.tsx";
import { SalesTrendPanel } from "../../../components/analytics/SalesAndTimeViews.tsx";
import type {
  AnalyticsGranularityFilter,
  AnalyticsSourceMetaDto,
  AnomalyComplianceDto,
  FinanceRabAnalyticsDto,
  OlapStatusDto,
  PriceComplianceDto,
  ProductAnalyticsDto,
  SalesAnalyticsDto,
} from "../../../lib/analytics-types.ts";
import { ApiClientError, apiRequest } from "../../../lib/api.ts";
import { useAuth } from "../../../lib/auth-context.tsx";
import type { KopdesDto } from "../../../lib/types.ts";

type GovTabId = "penjualan" | "produk" | "harga" | "anomali-kepatuhan" | "keuangan-rab";

const TABS: ReadonlyArray<TabDefinition<GovTabId>> = [
  { id: "penjualan", label: "Transaksi & Wilayah", icon: TrendingUp },
  { id: "produk", label: "Komoditas & HET", icon: Package },
  { id: "harga", label: "Harga PIHPS", icon: Scale },
  { id: "anomali-kepatuhan", label: "Anomali & Kepatuhan", icon: ShieldCheck },
  { id: "keuangan-rab", label: "RAB & Bukti", icon: Wallet },
];

function PemerintahAnalitikContent() {
  const { user } = useAuth();
  const searchParams = useSearchParams();
  const tabPrefix = useId();
  const initialRange = computePresetRangeWib(30);

  const initialTab = searchParams.get("tab") as GovTabId | null;
  const [activeTab, setActiveTab] = useState<GovTabId>(
    initialTab && TABS.some((t) => t.id === initialTab) ? initialTab : "penjualan",
  );
  const [preset, setPreset] = useState<DatePresetKey>("30d");
  const [fromDate, setFromDate] = useState(initialRange.from);
  const [toDate, setToDate] = useState(initialRange.to);
  const [granularity, setGranularity] = useState<AnalyticsGranularityFilter>("auto");
  const [autoRefreshSec, setAutoRefreshSec] = useState(0);

  // Filter hierarki wilayah (dikunci lagi di server berdasarkan JWT scope_level)
  const [kopdesList, setKopdesList] = useState<KopdesDto[]>([]);
  const [provinsiKode, setProvinsiKode] = useState("");
  const [kabKotaKode, setKabKotaKode] = useState("");
  const [kopdesId, setKopdesId] = useState(searchParams.get("kopdes_id") ?? "");

  // Sub-filter per tab
  const [prodKategori, setProdKategori] = useState("");
  const [prodTeregulasi, setProdTeregulasi] = useState<"all" | "true" | "false">("all");
  const [selectedKomoditasId, setSelectedKomoditasId] = useState("");

  // Data per tab
  const [salesData, setSalesData] = useState<SalesAnalyticsDto | null>(null);
  const [productData, setProductData] = useState<ProductAnalyticsDto | null>(null);
  const [priceData, setPriceData] = useState<PriceComplianceDto | null>(null);
  const [anomCompData, setAnomCompData] = useState<AnomalyComplianceDto | null>(null);
  const [financeData, setFinanceData] = useState<FinanceRabAnalyticsDto | null>(null);

  const [sourceMeta, setSourceMeta] = useState<AnalyticsSourceMetaDto | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  // Modal status OLAP read-only khusus PEMERINTAH NASIONAL
  const [olapModalOpen, setOlapModalOpen] = useState(false);
  const [olapStatus, setOlapStatus] = useState<OlapStatusDto | null>(null);
  const [olapLoading, setOlapLoading] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const res = await apiRequest<KopdesDto[]>("/kopdes?limit=100");
        setKopdesList(res.data);
      } catch {
        // Daftar kopdes opsional untuk dropdown
      }
    })();
  }, []);

  const openOlapStatusModal = async () => {
    setOlapModalOpen(true);
    setOlapLoading(true);
    try {
      const res = await apiRequest<OlapStatusDto>("/jobs/olap/status");
      setOlapStatus(res.data);
    } catch {
      setOlapStatus(null);
    } finally {
      setOlapLoading(false);
    }
  };

  const buildScopedParams = useCallback(
    (isAutoRefresh = false) => {
      const sp = new URLSearchParams({ from: fromDate, to: toDate });
      if (provinsiKode) sp.set("provinsi_kode", provinsiKode);
      if (kabKotaKode) sp.set("kab_kota_kode", kabKotaKode);
      if (kopdesId) sp.set("kopdes_id", kopdesId);
      if (isAutoRefresh) sp.set("auto_refresh", "true");
      return sp;
    },
    [fromDate, toDate, provinsiKode, kabKotaKode, kopdesId],
  );

  const loadActiveTab = useCallback(
    async (isAutoRefresh = false) => {
      if (!isAutoRefresh) setLoading(true);
      setErr(null);
      try {
        const sp = buildScopedParams(isAutoRefresh);

        if (activeTab === "penjualan") {
          sp.set("granularity", granularity);
          const res = await apiRequest<SalesAnalyticsDto>(`/analitik/penjualan?${sp.toString()}`);
          setSalesData(res.data);
          setSourceMeta(res.data.analytics_meta);
        } else if (activeTab === "produk") {
          if (prodKategori) sp.set("kategori", prodKategori);
          if (prodTeregulasi !== "all") sp.set("teregulasi", prodTeregulasi);
          const res = await apiRequest<ProductAnalyticsDto>(`/analitik/produk?${sp.toString()}`);
          setProductData(res.data);
          setSourceMeta(res.data.analytics_meta);
        } else if (activeTab === "harga") {
          if (selectedKomoditasId) sp.set("komoditas_id", selectedKomoditasId);
          const res = await apiRequest<PriceComplianceDto>(`/analitik/harga?${sp.toString()}`);
          setPriceData(res.data);
          setSourceMeta(res.data.analytics_meta);
        } else if (activeTab === "anomali-kepatuhan") {
          const res = await apiRequest<AnomalyComplianceDto>(
            `/analitik/anomali-kepatuhan?${sp.toString()}`,
          );
          setAnomCompData(res.data);
          setSourceMeta(res.data.analytics_meta);
        } else {
          const res = await apiRequest<FinanceRabAnalyticsDto>(
            `/analitik/keuangan-rab?${sp.toString()}`,
          );
          setFinanceData(res.data);
          setSourceMeta(res.data.analytics_meta);
        }
        setLastUpdatedAt(new Date().toISOString());
      } catch (e) {
        setErr(
          e instanceof ApiClientError
            ? e.message
            : "Gagal memuat data analitik wilayah. Silakan coba lagi.",
        );
      } finally {
        setLoading(false);
      }
    },
    [activeTab, buildScopedParams, granularity, prodKategori, prodTeregulasi, selectedKomoditasId],
  );

  useEffect(() => {
    void loadActiveTab(false);
  }, [loadActiveTab]);

  const handleAutoTick = useCallback(() => {
    void loadActiveTab(true);
  }, [loadActiveTab]);
  useAutoRefresh(autoRefreshSec, handleAutoTick);

  const handleExport = async (format: "csv" | "xlsx") => {
    const sp = buildScopedParams(false);
    sp.set("tab", activeTab);
    sp.set("format", format);
    sp.set("granularity", granularity);
    if (activeTab === "produk") {
      if (prodKategori) sp.set("kategori", prodKategori);
      if (prodTeregulasi !== "all") sp.set("teregulasi", prodTeregulasi);
    }
    if (activeTab === "harga" && selectedKomoditasId) {
      sp.set("komoditas_id", selectedKomoditasId);
    }
    await downloadAnalyticsExport(sp.toString(), `kopdes-analitik-wilayah-${activeTab}.${format}`);
  };

  const selectedKopdesMeta = kopdesId ? kopdesList.find((k) => k.id === kopdesId) : null;

  return (
    <AppShell
      title="Analitik Pengawasan Wilayah"
      subtitle="Agregasi OLAP ClickHouse lintas Kopdes untuk tren transaksi, serapan komoditas HET, kewajaran harga PIHPS, anomali, kepatuhan BR-19, dan realisasi RAB."
      actions={
        user?.scope_level === "NASIONAL" ? (
          <button
            type="button"
            onClick={() => void openOlapStatusModal()}
            className="kopdes-btn-secondary inline-flex items-center gap-1.5 text-xs"
          >
            <Database className="h-3.5 w-3.5" aria-hidden="true" /> Status OLAP
          </button>
        ) : undefined
      }
    >
      <AnalyticsFilterBar
        preset={preset}
        fromDate={fromDate}
        toDate={toDate}
        granularity={granularity}
        showGranularity={activeTab === "penjualan"}
        onSelectPreset={(key, days) => {
          const r = computePresetRangeWib(days);
          setPreset(key);
          setFromDate(r.from);
          setToDate(r.to);
        }}
        onChangeFrom={(v) => {
          setPreset("custom");
          setFromDate(v);
        }}
        onChangeTo={(v) => {
          setPreset("custom");
          setToDate(v);
        }}
        onChangeGranularity={setGranularity}
        isPemerintah
        scopeLevel={user?.scope_level ?? null}
        kopdesList={kopdesList}
        provinsiKode={provinsiKode}
        kabKotaKode={kabKotaKode}
        kopdesId={kopdesId}
        onChangeProvinsi={(val) => {
          setProvinsiKode(val);
          setKabKotaKode("");
          setKopdesId("");
        }}
        onChangeKabKota={(val) => {
          setKabKotaKode(val);
          setKopdesId("");
        }}
        onChangeKopdes={setKopdesId}
        autoRefreshSec={autoRefreshSec}
        onChangeAutoRefresh={setAutoRefreshSec}
        loading={loading}
        onManualRefresh={() => void loadActiveTab(false)}
        onExport={handleExport}
        sourceMeta={sourceMeta}
        lastUpdatedAt={lastUpdatedAt}
      />

      {selectedKopdesMeta ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[#BDD0D9] bg-[#E3ECF0]/60 px-4 py-2.5 text-xs text-[#284958]">
          <span>
            Mode drilldown unit:{" "}
            <strong className="font-semibold text-ink">
              {selectedKopdesMeta.nama} ({selectedKopdesMeta.kode})
            </strong>{" "}
            · {selectedKopdesMeta.kab_kota_nama}, {selectedKopdesMeta.provinsi_nama}
          </span>
          <button
            type="button"
            onClick={() => setKopdesId("")}
            className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#BDD0D9] bg-card px-2.5 py-0.5 text-[11px] font-semibold text-[#284958] hover:border-brand hover:text-brand"
          >
            <X className="h-3 w-3" aria-hidden="true" /> Kembali ke Semua Kopdes
          </button>
        </div>
      ) : null}

      <AccessibleTabs
        idPrefix={tabPrefix}
        ariaLabel="Kategori analitik pengawasan pemerintah"
        tabs={TABS}
        activeId={activeTab}
        onChange={setActiveTab}
      />

      {err ? (
        <div
          role="alert"
          className="mb-5 flex items-start gap-2.5 rounded-[10px] border border-[#E3BFB6] bg-[#F5E2DD] px-4 py-3 text-xs text-[#8A2C1C]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{err}</span>
        </div>
      ) : null}

      <div role="tabpanel" aria-labelledby={`${tabPrefix}-tab-${activeTab}`}>
        {loading &&
        ((activeTab === "penjualan" && !salesData) ||
          (activeTab === "produk" && !productData) ||
          (activeTab === "harga" && !priceData) ||
          (activeTab === "anomali-kepatuhan" && !anomCompData) ||
          (activeTab === "keuangan-rab" && !financeData)) ? (
          <AnalyticsLoadingGrid />
        ) : activeTab === "penjualan" && salesData ? (
          <SalesTrendPanel
            data={salesData}
            mode="pemerintah"
            onSelectKopdes={(id) => setKopdesId(id)}
          />
        ) : activeTab === "produk" && productData ? (
          <ProductAnalyticsPanel
            data={productData}
            mode="pemerintah"
            kategori={prodKategori}
            teregulasi={prodTeregulasi}
            onChangeKategori={setProdKategori}
            onChangeTeregulasi={setProdTeregulasi}
          />
        ) : activeTab === "harga" && priceData ? (
          <PriceCompliancePanel
            data={priceData}
            selectedKomoditasId={selectedKomoditasId}
            onSelectKomoditas={setSelectedKomoditasId}
          />
        ) : activeTab === "anomali-kepatuhan" && anomCompData ? (
          <AnomalyCompliancePanel data={anomCompData} />
        ) : activeTab === "keuangan-rab" && financeData ? (
          <FinanceRabPanel data={financeData} mode="pemerintah" />
        ) : (
          <AnalyticsLoadingGrid />
        )}
      </div>

      {/* Modal read-only Status OLAP khusus Pemerintah Nasional */}
      <ModalDialog
        open={olapModalOpen}
        onClose={() => setOlapModalOpen(false)}
        title="Status Sinkronisasi ClickHouse OLAP"
        description="Tampilan baca-saja untuk Pemerintah Nasional. Pemicu manual sinkronisasi dikelola oleh Administrator Sistem."
        maxWidthClass="max-w-2xl"
      >
        {olapLoading ? (
          <p className="py-6 text-center text-xs text-muted">Memuat status ClickHouse…</p>
        ) : !olapStatus ? (
          <p className="py-6 text-center text-xs text-brand">
            Gagal mengambil status sinkronisasi OLAP.
          </p>
        ) : (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3 text-xs">
              <div className="rounded-[10px] border border-line bg-canvas p-3">
                <div className="text-[11px] text-muted">Status Server</div>
                <div className="mt-1 font-mono font-semibold text-ink">
                  {olapStatus.clickhouse_status === "ok" ? "Terhubung (OK)" : "Offline"}
                </div>
              </div>
              <div className="rounded-[10px] border border-line bg-canvas p-3">
                <div className="text-[11px] text-muted">Driver Terkonfigurasi</div>
                <div className="mt-1 font-mono font-semibold text-ink uppercase">
                  {olapStatus.configured_driver}
                </div>
              </div>
              <div className="rounded-[10px] border border-line bg-canvas p-3">
                <div className="text-[11px] text-muted">Sinkron Terakhir</div>
                <div className="mt-1 font-mono text-[11px] font-semibold text-ink">
                  {olapStatus.last_synced_at
                    ? formatTanggalKopdes(olapStatus.last_synced_at)
                    : "Belum pernah"}
                </div>
              </div>
            </div>

            {olapStatus.streams.length > 0 ? (
              <TableRegion labelledBy="gov-olap-wm-caption">
                <table className="kopdes-table">
                  <caption id="gov-olap-wm-caption" className="visually-hidden">
                    Watermark stream ClickHouse
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Stream</th>
                      <th scope="col">Baris Tersimpan</th>
                      <th scope="col">Diperbarui</th>
                    </tr>
                  </thead>
                  <tbody>
                    {olapStatus.streams.map((st) => (
                      <tr key={st.stream_name}>
                        <th scope="row" className="text-xs">
                          <div>{st.label}</div>
                          <div className="font-mono text-[10px] font-normal text-subtle">
                            {st.database}.{st.table_name}
                          </div>
                        </th>
                        <td data-label="Baris" className="font-mono text-xs">
                          {st.stored_rows.toLocaleString("id-ID")}
                        </td>
                        <td data-label="Diperbarui" className="font-mono text-[11px] text-muted">
                          {st.updated_at ? formatTanggalKopdes(st.updated_at) : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableRegion>
            ) : (
              <p className="rounded-[10px] border border-dashed border-line bg-canvas p-4 text-center text-xs text-muted">
                ClickHouse sedang tidak aktif — analitik otomatis berjalan memakai fallback
                PostgreSQL.
              </p>
            )}
          </div>
        )}
      </ModalDialog>
    </AppShell>
  );
}

export default function PemerintahAnalitikPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-canvas text-xs text-muted">
          Memuat Analitik Wilayah…
        </div>
      }
    >
      <PemerintahAnalitikContent />
    </Suspense>
  );
}
