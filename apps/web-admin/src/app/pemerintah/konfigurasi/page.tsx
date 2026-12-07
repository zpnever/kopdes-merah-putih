"use client";

import { AppShell } from "../../../components/AppShell.tsx";
import { KonfigurasiAmbangPanel } from "../../../components/KonfigurasiAmbangPanel.tsx";

export default function PemerintahKonfigurasiPage() {
  return (
    <AppShell
      title="Konfigurasi Ambang Batas Anomali"
      subtitle="Atur parameter deteksi kewajaran harga, transaksi besar, pengeluaran berulang, margin tipis, serta bobot kepatuhan (khusus Nasional)."
    >
      <KonfigurasiAmbangPanel />
    </AppShell>
  );
}
