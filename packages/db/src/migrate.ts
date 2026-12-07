import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

const __dirname = dirname(fileURLToPath(import.meta.url));
const migrationsFolder = resolve(__dirname, "../migrations");
const securitySqlPath = resolve(__dirname, "./sql/security_triggers_views.sql");

export async function runMigrations(url?: string): Promise<void> {
  const migrationUrl =
    url ??
    process.env.DATABASE_MIGRATION_URL ??
    "postgresql://kopdes_admin:kopdes_admin_dev_only@127.0.0.1:5432/kopdes";

  const sql = postgres(migrationUrl, { max: 1, onnotice: () => {} });
  try {
    const db = drizzle(sql);
    console.log("[db:migrate] Menjalankan migrasi Drizzle dari", migrationsFolder);
    await migrate(db, { migrationsFolder });

    console.log("[db:migrate] Menerapkan trigger append-only, view publik & role grants...");
    const securitySql = readFileSync(securitySqlPath, "utf8");
    await sql.unsafe(securitySql);

    // Sinkronkan password dual roles bila diatur di env (aman di dev & prod)
    const appPw = process.env.DATABASE_APP_PASSWORD;
    const pubPw = process.env.DATABASE_PUBLIC_PASSWORD;
    if (appPw) {
      await sql.unsafe(`ALTER ROLE kopdes_app_rw WITH PASSWORD '${appPw.replace(/'/g, "''")}'`);
    }
    if (pubPw) {
      await sql.unsafe(`ALTER ROLE kopdes_public_ro WITH PASSWORD '${pubPw.replace(/'/g, "''")}'`);
    }

    console.log("[db:migrate] Selesai.");
  } finally {
    await sql.end();
  }
}

if (import.meta.main) {
  await runMigrations();
}
