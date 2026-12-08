import { cors } from "@elysiajs/cors";
import { swagger } from "@elysiajs/swagger";
import { getInternalSqlClient } from "@kopdes/db/internal";
import { getPublicSqlClient } from "@kopdes/db/public";
import { Elysia } from "elysia";
import { pingClickHouse } from "./lib/clickhouse.ts";
import { env } from "./lib/env.ts";
import { AppError, isPgForeignKeyViolation, isPgUniqueViolation } from "./lib/errors.ts";
import { fail } from "./lib/http.ts";
import { logger } from "./lib/logger.ts";
import { pingRedis } from "./lib/redis.ts";
import { analitikRoutes } from "./modules/analitik/routes.ts";
import { anomaliRoutes } from "./modules/anomali/routes.ts";
import { auditTrailRoutes } from "./modules/audit/routes.ts";
import { authRoutes } from "./modules/auth/routes.ts";
import { pemasokRoutes } from "./modules/barang/pemasok.ts";
import { promoRoutes } from "./modules/barang/promo.ts";
import { barangRoutes } from "./modules/barang/routes.ts";
import { stokRoutes } from "./modules/barang/stok.ts";
import { dashboardRoutes } from "./modules/dashboard/routes.ts";
import { filesRoutes } from "./modules/files/routes.ts";
import { jobsRoutes } from "./modules/harga/jobs.ts";
import { checkPriceEngineHealth } from "./modules/harga/price-engine.ts";
import { hargaReferensiRoutes, komoditasReferensiRoutes } from "./modules/harga/routes.ts";
import { kepatuhanRoutes } from "./modules/kepatuhan/routes.ts";
import { keuanganBuktiRoutes } from "./modules/keuangan/bukti.ts";
import { keuanganRoutes } from "./modules/keuangan/routes.ts";
import { konfigurasiAmbangRoutes } from "./modules/konfigurasi/routes.ts";
import { kopdesRoutes } from "./modules/kopdes/routes.ts";
import { kritikSaranRoutes } from "./modules/kritik/routes.ts";
import { notifikasiRoutes } from "./modules/notifikasi/routes.ts";
import { olapJobRoutes } from "./modules/olap/routes.ts";
import { perangkatPosRoutes } from "./modules/perangkat-pos/routes.ts";
import { posRoutes } from "./modules/pos/routes.ts";
import { publicPlugin } from "./modules/public/index.ts";
import { laporanRoutes } from "./modules/reports/routes.ts";
import { simulatorRoutes } from "./modules/simulator/routes.ts";
import { usersRoutes } from "./modules/users/routes.ts";
import { wilayahRoutes } from "./modules/wilayah/routes.ts";

async function checkPostgres(
  client: ReturnType<typeof getInternalSqlClient>,
): Promise<"ok" | "error"> {
  try {
    await client`SELECT 1`;
    return "ok";
  } catch {
    return "error";
  }
}

function getAllowedCorsOrigins(): string[] {
  const origins = new Set<string>([env.corsPublicOrigin, env.corsAdminOrigin]);
  if (!env.isProd) {
    origins.add("http://localhost:3000");
    origins.add("http://127.0.0.1:3000");
    origins.add("http://localhost:3002");
    origins.add("http://127.0.0.1:3002");
    origins.add("http://localhost:8081");
    origins.add("http://127.0.0.1:8081");
  }
  return [...origins];
}

const internalPlugin = new Elysia({ prefix: "/api/v1/internal" })
  .use(authRoutes)
  .use(wilayahRoutes)
  .use(kopdesRoutes)
  .use(usersRoutes)
  .use(perangkatPosRoutes)
  .use(filesRoutes)
  .use(komoditasReferensiRoutes)
  .use(hargaReferensiRoutes)
  .use(jobsRoutes)
  .use(kritikSaranRoutes)
  .use(barangRoutes)
  .use(pemasokRoutes)
  .use(promoRoutes)
  .use(stokRoutes)
  .use(posRoutes)
  .use(keuanganBuktiRoutes)
  .use(keuanganRoutes)
  .use(konfigurasiAmbangRoutes)
  .use(anomaliRoutes)
  .use(notifikasiRoutes)
  .use(kepatuhanRoutes)
  .use(dashboardRoutes)
  .use(analitikRoutes)
  .use(olapJobRoutes)
  .use(simulatorRoutes)
  .use(auditTrailRoutes)
  .use(laporanRoutes);

