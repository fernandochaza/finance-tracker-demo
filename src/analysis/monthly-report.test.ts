import { expect, test } from "bun:test";
import type { Metric } from "../categorizer/rules.ts";
import { computeMonthlyReports } from "./monthly-report.ts";

const EXCLUDED: Record<string, Metric[]> = {
  food: [],
  salary: ["spend"],
  "card-payment": ["spend"],
  "own-transfer": ["spend", "cashflow", "income"],
  refund: ["income"],
};
const isExcluded = (category: string, metric: Metric) => EXCLUDED[category]!.includes(metric);

const row = (date: string, amountUsdCents: number, kind: "accrual" | "cash", category: string | null) => ({
  date, amountUsdCents, kind, category,
});

test("a card purchase is spend when it is made and cash flow when the card is paid", () => {
  const [may, june] = computeMonthlyReports(
    [row("2026-05-20", -5_000, "accrual", "food"), row("2026-06-06", -5_000, "cash", "card-payment")],
    ["2026-05", "2026-06"],
    isExcluded,
  );
  expect(may).toMatchObject({ spend: 5_000, cashflow: 0 });
  expect(june).toMatchObject({ spend: 0, cashflow: -5_000 });
});

test("own transfers do not exist, and refunds lower spend without being income", () => {
  const [report] = computeMonthlyReports(
    [
      row("2026-05-01", 200_000, "cash", "salary"),
      row("2026-05-02", -9_000, "cash", "food"),
      row("2026-05-03", 2_000, "cash", "refund"),
      row("2026-05-04", -50_000, "cash", "own-transfer"),
    ],
    ["2026-05"],
    isExcluded,
  );
  expect(report).toMatchObject({ spend: 7_000, income: 200_000, cashflow: 193_000 });
});

test("rows without a category are shown apart, not hidden and not guessed", () => {
  const [report] = computeMonthlyReports(
    [row("2026-05-01", -1_500, "accrual", null), row("2026-05-02", -500, "cash", null)],
    ["2026-05"],
    isExcluded,
  );
  expect(report).toMatchObject({ spend: 0, cashflow: -500, uncategorized: { count: 2, amount: 2_000 } });
});

test("a month without rows is still reported", () => {
  expect(computeMonthlyReports([], ["2026-05"], isExcluded)).toEqual([
    { month: "2026-05", spend: 0, income: 0, cashflow: 0, spendByCategory: [], uncategorized: { count: 0, amount: 0 } },
  ]);
});
