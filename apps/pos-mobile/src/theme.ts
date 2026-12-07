import { COLORS } from "@kopdes/ui/tokens";

/**
 * Palet *Fieldnote Nusantara* (Warm Risograph Editorial) untuk inline style React Native
 * (ikon `lucide-react-native`, `StatusBar`, `ActivityIndicator`, border, dan shadow halus).
 */
export const POS_COLORS = {
  bgVoid: COLORS.bgVoid, // #E8E0D1
  bg: COLORS.surfaceBg, // #F5F0E5
  sidebar: COLORS.surfaceSidebar, // #EDE6D8
  card: COLORS.surfaceCard, // #FCF9F3
  elevated: COLORS.surfaceElevated, // #F1EADC
  paperWhite: "#FFFFFF", // khusus struk thermal 58mm & QRIS

  border: COLORS.borderDefault, // #DDD4C6
  hairline: COLORS.borderHairline, // #E9E2D6
  borderStrong: COLORS.borderStrong, // #C6BBAA

  ink: COLORS.inkPrimary, // #1A2935 (CTA pill utama + teks utama)
  inkHover: COLORS.inkPrimaryHover, // #253949
  inkSecondary: COLORS.textSecondary, // #4C5A64
  inkMuted: COLORS.textSubtle, // #66737C
  inkCream: "#F6F1E9",

  brand: COLORS.brandPrimary, // #B8432E (terracotta aksen, active bar, badge, void)
  brandHover: COLORS.brandPrimaryHover, // #9B3523
  brandSoft: COLORS.brandSoft, // #F5E2DD
  brandBorder: "#E3BFB6",

  sage: COLORS.accentSage, // #7E9179
  mist: COLORS.accentMist, // #8FA9B4
  blush: COLORS.accentBlush, // #DFB4A8

  success: COLORS.statusSuccess, // #2F4F2B
  successBg: COLORS.statusSuccessBg, // #E6EDE4
  successBorder: "#C5D5C1",
  successDot: "#5E7E57",

  warning: COLORS.statusWarning, // #714A10
  warningBg: COLORS.statusWarningBg, // #F7ECD9
  warningBorder: "#E4CFA9",
  warningDot: "#C1862A",

  danger: COLORS.statusDanger, // #8A2C1C
  dangerBg: COLORS.statusDangerBg, // #F5E2DD
  dangerBorder: "#E3BFB6",
  dangerDot: COLORS.brandPrimary, // #B8432E

  info: COLORS.statusInfo, // #284958
  infoBg: COLORS.statusInfoBg, // #E3ECF0
  infoBorder: "#C1D3DC",
  infoDot: "#5B8292",
} as const;

export const POS_FONTS = {
  displayRegular: "Newsreader_400Regular",
  display: "Newsreader_500Medium",
  displaySemiBold: "Newsreader_600SemiBold",
  displayBold: "Newsreader_700Bold",
  sans: "PlusJakartaSans_400Regular",
  sansMedium: "PlusJakartaSans_500Medium",
  sansSemiBold: "PlusJakartaSans_600SemiBold",
  sansBold: "PlusJakartaSans_700Bold",
  mono: "IBMPlexMono_400Regular",
  monoMedium: "IBMPlexMono_500Medium",
  monoSemiBold: "IBMPlexMono_600SemiBold",
} as const;

export const SOFT_CARD_SHADOW = {
  shadowColor: "#1A2935",
  shadowOffset: { width: 0, height: 1 },
  shadowOpacity: 0.04,
  shadowRadius: 4,
  elevation: 1,
} as const;

export const POPOVER_SHADOW = {
  shadowColor: "#1A2935",
  shadowOffset: { width: 0, height: 8 },
  shadowOpacity: 0.12,
  shadowRadius: 20,
  elevation: 10,
} as const;

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "K";
  if (parts.length === 1) return (parts[0] ?? "K").slice(0, 2).toUpperCase();
  return `${parts[0]?.[0] ?? ""}${parts[parts.length - 1]?.[0] ?? ""}`.toUpperCase();
}
