import { and, inArray, sql } from "drizzle-orm";
import { transactions, type NewTransaction } from "./schema.ts";
import type { Db } from "./types.ts";

// The only columns a re-import may correct. This is an allow-list on purpose:
//   - `category` and `categorySource` may hold a decision of the user;
//   - `amountCents` is part of the row's identity, so a different amount is a
//     different transaction, not a correction.
const UPDATABLE_ON_CONFLICT = {
  date: sql`excluded.date`,
  purchaseDate: sql`excluded.purchase_date`,
  currency: sql`excluded.currency`,
  amountUsdCents: sql`excluded.amount_usd_cents`,
  exchangeRate: sql`excluded.exchange_rate`,
};

export class DuplicateKeyError extends Error {
  constructor(readonly first: NewTransaction, readonly second: NewTransaction) {
    super(
      `Two rows of the same file share the key ${first.source}/${first.externalId}: ` +
        `"${first.description}" (${first.date}) and "${second.description}" (${second.date}). Nothing was imported.`,
    );
    this.name = "DuplicateKeyError";
  }
}

export function transactionKey(row: { source: string; externalId: string }): string {
  return `${row.source}/${row.externalId}`;
}

/** Existing rows that share a key with `rows`. */
export function findByKey(db: Db, rows: readonly NewTransaction[]) {
  if (rows.length === 0) return new Map<string, typeof transactions.$inferSelect>();
  const found = db
    .select()
    .from(transactions)
    .where(
      and(
        inArray(transactions.source, [...new Set(rows.map((row) => row.source))]),
        inArray(transactions.externalId, [...new Set(rows.map((row) => row.externalId))]),
      ),
    )
    .all();
  return new Map(found.map((row) => [transactionKey(row), row]));
}

/** Inserts the rows; one that already exists gets corrected, never duplicated.
 *
 * Synchronous, and it must stay so: `bun:sqlite` transactions are synchronous,
 * and an `async` callback would commit as soon as it returned its promise,
 * before the awaited statements ran. */
export function upsertTransactions(db: Db, rows: readonly NewTransaction[]): void {
  if (rows.length === 0) return;

  // Two rows of one file with the same key would silently collapse into one in
  // the upsert below. Losing a row without a trace is worse than failing.
  const seen = new Map<string, NewTransaction>();
  for (const row of rows) {
    const previous = seen.get(transactionKey(row));
    if (previous !== undefined) throw new DuplicateKeyError(previous, row);
    seen.set(transactionKey(row), row);
  }

  db.insert(transactions)
    .values([...rows])
    .onConflictDoUpdate({
      target: [transactions.source, transactions.externalId],
      set: UPDATABLE_ON_CONFLICT,
    })
    .run();
}
