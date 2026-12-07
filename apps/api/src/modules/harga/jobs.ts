import { PIHPS_DEFAULT_TARGET_CODES, getInternalRwDb, schema } from "@kopdes/db/internal";
import { JOB_STATUS_VALUES } from "@kopdes/shared/enums";
import { paginationQuerySchema } from "@kopdes/shared/schemas";
import { and, count, desc, eq } from "drizzle-orm";
import { Elysia } from "elysia";
import { z } from "zod";
import { env } from "../../lib/env.ts";
import { AppError } from "../../lib/errors.ts";
import { buildPaginationMeta, extractRequestMeta, ok, parseZod } from "../../lib/http.ts";
import { logger } from "../../lib/logger.ts";
import { ensureRedisConnected } from "../../lib/redis.ts";
import { assertRole, requireAuth } from "../../middleware/auth.ts";
import { type PriceFetchJobPayload, getPriceQueue } from "../../queues/index.ts";
import { writeAuditTrail, writeStandaloneAudit } from "../audit/service.ts";
import {
  type FetchBatchFn,
  PRICE_FETCH_LOCK_KEY,
  checkPriceEngineHealth,
  resolveRollingDateWindow,
  runPriceFetchJob,
} from "./price-engine.ts";

let injectedTestFetchBatchFn: FetchBatchFn | null = null;

/**
 * Helper khusus automated test untuk menyuntikkan mock batch fetcher pada endpoint trigger.
 */
export function setPriceFetchBatchFnForTest(fn: FetchBatchFn | null): void {
  injectedTestFetchBatchFn = fn;
}

const isoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal harus YYYY-MM-DD");

const triggerPriceFetchSchema = z
  .object({
    adapter: z.enum(["mock", "pihps"]).optional(),
    start_date: isoDateSchema.optional(),
    end_date: isoDateSchema.optional(),
    region_codes: z
      .array(
        z
          .string()
          .trim()
          .min(2)
          .max(16)
          .regex(/^[0-9.]+$/, "Kode wilayah hanya boleh berisi angka"),
      )
      .max(200)
      .optional(),
    commodity_codes: z.array(z.string().trim().min(2).max(64)).max(50).optional(),
    sync: z.boolean().optional(),
  })
  .optional()
  .default({});

const listJobLogsQuerySchema = paginationQuerySchema.extend({
  job_name: z.string().trim().max(64).optional(),
  adapter: z.string().trim().max(48).optional(),
  status: z.enum(JOB_STATUS_VALUES).optional(),
});

function toJobLogDto(
  row: typeof schema.jobExecutionLog.$inferSelect,
  triggeredByNama?: string | null,
) {
  const durationMs =
    row.finishedAt !== null
      ? Math.max(0, row.finishedAt.getTime() - row.startedAt.getTime())
      : null;
  return {
    id: row.id,
    job_name: row.jobName,
    adapter_name: row.adapterName,
    triggered_by: row.triggeredBy,
    triggered_by_user_id: row.triggeredByUserId,
    triggered_by_user_nama: triggeredByNama ?? null,
    status: row.status,
    records_fetched: row.recordsFetched,
    records_saved: row.recordsSaved,
    records_failed: row.recordsFailed,
    error_message: row.errorMessage,
    metadata: row.metadata ?? null,
    duration_ms: durationMs,
    started_at: row.startedAt.toISOString(),
    finished_at: row.finishedAt ? row.finishedAt.toISOString() : null,
  };
}

