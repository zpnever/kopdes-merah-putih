import { createInternalClient } from "@kopdes/api-client/internal";
import { USER_ROLES } from "@kopdes/shared/enums";
import { COLORS } from "@kopdes/ui/tokens";

/**
 * Scaffold Phase 0 untuk `apps/pos-mobile` (Android 8.0+ Tablet Landscape).
 * Runtime Expo, React Native, expo-sqlite + Drizzle outbox, kamera barcode, dan
 * printer ESC/POS Bluetooth 58mm akan ditambahkan pada Phase 3.
 */
export const POS_CONFIG = {
  appName: "Kopdes Merah Putih POS",
  targetPlatform: "android-tablet-landscape",
  allowedRole: USER_ROLES[0], // "KASIR"
  brandPrimary: COLORS.brandPrimary,
  offlineGraceHours: 72,
  maxBatchSize: 25,
} as const;

export function createPosApiClient(baseUrl: string, getAccessToken: () => Promise<string | null>) {
  return createInternalClient({
    baseUrl,
    getAccessToken,
    credentials: "omit",
  });
}
