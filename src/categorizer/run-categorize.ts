import { eq, isNull, ne, or } from "drizzle-orm";
import { transactions } from "../db/schema.ts";
import type { Db } from "../db/types.ts";
import { categorize } from "./categorize.ts";
import { loadRules } from "./rules.ts";

export type CategorizeSummary = { changed: number; uncategorized: number };

/** Runs the rules over the whole table, not only over new rows: a rule that was
 * added or removed has to apply to history too. Rows categorized by hand are
 * not even read. The caller owns the transaction. */
export function runCategorize(trx: Db): CategorizeSummary {
  const rules = loadRules(trx);
  const rows = trx
    .select()
    .from(transactions)
    .where(or(isNull(transactions.categorySource), ne(transactions.categorySource, "manual")))
    .all();

  let changed = 0;
  let uncategorized = 0;
  for (const row of rows) {
    const category = categorize(row, rules);
    if (category === null) uncategorized += 1;
    if (category === row.category) continue;
    trx
      .update(transactions)
      .set({ category, categorySource: category === null ? null : "rule" })
      .where(eq(transactions.id, row.id))
      .run();
    changed += 1;
  }
  return { changed, uncategorized };
}
