"use client";

import { AppShell } from "../../../components/AppShell.tsx";
import { TransaksiExplorer } from "../../../components/TransaksiExplorer.tsx";

export default function PengurusTransaksiPage() {
  return (
    <AppShell
      title="Riwayat Transaksi POS"
      subtitle="Pantau transaksi penjualan (termasuk void bila diperlukan), barang masuk beserta pratinjau nota, dan rekap sesi kasir."
    >
      <TransaksiExplorer viewerRole="PENGURUS" />
    </AppShell>
  );
}
