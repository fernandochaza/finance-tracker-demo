import { expect, test } from "bun:test";
import { eq, isNotNull } from "drizzle-orm";
import { loadLedger } from "../src/analysis/ledger.ts";
import { manualEntries, transactions } from "../src/db/schema.ts";
import { openDatabase } from "../src/db/write-connection.ts";
import { generateDemo } from "../src/demo/generate.ts";
import { seedDemo } from "../src/demo/seed.ts";
import { commitImport, previewImport } from "../src/import/import-statement.ts";
import { loadCandidates } from "../src/manual-ledger/run-reconcile.ts";
import { NOW } from "./helpers.ts";

test("the generator is deterministic", () => {
  expect(generateDemo()).toEqual(generateDemo());
  expect(generateDemo(1).statements).not.toEqual(generateDemo(2).statements);
});

// The walkthrough of the README, end to end.
test("importing June links the clear entries and leaves the doubtful ones", () => {
  const db = openDatabase(":memory:");
  const { pending } = seedDemo(db, generateDemo(), NOW);
  expect(pending.map((statement) => statement.fileName)).toEqual(["2026-06-card.csv", "2026-06-bank.csv"]);
  for (const { content } of pending) commitImport(db, content, previewImport(db, content).fingerprint, NOW);

  const linked = db.select().from(manualEntries).where(isNotNull(manualEntries.reconciledTransactionId)).all();
  expect(linked.map((entry) => entry.description)).toEqual([
    "Anniversary dinner", "Pizza night", "Coffee, morning", "Coffee, afternoon", "Birthday present", "Groceries for the weekend",
  ]);
  const review = loadCandidates(db).filter((group) => group.candidates.length > 0);
  expect(review.map((group) => [group.entry.description, group.candidates.length])).toEqual([["Bus card top-up", 2], ["Jacket", 1]]);

  // No rule knows this shop, so the row took the category typed by hand.
  const present = db.select().from(transactions).where(eq(transactions.description, "LIBROS DEL FARO 4410")).get();
  expect(present).toMatchObject({ category: "leisure", categorySource: "manual" });

  // Importing everything again must not move a single row.
  const before = loadLedger(db);
  for (const { content } of generateDemo().statements) commitImport(db, content, previewImport(db, content).fingerprint, NOW);
  expect(loadLedger(db)).toEqual(before);
});
