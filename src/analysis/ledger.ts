import { isNull } from "drizzle-orm";
import { manualEntries, transactions, type ManualEntry, type Transaction } from "../db/schema.ts";
import type { Db } from "../db/types.ts";

/** One line of the ledger: a statement row, or an entry typed by hand that no
 * statement has confirmed yet. */
export type LedgerRow = Pick<
  Transaction,
  "id" | "date" | "description" | "amountCents" | "currency" | "amountUsdCents" | "kind" | "category" | "cardholder"
> & {
  origin: "statement" | "manual";
  source: Transaction["source"] | null;
  categorySource: Transaction["categorySource"];
};

/** The rows every report is computed from. A reconciled entry is left out: its
 * transaction already counts, and counting both is the double-spend this whole
 * module exists to avoid. */
export function loadLedger(db: Db): LedgerRow[] {
  const statementRows = db.select().from(transactions).all().map(fromTransaction);
  const openEntries = db.select().from(manualEntries).where(isNull(manualEntries.reconciledTransactionId)).all();
  return [...statementRows, ...openEntries.map(fromEntry)].sort(
    (a, b) => b.date.localeCompare(a.date) || a.origin.localeCompare(b.origin) || b.id - a.id,
  );
}

function fromTransaction(row: Transaction): LedgerRow {
  const { id, date, description, amountCents, currency, amountUsdCents, kind, category, cardholder } = row;
  return {
    id, date, description, amountCents, currency, amountUsdCents, kind, category, cardholder,
    origin: "statement",
    source: row.source,
    categorySource: row.categorySource,
  };
}

function fromEntry(row: ManualEntry): LedgerRow {
  const { id, date, description, amountCents, currency, amountUsdCents, kind, category } = row;
  return {
    id, date, description, amountCents, currency, amountUsdCents, kind, category,
    cardholder: null,
    origin: "manual",
    source: row.expectedSource,
    categorySource: category === null ? null : "manual",
  };
}
