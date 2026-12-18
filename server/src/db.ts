// SQLite database (via drizzle) plus first-boot migrations. The database
// file lives at DATABASE_PATH, defaulting to ./data/dashboardify.db — on
// Railway, point DATABASE_PATH at a mounted volume so data persists.

import { Database } from "bun:sqlite";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { readFileSync, readdirSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import * as schema from "./schema";

const ROOT = join(import.meta.dir, "..", "..");
const DB_PATH =
  process.env.DATABASE_PATH ?? join(ROOT, "data", "dashboardify.db");

mkdirSync(dirname(DB_PATH), { recursive: true });

const sqlite = new Database(DB_PATH, { create: true });
sqlite.exec("PRAGMA journal_mode = WAL;");

export const db = drizzle(sqlite, { schema });

export function runMigrations(): void {
  const existing = sqlite
    .query(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'dashboards'",
    )
    .get();
  if (existing) return;
  const dir = join(ROOT, "drizzle");
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  for (const file of files) {
    const sql = readFileSync(join(dir, file), "utf8");
    for (const stmt of sql.split("--> statement-breakpoint")) {
      const trimmed = stmt.trim();
      if (trimmed) sqlite.exec(trimmed);
    }
  }
}
