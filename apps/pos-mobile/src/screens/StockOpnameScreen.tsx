import { formatRupiah, formatTanggalKopdes } from "@kopdes/shared/format";
import { AlertTriangle, Boxes, ClipboardCheck, Lock, Search, X } from "lucide-react-native";
import { useMemo, useState } from "react";
import { Modal, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { EmptyState, SyncBadge, formatQty } from "../components/Common";
import { TopBar } from "../components/TopBar";
import { usePos } from "../state/PosContext";
import { POPOVER_SHADOW, POS_COLORS, SOFT_CARD_SHADOW } from "../theme";
import type { LocalBarang } from "../types";

type StockFilter = "ALL" | "RENDAH" | "HABIS";

/**
 * `POS-09` — Stok & Stok Opname (`UC-11`, `FR-POS-13`).
 */
export function StockOpnameScreen() {
  const { barangList, opnameList, recordOpname, kopdesProfile, session } = usePos();

  const [tab, setTab] = useState<"STOK" | "RIWAYAT">("STOK");
  const [filter, setFilter] = useState<StockFilter>("ALL");
  const [query, setQuery] = useState("");
  const [target, setTarget] = useState<LocalBarang | null>(null);
  const [fisikText, setFisikText] = useState("");
  const [alasan, setAlasan] = useState("");
  const [error, setError] = useState<string | null>(null);

  const zona = kopdesProfile?.zonaWaktu ?? session?.zonaWaktu ?? "Asia/Jakarta";

  const stats = useMemo(() => {
    let rendah = 0;
    let habis = 0;
    for (const b of barangList) {
      if (b.stokSaldoLokal <= 0) habis += 1;
      else if (b.stokSaldoLokal <= b.stokMinimum) rendah += 1;
    }
    return { total: barangList.length, aman: barangList.length - rendah - habis, rendah, habis };
  }, [barangList]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return barangList.filter((b) => {
      if (filter === "HABIS" && b.stokSaldoLokal > 0) return false;
      if (filter === "RENDAH" && !(b.stokSaldoLokal > 0 && b.stokSaldoLokal <= b.stokMinimum)) {
        return false;
      }
      if (!q) return true;
      return (
        b.nama.toLowerCase().includes(q) ||
        b.kodeSku.toLowerCase().includes(q) ||
        (b.barcode?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [barangList, filter, query]);

  const openOpnameModal = (b: LocalBarang) => {
    setTarget(b);
    setFisikText(String(Math.max(0, b.stokSaldoLokal)));
    setAlasan("");
    setError(null);
  };

  const parsedFisik = Number(fisikText.replace(",", "."));
  const selisih =
    target && fisikText.trim() !== "" && Number.isFinite(parsedFisik)
      ? Math.round((parsedFisik - target.stokSaldoLokal) * 1000) / 1000
      : null;

  const handleSubmitOpname = () => {
    if (!target) return;
    if (fisikText.trim() === "" || !Number.isFinite(parsedFisik) || parsedFisik < 0) {
      setError("Masukkan angka stok fisik yang valid (≥ 0).");
      return;
    }
    if (alasan.trim().length < 5) {
      setError("Alasan stok opname wajib diisi minimal 5 karakter.");
      return;
    }
    try {
      recordOpname(target.id, parsedFisik, alasan.trim());
      setTarget(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan opname.");
    }
  };

  return (
    <View className="flex-1 bg-surface-bg">
      <TopBar
        eyebrow="Inventori"
        title="Stok barang & stok opname"
        subtitle="Pantau saldo stok real-time lokal dan sesuaikan hasil hitung fisik"
      />

      <View className="flex-1 p-5 gap-4">
        {/* Ringkasan 4 kartu KPI editorial */}
        <View className="flex-row gap-3">
          <View
            style={SOFT_CARD_SHADOW}
            className="flex-1 bg-surface-card border border-surface-border rounded-2xl p-4"
          >
            <Text className="text-[10px] font-mono uppercase tracking-wider text-ink-muted">
              Total SKU Aktif
            </Text>
            <Text className="text-3xl font-display-semibold text-ink mt-1">{stats.total}</Text>
          </View>
          <View className="flex-1 bg-status-success-bg border border-status-success-border rounded-2xl p-4">
            <Text className="text-[10px] font-mono uppercase tracking-wider text-status-success">
              Stok Aman
            </Text>
            <Text className="text-3xl font-display-semibold text-status-success mt-1">
              {stats.aman}
            </Text>
          </View>
          <View className="flex-1 bg-status-warning-bg border border-status-warning-border rounded-2xl p-4">
            <Text className="text-[10px] font-mono uppercase tracking-wider text-status-warning">
              Stok Rendah
            </Text>
            <Text className="text-3xl font-display-semibold text-status-warning mt-1">
              {stats.rendah}
            </Text>
          </View>
          <View className="flex-1 bg-status-danger-bg border border-status-danger-border rounded-2xl p-4">
            <Text className="text-[10px] font-mono uppercase tracking-wider text-status-danger">
              Habis / Negatif
            </Text>
            <Text className="text-3xl font-display-semibold text-status-danger mt-1">
              {stats.habis}
            </Text>
          </View>
        </View>

        {/* Toolbar Tab + Filter + Search */}
        <View className="flex-row items-center justify-between gap-3">
          <View className="flex-row bg-surface-card border border-surface-border rounded-full p-1 gap-1">
            <Pressable
              onPress={() => setTab("STOK")}
              style={{ minHeight: 36 }}
              className={`px-4 rounded-full items-center justify-center ${
                tab === "STOK" ? "bg-ink" : ""
              }`}
            >
              <Text
                className={`text-xs font-sans-semibold ${
                  tab === "STOK" ? "text-ink-cream" : "text-ink-secondary"
                }`}
              >
                Daftar Stok ({barangList.length})
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setTab("RIWAYAT")}
              style={{ minHeight: 36 }}
              className={`px-4 rounded-full items-center justify-center ${
                tab === "RIWAYAT" ? "bg-ink" : ""
              }`}
            >
              <Text
                className={`text-xs font-sans-semibold ${
                  tab === "RIWAYAT" ? "text-ink-cream" : "text-ink-secondary"
                }`}
              >
                Riwayat Opname ({opnameList.length})
              </Text>
            </Pressable>
          </View>

          {tab === "STOK" && (
            <View className="flex-row items-center gap-2 flex-1 justify-end">
              {(["ALL", "RENDAH", "HABIS"] as const).map((f) => (
                <Pressable
                  key={f}
                  onPress={() => setFilter(f)}
                  style={{ minHeight: 36 }}
                  className={`px-3.5 rounded-full border items-center justify-center ${
                    filter === f
                      ? "bg-ink border-ink"
                      : "bg-surface-card border-surface-border active:bg-surface-elevated"
                  }`}
                >
                  <Text
                    className={`text-xs ${
                      filter === f
                        ? "font-sans-semibold text-ink-cream"
                        : "font-sans-medium text-ink-secondary"
                    }`}
                  >
                    {f === "ALL" ? "Semua" : f === "RENDAH" ? "Rendah" : "Habis"}
                  </Text>
                </Pressable>
              ))}
              <View
                style={{ minHeight: 38, width: 250 }}
                className="flex-row items-center bg-surface-card border border-surface-strong rounded-full px-3.5 gap-2"
              >
                <Search size={14} color={POS_COLORS.inkMuted} />
                <TextInput
                  value={query}
                  onChangeText={setQuery}
                  placeholder="Cari nama atau SKU..."
                  placeholderTextColor={POS_COLORS.inkMuted}
                  className="flex-1 text-xs font-sans text-ink"
                />
              </View>
            </View>
          )}
        </View>

        {/* Tabel Stok / Riwayat Opname */}
        {tab === "STOK" ? (
          filtered.length === 0 ? (
            <View className="flex-1 bg-surface-card border border-surface-border rounded-2xl">
              <EmptyState
                icon={<Boxes size={26} color={POS_COLORS.inkMuted} />}
                title="Tidak ada data stok"
                description="Ubah filter pencarian atau sinkronkan data master."
              />
            </View>
          ) : (
            <View
              style={SOFT_CARD_SHADOW}
              className="flex-1 bg-surface-card border border-surface-border rounded-2xl overflow-hidden"
            >
              <View className="flex-row items-center bg-surface-elevated border-b border-surface-border px-4 py-3">
                <Text
                  style={{ width: "13%" }}
                  className="text-[10px] font-mono-semibold uppercase tracking-wider text-ink-muted"
                >
                  SKU
                </Text>
                <Text
                  style={{ width: "31%" }}
                  className="text-[10px] font-mono-semibold uppercase tracking-wider text-ink-muted"
                >
                  Nama Barang
                </Text>
                <Text
                  style={{ width: "14%" }}
                  className="text-[10px] font-mono-semibold uppercase tracking-wider text-ink-muted"
                >
                  Harga Jual
                </Text>
                <Text
                  style={{ width: "13%" }}
                  className="text-[10px] font-mono-semibold uppercase tracking-wider text-ink-muted text-right"
                >
                  Saldo
                </Text>
                <Text
                  style={{ width: "9%" }}
                  className="text-[10px] font-mono-semibold uppercase tracking-wider text-ink-muted text-right"
                >
                  Min
                </Text>
                <Text
                  style={{ width: "10%" }}
                  className="text-[10px] font-mono-semibold uppercase tracking-wider text-ink-muted text-center"
                >
                  Status
                </Text>
                <Text
                  style={{ width: "10%" }}
                  className="text-[10px] font-mono-semibold uppercase tracking-wider text-ink-muted text-right"
                >
                  Aksi
                </Text>
              </View>

              <ScrollView className="flex-1">
                {filtered.map((b) => {
                  const isHabis = b.stokSaldoLokal <= 0;
                  const isRendah = !isHabis && b.stokSaldoLokal <= b.stokMinimum;
                  return (
                    <View
                      key={b.id}
                      className="flex-row items-center px-4 py-3 border-b border-surface-hairline"
                    >
                      <Text
                        style={{ width: "13%" }}
                        className="text-xs font-mono-medium text-ink-secondary"
                      >
                        {b.kodeSku}
                      </Text>
                      <View style={{ width: "31%" }} className="pr-2">
                        <View className="flex-row items-center gap-1.5 flex-wrap">
                          <Text className="text-sm font-sans-semibold text-ink">{b.nama}</Text>
                          {b.teregulasi && (
                            <View className="flex-row items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-status-info-bg border border-status-info-border">
                              <Lock size={9} color={POS_COLORS.info} />
                              <Text className="text-[9px] font-mono-semibold text-status-info">
                                HET
                              </Text>
                            </View>
                          )}
                        </View>
                        <Text className="text-[11px] font-sans text-ink-muted">{b.kategori}</Text>
                      </View>
                      <Text style={{ width: "14%" }} className="text-xs font-mono-medium text-ink">
                        {formatRupiah(b.hargaJual)}/{b.satuan}
                      </Text>
                      <Text
                        style={{ width: "13%" }}
                        className={`text-sm font-mono-semibold text-right ${
                          isHabis
                            ? "text-status-danger"
                            : isRendah
                              ? "text-status-warning"
                              : "text-ink"
                        }`}
                      >
                        {formatQty(b.stokSaldoLokal)} {b.satuan}
                      </Text>
                      <Text
                        style={{ width: "9%" }}
                        className="text-xs font-mono text-ink-muted text-right"
                      >
                        {formatQty(b.stokMinimum)}
                      </Text>
                      <View style={{ width: "10%" }} className="items-center">
                        <View
                          className={`px-2 py-0.5 rounded-full border ${
                            isHabis
                              ? "bg-status-danger-bg border-status-danger-border"
                              : isRendah
                                ? "bg-status-warning-bg border-status-warning-border"
                                : "bg-status-success-bg border-status-success-border"
                          }`}
                        >
                          <Text
                            className={`text-[9px] font-mono-semibold ${
                              isHabis
                                ? "text-status-danger"
                                : isRendah
                                  ? "text-status-warning"
                                  : "text-status-success"
                            }`}
                          >
                            {isHabis
                              ? b.stokSaldoLokal < 0
                                ? "NEGATIF"
                                : "HABIS"
                              : isRendah
                                ? "RENDAH"
                                : "AMAN"}
                          </Text>
                        </View>
                      </View>
                      <View style={{ width: "10%" }} className="items-end">
                        <Pressable
                          onPress={() => openOpnameModal(b)}
                          style={{ minHeight: 34 }}
                          className="px-3 rounded-full bg-surface-elevated border border-surface-strong items-center justify-center active:bg-ink"
                        >
                          <Text className="text-xs font-sans-semibold text-ink">Opname</Text>
                        </Pressable>
                      </View>
                    </View>
                  );
                })}
              </ScrollView>
            </View>
          )
        ) : opnameList.length === 0 ? (
          <View className="flex-1 bg-surface-card border border-surface-border rounded-2xl">
            <EmptyState
              icon={<ClipboardCheck size={26} color={POS_COLORS.inkMuted} />}
              title="Belum ada riwayat stok opname"
              description="Penyesuaian stok fisik yang Anda catat di tablet akan tampil di sini."
            />
          </View>
        ) : (
          <ScrollView
            style={SOFT_CARD_SHADOW}
            className="flex-1 bg-surface-card border border-surface-border rounded-2xl p-4"
            contentContainerStyle={{ gap: 10 }}
          >
            {opnameList.map((op) => (
              <View
                key={op.id}
                className="border border-surface-border bg-surface-bg/70 rounded-xl p-3.5 flex-row items-center justify-between gap-3"
              >
                <View className="flex-1">
                  <Text className="text-sm font-sans-semibold text-ink">
                    {op.namaBarang}{" "}
                    <Text className="text-xs font-mono text-ink-muted">({op.kodeSku})</Text>
                  </Text>
                  <Text className="text-xs font-mono text-ink-secondary mt-0.5">
                    Sistem: {formatQty(op.stokSistem)} → Fisik: {formatQty(op.stokFisik)}{" "}
                    {op.satuan} • Selisih:{" "}
                    <Text
                      className={`font-mono-semibold ${
                        op.selisih === 0
                          ? "text-status-success"
                          : op.selisih > 0
                            ? "text-status-info"
                            : "text-status-danger"
                      }`}
                    >
                      {op.selisih > 0 ? "+" : ""}
                      {formatQty(op.selisih)}
                    </Text>
                  </Text>
                  <Text className="text-xs font-sans text-ink-muted mt-0.5 italic">
                    Alasan: "{op.alasan}" • {formatTanggalKopdes(op.waktu, zona, true)}
                  </Text>
                </View>
                <SyncBadge status={op.statusSinkron} />
              </View>
            ))}
          </ScrollView>
        )}
      </View>

      {/* Modal Input Stok Opname */}
      <Modal
        visible={target !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setTarget(null)}
      >
        <View
          style={{ backgroundColor: "rgba(26, 41, 53, 0.45)" }}
          className="flex-1 items-center justify-center p-6"
        >
          {target && (
            <View
              style={POPOVER_SHADOW}
              className="bg-surface-card rounded-2xl w-full max-w-md border border-surface-border overflow-hidden"
            >
              <View className="px-5 py-4 bg-surface-elevated border-b border-surface-border flex-row items-center justify-between">
                <View className="flex-1 pr-2">
                  <Text className="text-lg font-display-semibold text-ink">Catat stok opname</Text>
                  <Text numberOfLines={1} className="text-xs font-mono text-ink-secondary mt-0.5">
                    {target.nama} ({target.kodeSku})
                  </Text>
                </View>
                <Pressable
                  onPress={() => setTarget(null)}
                  style={{ width: 36, height: 36 }}
                  className="rounded-full bg-surface-card border border-surface-border items-center justify-center"
                >
                  <X size={17} color={POS_COLORS.inkSecondary} />
                </Pressable>
              </View>

              <View className="p-5 gap-4">
                <View className="flex-row gap-3">
                  <View className="flex-1 bg-surface-bg border border-surface-border rounded-xl p-3">
                    <Text className="text-[10px] font-mono uppercase text-ink-muted">
                      Stok Sistem
                    </Text>
                    <Text className="text-lg font-mono-semibold text-ink mt-0.5">
                      {formatQty(target.stokSaldoLokal)} {target.satuan}
                    </Text>
                  </View>
                  <View
                    className={`flex-1 border rounded-xl p-3 ${
                      selisih === null || selisih === 0
                        ? "bg-status-success-bg border-status-success-border"
                        : "bg-status-warning-bg border-status-warning-border"
                    }`}
                  >
                    <Text className="text-[10px] font-mono uppercase text-ink-secondary">
                      Selisih Otomatis
                    </Text>
                    <Text
                      className={`text-lg font-mono-semibold mt-0.5 ${
                        selisih === null || selisih === 0
                          ? "text-status-success"
                          : selisih > 0
                            ? "text-status-info"
                            : "text-status-danger"
                      }`}
                    >
                      {selisih === null
                        ? "-"
                        : `${selisih > 0 ? "+" : ""}${formatQty(selisih)} ${target.satuan}`}
                    </Text>
                  </View>
                </View>

                <View>
                  <Text className="text-xs font-sans-semibold text-ink mb-1.5">
                    Stok Fisik Hasil Hitung ({target.satuan})
                  </Text>
                  <TextInput
                    value={fisikText}
                    onChangeText={(t) => {
                      setFisikText(t);
                      setError(null);
                    }}
                    keyboardType="decimal-pad"
                    className="border border-surface-strong rounded-xl px-4 py-3 text-lg font-mono-semibold text-ink bg-surface-bg"
                  />
                </View>

                <View>
                  <Text className="text-xs font-sans-semibold text-ink mb-1.5">
                    Alasan Opname <Text className="text-brand">* (min. 5 karakter)</Text>
                  </Text>
                  <TextInput
                    value={alasan}
                    onChangeText={(t) => {
                      setAlasan(t);
                      setError(null);
                    }}
                    multiline
                    placeholder="Contoh: Hitung rutin sore, 2 kemasan bocor / rusak"
                    placeholderTextColor={POS_COLORS.inkMuted}
                    style={{ minHeight: 62, textAlignVertical: "top" }}
                    className="border border-surface-strong rounded-xl px-3.5 py-2.5 text-sm font-sans text-ink bg-surface-bg"
                  />
                </View>

                <View className="flex-row items-start gap-2 bg-status-warning-bg border border-status-warning-border rounded-xl p-3">
                  <AlertTriangle size={15} color={POS_COLORS.warning} style={{ marginTop: 1 }} />
                  <Text className="text-[11px] font-sans text-status-warning flex-1 leading-4">
                    Selisih tercatat di <Text className="font-sans-bold">audit trail</Text> &
                    evaluasi anomali <Text className="font-mono-semibold">SELISIH_OPNAME</Text>.
                  </Text>
                </View>

                {error && (
                  <Text className="text-xs font-sans-semibold text-status-danger">{error}</Text>
                )}

                <View className="flex-row gap-2.5">
                  <Pressable
                    onPress={() => setTarget(null)}
                    style={{ minHeight: 46 }}
                    className="flex-1 rounded-full border border-surface-strong bg-surface-bg items-center justify-center"
                  >
                    <Text className="text-sm font-sans-semibold text-ink">Batal</Text>
                  </Pressable>
                  <Pressable
                    onPress={handleSubmitOpname}
                    style={{ minHeight: 46 }}
                    className="flex-1 rounded-full bg-ink items-center justify-center active:bg-ink-hover"
                  >
                    <Text className="text-sm font-sans-bold text-ink-cream">Simpan Opname</Text>
                  </Pressable>
                </View>
              </View>
            </View>
          )}
        </View>
      </Modal>
    </View>
  );
}
