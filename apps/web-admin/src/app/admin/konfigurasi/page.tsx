"use client";

import { AppShell } from "../../../components/AppShell.tsx";
import { KonfigurasiAmbangPanel } from "../../../components/KonfigurasiAmbangPanel.tsx";

export default function AdminKonfigurasiPage() {
  return (
    <AppShell
      title="Konfigurasi Awal Ambang Batas"
      subtitle="Tetapkan nilai default Nasional untuk ambang kewajaran harga, toleransi HET, transaksi besar, dan bobot kepatuhan."
    >
      <KonfigurasiAmbangPanel />
    </AppShell>
  );
}
