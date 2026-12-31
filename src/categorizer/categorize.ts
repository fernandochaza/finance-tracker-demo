import type { Transaction } from "../db/schema.ts";
import type { Rule, RuleSet } from "./rules.ts";

type Categorizable = Pick<Transaction, "description" | "source" | "amountCents" | "cardholder">;

/** Category of the first rule that matches, or null. */
export function categorize(row: Categorizable, rules: RuleSet): string | null {
  return rules.rules.find((rule) => matches(rule, row, rules.holder))?.category ?? null;
}

function matches(rule: Rule, row: Categorizable, holder: string): boolean {
  if (rule.match !== undefined && !rule.match.test(row.description)) return false;
  if (rule.source !== undefined && rule.source !== row.source) return false;
  if (rule.direction !== undefined && rule.direction !== (row.amountCents < 0 ? "out" : "in")) return false;
  if (rule.cardholder !== undefined) {
    // Bank fees and similar rows carry no cardholder: they are nobody's purchase.
    if (row.cardholder === null) return false;
    const isHolder = row.cardholder.toLowerCase().includes(holder.toLowerCase());
    if (isHolder !== (rule.cardholder === "holder")) return false;
  }
  return true;
}
