// Token desain Kopdes Merah Putih — Dark Cinematic Editorial (Web) + POS Tablet constants.
// Rujukan: docs/UI_SCREENS.md §1

export const COLORS = {
  bgVoid: "#090D12",
  surfaceBg: "#0E141A",
  surfaceCard: "#141C24",
  surfaceElevated: "#1A242F",
  borderDefault: "#232E3A",
  borderHairline: "rgba(255, 255, 255, 0.09)",
  borderStrong: "rgba(255, 255, 255, 0.18)",
  brandPrimary: "#DC2F24",
  brandPrimaryHover: "#B91C1C",
  brandSoft: "rgba(220, 47, 36, 0.14)",
  textPrimary: "#F5F7FA",
  textSecondary: "#9AA7B8",
  textSubtle: "#64748B",
  statusSuccess: "#4ADE80",
  statusSuccessBg: "rgba(34, 197, 94, 0.12)",
  statusWarning: "#FBBF24",
  statusWarningBg: "rgba(245, 158, 11, 0.12)",
  statusDanger: "#F87171",
  statusDangerBg: "rgba(239, 68, 68, 0.12)",
  statusInfo: "#60A5FA",
  statusInfoBg: "rgba(59, 130, 246, 0.12)",
} as const;

// Token terang kontras tinggi khusus aplikasi kasir Android Tablet (Phase 3, Mockup Figma)
export const POS_LIGHT_COLORS = {
  brandPrimary: "#C81E1E",
  brandPrimaryHover: "#991B1B",
  brandSoft: "#FEF2F2",
  surfaceBg: "#F8FAFC",
  surfaceCard: "#FFFFFF",
  borderDefault: "#E2E8F0",
  textPrimary: "#0F172A",
  textSecondary: "#475569",
  statusSuccess: "#16A34A",
  statusSuccessBg: "#DCFCE7",
  statusWarning: "#D97706",
  statusWarningBg: "#FEF3C7",
  statusDanger: "#DC2626",
  statusDangerBg: "#FEE2E2",
  statusInfo: "#1D4ED8",
  statusInfoBg: "#DBEAFE",
} as const;

export const TOUCH_TARGET_MIN_DP = 44;
export const TOUCH_CTA_MIN_DP = 56;

export const ROLE_LABELS = {
  KASIR: "Kasir",
  PENGURUS: "Pengurus Koperasi",
  PEMERINTAH: "Pemerintah / Dinas",
  ADMINISTRATOR: "Administrator Sistem",
} as const;

export const SCOPE_LEVEL_LABELS = {
  NASIONAL: "Nasional",
  PROVINSI: "Provinsi",
  KAB_KOTA: "Kabupaten / Kota",
} as const;

export const STATUS_LABELS = {
  AKTIF: "Aktif",
  NONAKTIF: "Nonaktif",
} as const;
