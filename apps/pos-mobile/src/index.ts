import { createInternalClient } from "@kopdes/api-client/internal";
import { resolvePublicWebBaseUrl } from "./config";

export { POS_CONFIG, resolvePublicWebBaseUrl } from "./config";
export type {
  CartComputedItem,
  CartRawItem,
  CartSummary,
  DiskStatus,
  LocalBarang,
  LocalKopdesProfile,
  LocalPemasok,
  LocalPembelian,
  LocalPenjualan,
  LocalPromoBarang,
  LocalSesiKasir,
  PhotoUploadQueueRow,
  PosRoute,
  PosUserSession,
  SyncOutboxRow,
  SyncStatusSnapshot,
  ThermalPrinterDevice,
} from "./types";

export function createPosApiClient(baseUrl: string, getAccessToken: () => Promise<string | null>) {
  return createInternalClient({
    baseUrl,
    getAccessToken,
    credentials: "omit",
  });
}

export function buildPublicKopdesQrUrl(publicWebBaseUrl: string, kopdesSlug: string): string {
  const cleanBase = (publicWebBaseUrl || resolvePublicWebBaseUrl()).replace(/\/+$/, "");
  const cleanSlug = encodeURIComponent(kopdesSlug.trim());
  return `${cleanBase}/kopdes/${cleanSlug}`;
}
