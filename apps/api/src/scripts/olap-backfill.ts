#!/usr/bin/env bun
/**
 * Command backfill penuh PostgreSQL -> ClickHouse 24.8 (`bun run olap:backfill`, P6-02).
 * Mendukung flag opsional:
 *   --incremental          Jalankan sync inkremental berbasis watermark (default: full backfill)
 *   --periode=YYYY-MM      Pastikan periode tambahan ikut dihitung & disinkronkan (bisa diulang)
 */
import { closeInternalRwDb, getInternalRwDb } from "@kopdes/db/internal";
import { pingClickHouse } from "../lib/clickhouse.ts";
import { env } from "../lib/env.ts";
import { syncPostgresToClickHouse } from "../modules/olap/sync.ts";

async function main() {
  const args = process.argv.slice(2);
  const mode = args.includes("--incremental") ? "incremental" : "full";
  const ensurePeriodes = args
    .filter((a) => a.startsWith("--periode="))
    .map((a) => a.slice("--periode=".length).trim())
    .filter((p) => /^\d{4}-(0[1-9]|1[0-2])$/.test(p));

  const chHealth = await pingClickHouse(3000);
  if (chHealth !== "ok") {
    console.error(
      `[olap:backfill] ClickHouse tidak terjangkau di ${env.clickhouseUrl}. Jalankan 'bun run olap:up' terlebih dahulu.`,
    );
    process.exit(1);
  }

  console.log(`[olap:backfill] Memulai sinkronisasi mode=${mode} ke ${env.clickhouseUrl} ...`);
  const db = getInternalRwDb();
  try {
    const result = await syncPostgresToClickHouse(db, {
      mode,
      triggeredBy: "MANUAL",
      ensurePeriodes,
    });
    console.log(
      JSON.stringify(
        {
          status: result.status,
          mode: result.mode,
          duration_ms: result.durationMs,
          total_rows: result.totalRows,
          counts: result.counts,
          log_id: result.logId,
        },
        null,
        2,
      ),
    );
  } finally {
    await closeInternalRwDb();
  }
}

main().catch((err) => {
  console.error("[olap:backfill] Gagal:", err instanceof Error ? err.message : err);
  process.exit(1);
});
