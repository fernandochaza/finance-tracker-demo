import type { Metric } from "../categorizer/rules.ts";
import type { LedgerRow } from "./ledger.ts";

/** Everything in USD cents. */
export type MonthlyReport = {
  month: string; // YYYY-MM
  /** What was consumed: card charges when they are made, plus cash expenses. */
  spend: number;
  income: number;
  /** Change of the real balance: only money that moved. */
  cashflow: number;
  spendByCategory: { category: string; amount: number }[]; // largest first
  uncategorized: { count: number; amount: number };
};

type ReportRow = Pick<LedgerRow, "date" | "amountUsdCents" | "kind" | "category">;

/** Pure. `isExcluded` is injected, so this module knows nothing about the rules
 * file. Returns one report per requested month, even if it has no rows. */
export function computeMonthlyReports(
  rows: readonly ReportRow[],
  months: readonly string[],
  isExcluded: (category: string, metric: Metric) => boolean,
): MonthlyReport[] {
  return months.map((month) => {
    const inMonth = rows.filter((row) => row.date.startsWith(month));
    // A row without a category cannot be excluded from anything. It is counted
    // in the balance and in income, and shown apart from spend.
    const belongsTo = (row: ReportRow, metric: Metric) => row.category === null || !isExcluded(row.category, metric);

    const cashRows = inMonth.filter((row) => row.kind === "cash");
    const byCategory = new Map<string, number>();
    for (const row of inMonth) {
      if (row.category === null || !belongsTo(row, "spend")) continue;
      byCategory.set(row.category, (byCategory.get(row.category) ?? 0) - row.amountUsdCents);
    }
    const uncategorized = inMonth.filter((row) => row.category === null && row.amountUsdCents < 0);

    return {
      month,
      spend: sum([...byCategory.values()]),
      income: sum(
        cashRows.filter((row) => row.amountUsdCents > 0 && belongsTo(row, "income")).map((row) => row.amountUsdCents),
      ),
      cashflow: sum(cashRows.filter((row) => belongsTo(row, "cashflow")).map((row) => row.amountUsdCents)),
      spendByCategory: [...byCategory]
        .map(([category, amount]) => ({ category, amount }))
        .sort((a, b) => b.amount - a.amount || a.category.localeCompare(b.category)),
      uncategorized: { count: uncategorized.length, amount: -sum(uncategorized.map((row) => row.amountUsdCents)) || 0 },
    };
  });
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}
