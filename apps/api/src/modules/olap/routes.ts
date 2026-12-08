import { getInternalRwDb, schema } from "@kopdes/db/internal";
import { desc, eq } from "drizzle-orm";
import { Elysia } from "elysia";
import { z } from "zod";
import { pingClickHouse } from "../../lib/clickhouse.ts";
import { env } from "../../lib/env.ts";
import { AppError } from "../../lib/errors.ts";
import { extractRequestMeta, ok, parseZod } from "../../lib/http.ts";
import { assertRole, requireAuth } from "../../middleware/auth.ts";
import { clearClickHouseFallbackCooldown } from "../../repositories/analytics/index.ts";
import { writeStandaloneAudit } from "../audit/service.ts";
import {
  getLastOlapSyncedAt,
  isOlapSyncRunningInProcess,
  loadOlapStreamStatuses,
  runOlapSyncSingleFlight,
} from "./sync.ts";

const triggerSyncSchema = z
  .object({
    mode: z.enum(["incremental", "full"]).default("incremental"),
  })
  .optional()
  .default({ mode: "incremental" });

function sanitizeClickHouseHost(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    return parsed.host;
  } catch {
    return "clickhouse:8123";
  }
}

export const olapJobRoutes = new Elysia({
  prefix: "/jobs/olap",
  detail: { tags: ["OLAP ClickHouse Jobs"] },
})
  .get("/status", async ({ request }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["ADMINISTRATOR", "PEMERINTAH"], meta, "OLAP_STATUS");

    if (user.role === "PEMERINTAH" && user.scopeLevel !== "NASIONAL") {
      await writeStandaloneAudit({
        penggunaId: user.id,
        peran: user.role,
        kopdesId: null,
        aksi: "ACCESS_DENIED",
        objekTipe: "OLAP_STATUS",
        nilaiSesudah: { alasan: "Hanya PEMERINTAH NASIONAL atau ADMINISTRATOR" },
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      throw new AppError(
        403,
        "FORBIDDEN_SCOPE",
        "Hanya Administrator atau Pemerintah tingkat Nasional yang dapat melihat status sinkronisasi OLAP.",
      );
    }

    const db = getInternalRwDb();
    const [chStatus, logs] = await Promise.all([
      pingClickHouse(2000),
      db
        .select({
          id: schema.jobExecutionLog.id,
          jobName: schema.jobExecutionLog.jobName,
          adapterName: schema.jobExecutionLog.adapterName,
          triggeredBy: schema.jobExecutionLog.triggeredBy,
          triggeredByUserId: schema.jobExecutionLog.triggeredByUserId,
          triggeredByNama: schema.pengguna.nama,
          status: schema.jobExecutionLog.status,
          recordsFetched: schema.jobExecutionLog.recordsFetched,
          recordsSaved: schema.jobExecutionLog.recordsSaved,
          recordsFailed: schema.jobExecutionLog.recordsFailed,
          errorMessage: schema.jobExecutionLog.errorMessage,
          metadata: schema.jobExecutionLog.metadata,
          startedAt: schema.jobExecutionLog.startedAt,
          finishedAt: schema.jobExecutionLog.finishedAt,
        })
        .from(schema.jobExecutionLog)
        .leftJoin(schema.pengguna, eq(schema.jobExecutionLog.triggeredByUserId, schema.pengguna.id))
        .where(eq(schema.jobExecutionLog.jobName, "olap:sync-clickhouse"))
        .orderBy(desc(schema.jobExecutionLog.startedAt))
        .limit(20),
    ]);

    let streams: Awaited<ReturnType<typeof loadOlapStreamStatuses>> = [];
    let lastSyncedAt: string | null = null;
    if (chStatus === "ok") {
      try {
        [streams, lastSyncedAt] = await Promise.all([
          loadOlapStreamStatuses(),
          getLastOlapSyncedAt(),
        ]);
      } catch {
        streams = [];
      }
    }

    return ok(
      {
        clickhouse_status: chStatus,
        configured_driver: env.analyticsDriver,
        clickhouse_host: sanitizeClickHouseHost(env.clickhouseUrl),
        olap_sync_enabled: env.olapSyncEnabled,
        olap_sync_cron: env.olapSyncCron,
        sync_running: isOlapSyncRunningInProcess(),
        last_synced_at: lastSyncedAt,
        can_trigger: user.role === "ADMINISTRATOR",
        streams,
        recent_logs: logs.map((r) => ({
          id: r.id,
          job_name: r.jobName,
          adapter_name: r.adapterName,
          triggered_by: r.triggeredBy,
          triggered_by_user_nama: r.triggeredByNama ?? null,
          status: r.status,
          records_saved: r.recordsSaved,
          records_failed: r.recordsFailed,
          error_message: r.errorMessage,
          metadata: r.metadata ?? null,
          duration_ms:
            r.finishedAt !== null
              ? Math.max(0, r.finishedAt.getTime() - r.startedAt.getTime())
              : null,
          started_at: r.startedAt.toISOString(),
          finished_at: r.finishedAt ? r.finishedAt.toISOString() : null,
        })),
      },
      requestId,
    );
  })
  .post("/sync", async ({ request, body }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["ADMINISTRATOR"], meta, "OLAP_SYNC");

    const parsed = parseZod(triggerSyncSchema, body);
    const chStatus = await pingClickHouse(2000);
    if (chStatus !== "ok") {
      throw new AppError(
        503,
        "INTERNAL_ERROR",
        "ClickHouse belum aktif atau tidak terjangkau. Jalankan 'bun run olap:up' terlebih dahulu.",
      );
    }

    const db = getInternalRwDb();
    const out = await runOlapSyncSingleFlight(db, {
      mode: parsed.mode,
      triggeredBy: "MANUAL",
      triggeredByUserId: user.id,
      recordLog: true,
    });

    if (out.skipped || !out.result) {
      throw new AppError(
        409,
        "JOB_ALREADY_RUNNING",
        "Sinkronisasi ClickHouse sedang berjalan. Tunggu hingga selesai sebelum memicu ulang.",
      );
    }

    clearClickHouseFallbackCooldown();

    await writeStandaloneAudit({
      penggunaId: user.id,
      peran: user.role,
      kopdesId: null,
      aksi: "TRIGGER_JOB",
      objekTipe: "OLAP_SYNC",
      nilaiSesudah: {
        mode: parsed.mode,
        total_rows: out.result.totalRows,
        duration_ms: out.result.durationMs,
        counts: out.result.counts,
      },
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return ok(out.result, requestId);
  });
