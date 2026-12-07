import type { ApiEnvelope } from "@kopdes/shared/schemas";
import { requestJson } from "./shared.ts";

export interface PublicClientOptions {
  baseUrl: string;
}

/**
 * HTTP client KHUSUS namespace publik (`/api/v1/public/*`).
 * Tanpa kredensial/cookie internal untuk menjamin isolasi BR-10.
 */
export function createPublicClient(options: PublicClientOptions) {
  const base = options.baseUrl.replace(/\/+$/, "");

  return {
    get<T>(
      path: string,
      init?: Omit<RequestInit, "method" | "credentials">,
    ): Promise<ApiEnvelope<T>> {
      const normalized = path.startsWith("/") ? path : `/${path}`;
      return requestJson<T>(`${base}/api/v1/public${normalized}`, {
        ...init,
        method: "GET",
        credentials: "omit",
      });
    },
    post<T>(
      path: string,
      body: unknown,
      init?: Omit<RequestInit, "method" | "body" | "credentials">,
    ): Promise<ApiEnvelope<T>> {
      const normalized = path.startsWith("/") ? path : `/${path}`;
      return requestJson<T>(`${base}/api/v1/public${normalized}`, {
        ...init,
        method: "POST",
        credentials: "omit",
        body: JSON.stringify(body),
      });
    },
  };
}

export { ApiClientError } from "./shared.ts";
