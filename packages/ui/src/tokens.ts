// Token desain Kopdes Merah Putih — Warm Risograph Editorial (Web) + POS Tablet constants.
// Rujukan: docs/UI_SCREENS.md §1

export const COLORS = {
  bgVoid: "#E8E0D1",
  surfaceBg: "#F5F0E5",
  surfaceSidebar: "#EDE6D8",
  surfaceCard: "#FCF9F3",
  surfaceElevated: "#F1EADC",
  borderDefault: "#DDD4C6",
  borderHairline: "#E9E2D6",
  borderStrong: "#C6BBAA",
  inkPrimary: "#1A2935",
  inkPrimaryHover: "#253949",
  brandPrimary: "#B8432E",
  brandPrimaryHover: "#9B3523",
  brandSoft: "#F5E2DD",
  accentSage: "#7E9179",
  accentMist: "#8FA9B4",
  accentBlush: "#DFB4A8",
  textPrimary: "#1A2935",
  textSecondary: "#4C5A64",
  textSubtle: "#66737C",
  statusSuccess: "#2F4F2B",
  statusSuccessBg: "#E6EDE4",
  statusWarning: "#714A10",
  statusWarningBg: "#F7ECD9",
  statusDanger: "#8A2C1C",
  statusDangerBg: "#F5E2DD",
  statusInfo: "#284958",
  statusInfoBg: "#E3ECF0",
} as const;

// Token aplikasi kasir Android Tablet — diselaraskan dengan Warm Risograph Editorial ("Fieldnote Nusantara")
export const POS_LIGHT_COLORS = {
  bgVoid: COLORS.bgVoid,
  surfaceBg: COLORS.surfaceBg,
  surfaceSidebar: COLORS.surfaceSidebar,
  surfaceCard: COLORS.surfaceCard,
  surfaceElevated: COLORS.surfaceElevated,
  borderDefault: COLORS.borderDefault,
  borderHairline: COLORS.borderHairline,
  borderStrong: COLORS.borderStrong,
  inkPrimary: COLORS.inkPrimary,
  inkPrimaryHover: COLORS.inkPrimaryHover,
  brandPrimary: COLORS.brandPrimary,
  brandPrimaryHover: COLORS.brandPrimaryHover,
  brandSoft: COLORS.brandSoft,
  brandBorder: "#E3BFB6",
  accentSage: COLORS.accentSage,
  accentMist: COLORS.accentMist,
  accentBlush: COLORS.accentBlush,
  textPrimary: COLORS.textPrimary,
  textSecondary: COLORS.textSecondary,
  textSubtle: COLORS.textSubtle,
  statusSuccess: COLORS.statusSuccess,
  statusSuccessBg: COLORS.statusSuccessBg,
  statusSuccessDot: "#5E7E57",
  statusWarning: COLORS.statusWarning,
  statusWarningBg: COLORS.statusWarningBg,
  statusWarningDot: "#C1862A",
  statusDanger: COLORS.statusDanger,
  statusDangerBg: COLORS.statusDangerBg,
  statusDangerDot: COLORS.brandPrimary,
  statusInfo: COLORS.statusInfo,
  statusInfoBg: COLORS.statusInfoBg,
  statusInfoDot: "#5B8292",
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
