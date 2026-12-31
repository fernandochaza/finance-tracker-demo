import { describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { loadLedger } from "../src/analysis/ledger.ts";
import { manualEntries, reconciliationEvents, transactions } from "../src/db/schema.ts";
import type { WriteDb } from "../src/db/write-connection.ts";
import { pairFingerprint } from "../src/manual-ledger/candidates.ts";
import { applyDecision, DecisionError, type Decision } from "../src/manual-ledger/decide.ts";
import { loadCandidates, runReconcile } from "../src/manual-ledger/run-reconcile.ts";
import { addEntry, addTransaction, NOW, testDb } from "./helpers.ts";

type Entry = ReturnType<typeof addEntry>;
type Row = ReturnType<typeof addTransaction>;

const linkOf = (db: WriteDb, entry: Entry) =>
  db.select().from(manualEntries).where(eq(manualEntries.id, entry.id)).get()?.reconciledTransactionId;
const rowOf = (db: WriteDb, row: Row) => db.select().from(transactions).where(eq(transactions.id, row.id)).get();
const suggestions = (db: WriteDb) => loadCandidates(db).flatMap((group) => group.candidates.map((c) => c.transaction.id));

function decide(db: WriteDb, action: Decision["action"], entry: Entry, row: Row, category?: Decision["category"]) {
  const current = db.select().from(manualEntries).where(eq(manualEntries.id, entry.id)).get()!;
  applyDecision(
    db,
    {
      action,
      manualEntryId: entry.id,
      transactionId: row.id,
      fingerprint: pairFingerprint(current, rowOf(db, row)!),
      reason: "test",
      ...(category !== undefined && { category }),
    },
    "user",
    NOW,
  );
}

describe("links made without asking", () => {
  test("a linked entry stops counting: the expense is in the ledger once", () => {
    const db = testDb();
    const entry = addEntry(db);
    const row = addTransaction(db);
    expect(loadLedger(db)).toHaveLength(2);
    expect(runReconcile(db, NOW)).toEqual({ linked: 1, toReview: 0 });
    expect(linkOf(db, entry)).toBe(row.id);
    expect(loadLedger(db).map((line) => line.origin)).toEqual(["statement"]);
  });

  test("equal purchases on the same day are interchangeable", () => {
    const db = testDb();
    const entries = [addEntry(db), addEntry(db)];
    const rows = [addTransaction(db), addTransaction(db), addTransaction(db)];
    expect(runReconcile(db, NOW).linked).toBe(2);
    expect(entries.map((entry) => linkOf(db, entry))).toEqual([rows[0]!.id, rows[1]!.id]);
  });

  test("a Friday purchase posted on Wednesday is linked if nothing else fits", () => {
    const db = testDb();
    const entry = addEntry(db, { date: "2026-06-12" });
    const row = addTransaction(db, { date: "2026-06-17" });
    runReconcile(db, NOW);
    expect(linkOf(db, entry)).toBe(row.id);
  });

  test("running it again does nothing", () => {
    const db = testDb();
    addEntry(db);
    addTransaction(db);
    runReconcile(db, NOW);
    expect(runReconcile(db, NOW)).toEqual({ linked: 0, toReview: 0 });
    expect(db.select().from(reconciliationEvents).all()).toHaveLength(1);
  });
});

describe("pairs left for a person", () => {
  test("two possible transactions on different days", () => {
    const db = testDb();
    addEntry(db);
    addTransaction(db, { date: "2026-06-09" });
    addTransaction(db, { date: "2026-06-11" });
    expect(runReconcile(db, NOW)).toEqual({ linked: 0, toReview: 1 });
  });

  test("two entries that want the same transaction", () => {
    const db = testDb();
    addEntry(db, { description: "Coffee" });
    addEntry(db, { description: "Newspaper" });
    addTransaction(db);
    expect(runReconcile(db, NOW)).toEqual({ linked: 0, toReview: 2 });
  });

  test("categories that belong to different reports", () => {
    const db = testDb();
    const entry = addEntry(db, { category: "shopping" });
    const row = addTransaction(db, { category: "authorized-user", categorySource: "rule" });
    expect(runReconcile(db, NOW)).toEqual({ linked: 0, toReview: 1 });
    expect(() => decide(db, "link", entry, row)).toThrow("Choose which category");
    decide(db, "link", entry, row, "keep");
    expect(rowOf(db, row)).toMatchObject({ category: "authorized-user", categorySource: "rule" });
  });
});

test.each([
  ["another amount", { amountCents: -100_001 }],
  ["another currency", { currency: "USD" as const }],
  ["another source", { source: "bank" as const }],
  ["four business days later", { date: "2026-06-16" }],
  ["an installment", { externalId: "71-i02" }],
])("never a candidate: %s", (_name, values) => {
  const db = testDb();
  addEntry(db);
  addTransaction(db, values);
  expect(suggestions(db)).toEqual([]);
});

describe("decisions", () => {
  test("linking moves the category typed by hand; undoing restores the old one", () => {
    const db = testDb();
    const entry = addEntry(db, { category: "leisure" });
    const row = addTransaction(db, { category: "shopping", categorySource: "rule" });
    runReconcile(db, NOW);
    expect(rowOf(db, row)).toMatchObject({ category: "leisure", categorySource: "manual" });
    decide(db, "unlink", entry, row);
    expect(rowOf(db, row)).toMatchObject({ category: "shopping", categorySource: "rule" });
    expect(linkOf(db, entry)).toBeNull();
  });

  test("undoing a link respects a category changed after it", () => {
    const db = testDb();
    const entry = addEntry(db, { category: "leisure" });
    const row = addTransaction(db, { category: "shopping", categorySource: "rule" });
    runReconcile(db, NOW);
    db.update(transactions).set({ category: "health" }).where(eq(transactions.id, row.id)).run();
    decide(db, "unlink", entry, row);
    expect(rowOf(db, row)?.category).toBe("health");
  });

  test("a rejected pair is not suggested again until one of its rows changes", () => {
    const db = testDb();
    const entry = addEntry(db);
    const row = addTransaction(db);
    decide(db, "dismiss", entry, row);
    expect(suggestions(db)).toEqual([]);

    db.update(manualEntries).set({ description: "Edited" }).where(eq(manualEntries.id, entry.id)).run();
    expect(suggestions(db)).toEqual([row.id]);
    // Suggested, but the import will not override a person's earlier "no".
    expect(runReconcile(db, NOW)).toEqual({ linked: 0, toReview: 1 });
  });

  test("a rejection can be undone, and the log keeps every step", () => {
    const db = testDb();
    const entry = addEntry(db);
    const row = addTransaction(db);
    decide(db, "dismiss", entry, row);
    decide(db, "reconsider", entry, row);
    decide(db, "link", entry, row);
    expect(db.select().from(reconciliationEvents).all().map((event) => event.action)).toEqual([
      "dismissed", "reconsidered", "linked",
    ]);
  });

  test("a decision about an old version of the pair is refused", () => {
    const db = testDb();
    const entry = addEntry(db);
    const row = addTransaction(db);
    const fingerprint = pairFingerprint(entry, row);
    db.update(manualEntries).set({ amountCents: -5 }).where(eq(manualEntries.id, entry.id)).run();
    const decision = { action: "link", manualEntryId: entry.id, transactionId: row.id, fingerprint, reason: "test" } as const;
    expect(() => applyDecision(db, decision, "user", NOW)).toThrow(DecisionError);
  });

  test("a transaction confirms one entry at most", () => {
    const db = testDb();
    const [first, second] = [addEntry(db), addEntry(db)];
    const row = addTransaction(db);
    decide(db, "link", first!, row);
    expect(() => decide(db, "link", second!, row)).toThrow("already linked");
  });
});
