import { getInternalSqlClient } from "@kopdes/db/internal";
import { getPublicSqlClient } from "@kopdes/db/public";
import { Elysia } from "elysia";
import Redis from "ioredis";
import { publicPlugin } from "./modules/public/index.ts";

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

async function checkRedis(): Promise<"ok" | "error"> {
  const redisUrl = process.env.REDIS_URL ?? "redis://127.0.0.1:6379";
  const redis = new Redis(redisUrl, {
    maxRetriesPerRequest: 1,
    connectTimeout: 2000,
    lazyConnect: true,
  });
  try {
    await redis.connect();
    const pong = await redis.ping();
    return pong === "PONG" ? "ok" : "error";
  } catch {
    return "error";
  } finally {
    redis.disconnect();
  }
}

export function createApp() {
  return new Elysia()
    .get("/health", () => ({
      status: "ok",
      service: "@kopdes/api",
      timestamp: new Date().toISOString(),
    }))
    .get("/ready", async ({ set }) => {
      const [pgInternal, pgPublic, redis] = await Promise.all([
        checkPostgres(getInternalSqlClient()),
        checkPostgres(getPublicSqlClient()),
        checkRedis(),
      ]);

      const ready = pgInternal === "ok" && pgPublic === "ok" && redis === "ok";
      if (!ready) {
        set.status = 503;
      }

      return {
        status: ready ? "ready" : "degraded",
        checks: {
          postgres_internal_rw: pgInternal,
          postgres_public_ro: pgPublic,
          redis,
        },
        timestamp: new Date().toISOString(),
      };
    })
    .use(publicPlugin);
}

if (import.meta.main) {
  const port = Number(process.env.API_PORT ?? 3001);
  const hostname = process.env.API_HOST ?? "0.0.0.0";
  const app = createApp().listen({ port, hostname });
  console.log(`[@kopdes/api] Listening on http://${app.server?.hostname}:${app.server?.port}`);
}
