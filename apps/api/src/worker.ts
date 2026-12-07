import { getInternalRwDb } from "@kopdes/db/internal";
import { Worker } from "bullmq";
import { pingClickHouse } from "./lib/clickhouse.ts";
import { env } from "./lib/env.ts";
import { logger } from "./lib/logger.ts";
import { ensureRedisConnected } from "./lib/redis.ts";
import { runAnomalyDailySweep } from "./modules/anomali/detector.ts";
import { recomputeAllActiveComparisons, runPriceFetchJob } from "./modules/harga/price-engine.ts";
import {
  calculateAndPersistCompliance,
  currentPeriodeWib,
  recomputeComplianceAllActiveKopdes,
} from "./modules/kepatuhan/service.ts";
import { syncPostgresToClickHouse } from "./modules/olap/sync.ts";
import {
  type AnomalySweepJobPayload,
  type ComplianceJobPayload,
  type OlapSyncJobPayload,
  type PriceFetchJobPayload,
  type PriceQueuePayload,
  type PriceRecomputeJobPayload,
  QUEUE_NAMES,
  getAnomalyQueue,
  getBullmqConnection,
  getComplianceQueue,
  getOlapQueue,
  getPriceQueue,
} from "./queues/index.ts";

async function withRedisLock<T>(
  lockKey: string,
  ttlSeconds: number,
  fn: () => Promise<T>,
): Promise<{ skipped: boolean; result?: T }> {
  const redis = await ensureRedisConnected();
  const acquired = await redis.set(lockKey, String(Date.now()), "EX", ttlSeconds, "NX");
  if (!acquired) {
    logger.warn({ lockKey }, "Job dilewati karena Redis lock masih aktif");
    return { skipped: true };
  }
  try {
    const result = await fn();
    return { skipped: false, result };
  } finally {
    await redis.del(lockKey).catch(() => {});
  }
}

