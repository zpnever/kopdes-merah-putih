import { env } from "../../lib/env.ts";
import { ClickHouseAnalyticsRepository } from "./clickhouse.ts";
import type { AnalyticsRepository } from "./interface.ts";
import { PostgresAnalyticsRepository } from "./postgres.ts";

let singleton: AnalyticsRepository | null = null;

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
}

export { ClickHouseAnalyticsRepository } from "./clickhouse.ts";
export type * from "./interface.ts";
export { PostgresAnalyticsRepository } from "./postgres.ts";
