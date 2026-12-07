import postgres from "postgres";
import { runMigrations } from "./migrate.ts";
import { runSeed } from "./seed.ts";

if (process.env.NODE_ENV === "production") {
  console.error("[db:reset] DILARANG menjalankan db:reset pada NODE_ENV=production!");
  process.exit(1);
}

const migrationUrl =
  process.env.DATABASE_MIGRATION_URL ??
  "postgresql://kopdes_admin:kopdes_admin_dev_only@127.0.0.1:5432/kopdes";

const sql = postgres(migrationUrl, { max: 1, onnotice: () => {} });
try {
  console.log("[db:reset] Menghapus & membuat ulang schema public...");
  await sql.unsafe("DROP SCHEMA IF EXISTS public CASCADE;");
  await sql.unsafe("DROP SCHEMA IF EXISTS drizzle CASCADE;");
  await sql.unsafe("CREATE SCHEMA public;");
} finally {
  await sql.end();
}

await runMigrations(migrationUrl);
await runSeed(migrationUrl);
console.log("[db:reset] Database berhasil di-reset, dimigrasi, dan di-seed ulang.");
