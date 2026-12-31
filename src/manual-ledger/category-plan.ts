import { METRICS, type RuleSet } from "../categorizer/rules.ts";
import type { ManualEntry, Transaction } from "../db/schema.ts";

/** What happens to the category when an entry is replaced by its transaction.
 *   keep      the transaction's category stays
 *   apply     the category typed by hand moves to the transaction
 *   conflict  a person has to choose */
export type CategoryPlan = "keep" | "apply" | "conflict";

export function planCategory(
  entry: Pick<ManualEntry, "category">,
  transaction: Pick<Transaction, "category" | "categorySource">,
  rules: RuleSet,
): CategoryPlan {
  if (entry.category === null || entry.category === transaction.category) return "keep";
  // Two decisions of the user that disagree.
  if (transaction.categorySource === "manual") return "conflict";

  // Changing between two ordinary categories moves an expense from one bar to
  // another. If they are excluded from different reports, it changes the totals.
  const entryExclusions = rules.categories.get(entry.category);
  const currentExclusions = transaction.category === null ? new Set() : rules.categories.get(transaction.category);
  if (entryExclusions === undefined || currentExclusions === undefined) return "conflict";
  const sameReports = METRICS.every((metric) => entryExclusions.has(metric) === currentExclusions.has(metric));
  return sameReports ? "apply" : "conflict";
}
