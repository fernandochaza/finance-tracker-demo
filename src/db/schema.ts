import { index, integer, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

/** Rows that came from a bank or card statement: the source of truth. */
export const transactions = sqliteTable(
  "transactions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    /** For an installment this is the closing date of the statement that bills
     * it; the day of the purchase goes to `purchaseDate`. */
    date: text("date").notNull(),
    purchaseDate: text("purchase_date"),
    description: text("description").notNull(),
    amountCents: integer("amount_cents").notNull(), // negative = money out
    currency: text("currency", { enum: ["ARS", "USD"] }).notNull(),
    amountUsdCents: integer("amount_usd_cents").notNull(),
    exchangeRate: real("exchange_rate").notNull(), // ARS per USD; 1 for USD rows
    source: text("source", { enum: ["bank", "card"] }).notNull(),
    /** Identity of the row inside its source. Built only by
     * `importers/external-id.ts`. */
    externalId: text("external_id").notNull(),
    /** "accrual" = a card charge, money that has not moved yet.
     * "cash" = a real movement of the account. */
    kind: text("kind", { enum: ["accrual", "cash"] }).notNull(),
    category: text("category"),
    /** Null exactly when `category` is null. A "manual" category is never
     * overwritten by the rules or by an import. */
    categorySource: text("category_source", { enum: ["rule", "manual"] }),
    cardholder: text("cardholder"),
  },
  (t) => [
    uniqueIndex("transactions_source_external_id_unique").on(t.source, t.externalId),
    index("transactions_date").on(t.date),
  ],
);

/** What the user typed by hand before the statement arrived, or cash that no
 * statement will ever show. Kept apart from `transactions` until reconciled. */
export const manualEntries = sqliteTable(
  "manual_entries",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    date: text("date").notNull(),
    description: text("description").notNull(),
    amountCents: integer("amount_cents").notNull(),
    currency: text("currency", { enum: ["ARS", "USD"] }).notNull(),
    amountUsdCents: integer("amount_usd_cents").notNull(),
    exchangeRate: real("exchange_rate").notNull(),
    kind: text("kind", { enum: ["accrual", "cash"] }).notNull(),
    category: text("category"),
    /** Which statement will confirm this entry. Null = cash, never reconciled. */
    expectedSource: text("expected_source", { enum: ["bank", "card"] }),
    /** The transaction that replaced this entry. While null, the entry counts
     * in every report; once set, only the transaction does. */
    reconciledTransactionId: integer("reconciled_transaction_id").references(() => transactions.id),
  },
  (t) => [
    // One transaction can confirm at most one entry. SQLite allows many NULLs.
    uniqueIndex("manual_entries_reconciled_transaction_unique").on(t.reconciledTransactionId),
  ],
);

/** Append-only log of reconciliation decisions. The latest event of a pair says
 * whether that pair may be suggested again. */
export const reconciliationEvents = sqliteTable(
  "reconciliation_events",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    // No foreign keys: the history has to outlive a deleted entry.
    manualEntryId: integer("manual_entry_id").notNull(),
    transactionId: integer("transaction_id").notNull(),
    action: text("action", { enum: ["linked", "unlinked", "dismissed", "reconsidered"] }).notNull(),
    actor: text("actor", { enum: ["import", "user"] }).notNull(),
    reason: text("reason").notNull(),
    /** Fingerprint of the pair the decision was made about. If either row
     * changes later, an old dismissal no longer applies. */
    pairFingerprint: text("pair_fingerprint").notNull(),
    /** Whether the link replaced the category of the transaction and, if so, the
     * one it had, so that undoing the link can restore it. */
    categoryChanged: integer("category_changed", { mode: "boolean" }).notNull().default(false),
    previousCategory: text("previous_category"),
    previousCategorySource: text("previous_category_source", { enum: ["rule", "manual"] }),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("reconciliation_events_pair").on(t.manualEntryId, t.transactionId, t.id)],
);

/** Rules created from the UI. The hand-written ones live in `rules.yaml`. */
export const derivedRules = sqliteTable(
  "derived_rules",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    pattern: text("pattern").notNull(),
    category: text("category").notNull(),
  },
  (t) => [uniqueIndex("derived_rules_pattern_unique").on(t.pattern)],
);

export const exchangeRates = sqliteTable("exchange_rates", {
  date: text("date").primaryKey(),
  arsPerUsd: real("ars_per_usd").notNull(),
});

export type Transaction = typeof transactions.$inferSelect;
export type NewTransaction = typeof transactions.$inferInsert;
export type ManualEntry = typeof manualEntries.$inferSelect;
export type NewManualEntry = typeof manualEntries.$inferInsert;
export type ReconciliationEvent = typeof reconciliationEvents.$inferSelect;
export type Source = Transaction["source"];
