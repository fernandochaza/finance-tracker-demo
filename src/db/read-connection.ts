// Read-only connection for the pages. Next.js renders them under Node.js, which
// cannot load `bun:sqlite`, so this side uses `better-sqlite3`.
//
// `readonly: true` is what enforces "pages never write"; it is not a convention.
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { databasePath } from "./path.ts";
import * as schema from "./schema.ts";

type ReadDb = ReturnType<typeof open>;

function open() {
  const sqlite = new Database(databasePath(), { readonly: true, fileMustExist: true });
  sqlite.pragma("busy_timeout = 3000");
  return drizzle(sqlite, { schema });
}

let instance: ReadDb | undefined;

/** Opened on the first query, not on import: `next build` imports every page
 * and there is no database in CI. */
export function readDb(): ReadDb {
  instance ??= open();
  return instance;
}
