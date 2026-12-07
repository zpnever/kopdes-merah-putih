import type { ApiEnvelope, ErrorEnvelope } from "@kopdes/shared/schemas";

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: ErrorEnvelope["error"]["code"];
  readonly details?: unknown;
  readonly requestId?: string;

  constructor(status: number, envelope: ErrorEnvelope) {
    super(envelope.error.message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = envelope.error.code;
    this.details = envelope.error.details;
    this.requestId = envelope.meta.request_id;
  }
}

export async function requestJson<T>(url: string, init?: RequestInit): Promise<ApiEnvelope<T>> {
  const headers = new Headers(init?.headers);
  if (!headers.has("Accept")) {
    headers.set("Accept", "application/json");
  }
  if (init?.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(url, {
    ...init,
    headers,
  });

  const payload = (await response.json()) as ApiEnvelope<T>;
  if (!response.ok && !payload.success) {
    throw new ApiClientError(response.status, payload);
  }
  return payload;
}
