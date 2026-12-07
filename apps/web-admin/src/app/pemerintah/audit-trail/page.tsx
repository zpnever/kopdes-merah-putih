"use client";

import { AppShell } from "../../../components/AppShell.tsx";
import { AuditTrailViewer } from "../../../components/AuditTrailViewer.tsx";

export default function PemerintahAuditTrailPage() {
  return (
    <AppShell
      title="Audit Trail Pengawasan"
      subtitle="Telusuri seluruh aktivitas login, transaksi, verifikasi, konfigurasi, dan ekspor beserta perbandingan JSON sebelum/sesudah."
    >
      <AuditTrailViewer />
    </AppShell>
  );
}
