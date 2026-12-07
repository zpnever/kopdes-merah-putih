import { DISCLAIMER_HARGA_INDONESIA } from "@kopdes/shared/constants";
import type {
  EntityStatus,
  JenisAnomali,
  JenisMutasi,
  JenisPromo,
  KategoriKepatuhan,
  KategoriPengeluaran,
  ScopeLevel,
  StatusAnomali,
  StatusBukti,
  StatusKewajaran,
  StatusVerifikasi,
  SumberPemasukan,
  TingkatKeparahan,
  UserRole,
} from "@kopdes/shared/enums";
import { ROLE_LABELS, SCOPE_LEVEL_LABELS, STATUS_LABELS } from "@kopdes/ui/tokens";
import { Info, Lock } from "lucide-react";
import type { StokStatus } from "../lib/types.ts";

export function StatusBadge({ status }: { status: EntityStatus }) {
  const isAktif = status === "AKTIF";
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
        isAktif
          ? "border-[#C2D3BE] bg-[#E6EDE4] text-[#2F4F2B]"
          : "border-[#E3BFB6] bg-[#F5E2DD] text-[#8A2C1C]"
      }`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${isAktif ? "bg-[#5E7E57]" : "bg-[#B8432E]"}`}
        aria-hidden="true"
      />
      {STATUS_LABELS[status]}
    </span>
  );
}

export function RoleBadge({ role }: { role: UserRole }) {
  const styles: Record<UserRole, string> = {
    ADMINISTRATOR: "border-[#E3BFB6] bg-[#F5E2DD] text-[#8A2C1C]",
    PEMERINTAH: "border-[#BDD0D9] bg-[#E3ECF0] text-[#284958]",
    PENGURUS: "border-[#E2CCA4] bg-[#F7ECD9] text-[#714A10]",
    KASIR: "border-[#C2D3BE] bg-[#E6EDE4] text-[#2F4F2B]",
  };
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${styles[role]}`}
    >
      {ROLE_LABELS[role]}
    </span>
  );
}

export function ScopeLabel({
  level,
  regionCode,
  regionName,
}: {
  level: ScopeLevel | null;
  regionCode: string | null;
  regionName?: string;
}) {
  if (!level) return <span className="text-subtle">—</span>;
  if (level === "NASIONAL") {
    return <span className="font-medium text-ink">Nasional (Seluruh Indonesia)</span>;
  }
  return (
    <span>
      <span className="font-medium text-ink">{SCOPE_LEVEL_LABELS[level]}</span>
      <span className="text-muted"> · {regionName ?? regionCode}</span>
    </span>
  );
}

export function StokStatusBadge({ status, saldo }: { status: StokStatus; saldo?: number }) {
  const styles: Record<StokStatus, { cls: string; dot: string; label: string }> = {
    AMAN: {
      cls: "border-[#C2D3BE] bg-[#E6EDE4] text-[#2F4F2B]",
      dot: "bg-[#5E7E57]",
      label: "Aman",
    },
    RENDAH: {
      cls: "border-[#E2CCA4] bg-[#F7ECD9] text-[#714A10]",
      dot: "bg-[#C1862A]",
      label: "Rendah",
    },
    HABIS: {
      cls: "border-[#E3BFB6] bg-[#F5E2DD] text-[#8A2C1C]",
      dot: "bg-[#B8432E]",
      label: saldo !== undefined && saldo < 0 ? "Negatif" : "Habis",
    },
  };
  const cfg = styles[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${cfg.cls}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${cfg.dot}`} aria-hidden="true" />
      {cfg.label}
    </span>
  );
}

