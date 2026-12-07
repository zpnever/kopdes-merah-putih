"use client";

import { AppShell } from "../../../components/AppShell.tsx";
import { TransaksiExplorer } from "../../../components/TransaksiExplorer.tsx";

export default function PemerintahTransaksiPage() {
  return (
    <AppShell
      title="Transaksi Penjualan & Pembelian Lintas Kopdes"
      subtitle="Telusuri transaksi POS dalam wilayah kewenangan Anda beserta riwayat audit trail terkait."
    >
      <TransaksiExplorer viewerRole="PEMERINTAH" />
    </AppShell>
  );
}
