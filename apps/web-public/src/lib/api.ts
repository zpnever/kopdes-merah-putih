import { createPublicClient } from "@kopdes/api-client/public";

export const publicApi = createPublicClient({
  baseUrl: process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:3001",
});
