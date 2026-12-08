"use client";

import { AlertCircle, Download, Package, TrendingUp, Truck, Wallet } from "lucide-react";
import { Suspense, useCallback, useEffect, useId, useState } from "react";
import { AccessibleTabs, type TabDefinition } from "../../../components/AccessibleTabs.tsx";
import { AppShell } from "../../../components/AppShell.tsx";
import {
  AnalyticsFilterBar,
  AnalyticsLoadingGrid,
  type DatePresetKey,
  computePresetRangeWib,
  downloadAnalyticsExport,
  useAutoRefresh,
} from "../../../components/analytics/AnalyticsShared.tsx";
import { FinanceRabPanel } from "../../../components/analytics/FinanceGovViews.tsx";
import {
  ProductAnalyticsPanel,
  PurchaseAnalyticsPanel,
} from "../../../components/analytics/ProductAndPurchaseViews.tsx";
import {
  SalesTrendPanel,
  TimePatternPanel,
} from "../../../components/analytics/SalesAndTimeViews.tsx";
import type {
  AnalyticsGranularityFilter,
  AnalyticsSourceMetaDto,
  FinanceRabAnalyticsDto,
  ProductAnalyticsDto,
  PurchaseAnalyticsDto,
  SalesAnalyticsDto,
  TimePatternAnalyticsDto,
} from "../../../lib/analytics-types.ts";
import { ApiClientError, apiRequest } from "../../../lib/api.ts";
import { useAuth } from "../../../lib/auth-context.tsx";

type PengurusTabId = "penjualan" | "produk" | "pembelian" | "keuangan-rab";

const TABS: ReadonlyArray<TabDefinition<PengurusTabId>> = [
  { id: "penjualan", label: "Penjualan & Pola Waktu", icon: TrendingUp },
  { id: "produk", label: "Produk & Kategori", icon: Package },
  { id: "pembelian", label: "Pembelian & Pemasok", icon: Truck },
  { id: "keuangan-rab", label: "Keuangan & RAB", icon: Wallet },
];

