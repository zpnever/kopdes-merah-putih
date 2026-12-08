import { env } from "../../lib/env.ts";
import { logger } from "../../lib/logger.ts";
import { getLastOlapSyncedAt } from "../../modules/olap/sync.ts";
import { ClickHouseAnalyticsRepository } from "./clickhouse.ts";
import type { AnalyticsRepository, AnalyticsSourceMeta } from "./interface.ts";
import { PostgresAnalyticsRepository } from "./postgres.ts";

let singleton: AnalyticsRepository | null = null;
const chSingleton = new ClickHouseAnalyticsRepository();
const pgSingleton = new PostgresAnalyticsRepository();

// Circuit breaker ringan 5 detik agar request paralel tidak menunggu timeout berulang saat ClickHouse mati
let chCooldownUntil = 0;
let chLastFailureMessage: string | null = null;

export function createAnalyticsRepository(
  driver: "postgres" | "clickhouse" = env.analyticsDriver,
): AnalyticsRepository {
  return driver === "clickhouse"
    ? new ClickHouseAnalyticsRepository()
    : new PostgresAnalyticsRepository();
}

export function getAnalyticsRepository(): AnalyticsRepository {
  if (!singleton) {
    singleton = createAnalyticsRepository(env.analyticsDriver);
  }
  return singleton;
}

export function resetAnalyticsRepository(): void {
  singleton = null;
  chCooldownUntil = 0;
  chLastFailureMessage = null;
}

export function clearClickHouseFallbackCooldown(): void {
  chCooldownUntil = 0;
  chLastFailureMessage = null;
}

/**
 * Menjalankan kueri analitik memakai driver terkonfigurasi (`ANALYTICS_DRIVER`),
 * dengan auto-fallback aman ke PostgreSQL ketika `clickhouse` tidak terjangkau.
 * Mengembalikan metadata sumber data (`source`, `fallback`, `last_synced_at`) untuk badge UI.
 */
export async function runWithAnalyticsFallback<T>(
  operationName: string,
  executor: (repo: AnalyticsRepository) => Promise<T>,
): Promise<{ data: T; sourceMeta: AnalyticsSourceMeta }> {
  const configured = env.analyticsDriver;
  if (configured !== "clickhouse") {
    const data = await executor(pgSingleton);
    return {
      data,
      sourceMeta: {
        source: "postgres",
        configured_driver: "postgres",
        fallback: false,
        fallback_reason: null,
        last_synced_at: null,
      },
    };
  }

  const now = Date.now();
  if (now < chCooldownUntil) {
    const data = await executor(pgSingleton);
    return {
      data,
      sourceMeta: {
        source: "postgres",
        configured_driver: "clickhouse",
        fallback: true,
        fallback_reason:
          chLastFailureMessage ??
          "ClickHouse tidak terjangkau; data sementara dibaca dari PostgreSQL.",
        last_synced_at: null,
      },
    };
  }

  try {
    const [data, lastSyncedAt] = await Promise.all([executor(chSingleton), getLastOlapSyncedAt()]);
    return {
      data,
      sourceMeta: {
        source: "clickhouse",
        configured_driver: "clickhouse",
        fallback: false,
        fallback_reason: null,
        last_synced_at: lastSyncedAt,
      },
    };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    chCooldownUntil = Date.now() + 5_000;
    chLastFailureMessage = "ClickHouse tidak terjangkau; data sementara dibaca dari PostgreSQL.";
    logger.warn(
      { operationName, err: rawMsg.slice(0, 300) },
      "Fallback kueri analitik ke PostgreSQL karena ClickHouse gagal dijangkau",
    );
    const data = await executor(pgSingleton);
    return {
      data,
      sourceMeta: {
        source: "postgres",
        configured_driver: "clickhouse",
        fallback: true,
        fallback_reason: chLastFailureMessage,
        last_synced_at: null,
      },
    };
  }
}

export { ClickHouseAnalyticsRepository } from "./clickhouse.ts";
export * from "./helpers.ts";
export type * from "./interface.ts";
export { PostgresAnalyticsRepository } from "./postgres.ts";
