// Read-write connection. Only the write service, the scripts and the tests use
// it: `bun:sqlite` does not exist in the Node.js process that renders the pages.
import { Database } from "bun:sqlite";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { migrate } from "drizzle-orm/bun-sqlite/migrator";
import { join } from "node:path";
import * as schema from "./schema.ts";

export type WriteDb = ReturnType<typeof openDatabase>;

export function openDatabase(path: string) {
  const sqlite = new Database(path, { create: true });
  sqlite.exec("PRAGMA journal_mode = WAL");
  sqlite.exec("PRAGMA foreign_keys = ON");
  // Wait for a lock instead of failing on the spot.
  sqlite.exec("PRAGMA busy_timeout = 5000");
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: join(import.meta.dir, "migrations") });
  return db;
}
