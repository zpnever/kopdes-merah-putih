import { getInternalRwDb } from "@kopdes/db/internal";
import { uuidSchema } from "@kopdes/shared/schemas";
import { Elysia } from "elysia";
import { z } from "zod";
import { env } from "../../lib/env.ts";
import { AppError } from "../../lib/errors.ts";
import { extractRequestMeta, ok, parseZod } from "../../lib/http.ts";
import { assertRole, requireAuth } from "../../middleware/auth.ts";
import { writeStandaloneAudit } from "../audit/service.ts";
import {
  getSimulatorStatus,
  resolveSimulatorKopdesIds,
  runHistoricalBurst,
  startLiveSimulator,
  stopLiveSimulator,
} from "./service.ts";

const startSchema = z.object({
  kopdes_ids: z.array(uuidSchema).max(50).optional(),
  provinsi_kode: z.string().trim().max(16).optional(),
  kab_kota_kode: z.string().trim().max(16).optional(),
  rate_per_sec: z.coerce.number().int().min(1).max(10).default(5),
  max_duration_sec: z.coerce.number().int().min(10).max(300).default(60),
  max_transactions: z.coerce.number().int().min(10).max(5000).default(500),
  sync_interval_sec: z.coerce.number().int().min(3).max(30).default(5),
  qris_ratio: z.coerce.number().min(0).max(1).default(0.35),
  void_ratio: z.coerce.number().min(0).max(0.3).default(0.04),
  override_ratio: z.coerce.number().min(0).max(0.3).default(0.05),
  include_restock: z.boolean().default(true),
  include_anomalies: z.boolean().default(true),
  margin_tipis_ratio: z.coerce.number().min(0).max(0.4).default(0.12),
  tanpa_bukti_ratio: z.coerce.number().min(0).max(0.5).default(0.1),
});

const burstSchema = z.object({
  kopdes_ids: z.array(uuidSchema).max(50).optional(),
  provinsi_kode: z.string().trim().max(16).optional(),
  kab_kota_kode: z.string().trim().max(16).optional(),
  days: z.coerce.number().int().min(7).max(180).default(30),
  avg_sales_per_day_per_kopdes: z.coerce.number().int().min(1).max(30).default(8),
  qris_ratio: z.coerce.number().min(0).max(1).default(0.35),
  void_ratio: z.coerce.number().min(0).max(0.3).default(0.04),
  override_ratio: z.coerce.number().min(0).max(0.3).default(0.05),
  include_restock: z.boolean().default(true),
  include_rab_expenses: z.boolean().default(true),
  include_anomalies: z.boolean().default(true),
  margin_tipis_ratio: z.coerce.number().min(0).max(0.4).default(0.14),
  tanpa_bukti_ratio: z.coerce.number().min(0).max(0.5).default(0.12),
  sync_clickhouse: z.boolean().default(true),
});

function assertSimulatorEnabled() {
  if (env.isProd || !env.enableDemoSimulator) {
    throw new AppError(
      403,
      "FORBIDDEN_ROLE",
      env.isProd
        ? "Simulator data demo dinonaktifkan secara permanen pada lingkungan produksi."
        : "Simulator data demo nonaktif. Atur ENABLE_DEMO_SIMULATOR=true pada file .env (non-produksi) untuk mengaktifkannya.",
    );
  }
}

