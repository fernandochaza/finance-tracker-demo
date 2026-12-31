import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";
import type * as schema from "./schema.ts";

/** Any connection, or an open transaction, of either driver. `bun:sqlite` (the
 * write service) and `better-sqlite3` (Next.js) only differ in the result type
 * of a mutation, so readers and pure SQL helpers are generic over it. */
export type Db<TRunResult = unknown> = BaseSQLiteDatabase<"sync", TRunResult, typeof schema>;