export async function startWorker() {
  const connection = getBullmqConnection();
  const db = getInternalRwDb();

  // Daftarkan jadwal berkala (ARCHITECTURE.md §8 & API_PIHIPS_CONTRACT.md §6)
  const anomalyQueue = getAnomalyQueue();
  await anomalyQueue.upsertJobScheduler(
    "anomaly-daily-sweep-scheduler",
    { pattern: process.env.ANOMALY_SWEEP_CRON ?? "0 18 * * *" }, // 01:00 WIB
    { name: "anomaly:daily-sweep", data: { triggeredBy: "scheduler" } },
  );

  const complianceQueue = getComplianceQueue();
  await complianceQueue.upsertJobScheduler(
    "compliance-daily-scheduler",
    { pattern: process.env.COMPLIANCE_RECOMPUTE_CRON ?? "0 19 * * *" }, // 02:00 WIB
    { name: "compliance:recompute", data: { periode: currentPeriodeWib() } },
  );

  const priceQueue = getPriceQueue();
  await priceQueue.upsertJobScheduler(
    "price-fetch-pihps-scheduler",
    { pattern: env.priceFetchCron }, // default `0 0,8 * * *` UTC = 07:00 & 15:00 WIB
    {
      name: "price:fetch-pihps",
      data: {
        triggeredBy: "SCHEDULE",
      } satisfies PriceFetchJobPayload,
    },
  );

  // Jadwal sinkronisasi OLAP ClickHouse tiap 5 menit (ARCHITECTURE.md §8, P6-02)
  const olapQueue = getOlapQueue();
  await olapQueue.upsertJobScheduler(
    "olap-sync-clickhouse-scheduler",
    { pattern: env.olapSyncCron }, // default `*/5 * * * *`
    {
      name: "olap:sync-clickhouse",
      data: {
        mode: "incremental",
        triggeredBy: "SCHEDULE",
      } satisfies OlapSyncJobPayload,
    },
  );

  const anomalyWorker = new Worker<AnomalySweepJobPayload>(
    QUEUE_NAMES.anomaly,
    async (job) => {
      logger.info({ jobId: job.id, name: job.name }, "Menjalankan job anomaly sweep");
      const out = await withRedisLock("lock:anomaly:daily-sweep", 900, () =>
        runAnomalyDailySweep(db),
      );
      logger.info({ jobId: job.id, out }, "Job anomaly sweep selesai");
      return out;
    },
    { connection, concurrency: 1 },
  );

  const complianceWorker = new Worker<ComplianceJobPayload>(
    QUEUE_NAMES.compliance,
    async (job) => {
      const periode = job.data.periode || currentPeriodeWib();
      if (job.data.kopdesId) {
        const res = await calculateAndPersistCompliance(db, {
          kopdesId: job.data.kopdesId,
          periode,
        });
        return { kopdesId: job.data.kopdesId, periode, skor: res.skor_total };
      }
      const out = await withRedisLock(`lock:compliance:all:${periode}`, 900, () =>
        recomputeComplianceAllActiveKopdes(db, periode),
      );
      return out;
    },
    { connection, concurrency: 2 },
  );

  const priceWorker = new Worker<PriceQueuePayload>(
    QUEUE_NAMES.price,
    async (job) => {
      if (job.name === "price:fetch-pihps") {
        const data = job.data as PriceFetchJobPayload;
        logger.info(
          {
            jobId: job.id,
            adapter: data.adapter ?? env.priceAdapter,
            triggeredBy: data.triggeredBy,
          },
          "Menjalankan job price:fetch-pihps",
        );
        const result = await runPriceFetchJob(db, {
          adapter: data.adapter,
          start_date: data.start_date,
          end_date: data.end_date,
          region_codes: data.region_codes,
          commodity_codes: data.commodity_codes,
          triggeredBy: data.triggeredBy ?? "SCHEDULE",
          triggeredByUserId: data.triggeredByUserId ?? null,
          recomputeAfter: true,
        });
        logger.info(
          {
            jobId: job.id,
            skipped: result.skipped,
            status: result.log?.status,
            saved: result.log?.recordsSaved,
            failed: result.log?.recordsFailed,
            recomputed: result.recomputedCount,
          },
          "Job price:fetch-pihps selesai",
        );
        return {
          skipped: result.skipped,
          logId: result.log?.id ?? null,
          status: result.log?.status ?? null,
          recomputedCount: result.recomputedCount,
        };
      }

      if (job.name === "price:recompute-comparisons") {
        const data = job.data as PriceRecomputeJobPayload;
        const lockKey = `lock:price:recompute:${data.kopdesId ?? "global"}`;
        const out = await withRedisLock(lockKey, 300, () =>
          recomputeAllActiveComparisons(db, {
            kopdesId: data.kopdesId,
            komoditasIds: data.komoditasIds,
          }),
        );
        logger.info({ jobId: job.id, out }, "Job price:recompute-comparisons selesai");
        return out;
      }

      logger.warn({ jobId: job.id, name: job.name }, "Nama job price tidak dikenal");
      return { ignored: true };
    },
    {
      connection,
      concurrency: 1,
      settings: {
        // Custom backoff 1m, 5m, 15m sesuai ARCHITECTURE.md §8
        backoffStrategy: (attemptsMade: number) => {
          const delays = [60_000, 300_000, 900_000];
          return delays[Math.min(Math.max(0, attemptsMade - 1), delays.length - 1)] ?? 900_000;
        },
      },
    },
  );

  const olapWorker = new Worker<OlapSyncJobPayload>(
    QUEUE_NAMES.olap,
    async (job) => {
      const triggeredBy = job.data.triggeredBy ?? "SCHEDULE";
      const mode = job.data.mode ?? "incremental";
      if (triggeredBy === "SCHEDULE" && !env.olapSyncEnabled) {
        return { skipped: true, reason: "OLAP_SYNC_DISABLED" };
      }
      const chStatus = await pingClickHouse(2000);
      if (chStatus !== "ok") {
        throw new Error(`ClickHouse tidak terjangkau di ${env.clickhouseUrl}`);
      }
      // Redis lock TTL 4 menit (240 dtk) sesuai ARCHITECTURE.md §8
      const out = await withRedisLock("lock:olap:sync-clickhouse", 240, () =>
        syncPostgresToClickHouse(db, {
          mode,
          triggeredBy,
          triggeredByUserId: job.data.triggeredByUserId ?? null,
        }),
      );
      return out;
    },
    { connection, concurrency: 1 },
  );

  anomalyWorker.on("failed", (job, err) => {
    logger.error({ jobId: job?.id, err }, "Job anomaly gagal");
  });
  complianceWorker.on("failed", (job, err) => {
    logger.error({ jobId: job?.id, err }, "Job compliance gagal");
  });
  priceWorker.on("failed", (job, err) => {
    logger.error({ jobId: job?.id, name: job?.name, err }, "Job price gagal");
  });
  olapWorker.on("failed", (job, err) => {
    logger.error({ jobId: job?.id, name: job?.name, err }, "Job olap:sync-clickhouse gagal");
  });

  logger.info(
    {
      priceFetchCron: env.priceFetchCron,
      defaultAdapter: env.priceAdapter,
      olapSyncCron: env.olapSyncCron,
      olapSyncEnabled: env.olapSyncEnabled,
    },
    "[@kopdes/api worker] BullMQ workers aktif (anomaly, compliance, price & olap)",
  );
  return { anomalyWorker, complianceWorker, priceWorker, olapWorker };
}

if (import.meta.main) {
  void startWorker();
}