export const simulatorRoutes = new Elysia({
  prefix: "/admin/simulator",
  detail: { tags: ["Demo Simulator"] },
})
  .get("/status", async ({ request }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["ADMINISTRATOR"], meta, "DEMO_SIMULATOR");

    return ok(getSimulatorStatus(), requestId);
  })
  .post("/start", async ({ request, body }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["ADMINISTRATOR"], meta, "DEMO_SIMULATOR");
    assertSimulatorEnabled();

    const current = getSimulatorStatus();
    if (current.running || current.burst_running) {
      throw new AppError(
        409,
        "JOB_ALREADY_RUNNING",
        "Simulator data sedang berjalan. Hentikan sesi aktif terlebih dahulu.",
      );
    }

    const q = parseZod(startSchema, body ?? {});
    const db = getInternalRwDb();
    const kopdesIds = await resolveSimulatorKopdesIds(db, q);
    if (kopdesIds.length === 0) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        "Pilih minimal 1 Kopdes aktif atau wilayah yang memiliki Kopdes aktif.",
      );
    }

    let status: ReturnType<typeof getSimulatorStatus>;
    try {
      status = await startLiveSimulator(
        db,
        {
          kopdes_ids: kopdesIds,
          rate_per_sec: q.rate_per_sec,
          max_duration_sec: q.max_duration_sec,
          max_transactions: q.max_transactions,
          sync_interval_sec: q.sync_interval_sec,
          qris_ratio: q.qris_ratio,
          void_ratio: q.void_ratio,
          override_ratio: q.override_ratio,
          include_restock: q.include_restock,
          include_anomalies: q.include_anomalies,
          margin_tipis_ratio: q.margin_tipis_ratio,
          tanpa_bukti_ratio: q.tanpa_bukti_ratio,
        },
        user.id,
      );
    } catch (err) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        err instanceof Error ? err.message : "Gagal memulai simulator data.",
      );
    }

    await writeStandaloneAudit({
      penggunaId: user.id,
      peran: user.role,
      kopdesId: null,
      aksi: "TRIGGER_JOB",
      objekTipe: "DEMO_SIMULATOR_START",
      nilaiSesudah: {
        run_id: status.run_id,
        kopdes_count: kopdesIds.length,
        rate_per_sec: q.rate_per_sec,
        max_duration_sec: q.max_duration_sec,
        max_transactions: q.max_transactions,
      },
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return ok(status, requestId);
  })
  .post("/stop", async ({ request }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["ADMINISTRATOR"], meta, "DEMO_SIMULATOR");
    assertSimulatorEnabled();

    const status = await stopLiveSimulator("Dihentikan manual oleh Administrator");

    await writeStandaloneAudit({
      penggunaId: user.id,
      peran: user.role,
      kopdesId: null,
      aksi: "TRIGGER_JOB",
      objekTipe: "DEMO_SIMULATOR_STOP",
      nilaiSesudah: {
        run_id: status.run_id,
        generated_sales: status.stats.generated_sales,
        generated_purchases: status.stats.generated_purchases,
        generated_anomalies: status.stats.generated_anomalies,
      },
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return ok(status, requestId);
  })
  .post("/burst", async ({ request, body }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["ADMINISTRATOR"], meta, "DEMO_SIMULATOR");
    assertSimulatorEnabled();

    const current = getSimulatorStatus();
    if (current.running || current.burst_running) {
      throw new AppError(
        409,
        "JOB_ALREADY_RUNNING",
        "Simulator data sedang berjalan. Tunggu hingga selesai sebelum menjalankan burst.",
      );
    }

    const q = parseZod(burstSchema, body ?? {});
    const db = getInternalRwDb();
    const kopdesIds = await resolveSimulatorKopdesIds(db, q);
    if (kopdesIds.length === 0) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        "Pilih minimal 1 Kopdes aktif atau wilayah yang memiliki Kopdes aktif.",
      );
    }

    let result: Awaited<ReturnType<typeof runHistoricalBurst>>;
    try {
      result = await runHistoricalBurst(
        db,
        {
          kopdes_ids: kopdesIds,
          days: q.days,
          avg_sales_per_day_per_kopdes: q.avg_sales_per_day_per_kopdes,
          qris_ratio: q.qris_ratio,
          void_ratio: q.void_ratio,
          override_ratio: q.override_ratio,
          include_restock: q.include_restock,
          include_rab_expenses: q.include_rab_expenses,
          include_anomalies: q.include_anomalies,
          margin_tipis_ratio: q.margin_tipis_ratio,
          tanpa_bukti_ratio: q.tanpa_bukti_ratio,
          sync_clickhouse: q.sync_clickhouse,
        },
        user.id,
      );
    } catch (err) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        err instanceof Error ? err.message : "Gagal menjalankan burst data simulasi.",
      );
    }

    await writeStandaloneAudit({
      penggunaId: user.id,
      peran: user.role,
      kopdesId: null,
      aksi: "TRIGGER_JOB",
      objekTipe: "DEMO_SIMULATOR_BURST",
      nilaiSesudah: {
        kopdes_count: result.kopdes_count,
        days: result.days,
        generated_sales: result.generated_sales,
        generated_purchases: result.generated_purchases,
        generated_anomalies: result.generated_anomalies,
        duration_ms: result.duration_ms,
        clickhouse_sync: result.clickhouse_sync,
      },
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return ok(result, requestId);
  });
