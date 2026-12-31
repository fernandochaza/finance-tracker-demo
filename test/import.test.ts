import { describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { exchangeRates, transactions } from "../src/db/schema.ts";
import type { WriteDb } from "../src/db/write-connection.ts";
import { commitImport, PlanChangedError, previewImport } from "../src/import/import-statement.ts";
import { ExchangeRateNotPublishedError } from "../src/importers/exchange-rate.ts";
import { addEntry, cardStatement, NOW, testDb } from "./helpers.ts";

const allRows = (db: WriteDb) => db.select().from(transactions).all();
const importFile = (db: WriteDb, content: string) =>
  commitImport(db, content, previewImport(db, content).fingerprint, NOW).plan;
const statuses = (plan: { rows: { status: string }[] }) => plan.rows.map((row) => row.status);

const JUNE = cardStatement("25/06/2026", [
  { date: "03/06/2026", receipt: "10", description: "PIXEL PIZZA" },
  { date: "08/06/2026", receipt: "900100", description: "KITESTREAM MONTHLY" },
]);

describe("idempotency", () => {
  test("importing the same file twice changes nothing", () => {
    const db = testDb();
    expect(statuses(importFile(db, JUNE))).toEqual(["new", "new"]);
    const before = allRows(db);
    expect(statuses(importFile(db, JUNE))).toEqual(["unchanged", "unchanged"]);
    expect(allRows(db)).toEqual(before);
  });

  test("a charge that repeats its receipt number every month keeps both months", () => {
    const db = testDb();
    importFile(db, JUNE);
    importFile(db, cardStatement("25/05/2026", [{ date: "08/05/2026", receipt: "900100", description: "KITESTREAM MONTHLY" }]));
    expect(allRows(db)).toHaveLength(3);
  });

  test("a re-import corrects the exchange rate but never a category chosen by hand", () => {
    const db = testDb();
    importFile(db, JUNE);
    const [pizza] = allRows(db);
    db.update(transactions).set({ category: "leisure", categorySource: "manual" }).where(eq(transactions.id, pizza!.id)).run();
    db.update(exchangeRates).set({ arsPerUsd: 500 }).where(eq(exchangeRates.date, "2026-06-03")).run();

    const plan = importFile(db, JUNE);
    expect(plan.rows[0]).toMatchObject({ status: "updated", changedFields: ["amountUsdCents", "exchangeRate"] });
    expect(allRows(db)[0]).toMatchObject({ amountUsdCents: -200, category: "leisure", categorySource: "manual" });
  });

  test("an installment billed again with another date is corrected, not duplicated", () => {
    const db = testDb();
    const line = { date: "10/01/2026", receipt: "71", description: "BIKE", installment: "5/6" };
    importFile(db, cardStatement("24/05/2026", [line]));
    importFile(db, cardStatement("25/05/2026", [line]));
    expect(allRows(db)).toHaveLength(1);
    expect(allRows(db)[0]).toMatchObject({ date: "2026-05-25", purchaseDate: "2026-01-10", description: "BIKE (5/6)" });
  });
});

describe("all or nothing", () => {
  test("two rows with the same key reject the whole file", () => {
    const db = testDb();
    const line = { date: "03/06/2026", receipt: "10" };
    expect(() => previewImport(db, cardStatement("25/06/2026", [line, line]))).toThrow("share the key");
    expect(allRows(db)).toHaveLength(0);
  });

  test("a missing exchange rate rejects the whole file", () => {
    const db = testDb();
    db.delete(exchangeRates).where(eq(exchangeRates.date, "2026-06-08")).run();
    expect(() => previewImport(db, JUNE)).toThrow(ExchangeRateNotPublishedError);
    expect(allRows(db)).toHaveLength(0);
  });
});

describe("preview", () => {
  test("leaves no trace", () => {
    const db = testDb();
    addEntry(db, { date: "2026-06-03" });
    previewImport(db, JUNE);
    expect(allRows(db)).toHaveLength(0);
    // Not even in the id sequence: the first real row is still number 1.
    importFile(db, JUNE);
    expect(allRows(db)[0]?.id).toBe(1);
  });

  test("a commit that would do something else than the preview writes nothing", () => {
    const db = testDb();
    const { fingerprint } = previewImport(db, JUNE);
    db.update(exchangeRates).set({ arsPerUsd: 900 }).where(eq(exchangeRates.date, "2026-06-03")).run();
    expect(() => commitImport(db, JUNE, fingerprint, NOW)).toThrow(PlanChangedError);
    expect(allRows(db)).toHaveLength(0);
  });
});
