import type { ApiEnvelope } from "@kopdes/shared/schemas";
import { requestJson } from "./shared.ts";

export interface InternalClientOptions {
  baseUrl: string;
  getAccessToken?: () => string | null | Promise<string | null>;
  credentials?: RequestCredentials;
}

/**
 * HTTP client KHUSUS namespace internal (`/api/v1/internal/*`).
 * DILARANG diimpor oleh `apps/web-public` (BR-10).
 */
export function createInternalClient(options: InternalClientOptions) {
  const base = options.baseUrl.replace(/\/+$/, "");

  async function buildHeaders(extra?: HeadersInit): Promise<Headers> {
    const headers = new Headers(extra);
    if (options.getAccessToken) {
      const token = await options.getAccessToken();
      if (token) {
        headers.set("Authorization", `Bearer ${token}`);
      }
    }
    return headers;
  }

  return {
    async request<T>(path: string, init?: RequestInit): Promise<ApiEnvelope<T>> {
      const normalized = path.startsWith("/") ? path : `/${path}`;
      const headers = await buildHeaders(init?.headers);
      return requestJson<T>(`${base}/api/v1/internal${normalized}`, {
        ...init,
        headers,
        credentials: options.credentials ?? "include",
      });
    },
  };
}

export { ApiClientError } from "./shared.ts";
