import { Queue } from "bullmq";
import { env } from "../lib/env.ts";
import { logger } from "../lib/logger.ts";

export const QUEUE_NAMES = {
  anomaly: "kopdes-anomaly",
  compliance: "kopdes-compliance",
  price: "kopdes-price",
  olap: "kopdes-olap",
} as const;

export interface OlapSyncJobPayload {
  mode?: "incremental" | "full";
  triggeredBy?: "SCHEDULE" | "MANUAL";
  triggeredByUserId?: string | null;
}

export interface ComplianceJobPayload {
  kopdesId?: string;
  periode: string;
}

export interface AnomalySweepJobPayload {
  triggeredBy?: string;
}

export interface PriceFetchJobPayload {
  adapter?: "pihps" | "mock";
  start_date?: string;
  end_date?: string;
  region_codes?: string[];
  commodity_codes?: string[];
  triggeredBy: "SCHEDULE" | "MANUAL";
  triggeredByUserId?: string | null;
}

export interface PriceRecomputeJobPayload {
  kopdesId?: string;
  komoditasIds?: string[];
  reason?: string;
}

export type PriceQueuePayload = PriceFetchJobPayload | PriceRecomputeJobPayload;

function parseRedisConnectionOptions(redisUrl: string) {
  const parsed = new URL(redisUrl);
  return {
    host: parsed.hostname || "127.0.0.1",
    port: parsed.port ? Number(parsed.port) : 6379,
    password: parsed.password || undefined,
    username: parsed.username || undefined,
    maxRetriesPerRequest: null as null,
  };
}

export function getBullmqConnection() {
  return parseRedisConnectionOptions(env.redisUrl);
}

let anomalyQueue: Queue<AnomalySweepJobPayload> | null = null;
let complianceQueue: Queue<ComplianceJobPayload> | null = null;
let priceQueue: Queue<PriceQueuePayload> | null = null;
let olapQueue: Queue<OlapSyncJobPayload> | null = null;

export function getAnomalyQueue(): Queue<AnomalySweepJobPayload> {
  if (!anomalyQueue) {
    anomalyQueue = new Queue<AnomalySweepJobPayload>(QUEUE_NAMES.anomaly, {
      connection: getBullmqConnection(),
      defaultJobOptions: {
        attempts: 2,
        backoff: { type: "exponential", delay: 30_000 },
        removeOnComplete: 100,
        removeOnFail: 200,
      },
    });
  }
  return anomalyQueue;
}

export function getComplianceQueue(): Queue<ComplianceJobPayload> {
  if (!complianceQueue) {
    complianceQueue = new Queue<ComplianceJobPayload>(QUEUE_NAMES.compliance, {
      connection: getBullmqConnection(),
      defaultJobOptions: {
        attempts: 2,
        backoff: { type: "exponential", delay: 15_000 },
        removeOnComplete: 100,
        removeOnFail: 200,
      },
    });
  }
  return complianceQueue;
}

export function getPriceQueue(): Queue<PriceQueuePayload> {
  if (!priceQueue) {
    priceQueue = new Queue<PriceQueuePayload>(QUEUE_NAMES.price, {
      connection: getBullmqConnection(),
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: "custom" }, // 1m, 5m, 15m di worker.ts backoffStrategy (ARCHITECTURE.md §8)
        removeOnComplete: 100,
        removeOnFail: 200,
      },
    });
  }
  return priceQueue;
}

/**
 * Menjadwalkan recalculation kepatuhan ke BullMQ (best-effort, non-blocking).
 */
export async function enqueueComplianceRecalc(kopdesId: string, periode: string): Promise<void> {
  if (!env.enableBullmqEnqueue) return;
  try {
    const queue = getComplianceQueue();
    await queue.add(
      "compliance:recompute",
      { kopdesId, periode },
      { jobId: `compliance:${kopdesId}:${periode}:${Math.floor(Date.now() / 5000)}` },
    );
  } catch (err) {
    logger.warn({ err, kopdesId, periode }, "Gagal enqueue job compliance:recompute ke BullMQ");
  }
}

/**
 * Menjadwalkan `price:recompute-comparisons` ke BullMQ (best-effort, non-blocking).
 */
export async function enqueuePriceRecompute(payload: PriceRecomputeJobPayload): Promise<void> {
  if (!env.enableBullmqEnqueue) return;
  try {
    const queue = getPriceQueue();
    const scopeKey = payload.kopdesId ?? "global";
    await queue.add("price:recompute-comparisons", payload, {
      jobId: `price-recompute:${scopeKey}:${Math.floor(Date.now() / 5000)}`,
    });
  } catch (err) {
    logger.warn({ err, payload }, "Gagal enqueue job price:recompute-comparisons ke BullMQ");
  }
}

export function getOlapQueue(): Queue<OlapSyncJobPayload> {
  if (!olapQueue) {
    olapQueue = new Queue<OlapSyncJobPayload>(QUEUE_NAMES.olap, {
      connection: getBullmqConnection(),
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: "exponential", delay: 15_000 },
        removeOnComplete: 100,
        removeOnFail: 200,
      },
    });
  }
  return olapQueue;
}

export async function enqueueOlapSync(payload: OlapSyncJobPayload = {}): Promise<void> {
  if (!env.enableBullmqEnqueue || !env.olapSyncEnabled) return;
  try {
    const queue = getOlapQueue();
    const mode = payload.mode ?? "incremental";
    await queue.add(
      "olap:sync-clickhouse",
      { mode, triggeredBy: payload.triggeredBy ?? "MANUAL", ...payload },
      { jobId: `olap-sync:${mode}:${Math.floor(Date.now() / 10_000)}` },
    );
  } catch (err) {
    logger.warn({ err, payload }, "Gagal enqueue job olap:sync-clickhouse ke BullMQ");
  }
}

export async function closeQueues(): Promise<void> {
  await Promise.allSettled([
    anomalyQueue?.close(),
    complianceQueue?.close(),
    priceQueue?.close(),
    olapQueue?.close(),
  ]);
  anomalyQueue = null;
  complianceQueue = null;
  priceQueue = null;
  olapQueue = null;
}