export function HetBadge({ teregulasi }: { teregulasi: boolean }) {
  if (!teregulasi) {
    return (
      <span className="inline-flex items-center rounded-full border border-line bg-elevated px-2.5 py-0.5 text-[11px] font-medium text-muted">
        Non-HET
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-[#BDD0D9] bg-[#E3ECF0] px-2.5 py-0.5 text-[11px] font-semibold text-[#284958]">
      <Lock className="h-2.5 w-2.5" aria-hidden="true" />
      HET Resmi
    </span>
  );
}

export const JENIS_PROMO_LABELS: Record<JenisPromo, string> = {
  DISKON_NOMINAL: "Diskon Nominal",
  DISKON_PERSEN: "Diskon Persen",
  HARGA_SPESIAL: "Harga Spesial",
  GROSIR_BERTINGKAT: "Grosir Bertingkat",
};

export const JENIS_MUTASI_LABELS: Record<JenisMutasi, string> = {
  PENJUALAN: "Penjualan POS",
  VOID_PENJUALAN: "Void Penjualan",
  PEMBELIAN: "Barang Masuk",
  KOREKSI_PEMBELIAN: "Koreksi Pembelian",
  OPNAME_MASUK: "Opname Masuk (+)",
  OPNAME_KELUAR: "Opname Keluar (-)",
  PENYESUAIAN_MANUAL: "Penyesuaian Manual",
};

export function KewajaranBadge({ status }: { status: StatusKewajaran }) {
  const map: Record<StatusKewajaran, { cls: string; dot: string; label: string }> = {
    NORMAL: {
      cls: "border-[#C2D3BE] bg-[#E6EDE4] text-[#2F4F2B]",
      dot: "bg-[#5E7E57]",
      label: "Normal",
    },
    PERLU_PERHATIAN: {
      cls: "border-[#E2CCA4] bg-[#F7ECD9] text-[#714A10]",
      dot: "bg-[#C1862A]",
      label: "Perlu Perhatian",
    },
    ANOMALI: {
      cls: "border-[#E3BFB6] bg-[#F5E2DD] text-[#8A2C1C]",
      dot: "bg-[#B8432E]",
      label: "Anomali",
    },
    BELUM_ADA_PEMBANDING: {
      cls: "border-line bg-elevated text-muted",
      dot: "bg-subtle",
      label: "Belum Ada Pembanding",
    },
  };
  const cfg = map[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${cfg.cls}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${cfg.dot}`} aria-hidden="true" />
      {cfg.label}
    </span>
  );
}

export function formatQty(val: number): string {
  return Number.isInteger(val)
    ? val.toLocaleString("id-ID")
    : val.toLocaleString("id-ID", { maximumFractionDigits: 3 });
}

/**
 * Wordmark editorial gaya Fieldnote (`KOPDES` bold + `MERAH PUTIH` light)
 * dengan aksen garis/titik bata merah earthy (#B8432E).
 */
export function KopdesLogo({ subtitle = "Panel Internal" }: { subtitle?: string | null }) {
  return (
    <div className="flex items-center gap-2.5">
      <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-brand" aria-hidden="true" />
      <div className="leading-none">
        <div className="text-[12px] tracking-[0.12em] text-ink uppercase">
          <span className="font-bold">KOPDES</span>{" "}
          <span className="font-light text-ink/75">MERAH PUTIH</span>
        </div>
        {subtitle ? <div className="mt-1 font-mono text-[10px] text-subtle">{subtitle}</div> : null}
      </div>
    </div>
  );
}

export const KATEGORI_PENGELUARAN_LABELS: Record<KategoriPengeluaran, string> = {
  PEMBELIAN_BARANG: "Pembelian Barang",
  OPERASIONAL: "Operasional",
  TRANSPORTASI: "Transportasi",
  GAJI: "Gaji & Honor",
  LAIN_LAIN: "Lain-lain",
};

export const SUMBER_PEMASUKAN_LABELS: Record<SumberPemasukan, string> = {
  PENJUALAN_POS: "Penjualan POS",
  SIMPANAN_ANGGOTA: "Simpanan Anggota",
  MODAL_HIBAH: "Modal / Hibah",
  LAINNYA: "Lainnya",
};

export const JENIS_ANOMALI_LABELS: Record<JenisAnomali, string> = {
  HARGA_PASAR: "Harga di Atas Pasar",
  HARGA_HET: "Pelanggaran HET",
  OVER_BUDGET: "Melebihi RAB",
  PENGELUARAN_LUAR_RAB: "Pengeluaran Luar RAB",
  PENGELUARAN_BERULANG: "Pengeluaran Berulang",
  TRANSAKSI_BESAR: "Transaksi Bernilai Besar",
  TANPA_BUKTI: "Tanpa Bukti Transaksi",
  BUKTI_TIDAK_VALID: "Bukti Tidak Valid",
  OVERRIDE_HARGA_BERULANG: "Override Harga Berulang",
  STOK_NEGATIF: "Stok Negatif",
  SELISIH_OPNAME: "Selisih Stok Opname",
  MARGIN_TIPIS: "Margin Tipis",
};

export const STATUS_ANOMALI_LABELS: Record<StatusAnomali, string> = {
  BARU: "Baru",
  DITINJAU: "Ditinjau",
  DALAM_PEMERIKSAAN: "Dalam Pemeriksaan",
  SELESAI_DIBENARKAN: "Selesai (Dibenarkan)",
  SELESAI_TERBUKTI: "Selesai (Terbukti)",
};

export function KeparahanBadge({ keparahan }: { keparahan: TingkatKeparahan }) {
  const cfg = {
    TINGGI: {
      cls: "border-[#E3BFB6] bg-[#F5E2DD] text-[#8A2C1C]",
      dot: "bg-[#B8432E]",
      label: "Tinggi",
    },
    SEDANG: {
      cls: "border-[#E2CCA4] bg-[#F7ECD9] text-[#714A10]",
      dot: "bg-[#C1862A]",
      label: "Sedang",
    },
    RENDAH: {
      cls: "border-[#BDD0D9] bg-[#E3ECF0] text-[#284958]",
      dot: "bg-[#5B8292]",
      label: "Rendah",
    },
  }[keparahan];

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${cfg.cls}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${cfg.dot}`} aria-hidden="true" />
      {cfg.label}
    </span>
  );
}

export function StatusAnomaliBadge({ status }: { status: StatusAnomali }) {
  const cfg = {
    BARU: "border-[#E3BFB6] bg-[#F5E2DD] text-[#8A2C1C]",
    DITINJAU: "border-[#BDD0D9] bg-[#E3ECF0] text-[#284958]",
    DALAM_PEMERIKSAAN: "border-[#E2CCA4] bg-[#F7ECD9] text-[#714A10]",
    SELESAI_DIBENARKAN: "border-[#C2D3BE] bg-[#E6EDE4] text-[#2F4F2B]",
    SELESAI_TERBUKTI: "border-[var(--border-strong)] bg-[#EFE8DC] text-[#1A2935]",
  }[status];

  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${cfg}`}
    >
      {STATUS_ANOMALI_LABELS[status]}
    </span>
  );
}

export function KepatuhanBadge({ kategori }: { kategori: KategoriKepatuhan }) {
  const cfg = {
    PATUH: {
      cls: "border-[#C2D3BE] bg-[#E6EDE4] text-[#2F4F2B]",
      dot: "bg-[#5E7E57]",
      label: "Patuh",
    },
    CUKUP: {
      cls: "border-[#E2CCA4] bg-[#F7ECD9] text-[#714A10]",
      dot: "bg-[#C1862A]",
      label: "Cukup",
    },
    PERLU_PEMBINAAN: {
      cls: "border-[#E3BFB6] bg-[#F5E2DD] text-[#8A2C1C]",
      dot: "bg-[#B8432E]",
      label: "Perlu Pembinaan",
    },
  }[kategori];

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${cfg.cls}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${cfg.dot}`} aria-hidden="true" />
      {cfg.label}
    </span>
  );
}