export function createApp() {
  const app = new Elysia()
    .use(
      cors({
        origin: getAllowedCorsOrigins(),
        credentials: true,
        allowedHeaders: ["Content-Type", "Authorization", "X-Request-Id"],
        exposeHeaders: ["X-Request-Id", "Retry-After"],
        methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      }),
    )
    .onRequest(({ request, set }) => {
      const existingId = request.headers.get("x-request-id");
      const reqId =
        existingId && existingId.length <= 64 ? existingId : `req_${crypto.randomUUID()}`;
      request.headers.set("x-request-id", reqId);
      set.headers["X-Request-Id"] = reqId;
      set.headers["X-Content-Type-Options"] = "nosniff";
      set.headers["X-Frame-Options"] = "DENY";
      set.headers["Referrer-Policy"] = "strict-origin-when-cross-origin";
    })
    .onError({ as: "global" }, ({ request, error, code, set }) => {
      const requestId = request.headers.get("x-request-id") ?? `req_${crypto.randomUUID()}`;
      set.headers["X-Request-Id"] = requestId;

      if (error instanceof AppError) {
        set.status = error.status;
        if (error.headers) {
          for (const [k, v] of Object.entries(error.headers)) {
            set.headers[k] = v;
          }
        }
        return fail(error.code, error.message, requestId, error.details);
      }

      if (code === "NOT_FOUND") {
        set.status = 404;
        return fail("NOT_FOUND", "Endpoint tidak ditemukan.", requestId);
      }

      if (code === "PARSE" || code === "INVALID_FILE_TYPE") {
        set.status = 400;
        return fail("BAD_REQUEST", "Format badan permintaan tidak valid.", requestId);
      }

      if (code === "VALIDATION") {
        set.status = 422;
        return fail("VALIDATION_ERROR", "Data masukan tidak valid.", requestId);
      }

      if (isPgUniqueViolation(error).isDuplicate) {
        set.status = 409;
        return fail("DUPLICATE_RESOURCE", "Data sudah terdaftar (duplikat).", requestId);
      }

      if (isPgForeignKeyViolation(error)) {
        set.status = 422;
        return fail("VALIDATION_ERROR", "Referensi data terkait tidak valid.", requestId);
      }

      logger.error(
        { err: error, request_id: requestId, method: request.method, url: request.url },
        "Unhandled API error",
      );
      set.status = 500;
      return fail(
        "INTERNAL_ERROR",
        "Terjadi kesalahan internal pada server. Silakan coba beberapa saat lagi.",
        requestId,
      );
    })
    .onAfterResponse({ as: "global" }, ({ request, set }) => {
      const url = new URL(request.url);
      if (url.pathname === "/health") return;
      logger.info({
        request_id: request.headers.get("x-request-id"),
        method: request.method,
        route: url.pathname,
        status_code: set.status ?? 200,
      });
    });

  // OpenAPI 3.1 Swagger — NONAKTIF pada produksi (Phase 7 NFR-SEC / API_CONTRACTS.md)
  if (!env.isProd) {
    app.use(
      swagger({
        path: "/docs",
        documentation: {
          info: {
            title: "Kopdes Merah Putih API",
            version: "1.0.0",
            description:
              "REST API terintegrasi Sistem Transparansi Harga & Pengawasan Anggaran Koperasi Desa Merah Putih. Namespace publik (/api/v1/public/*) terisolasi penuh dari internal (/api/v1/internal/*).",
          },
          tags: [
            { name: "Health", description: "Liveness & readiness probes" },
            { name: "Public", description: "Namespace publik tanpa login (BR-10)" },
            { name: "Auth", description: "Autentikasi JWT & rotasi refresh token" },
            { name: "Wilayah", description: "Master wilayah Kemendagri" },
            { name: "Kopdes", description: "Manajemen entitas Kopdes & QRIS statis (UC-29)" },
            { name: "Users", description: "Manajemen akun internal & kasir (UC-15, UC-29)" },
            { name: "Perangkat POS", description: "Registrasi perangkat tablet POS" },
            { name: "Files", description: "Unduhan berkas aman bertoken HMAC 5 menit" },
            { name: "Harga Referensi", description: "Master komoditas baku & HET/PIHPS manual" },
            {
              name: "Price Engine Jobs",
              description: "Pemicu manual & log eksekusi PIHPS Price Engine (FR-HRG-11)",
            },
            {
              name: "Kritik & Saran",
              description: "Kelola & tanggapi masukan masyarakat (UC-28)",
            },
            { name: "Barang", description: "Master barang, riwayat harga & foto katalog (UC-10)" },
            { name: "Promo & Grosir", description: "Aturan promo/grosir non-HET (BR-17)" },
            { name: "Pemasok", description: "Daftar pemasok mitra terverifikasi" },
            { name: "Stok & Opname", description: "Saldo stok real-time, mutasi & opname (UC-11)" },
            {
              name: "POS",
              description:
                "Sinkronisasi offline-first, penjualan, pembelian, void & sesi kasir (UC-06..09)",
            },
            {
              name: "Bukti Transaksi",
              description: "Unggah & signed-download nota pembelian / bukti transaksi",
            },
            {
              name: "Analitik OLAP",
              description:
                "Analitik penjualan, produk, pola waktu, pembelian, RAB, harga PIHPS, anomali & kepatuhan (ClickHouse + fallback PostgreSQL)",
            },
            {
              name: "OLAP ClickHouse Jobs",
              description: "Status watermark & pemicu sinkronisasi manual PostgreSQL -> ClickHouse",
            },
            {
              name: "Demo Simulator",
              description:
                "Simulator data transaksi acak live stream & burst historis (non-produksi saja)",
            },
          ],
        },
      }),
    );
  }

  return app
    .get(
      "/health",
      () => ({
        status: "ok",
        service: "@kopdes/api",
        timestamp: new Date().toISOString(),
      }),
      { detail: { tags: ["Health"] } },
    )
    .get(
      "/ready",
      async ({ set }) => {
        const [pgInternal, pgPublic, redis, priceEngine, clickhouse] = await Promise.all([
          checkPostgres(getInternalSqlClient()),
          checkPostgres(getPublicSqlClient()),
          pingRedis(),
          checkPriceEngineHealth(1500),
          env.analyticsDriver === "clickhouse" || env.olapSyncEnabled
            ? pingClickHouse(1500)
            : Promise.resolve<"disabled">("disabled"),
        ]);

        // FR-HRG-10: Kegagalan/offline Price Engine atau ClickHouse opsional tidak menjatuhkan API utama
        const ready = pgInternal === "ok" && pgPublic === "ok" && redis === "ok";
        if (!ready) {
          set.status = 503;
        }

        return {
          status: ready ? "ready" : "degraded",
          analytics_driver: env.analyticsDriver,
          checks: {
            postgres_internal_rw: pgInternal,
            postgres_public_ro: pgPublic,
            redis,
            price_engine: priceEngine.status === "ok" ? "ok" : "unavailable",
            clickhouse,
          },
          timestamp: new Date().toISOString(),
        };
      },
      { detail: { tags: ["Health"] } },
    )
    .use(publicPlugin)
    .use(internalPlugin);
}

if (import.meta.main) {
  const app = createApp().listen({ port: env.apiPort, hostname: env.apiHost });
  logger.info(
    { host: app.server?.hostname, port: app.server?.port, env: env.nodeEnv },
    "[@kopdes/api] Server started",
  );
}
