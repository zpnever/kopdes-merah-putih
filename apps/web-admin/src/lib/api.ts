import { createInternalClient } from "@kopdes/api-client/internal";

export const internalApi = createInternalClient({
  baseUrl: process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:3001",
  credentials: "include",
});
