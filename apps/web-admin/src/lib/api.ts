import { ApiClientError, createInternalClient } from "@kopdes/api-client/internal";
import type { SuccessEnvelope } from "@kopdes/shared/schemas";

// Pakai same-origin relative path agar cookie HttpOnly diteruskan lewat Next.js rewrites
const rawClient = createInternalClient({
  baseUrl: "",
  credentials: "include",
});

let refreshPromise: Promise<boolean> | null = null;

async function trySilentRefresh(): Promise<boolean> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const res = await rawClient.request("/auth/refresh", {
          method: "POST",
          body: JSON.stringify({}),
        });
        return res.success;
      } catch {
        return false;
      } finally {
        refreshPromise = null;
      }
    })();
  }
  return refreshPromise;
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
    body?: unknown;
    skipAuthRefresh?: boolean;
  } = {},
): Promise<SuccessEnvelope<T>> {
  const serializedBody =
    options.body === undefined
      ? undefined
      : options.body instanceof FormData
        ? options.body
        : JSON.stringify(options.body);

  const init: RequestInit = {
    method: options.method ?? "GET",
    ...(serializedBody !== undefined ? { body: serializedBody } : {}),
  };

  try {
    const res = await rawClient.request<T>(path, init);
    if (!res.success) {
      throw new ApiClientError(500, res);
    }
    return res;
  } catch (err) {
    if (
      err instanceof ApiClientError &&
      err.status === 401 &&
      !options.skipAuthRefresh &&
      !path.startsWith("/auth/login") &&
      !path.startsWith("/auth/refresh")
    ) {
      const refreshed = await trySilentRefresh();
      if (refreshed) {
        const retry = await rawClient.request<T>(path, init);
        if (retry.success) return retry;
      }
    }
    throw err;
  }
}

export { ApiClientError };