function PengurusAnalitikContent() {
  const { user } = useAuth();
  const tabPrefix = useId();
  const initialRange = computePresetRangeWib(30);

  const [activeTab, setActiveTab] = useState<PengurusTabId>("penjualan");
  const [preset, setPreset] = useState<DatePresetKey>("30d");
  const [fromDate, setFromDate] = useState(initialRange.from);
  const [toDate, setToDate] = useState(initialRange.to);
  const [granularity, setGranularity] = useState<AnalyticsGranularityFilter>("auto");
  const [autoRefreshSec, setAutoRefreshSec] = useState(0);

  // Sub-filter per tab
  const [prodKategori, setProdKategori] = useState("");
  const [prodTeregulasi, setProdTeregulasi] = useState<"all" | "true" | "false">("all");
  const [selectedBarangId, setSelectedBarangId] = useState("");

  // Data per tab
  const [salesData, setSalesData] = useState<SalesAnalyticsDto | null>(null);
  const [timeData, setTimeData] = useState<TimePatternAnalyticsDto | null>(null);
  const [productData, setProductData] = useState<ProductAnalyticsDto | null>(null);
  const [purchaseData, setPurchaseData] = useState<PurchaseAnalyticsDto | null>(null);
  const [financeData, setFinanceData] = useState<FinanceRabAnalyticsDto | null>(null);

  const [sourceMeta, setSourceMeta] = useState<AnalyticsSourceMetaDto | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const loadActiveTab = useCallback(
    async (isAutoRefresh = false) => {
      if (!isAutoRefresh) setLoading(true);
      setErr(null);
      try {
        const base = new URLSearchParams({ from: fromDate, to: toDate });
        if (isAutoRefresh) base.set("auto_refresh", "true");

        if (activeTab === "penjualan") {
          const spSales = new URLSearchParams(base);
          spSales.set("granularity", granularity);
          const [sRes, tRes] = await Promise.all([
            apiRequest<SalesAnalyticsDto>(`/analitik/penjualan?${spSales.toString()}`),
            apiRequest<TimePatternAnalyticsDto>(`/analitik/pola-waktu?${base.toString()}`),
          ]);
          setSalesData(sRes.data);
          setTimeData(tRes.data);
          setSourceMeta(sRes.data.analytics_meta);
        } else if (activeTab === "produk") {
          const sp = new URLSearchParams(base);
          if (prodKategori) sp.set("kategori", prodKategori);
          if (prodTeregulasi !== "all") sp.set("teregulasi", prodTeregulasi);
          const res = await apiRequest<ProductAnalyticsDto>(`/analitik/produk?${sp.toString()}`);
          setProductData(res.data);
          setSourceMeta(res.data.analytics_meta);
        } else if (activeTab === "pembelian") {
          const sp = new URLSearchParams(base);
          sp.set("granularity", granularity);
          if (selectedBarangId) sp.set("barang_id", selectedBarangId);
          const res = await apiRequest<PurchaseAnalyticsDto>(
            `/analitik/pembelian?${sp.toString()}`,
          );
          setPurchaseData(res.data);
          setSourceMeta(res.data.analytics_meta);
        } else {
          const res = await apiRequest<FinanceRabAnalyticsDto>(
            `/analitik/keuangan-rab?${base.toString()}`,
          );
          setFinanceData(res.data);
          setSourceMeta(res.data.analytics_meta);
        }
        setLastUpdatedAt(new Date().toISOString());
      } catch (e) {
        setErr(
          e instanceof ApiClientError
            ? e.message
            : "Gagal memuat data analitik. Silakan coba lagi.",
        );
      } finally {
        setLoading(false);
      }
    },
    [activeTab, fromDate, toDate, granularity, prodKategori, prodTeregulasi, selectedBarangId],
  );

  useEffect(() => {
    void loadActiveTab(false);
  }, [loadActiveTab]);

  const handleAutoTick = useCallback(() => {
    void loadActiveTab(true);
  }, [loadActiveTab]);
  useAutoRefresh(autoRefreshSec, handleAutoTick);

  const handleExport = async (format: "csv" | "xlsx", overrideTab?: string) => {
    const tabKey = overrideTab ?? activeTab;
    const sp = new URLSearchParams({
      tab: tabKey,
      format,
      from: fromDate,
      to: toDate,
      granularity,
    });
    if (tabKey === "produk") {
      if (prodKategori) sp.set("kategori", prodKategori);
      if (prodTeregulasi !== "all") sp.set("teregulasi", prodTeregulasi);
    }
    if (tabKey === "pembelian" && selectedBarangId) {
      sp.set("barang_id", selectedBarangId);
    }
    await downloadAnalyticsExport(sp.toString(), `kopdes-analitik-${tabKey}.${format}`);
  };

  return (
    <AppShell
      title="Analitik Kopdes"
      subtitle={`Analisis penjualan POS, pola jam ramai, performa produk, kulakan pemasok, serta realisasi RAB untuk ${user?.kopdes?.nama ?? "unit Kopdes Anda"}.`}
    >
      <AnalyticsFilterBar
        preset={preset}
        fromDate={fromDate}
        toDate={toDate}
        granularity={granularity}
        showGranularity={activeTab === "penjualan" || activeTab === "pembelian"}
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
        autoRefreshSec={autoRefreshSec}
        onChangeAutoRefresh={setAutoRefreshSec}
        loading={loading}
        onManualRefresh={() => void loadActiveTab(false)}
        onExport={(fmt) => handleExport(fmt)}
        sourceMeta={sourceMeta}
        lastUpdatedAt={lastUpdatedAt}
      />

      <AccessibleTabs
        idPrefix={tabPrefix}
        ariaLabel="Kategori analitik Kopdes"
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
          (activeTab === "pembelian" && !purchaseData) ||
          (activeTab === "keuangan-rab" && !financeData)) ? (
          <AnalyticsLoadingGrid />
        ) : activeTab === "penjualan" && salesData ? (
          <div className="space-y-8">
            <SalesTrendPanel data={salesData} mode="pengurus" />
            {timeData ? (
              <div className="space-y-4 border-t border-line pt-7">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-2xl font-medium text-ink">
                      Pola Jam &amp; Hari Ramai
                    </h2>
                    <p className="text-xs text-muted">
                      Berdasarkan zona waktu lokal Kopdes untuk membantu penjadwalan shift kasir.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleExport("csv", "pola-waktu")}
                    className="kopdes-btn-ghost inline-flex items-center gap-1.5 text-xs"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" /> CSV Pola Waktu
                  </button>
                </div>
                <TimePatternPanel data={timeData} />
              </div>
            ) : null}
          </div>
        ) : activeTab === "produk" && productData ? (
          <ProductAnalyticsPanel
            data={productData}
            mode="pengurus"
            kategori={prodKategori}
            teregulasi={prodTeregulasi}
            onChangeKategori={setProdKategori}
            onChangeTeregulasi={setProdTeregulasi}
          />
        ) : activeTab === "pembelian" && purchaseData ? (
          <PurchaseAnalyticsPanel
            data={purchaseData}
            selectedBarangId={selectedBarangId}
            onSelectBarang={setSelectedBarangId}
          />
        ) : activeTab === "keuangan-rab" && financeData ? (
          <FinanceRabPanel data={financeData} mode="pengurus" />
        ) : (
          <AnalyticsLoadingGrid />
        )}
      </div>
    </AppShell>
  );
}

export default function PengurusAnalitikPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-canvas text-xs text-muted">
          Memuat Analitik Kopdes…
        </div>
      }
    >
      <PengurusAnalitikContent />
    </Suspense>
  );
}