export function VerifikasiBuktiBadge({ status }: { status: StatusVerifikasi }) {
  const cfg = {
    BELUM_DIVERIFIKASI: {
      cls: "border-[#E2CCA4] bg-[#F7ECD9] text-[#714A10]",
      label: "Belum Diverifikasi",
    },
    VALID: {
      cls: "border-[#C2D3BE] bg-[#E6EDE4] text-[#2F4F2B]",
      label: "Valid",
    },
    TIDAK_VALID: {
      cls: "border-[#E3BFB6] bg-[#F5E2DD] text-[#8A2C1C]",
      label: "Tidak Valid",
    },
    PERLU_KLARIFIKASI: {
      cls: "border-[#BDD0D9] bg-[#E3ECF0] text-[#284958]",
      label: "Perlu Klarifikasi",
    },
  }[status];

  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${cfg.cls}`}
    >
      {cfg.label}
    </span>
  );
}

export function StatusBuktiBadge({ status }: { status: StatusBukti }) {
  const cfg = {
    LENGKAP: {
      cls: "border-[#C2D3BE] bg-[#E6EDE4] text-[#2F4F2B]",
      label: "Lengkap",
    },
    MENUNGGU_UNGGAH: {
      cls: "border-[#E2CCA4] bg-[#F7ECD9] text-[#714A10]",
      label: "Menunggu Unggah",
    },
    TANPA_BUKTI: {
      cls: "border-[#E3BFB6] bg-[#F5E2DD] text-[#8A2C1C]",
      label: "Tanpa Bukti",
    },
  }[status];

  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${cfg.cls}`}
    >
      {cfg.label}
    </span>
  );
}

export function DisclaimerBanner({ text = DISCLAIMER_HARGA_INDONESIA }: { text?: string }) {
  return (
    <div
      role="note"
      className="flex items-start gap-2.5 rounded-[10px] border border-[#BDD0D9] bg-[#E3ECF0]/60 px-4 py-3 text-xs leading-relaxed text-[#284958]"
    >
      <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#284958]" aria-hidden="true" />
      <p>{text}</p>
    </div>
  );
}

export function getCurrentPeriodeClient(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}
