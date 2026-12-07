import { describe, expect, it } from "bun:test";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function walkSourceFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === ".next" || entry === ".turbo" || entry === "dist") {
      continue;
    }
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      results.push(...walkSourceFiles(full));
    } else if (/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(entry)) {
      results.push(full);
    }
  }
  return results;
}

describe("BR-10 boundary isolation rules", () => {
  it("apps/web-public tidak pernah mengimpor internal client atau @kopdes/db", () => {
    const files = walkSourceFiles(join(ROOT, "apps/web-public"));
    expect(files.length).toBeGreaterThan(0);

    const forbiddenPatterns = [
      /@kopdes\/api-client\/internal/,
      /["']@kopdes\/db(\/[^"']*)?["']/,
      /\binternalRwDb\b/,
      /\bgetInternalSqlClient\b/,
      /\bgetInternalRwDb\b/,
      /\/api\/v1\/internal/,
    ];

    for (const file of files) {
      const content = readFileSync(file, "utf8");
      for (const pattern of forbiddenPatterns) {
        expect(
          pattern.test(content),
          `${relative(ROOT, file)} melanggar boundary web-public (${pattern})`,
        ).toBe(false);
      }
    }
  });

  it("apps/api/src/modules/public tidak pernah mengimpor @kopdes/db/internal atau DATABASE_URL", () => {
    const files = walkSourceFiles(join(ROOT, "apps/api/src/modules/public"));
    expect(files.length).toBeGreaterThan(0);

    const forbiddenPatterns = [
      /["']@kopdes\/db["']/,
      /["']@kopdes\/db\/internal["']/,
      /\binternalRwDb\b/,
      /\bgetInternalSqlClient\b/,
      /\bgetInternalRwDb\b/,
      /process\.env\.DATABASE_URL\b/,
      /process\.env\.DATABASE_MIGRATION_URL\b/,
      /["'][^"']*\/lib\/clickhouse(\.ts)?["']/,
      /\bqueryInternalClickHouse\b/,
      /\binsertClickHouseRows\b/,
      /\banalytics_internal\b/,
      /process\.env\.CLICKHOUSE_PASSWORD\b/,
    ];

    for (const file of files) {
      const content = readFileSync(file, "utf8");
      for (const pattern of forbiddenPatterns) {
        expect(
          pattern.test(content),
          `${relative(ROOT, file)} melanggar boundary public API (${pattern})`,
        ).toBe(false);
      }
    }
  });

  it("tidak ada literal peran PENGAWAS aktif di source code non-test", () => {
    const files = [
      ...walkSourceFiles(join(ROOT, "apps")),
      ...walkSourceFiles(join(ROOT, "packages")),
    ].filter((f) => !f.endsWith(".test.ts") && !f.includes("__tests__"));

    for (const file of files) {
      const content = readFileSync(file, "utf8");
      expect(
        /["']PENGAWAS["']/.test(content),
        `${relative(ROOT, file)} mengandung literal peran terlarang PENGAWAS`,
      ).toBe(false);
    }
  });

  it("packages/db/src/schema mendefinisikan tepat 33 tabel PostgreSQL", () => {
    const files = walkSourceFiles(join(ROOT, "packages/db/src/schema"));
    const tableNames: string[] = [];
    for (const file of files) {
      const content = readFileSync(file, "utf8");
      for (const m of content.matchAll(/pgTable\(\s*"([a-z_]+)"/g)) {
        if (m[1]) tableNames.push(m[1]);
      }
    }
    expect(tableNames.length).toBe(33);
    expect(new Set(tableNames).size).toBe(33);
  });
});
