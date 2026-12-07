"use client";

import { AppShell } from "../../../components/AppShell.tsx";
import { AuditTrailViewer } from "../../../components/AuditTrailViewer.tsx";

export default function AdminLogSistemPage() {
  return (
    <AppShell
      title="Audit Log Akun & Sistem"
      subtitle="Menampilkan jejak aktivitas akun, manajemen Kopdes, konfigurasi ambang, dan master referensi (terisolasi dari detail keuangan operasional)."
    >
      <AuditTrailViewer adminMode />
    </AppShell>
  );
}
