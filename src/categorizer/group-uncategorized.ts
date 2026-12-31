import type { Transaction } from "../db/schema.ts";
import { compilePattern } from "./rules.ts";
import { suggestPattern } from "./suggest-pattern.ts";

export type PatternGroup = { pattern: string; rows: Transaction[] };

/** One group per shop instead of one line per transaction, largest first. Each
 * group lists every uncategorized row its rule would catch, so nobody saves a
 * pattern without seeing what it does. */
export function groupUncategorized(transactions: readonly Transaction[]): PatternGroup[] {
  const uncategorized = transactions.filter((row) => row.category === null);
  const patterns = [...new Set(uncategorized.map((row) => suggestPattern(row.description)))];
  return patterns
    .map((pattern) => {
      const compiled = compilePattern(pattern);
      return { pattern, rows: uncategorized.filter((row) => compiled.test(row.description)) };
    })
    .sort((a, b) => b.rows.length - a.rows.length || a.pattern.localeCompare(b.pattern));
}
