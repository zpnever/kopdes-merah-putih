// ClickHouse HTTP RW client internal (analytics_internal & ETL writer analytics_public).
// DILARANG diimpor dari `apps/api/src/modules/public/**` (gunakan `clickhouse-public.ts`).

import { ClickHouseHttpError, type ClickHouseParamValue } from "./clickhouse-public.ts";
import { env } from "./env.ts";

export { ClickHouseHttpError, type ClickHouseParamValue };

export interface ClickHouseClientOptions {
  baseUrl?: string;
  user?: string;
  password?: string;
  database?: "analytics_internal" | "analytics_public";
  timeoutMs?: number;
}

function encodeClickHouseParam(value: ClickHouseParamValue): string {
  if (typeof value === "boolean") return value ? "1" : "0";
  if (typeof value === "number") return String(value);
  if (typeof value === "string") return value;
  const escaped = value.map((item) => `'${item.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`);
  return `[${escaped.join(",")}]`;
}

/**
 * Format Date UTC ke format DateTime64(3, 'UTC') yang diterima JSONEachRow ClickHouse.
 */
export function toClickHouseDateTime64(date: Date): string {
  return date.toISOString().replace("T", " ").replace("Z", "");
}

/**
 * Menjalankan kueri SELECT berparameter ke ClickHouse (default database `analytics_internal`).
 */
export async function queryInternalClickHouse<T extends Record<string, unknown>>(
  sqlText: string,
  params: Record<string, ClickHouseParamValue> = {},
  options?: ClickHouseClientOptions,
): Promise<T[]> {
  const baseUrl = (options?.baseUrl ?? env.clickhouseUrl).replace(/\/+$/, "");
  const user = options?.user ?? env.clickhouseUser;
  const password = options?.password ?? env.clickhousePassword;
  const database = options?.database ?? "analytics_internal";
  const timeoutMs = options?.timeoutMs ?? env.clickhouseTimeoutMs;

  const url = new URL(`${baseUrl}/`);
  url.searchParams.set("database", database);
  url.searchParams.set("default_format", "JSONEachRow");

  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(`param_${key}`, encodeClickHouseParam(value));
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url.toString(), {
      method: "POST",
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "X-ClickHouse-User": user,
        "X-ClickHouse-Key": password,
      },
      body: sqlText,
      signal: controller.signal,
    });

    const text = await res.text();
    if (!res.ok) {
      throw new ClickHouseHttpError(res.status, text);
    }

    const trimmed = text.trim();
    if (!trimmed) return [];

    return trimmed
      .split("\n")
      .filter((line) => line.length > 0)
      .map((line) => JSON.parse(line) as T);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Menjalankan perintah DDL/maintenance (TRUNCATE, OPTIMIZE, ALTER, dll.) di ClickHouse.
 */
export async function execClickHouseCommand(
  sqlText: string,
  options?: ClickHouseClientOptions,
): Promise<void> {
  const baseUrl = (options?.baseUrl ?? env.clickhouseUrl).replace(/\/+$/, "");
  const user = options?.user ?? env.clickhouseUser;
  const password = options?.password ?? env.clickhousePassword;
  const database = options?.database ?? "analytics_internal";
  const timeoutMs = options?.timeoutMs ?? env.clickhouseTimeoutMs;

  const url = new URL(`${baseUrl}/`);
  url.searchParams.set("database", database);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url.toString(), {
      method: "POST",
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "X-ClickHouse-User": user,
        "X-ClickHouse-Key": password,
      },
      body: sqlText,
      signal: controller.signal,
    });
    if (!res.ok) {
      const text = await res.text();
      throw new ClickHouseHttpError(res.status, text);
    }
  } finally {
    clearTimeout(timer);
  }
}

const VALID_TABLE_NAME = /^(analytics_public|analytics_internal)\.[a-z0-9_]+$/;

/**
 * Batch INSERT format JSONEachRow (dipecah per `chunkSize` baris agar hemat memori).
 */
export async function insertClickHouseRows<T extends Record<string, unknown>>(
  tableName: string,
  rows: readonly T[],
  options?: ClickHouseClientOptions & { chunkSize?: number },
): Promise<number> {
  if (!VALID_TABLE_NAME.test(tableName)) {
    throw new Error(`Nama tabel ClickHouse tidak valid: ${tableName}`);
  }
  if (rows.length === 0) return 0;

  const baseUrl = (options?.baseUrl ?? env.clickhouseUrl).replace(/\/+$/, "");
  const user = options?.user ?? env.clickhouseUser;
  const password = options?.password ?? env.clickhousePassword;
  const timeoutMs = options?.timeoutMs ?? Math.max(env.clickhouseTimeoutMs, 30_000);
  const chunkSize = Math.max(1, options?.chunkSize ?? 1000);

  let inserted = 0;
  for (let i = 0; i < rows.length; i += chunkSize) {
    const slice = rows.slice(i, i + chunkSize);
    const payload = `${slice.map((r) => JSON.stringify(r)).join("\n")}\n`;

    const url = new URL(`${baseUrl}/`);
    url.searchParams.set("query", `INSERT INTO ${tableName} FORMAT JSONEachRow`);
    url.searchParams.set("date_time_input_format", "best_effort");

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url.toString(), {
        method: "POST",
        headers: {
          "Content-Type": "application/x-ndjson; charset=utf-8",
          "X-ClickHouse-User": user,
          "X-ClickHouse-Key": password,
        },
        body: payload,
        signal: controller.signal,
      });
      if (!res.ok) {
        const text = await res.text();
        throw new ClickHouseHttpError(res.status, text);
      }
      inserted += slice.length;
    } finally {
      clearTimeout(timer);
    }
  }

  return inserted;
}

/**
 * Health check ringan ClickHouse (`/ping`).
 */
export async function pingClickHouse(
  timeoutMs = 1500,
  baseUrl?: string,
): Promise<"ok" | "unavailable"> {
  const target = (baseUrl ?? env.clickhouseUrl).replace(/\/+$/, "");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${target}/ping`, { signal: controller.signal });
    if (!res.ok) return "unavailable";
    const body = (await res.text()).trim();
    return body === "Ok." ? "ok" : "unavailable";
  } catch {
    return "unavailable";
  } finally {
    clearTimeout(timer);
  }
}
