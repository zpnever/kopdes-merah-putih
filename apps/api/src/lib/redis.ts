import Redis from "ioredis";
import { env } from "./env.ts";

let redisClient: Redis | null = null;

export function getRedis(): Redis {
  if (!redisClient) {
    redisClient = new Redis(env.redisUrl, {
      maxRetriesPerRequest: 2,
      connectTimeout: 3000,
      lazyConnect: true,
    });
  }
  return redisClient;
}

export async function ensureRedisConnected(): Promise<Redis> {
  const client = getRedis();
  if (client.status === "wait") {
    await client.connect();
  }
  return client;
}

export async function pingRedis(): Promise<"ok" | "error"> {
  try {
    const client = await ensureRedisConnected();
    const res = await client.ping();
    return res === "PONG" ? "ok" : "error";
  } catch {
    return "error";
  }
}

export async function closeRedis(): Promise<void> {
  if (redisClient) {
    const current = redisClient;
    redisClient = null;
    try {
      await current.quit();
    } catch {
      current.disconnect();
    }
  }
}
