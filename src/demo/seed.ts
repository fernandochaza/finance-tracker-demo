import { exchangeRates } from "../db/schema.ts";
import type { WriteDb } from "../db/write-connection.ts";
import { commitImport, previewImport } from "../import/import-statement.ts";
import { insertEntry } from "../write-service/operations.ts";
import type { DemoData, DemoStatement } from "./generate.ts";

/** Fills an empty database through the same code the app uses: entries first,
 * then each statement is previewed and imported. The last month stays out, so
 * there is something left to import. */
export function seedDemo(db: WriteDb, demo: DemoData, now: Date): { imported: DemoStatement[]; pending: DemoStatement[] } {
  db.transaction((trx) => {
    trx.insert(exchangeRates).values(demo.rates).run();
    for (const entry of demo.entries) insertEntry(trx, entry);
  });

  const lastMonth = demo.statements.at(-1)?.month;
  const imported = demo.statements.filter((statement) => statement.month !== lastMonth);
  for (const { content } of imported) {
    commitImport(db, content, previewImport(db, content).fingerprint, now);
  }
  return { imported, pending: demo.statements.filter((statement) => statement.month === lastMonth) };
}
