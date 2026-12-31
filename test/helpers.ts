import { exchangeRates, manualEntries, transactions, type NewManualEntry, type NewTransaction } from "../src/db/schema.ts";
import { openDatabase, type WriteDb } from "../src/db/write-connection.ts";
import { addDays } from "../src/dates/local-date.ts";

export const NOW = new Date("2026-07-01T12:00:00Z");

/** A migrated in-memory database with a flat rate of 1,000 ARS per USD. */
export function testDb(): WriteDb {
  const db = openDatabase(":memory:");
  const rates = Array.from({ length: 212 }, (_, day) => ({ date: addDays("2025-12-01", day), arsPerUsd: 1000 }));
  db.insert(exchangeRates).values(rates).run();
  return db;
}

type StatementLine = {
  date: string; // DD/MM/YYYY, as printed
  receipt?: string;
  description?: string;
  amount?: string;
  installment?: string;
  cardholder?: string;
};

export function cardStatement(closing: string, lines: readonly StatementLine[]): string {
  const total = lines.reduce((sum, line) => sum + Number(line.amount ?? "1000.00"), 0).toFixed(2);
  return [
    `CARD STATEMENT;${closing}`,
    "Date;Receipt;Description;Installment;Cardholder;Currency;Amount",
    ...lines.map((line) =>
      [
        line.date, line.receipt ?? "1", line.description ?? "SOME SHOP", line.installment ?? "",
        line.cardholder ?? "ALEX RIVERA", "ARS", line.amount ?? "1000.00",
      ].join(";"),
    ),
    `TOTAL;;;;;ARS;${total}`,
    "TOTAL;;;;;USD;0.00",
  ].join("\n");
}

let nextReceipt = 1;

export function addTransaction(db: WriteDb, values: Partial<NewTransaction> = {}) {
  return db
    .insert(transactions)
    .values({
      date: "2026-06-10",
      description: "SOME SHOP",
      amountCents: -100_000,
      currency: "ARS",
      amountUsdCents: -100,
      exchangeRate: 1000,
      source: "card",
      externalId: `test-${nextReceipt++}`,
      kind: "accrual",
      ...values,
    })
    .returning()
    .get();
}

export function addEntry(db: WriteDb, values: Partial<NewManualEntry> = {}) {
  return db
    .insert(manualEntries)
    .values({
      date: "2026-06-10",
      description: "Typed by hand",
      amountCents: -100_000,
      currency: "ARS",
      amountUsdCents: -100,
      exchangeRate: 1000,
      kind: "accrual",
      expectedSource: "card",
      ...values,
    })
    .returning()
    .get();
}
