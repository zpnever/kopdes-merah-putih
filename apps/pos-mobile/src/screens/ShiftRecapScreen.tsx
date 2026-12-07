import { formatRupiah, formatTanggalKopdes } from "@kopdes/shared/format";
import { Calculator, CheckCircle2, Printer, Share2, Wallet } from "lucide-react-native";
import { useCallback, useMemo, useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { EmptyState, SyncBadge } from "../components/Common";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { TopBar } from "../components/TopBar";
import { usePos } from "../state/PosContext";
import { POS_COLORS, SOFT_CARD_SHADOW } from "../theme";
import type { LocalSesiKasir } from "../types";

/**
 * `POS-12` — Rekap Harian & Tutup Kasir (`FR-POS-12`, `BR-18`).
 */
export function ShiftRecapScreen() {
  const {
    activeShift,
    shifts,
    penjualanList,
    setOpenShiftModalOpen,
    closeShift,
    kopdesProfile,
    session,
    printer,
    showToast,
  } = usePos();

  const [tab, setTab] = useState<"AKTIF" | "RIWAYAT">("AKTIF");
  const [kasAktualText, setKasAktualText] = useState("");
  const [catatan, setCatatan] = useState("");
  const [closeConfirmOpen, setCloseConfirmOpen] = useState(false);

  const zona = kopdesProfile?.zonaWaktu ?? session?.zonaWaktu ?? "Asia/Jakarta";
  const kopdesMeta = {
    nama: kopdesProfile?.nama ?? session?.kopdesNama ?? "Kopdeskel Merah Putih",
    kode: kopdesProfile?.kode ?? session?.kopdesKode ?? "KMP",
    zonaWaktu: zona,
  };

  const countShiftTransactions = useCallback(
    (sesiId: string) => {
      let jumlahTransaksi = 0;
      let jumlahVoid = 0;
      for (const p of penjualanList) {
        if (p.sesiKasirId !== sesiId) continue;
        if (p.status === "VOID") jumlahVoid += 1;
        else jumlahTransaksi += 1;
      }
      return { jumlahTransaksi, jumlahVoid };
    },
    [penjualanList],
  );

  const activeStats = useMemo(
    () =>
      activeShift ? countShiftTransactions(activeShift.id) : { jumlahTransaksi: 0, jumlahVoid: 0 },
    [activeShift, countShiftTransactions],
  );

  const parsedAktual =
    kasAktualText.trim() !== "" ? Number(kasAktualText.replace(/[^0-9]/g, "")) : null;
  const selisih =
    activeShift && parsedAktual !== null ? parsedAktual - activeShift.kasEkspektasi : null;

  const handlePrintShift = async (sesi: LocalSesiKasir) => {
    const res = await printer.printShiftRecap(sesi, kopdesMeta, countShiftTransactions(sesi.id));
    showToast(res.ok ? "success" : "warning", res.message);
  };

  const handleShareShift = async (sesi: LocalSesiKasir) => {
    const res = await printer.shareShiftRecapPdf(sesi, kopdesMeta, countShiftTransactions(sesi.id));
    showToast(res.ok ? "success" : "danger", res.message);
  };

  const handleCloseShift = () => {
    if (!activeShift) return;
    if (parsedAktual === null || !Number.isFinite(parsedAktual) || parsedAktual < 0) {
      showToast("warning", "Masukkan jumlah uang tunai fisik yang dihitung di laci kasir.");
      return;
    }
    setCloseConfirmOpen(true);
  };

  const executeCloseShift = () => {
    if (!activeShift || parsedAktual === null) return;
    setCloseConfirmOpen(false);
    const closed = closeShift(parsedAktual, catatan.trim() || undefined);
    setKasAktualText("");
    setCatatan("");
    setTab("RIWAYAT");
    void handlePrintShift(closed);
  };

  return (
    <View className="flex-1 bg-surface-bg">
      <TopBar
        eyebrow="Rekonsiliasi"
        title="Rekap harian & tutup kasir"
        subtitle="Hitung kas laci, bandingkan ekspektasi, dan kunci laporan shift"
      />

      <View className="flex-1 p-5 gap-4">
        <View className="flex-row items-center justify-between">
          <View className="flex-row bg-surface-card border border-surface-border rounded-full p-1 gap-1">
            <Pressable
              onPress={() => setTab("AKTIF")}
              style={{ minHeight: 38 }}
              className={`px-4 rounded-full items-center justify-center ${
                tab === "AKTIF" ? "bg-ink" : ""
              }`}
            >
              <Text
                className={`text-xs font-sans-semibold ${
                  tab === "AKTIF" ? "text-ink-cream" : "text-ink-secondary"
                }`}
              >
                Shift Aktif
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setTab("RIWAYAT")}
              style={{ minHeight: 38 }}
              className={`px-4 rounded-full items-center justify-center ${
                tab === "RIWAYAT" ? "bg-ink" : ""
              }`}
            >
              <Text
                className={`text-xs font-sans-semibold ${
                  tab === "RIWAYAT" ? "text-ink-cream" : "text-ink-secondary"
                }`}
              >
                Riwayat Shift ({shifts.length})
              </Text>
            </Pressable>
          </View>

          {!activeShift && (
            <Pressable
              onPress={() => setOpenShiftModalOpen(true)}
              style={{ minHeight: 44 }}
              className="px-5 rounded-full bg-ink flex-row items-center gap-2 active:bg-ink-hover"
            >
              <Wallet size={15} color={POS_COLORS.inkCream} />
              <Text className="text-xs font-sans-bold text-ink-cream">+ Buka Shift Baru</Text>
            </Pressable>
          )}
        </View>

        {tab === "AKTIF" ? (
          !activeShift ? (
            <View
              style={SOFT_CARD_SHADOW}
              className="flex-1 bg-surface-card border border-surface-border rounded-2xl"
            >
              <EmptyState
                icon={<Wallet size={28} color={POS_COLORS.inkMuted} />}
                title="Belum ada shift kasir terbuka"
                description="Buka shift dengan modal awal laci kasir sebelum memulai pencatatan transaksi hari ini."
                actionLabel="Buka Shift Sekarang"
                onAction={() => setOpenShiftModalOpen(true)}
              />
            </View>
          ) : (
            <View className="flex-1 flex-row gap-4">
              {/* Kiri 54%: Ringkasan Shift Aktif */}
              <ScrollView
                style={{ width: "54%", ...SOFT_CARD_SHADOW }}
                className="bg-surface-card border border-surface-border rounded-2xl p-5"
                contentContainerStyle={{ gap: 14, paddingBottom: 20 }}
              >
                <View className="flex-row items-start justify-between">
                  <View>
                    <View className="flex-row items-center gap-2">
                      <View
                        style={{
                          width: 8,
                          height: 8,
                          borderRadius: 4,
                          backgroundColor: POS_COLORS.successDot,
                        }}
                      />
                      <Text className="text-lg font-display-semibold text-ink">
                        Shift sedang berjalan
                      </Text>
                    </View>
                    <Text className="text-xs font-sans text-ink-secondary mt-1">
                      Dibuka {formatTanggalKopdes(activeShift.waktuBuka, zona, true)} oleh{" "}
                      {activeShift.kasirNama} ({activeShift.kodePerangkat})
                    </Text>
                  </View>
                  <SyncBadge status={activeShift.statusSinkron} />
                </View>

                <View className="flex-row gap-3">
                  <View className="flex-1 bg-surface-bg border border-surface-border rounded-xl p-3.5">
                    <Text className="text-[10px] font-mono uppercase text-ink-muted">
                      Transaksi Normal
                    </Text>
                    <Text className="text-3xl font-display-semibold text-ink mt-1">
                      {activeStats.jumlahTransaksi}
                    </Text>
                  </View>
                  <View className="flex-1 bg-status-danger-bg border border-status-danger-border rounded-xl p-3.5">
                    <Text className="text-[10px] font-mono uppercase text-status-danger">
                      Transaksi VOID
                    </Text>
                    <Text className="text-3xl font-display-semibold text-status-danger mt-1">
                      {activeStats.jumlahVoid}
                    </Text>
                  </View>
                </View>

                <View className="border border-surface-border rounded-2xl overflow-hidden divide-y divide-surface-hairline">
                  <View className="flex-row justify-between px-4 py-3 bg-surface-card">
                    <Text className="text-sm font-sans text-ink-secondary">Modal Awal Laci</Text>
                    <Text className="text-sm font-mono-medium text-ink">
                      {formatRupiah(activeShift.modalAwal)}
                    </Text>
                  </View>
                  <View className="flex-row justify-between px-4 py-3 bg-surface-card">
                    <Text className="text-sm font-sans text-ink-secondary">
                      Penjualan Tunai (Neto)
                    </Text>
                    <Text className="text-sm font-mono-semibold text-status-success">
                      +{formatRupiah(activeShift.totalTunaiPenjualan)}
                    </Text>
                  </View>
                  <View className="flex-row justify-between px-4 py-3 bg-surface-card">
                    <Text className="text-sm font-sans text-ink-secondary">
                      Pembelian dari Laci Kasir
                    </Text>
                    <Text className="text-sm font-mono-semibold text-status-danger">
                      -{formatRupiah(activeShift.totalPembelianLaci)}
                    </Text>
                  </View>
                  <View className="flex-row justify-between items-baseline px-4 py-3.5 bg-surface-elevated">
                    <Text className="text-sm font-sans-semibold text-ink">
                      Kas Tunai Ekspektasi Laci
                    </Text>
                    <Text className="text-xl font-display-bold text-brand">
                      {formatRupiah(activeShift.kasEkspektasi)}
                    </Text>
                  </View>
                </View>

                <View className="bg-status-info-bg border border-status-info-border rounded-xl p-4 flex-row items-center justify-between gap-2">
                  <View className="flex-1">
                    <Text className="text-xs font-sans-semibold text-status-info">
                      Penjualan Non-Tunai (QRIS)
                    </Text>
                    <Text className="text-[10px] font-sans text-status-info/80 mt-0.5">
                      Masuk rekening merchant koperasi (tidak menambah kas fisik laci)
                    </Text>
                  </View>
                  <Text className="text-lg font-mono-semibold text-status-info">
                    {formatRupiah(activeShift.totalQrisPenjualan)}
                  </Text>
                </View>

                <View className="bg-surface-bg border border-surface-border rounded-xl p-3.5 flex-row items-center justify-between">
                  <Text className="text-xs font-sans-semibold text-ink-secondary">
                    Total Omzet Neto Shift (Tunai + QRIS)
                  </Text>
                  <Text className="text-base font-mono-semibold text-ink">
                    {formatRupiah(activeShift.totalTunaiPenjualan + activeShift.totalQrisPenjualan)}
                  </Text>
                </View>
              </ScrollView>

              {/* Kanan 46%: Form Tutup Kasir */}
              <ScrollView
                style={{ width: "46%", ...SOFT_CARD_SHADOW }}
                className="bg-surface-card border border-surface-border rounded-2xl p-5"
                contentContainerStyle={{ gap: 14, paddingBottom: 20 }}
                keyboardShouldPersistTaps="handled"
              >
                <View className="flex-row items-center gap-2">
                  <Calculator size={18} color={POS_COLORS.brand} />
                  <Text className="text-lg font-display-semibold text-ink">Form tutup kasir</Text>
                </View>

                <View className="gap-1.5">
                  <View className="flex-row items-center justify-between">
                    <Text className="text-xs font-sans-semibold text-ink">
                      Kas Fisik Dihitung (Rp) <Text className="text-brand">*</Text>
                    </Text>
                    <Pressable
                      onPress={() =>
                        setKasAktualText(String(Math.max(0, activeShift.kasEkspektasi)))
                      }
                    >
                      <Text className="text-xs font-sans-semibold text-brand">
                        Isi Sesuai Ekspektasi
                      </Text>
                    </Pressable>
                  </View>
                  <TextInput
                    value={kasAktualText}
                    onChangeText={(t) => setKasAktualText(t.replace(/[^0-9]/g, ""))}
                    keyboardType="numeric"
                    placeholder="Masukkan total uang tunai di laci"
                    placeholderTextColor={POS_COLORS.inkMuted}
                    style={{ minHeight: 54 }}
                    className="border border-surface-strong rounded-xl px-4 text-xl font-mono-semibold text-ink bg-surface-bg"
                  />
                  {parsedAktual !== null && (
                    <Text className="text-xs font-sans text-ink-secondary">
                      Terbaca:{" "}
                      <Text className="font-mono-semibold text-ink">
                        {formatRupiah(parsedAktual)}
                      </Text>
                    </Text>
                  )}
                </View>

                {/* Box Selisih Kas otomatis */}
                <View
                  className={`rounded-2xl border p-4 ${
                    selisih === null
                      ? "bg-surface-bg border-surface-border"
                      : selisih === 0
                        ? "bg-status-success-bg border-status-success-border"
                        : Math.abs(selisih) <= 5000
                          ? "bg-status-warning-bg border-status-warning-border"
                          : "bg-status-danger-bg border-status-danger-border"
                  }`}
                >
                  <Text className="text-[10px] font-mono uppercase tracking-wider text-ink-secondary">
                    Selisih Kas (Aktual − Ekspektasi)
                  </Text>
                  <View className="flex-row items-center gap-2 mt-1">
                    {selisih === 0 && <CheckCircle2 size={19} color={POS_COLORS.success} />}
                    <Text
                      className={`text-2xl font-display-bold ${
                        selisih === null
                          ? "text-ink-muted"
                          : selisih === 0
                            ? "text-status-success"
                            : selisih > 0
                              ? "text-status-warning"
                              : "text-status-danger"
                      }`}
                    >
                      {selisih === null
                        ? "—"
                        : selisih === 0
                          ? "Rp0 (Pas)"
                          : `${selisih > 0 ? "+" : ""}${formatRupiah(selisih)}`}
                    </Text>
                  </View>
                </View>

                <View className="gap-1.5">
                  <Text className="text-xs font-sans-semibold text-ink">
                    Catatan Tutup Shift (Opsional)
                  </Text>
                  <TextInput
                    value={catatan}
                    onChangeText={setCatatan}
                    multiline
                    placeholder="Contoh: Selisih uang receh / setoran diserahkan ke Pengurus"
                    placeholderTextColor={POS_COLORS.inkMuted}
                    style={{ minHeight: 72, textAlignVertical: "top" }}
                    className="border border-surface-strong rounded-xl px-3.5 py-2.5 text-sm font-sans text-ink bg-surface-bg"
                  />
                </View>

                <Pressable
                  disabled={parsedAktual === null}
                  onPress={handleCloseShift}
                  style={{ minHeight: 56 }}
                  className={`rounded-full flex-row items-center justify-center gap-2 ${
                    parsedAktual === null ? "bg-surface-strong" : "bg-ink active:bg-ink-hover"
                  }`}
                >
                  <Printer
                    size={17}
                    color={parsedAktual === null ? POS_COLORS.inkMuted : POS_COLORS.inkCream}
                  />
                  <Text
                    className={`text-sm font-sans-bold ${
                      parsedAktual === null ? "text-ink-muted" : "text-ink-cream"
                    }`}
                  >
                    Tutup Shift & Cetak Rekap
                  </Text>
                </Pressable>
              </ScrollView>
            </View>
          )
        ) : shifts.length === 0 ? (
          <View
            style={SOFT_CARD_SHADOW}
            className="flex-1 bg-surface-card border border-surface-border rounded-2xl"
          >
            <EmptyState
              icon={<Calculator size={26} color={POS_COLORS.inkMuted} />}
              title="Belum ada riwayat shift"
              description="Shift kasir yang dibuka dan ditutup akan tersimpan di sini."
            />
          </View>
        ) : (
          <ScrollView
            style={SOFT_CARD_SHADOW}
            className="flex-1 bg-surface-card border border-surface-border rounded-2xl p-4"
            contentContainerStyle={{ gap: 10 }}
          >
            {shifts.map((s) => {
              const st = countShiftTransactions(s.id);
              const diff = s.selisihKas ?? 0;
              return (
                <View
                  key={s.id}
                  className="border border-surface-border bg-surface-bg/70 rounded-2xl p-4 gap-2.5"
                >
                  <View className="flex-row items-start justify-between gap-3">
                    <View className="flex-1">
                      <View className="flex-row items-center gap-2 flex-wrap">
                        <Text className="text-sm font-sans-semibold text-ink">
                          {s.kasirNama} ({s.kodePerangkat})
                        </Text>
                        <View
                          className={`px-2 py-0.5 rounded-full border ${
                            s.status === "TERBUKA"
                              ? "bg-status-success-bg border-status-success-border"
                              : "bg-surface-elevated border-surface-border"
                          }`}
                        >
                          <Text
                            className={`text-[9px] font-mono-semibold ${
                              s.status === "TERBUKA" ? "text-status-success" : "text-ink-secondary"
                            }`}
                          >
                            {s.status}
                          </Text>
                        </View>
                        <SyncBadge status={s.statusSinkron} />
                      </View>
                      <Text className="text-xs font-sans text-ink-secondary mt-1">
                        Buka: {formatTanggalKopdes(s.waktuBuka, zona, true)}
                        {s.waktuTutup
                          ? `  •  Tutup: ${formatTanggalKopdes(s.waktuTutup, zona, true)}`
                          : ""}
                      </Text>
                    </View>

                    <View className="flex-row gap-2">
                      <Pressable
                        onPress={() => void handlePrintShift(s)}
                        style={{ minHeight: 36 }}
                        className="px-3.5 rounded-full bg-ink flex-row items-center gap-1 active:bg-ink-hover"
                      >
                        <Printer size={12} color={POS_COLORS.inkCream} />
                        <Text className="text-[11px] font-sans-semibold text-ink-cream">Cetak</Text>
                      </Pressable>
                      <Pressable
                        onPress={() => void handleShareShift(s)}
                        style={{ minHeight: 36 }}
                        className="px-3.5 rounded-full bg-surface-card border border-surface-strong flex-row items-center gap-1 active:bg-surface-elevated"
                      >
                        <Share2 size={12} color={POS_COLORS.ink} />
                        <Text className="text-[11px] font-sans-semibold text-ink">PDF</Text>
                      </Pressable>
                    </View>
                  </View>

                  <View className="flex-row flex-wrap gap-3 pt-2 border-t border-surface-hairline">
                    <MetricMini label="Modal Awal" value={formatRupiah(s.modalAwal)} />
                    <MetricMini
                      label="Tunai Neto"
                      value={formatRupiah(s.totalTunaiPenjualan)}
                      tone="success"
                    />
                    <MetricMini
                      label="QRIS"
                      value={formatRupiah(s.totalQrisPenjualan)}
                      tone="info"
                    />
                    <MetricMini
                      label="Beli Laci"
                      value={`-${formatRupiah(s.totalPembelianLaci)}`}
                      tone="danger"
                    />
                    <MetricMini label="Kas Ekspektasi" value={formatRupiah(s.kasEkspektasi)} />
                    {s.kasAktual !== null && (
                      <>
                        <MetricMini label="Kas Fisik" value={formatRupiah(s.kasAktual)} />
                        <MetricMini
                          label="Selisih"
                          value={`${diff > 0 ? "+" : ""}${formatRupiah(diff)}`}
                          tone={diff === 0 ? "success" : "danger"}
                        />
                      </>
                    )}
                    <MetricMini
                      label="Trx / Void"
                      value={`${st.jumlahTransaksi} / ${st.jumlahVoid}`}
                    />
                  </View>
                  {s.catatan && (
                    <Text className="text-[11px] font-sans text-ink-secondary italic">
                      Catatan: "{s.catatan}"
                    </Text>
                  )}
                </View>
              );
            })}
          </ScrollView>
        )}
      </View>

      <ConfirmDialog
        visible={closeConfirmOpen && activeShift !== null && parsedAktual !== null}
        tone={
          selisih === 0
            ? "success"
            : selisih !== null && Math.abs(selisih) <= 5000
              ? "warning"
              : "danger"
        }
        eyebrow="Rekonsiliasi Shift"
        title="Konfirmasi tutup kasir"
        icon={
          <Calculator
            size={19}
            color={
              selisih === 0
                ? POS_COLORS.success
                : selisih !== null && Math.abs(selisih) <= 5000
                  ? POS_COLORS.warning
                  : POS_COLORS.brand
            }
          />
        }
        metrics={
          activeShift && parsedAktual !== null
            ? [
                { label: "Kas Ekspektasi Laci", value: formatRupiah(activeShift.kasEkspektasi) },
                { label: "Kas Fisik Dihitung", value: formatRupiah(parsedAktual) },
                {
                  label: "Selisih Kas",
                  value:
                    selisih === 0
                      ? "Rp0 (Pas)"
                      : `${(selisih ?? 0) > 0 ? "+" : ""}${formatRupiah(selisih ?? 0)}`,
                  tone: selisih === 0 ? "success" : "danger",
                },
              ]
            : undefined
        }
        description="Setelah ditutup, laporan rekap shift akan dikunci, masuk antrean sinkronisasi server, dan mencetak rekap thermal bila printer terhubung."
        cancelLabel="Batal"
        confirmLabel="Tutup Shift & Cetak"
        confirmTone={selisih === 0 ? "ink" : "brand"}
        onCancel={() => setCloseConfirmOpen(false)}
        onConfirm={executeCloseShift}
      />
    </View>
  );
}

function MetricMini({
  label,
  value,
  tone = "default",
}: {
  label: string;
  value: string;
  tone?: "default" | "success" | "info" | "danger";
}) {
  const colorClass =
    tone === "success"
      ? "text-status-success"
      : tone === "info"
        ? "text-status-info"
        : tone === "danger"
          ? "text-status-danger"
          : "text-ink";
  return (
    <View className="min-w-[105px]">
      <Text className="text-[10px] font-mono uppercase text-ink-muted">{label}</Text>
      <Text className={`text-xs font-mono-semibold mt-0.5 ${colorClass}`}>{value}</Text>
    </View>
  );
}