export const jobsRoutes = new Elysia({
  prefix: "/jobs",
  detail: { tags: ["Price Engine Jobs"] },
})
  .get("/price-engine/status", async ({ request }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["ADMINISTRATOR", "PEMERINTAH"], meta, "JOB_LOG");

    if (user.role === "PEMERINTAH" && user.scopeLevel !== "NASIONAL") {
      await writeStandaloneAudit({
        penggunaId: user.id,
        peran: user.role,
        aksi: "ACCESS_DENIED",
        objekTipe: "JOB_LOG",
        nilaiSesudah: {
          reason: "FORBIDDEN_SCOPE",
          required_scope: "NASIONAL",
          actual_scope: user.scopeLevel,
        },
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      throw new AppError(
        403,
        "FORBIDDEN_SCOPE",
        "Hanya Administrator atau Pemerintah tingkat Nasional yang dapat melihat status Price Engine.",
      );
    }

    const db = getInternalRwDb();
    const redis = await ensureRedisConnected();
    const [engineHealth, lockTtl, [latestLog], [hargaRefCount]] = await Promise.all([
      checkPriceEngineHealth(2500),
      redis.ttl(PRICE_FETCH_LOCK_KEY).catch(() => -2),
      db
        .select({
          log: schema.jobExecutionLog,
          userNama: schema.pengguna.nama,
        })
        .from(schema.jobExecutionLog)
        .leftJoin(schema.pengguna, eq(schema.jobExecutionLog.triggeredByUserId, schema.pengguna.id))
        .where(eq(schema.jobExecutionLog.jobName, "price:fetch-pihps"))
        .orderBy(desc(schema.jobExecutionLog.startedAt))
        .limit(1),
      db.select({ total: count() }).from(schema.hargaReferensi),
    ]);

    return ok(
      {
        price_engine: engineHealth,
        default_adapter: env.priceAdapter,
        cron_schedule: env.priceFetchCron,
        cron_description: "07:00 & 15:00 WIB (harian)",
        lookback_days: env.pihpsLookbackDays,
        oil_density_kg_per_l: env.pihpsOilDensity,
        chunk_size: env.priceFetchChunkSize,
        default_target_count: PIHPS_DEFAULT_TARGET_CODES.length,
        is_running: lockTtl > 0,
        lock_ttl_seconds: lockTtl > 0 ? lockTtl : 0,
        total_harga_referensi: Number(hargaRefCount?.total ?? 0),
        latest_log: latestLog ? toJobLogDto(latestLog.log, latestLog.userNama) : null,
      },
      requestId,
    );
  })
  .get("/logs", async ({ request, query }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["ADMINISTRATOR", "PEMERINTAH"], meta, "JOB_LOG");

    if (user.role === "PEMERINTAH" && user.scopeLevel !== "NASIONAL") {
      await writeStandaloneAudit({
        penggunaId: user.id,
        peran: user.role,
        aksi: "ACCESS_DENIED",
        objekTipe: "JOB_LOG",
        nilaiSesudah: {
          reason: "FORBIDDEN_SCOPE",
          required_scope: "NASIONAL",
          actual_scope: user.scopeLevel,
        },
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      throw new AppError(
        403,
        "FORBIDDEN_SCOPE",
        "Hanya Administrator atau Pemerintah tingkat Nasional yang dapat melihat riwayat job.",
      );
    }

    const params = parseZod(listJobLogsQuerySchema, query);
    const conditions = [];
    if (params.job_name) {
      conditions.push(eq(schema.jobExecutionLog.jobName, params.job_name));
    }
    if (params.adapter) {
      conditions.push(eq(schema.jobExecutionLog.adapterName, params.adapter));
    }
    if (params.status) {
      conditions.push(eq(schema.jobExecutionLog.status, params.status));
    }

    const db = getInternalRwDb();
    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const offset = (params.page - 1) * params.limit;

    const [totalRow] = await db
      .select({ total: count() })
      .from(schema.jobExecutionLog)
      .where(whereClause);

    const rows = await db
      .select({
        log: schema.jobExecutionLog,
        userNama: schema.pengguna.nama,
      })
      .from(schema.jobExecutionLog)
      .leftJoin(schema.pengguna, eq(schema.jobExecutionLog.triggeredByUserId, schema.pengguna.id))
      .where(whereClause)
      .orderBy(desc(schema.jobExecutionLog.startedAt))
      .limit(params.limit)
      .offset(offset);

    return ok(
      rows.map((r) => toJobLogDto(r.log, r.userNama)),
      requestId,
      buildPaginationMeta(params.page, params.limit, Number(totalRow?.total ?? 0)),
    );
  })
  .post("/price-fetch/trigger", async ({ request, body, set }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["ADMINISTRATOR"], meta, "JOB_PRICE_FETCH");

    const parsedBody = parseZod(
      triggerPriceFetchSchema,
      body === undefined || body === null || body === "" ? {} : body,
    );
    const adapter = parsedBody.adapter ?? env.priceAdapter;
    const now = new Date();
    const { startDate, endDate } = resolveRollingDateWindow(
      { start_date: parsedBody.start_date, end_date: parsedBody.end_date },
      now,
    );

    const targetCodes =
      parsedBody.region_codes && parsedBody.region_codes.length > 0
        ? [
            ...new Set(
              parsedBody.region_codes.map((c) => c.trim().replace(/\./g, "")).filter(Boolean),
            ),
          ]
        : undefined;
    const targetCount = targetCodes ? targetCodes.length : PIHPS_DEFAULT_TARGET_CODES.length;

    const redis = await ensureRedisConnected();
    const existingTtl = await redis.ttl(PRICE_FETCH_LOCK_KEY);
    if (existingTtl > 0) {
      throw new AppError(
        409,
        "JOB_ALREADY_RUNNING",
        `Job pengambilan harga PIHPS sedang berjalan (sisa lock ${Math.ceil(existingTtl / 60)} menit).`,
        { details: { retry_after_seconds: existingTtl } },
      );
    }

    const db = getInternalRwDb();

    // Catat audit trail TRIGGER_JOB secara fail-closed (FR-AUD-01)
    await db.transaction(async (tx) => {
      await writeAuditTrail(tx, {
        penggunaId: user.id,
        peran: user.role,
        aksi: "TRIGGER_JOB",
        objekTipe: "JOB_PRICE_FETCH",
        objekId: "price:fetch-pihps",
        nilaiSesudah: {
          adapter,
          start_date: startDate,
          end_date: endDate,
          target_count: targetCount,
          region_codes: targetCodes ? targetCodes.slice(0, 20) : "ALL_133",
        },
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
    });

    // Jika mode async dan ada BullMQ worker aktif (bukan override test), antrekan via BullMQ
    if (parsedBody.sync !== true && !injectedTestFetchBatchFn && env.enableBullmqEnqueue) {
      try {
        const queue = getPriceQueue();
        const activeWorkers = await queue.getWorkersCount().catch(() => 0);
        if (activeWorkers > 0) {
          const payload: PriceFetchJobPayload = {
            adapter,
            start_date: startDate,
            end_date: endDate,
            region_codes: targetCodes,
            commodity_codes: parsedBody.commodity_codes,
            triggeredBy: "MANUAL",
            triggeredByUserId: user.id,
          };
          const job = await queue.add("price:fetch-pihps", payload);
          set.status = 202;
          return ok(
            {
              execution_mode: "queued",
              queue_job_id: job.id ?? null,
              adapter,
              start_date: startDate,
              end_date: endDate,
              target_count: targetCount,
              log: null,
              recomputed_count: 0,
            },
            requestId,
          );
        }
      } catch (err) {
        logger.warn({ err }, "Gagal mengecek worker BullMQ; beralih ke eksekusi langsung");
      }
    }

    const runInline =
      parsedBody.sync === true ||
      Boolean(injectedTestFetchBatchFn) ||
      env.isTest ||
      targetCount <= 20 ||
      (adapter === "mock" && targetCount <= 40);

    if (runInline) {
      const result = await runPriceFetchJob(db, {
        adapter,
        start_date: startDate,
        end_date: endDate,
        region_codes: targetCodes,
        commodity_codes: parsedBody.commodity_codes,
        triggeredBy: "MANUAL",
        triggeredByUserId: user.id,
        now,
        fetchBatchFn: injectedTestFetchBatchFn ?? undefined,
        throwIfLocked: true,
        recomputeAfter: true,
      });

      set.status = 200;
      return ok(
        {
          execution_mode: "sync",
          queue_job_id: null,
          adapter,
          start_date: startDate,
          end_date: endDate,
          target_count: targetCount,
          log: result.log ? toJobLogDto(result.log, null) : null,
          recomputed_count: result.recomputedCount,
        },
        requestId,
      );
    }

    // Batch besar tanpa standalone worker: jalankan di background agar request HTTP tidak timeout
    void runPriceFetchJob(db, {
      adapter,
      start_date: startDate,
      end_date: endDate,
      region_codes: targetCodes,
      commodity_codes: parsedBody.commodity_codes,
      triggeredBy: "MANUAL",
      triggeredByUserId: user.id,
      now,
      recomputeAfter: true,
    }).catch((err) => {
      logger.error({ err }, "Eksekusi background price:fetch-pihps gagal");
    });

    set.status = 202;
    return ok(
      {
        execution_mode: "background",
        queue_job_id: null,
        adapter,
        start_date: startDate,
        end_date: endDate,
        target_count: targetCount,
        log: null,
        recomputed_count: 0,
      },
      requestId,
    );
  });
