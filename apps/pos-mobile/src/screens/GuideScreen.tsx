import {
  BookOpen,
  Calculator,
  CloudOff,
  Lock,
  Printer,
  QrCode,
  RotateCcw,
} from "lucide-react-native";
import type { ReactNode } from "react";
import { ScrollView, Text, View } from "react-native";
import { EditorialEyebrow } from "../components/Common";
import { TopBar } from "../components/TopBar";
import { POS_APP_VERSION } from "../config";
import { POS_COLORS, SOFT_CARD_SHADOW } from "../theme";

interface GuideCardItem {
  num: string;
  title: string;
  summary: string;
  icon: ReactNode;
  accentBg: string;
}

const GUIDE_ITEMS: readonly GuideCardItem[] = [
  {
    num: "01",
    title: "Mode offline 3×24 jam",
    summary:
      "Tetap layani penjualan, barang masuk, dan stok opname meski internet desa sedang padam. Seluruh transaksi tersimpan aman di basis data SQLite tablet dan otomatis terkirim saat sinyal kembali.",
    icon: <CloudOff size={18} color={POS_COLORS.warning} />,
    accentBg: "bg-status-warning-bg border-status-warning-border",
  },
  {
    num: "02",
    title: "Kunci harga HET & promo otomatis",
    summary:
      "Komoditas bertanda HET terkunci resmi dan tidak dapat di-override atau didiskon. Untuk barang non-HET, sistem memilih promo atau harga grosir termurah secara otomatis (tidak bertumpuk).",
    icon: <Lock size={18} color={POS_COLORS.info} />,
    accentBg: "bg-status-info-bg border-status-info-border",
  },
  {
    num: "03",
    title: "QRIS & foto nota pemasok",
    summary:
      "Pada pembayaran QRIS, pastikan dana benar-benar masuk ke aplikasi merchant sebelum menekan Konfirmasi. Pada Barang Masuk, foto nota dikompresi otomatis dan diunggah di antrean terpisah.",
    icon: <QrCode size={18} color={POS_COLORS.success} />,
    accentBg: "bg-status-success-bg border-status-success-border",
  },
  {
    num: "04",
    title: "Pembatalan (Void) & jejak audit",
    summary:
      "Transaksi yang sudah tersimpan tidak dapat dihapus. Buka menu Riwayat → Void lalu tuliskan alasan minimal 5 karakter untuk mengembalikan stok dan mencatat koreksi pemasukan di audit trail.",
    icon: <RotateCcw size={18} color={POS_COLORS.brand} />,
    accentBg: "bg-brand-soft border-brand-border",
  },
  {
    num: "05",
    title: "Printer thermal 58mm & struk PDF",
    summary:
      "Ketuk tombol Printer di bilah atas untuk menghubungkan printer Bluetooth Classic 58mm. Jika printer belum terhubung, transaksi tetap tuntas dan struk bisa dibagikan sebagai PDF via WhatsApp.",
    icon: <Printer size={18} color={POS_COLORS.ink} />,
    accentBg: "bg-surface-elevated border-surface-border",
  },
  {
    num: "06",
    title: "Buka & tutup shift harian",
    summary:
      "Catat modal awal laci kasir saat memulai shift. Di akhir shift, buka menu Rekap Shift untuk menghitung kas aktual, membandingkan selisih dengan ekspektasi sistem, dan mengunci laporan shift.",
    icon: <Calculator size={18} color={POS_COLORS.success} />,
    accentBg: "bg-status-success-bg border-status-success-border",
  },
];

/**
 * `POS-15` — Layar Panduan Singkat Operasional Kasir (`EI-UI-07`).
 * Diakses dari popover avatar di pojok kiri bawah (`Panduan`).
 */
export function GuideScreen() {
  return (
    <View className="flex-1 bg-surface-bg">
      <TopBar
        eyebrow="Buku Saku"
        title="Panduan operasional kasir"
        subtitle="Ringkasan alur harian, aturan harga HET, mode offline, dan cetak struk 58mm"
      />

      <ScrollView className="flex-1" contentContainerStyle={{ padding: 20, gap: 16 }}>
        {/* Header editorial ringkas */}
        <View
          style={SOFT_CARD_SHADOW}
          className="bg-surface-card border border-surface-border rounded-2xl p-5 flex-row items-center justify-between gap-4"
        >
          <View className="flex-row items-center gap-3.5 flex-1">
            <View className="w-11 h-11 rounded-xl bg-brand-soft border border-brand-border items-center justify-center">
              <BookOpen size={20} color={POS_COLORS.brand} />
            </View>
            <View className="flex-1">
              <EditorialEyebrow label="Kopdes Merah Putih POS" />
              <Text className="text-xl font-display-semibold text-ink mt-0.5">
                Pegangan cepat selama bertugas di gerai
              </Text>
              <Text className="text-xs font-sans text-ink-secondary mt-0.5">
                Seluruh panduan ini tersimpan lokal di tablet dan selalu bisa dibaca tanpa internet.
              </Text>
            </View>
          </View>
          <View className="px-3 py-1.5 rounded-full bg-surface-elevated border border-surface-border">
            <Text className="text-[11px] font-mono-medium text-ink-secondary">
              v{POS_APP_VERSION}
            </Text>
          </View>
        </View>

        {/* Grid 2 kolom kartu panduan */}
        <View className="flex-row flex-wrap gap-4">
          {GUIDE_ITEMS.map((item) => (
            <View
              key={item.num}
              style={{ width: "48.8%", ...SOFT_CARD_SHADOW }}
              className="bg-surface-card border border-surface-border rounded-2xl p-5 gap-3"
            >
              <View className="flex-row items-center justify-between">
                <View
                  className={`w-10 h-10 rounded-xl border items-center justify-center ${item.accentBg}`}
                >
                  {item.icon}
                </View>
                <Text className="text-xs font-mono-semibold text-ink-muted tracking-widest">
                  BAB {item.num}
                </Text>
              </View>
              <Text className="text-lg font-display-semibold text-ink leading-6">{item.title}</Text>
              <Text className="text-xs font-sans text-ink-secondary leading-5">{item.summary}</Text>
            </View>
          ))}
        </View>

        {/* Catatan bantuan */}
        <View className="bg-surface-elevated border border-surface-border rounded-2xl px-5 py-4">
          <Text className="text-xs font-sans-semibold text-ink">
            Butuh reset akun atau tambah perangkat baru?
          </Text>
          <Text className="text-xs font-sans text-ink-secondary mt-1 leading-4">
            Hubungi Pengurus Koperasi atau Administrator sistem melalui Portal Web Admin untuk
            pendaftaran kode perangkat (`TAB01`, `TAB02`, dst.), penyesuaian harga master, atau
            reset kata sandi jika lupa.
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}
