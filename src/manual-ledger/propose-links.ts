import type { ManualEntry, Transaction } from "../db/schema.ts";
import type { CandidateGroup } from "./candidates.ts";
import type { CategoryPlan } from "./category-plan.ts";

export type ProposedLink = { entry: ManualEntry; transaction: Transaction; reason: string };

/** The links that are safe to make without asking. Pure: no database, no clock.
 *
 * A link is made only when there is nothing to choose: either one possible
 * partner on each side, or several that lead to the same totals. Everything
 * else is left for the review screen. */
export function proposeLinks(
  groups: readonly CandidateGroup[],
  plan: (entry: ManualEntry, transaction: Transaction) => CategoryPlan,
): ProposedLink[] {
  const sameDay = proposeSameDay(groups, plan);
  const usedEntries = new Set(sameDay.map((link) => link.entry.id));
  const usedTransactions = new Set(sameDay.map((link) => link.transaction.id));
  const remaining = groups
    .filter((group) => !usedEntries.has(group.entry.id))
    .map((group) => ({
      ...group,
      candidates: group.candidates.filter(({ transaction }) => !usedTransactions.has(transaction.id)),
    }));
  return [...sameDay, ...proposeUnique(remaining, plan)];
}

/** Same day, amount, currency and source. Entries that share those four values
 * form a block in which every entry matches every transaction, so it can be
 * decided by counting:
 *
 *   entries ≤ transactions  every entry finds a partner, and which one does not
 *                           change any total. Two $5 coffees on the same day
 *                           are interchangeable.
 *   entries > transactions  someone is left over and keeps counting, with its
 *                           own category. Who it is matters, so a person decides. */
function proposeSameDay(
  groups: readonly CandidateGroup[],
  plan: (entry: ManualEntry, transaction: Transaction) => CategoryPlan,
): ProposedLink[] {
  const blocks = new Map<string, CandidateGroup[]>();
  for (const group of groups) {
    const { expectedSource, date, currency, amountCents } = group.entry;
    const key = [expectedSource, date, currency, amountCents].join("|");
    blocks.set(key, [...(blocks.get(key) ?? []), group]);
  }

  return [...blocks.values()].flatMap((block) => {
    const entries = block.map((group) => group.entry).sort((a, b) => a.id - b.id);
    const perEntry = block.map((group) =>
      group.candidates.filter(({ transaction }) => transaction.date === group.entry.date).map((c) => c.transaction),
    );
    const transactions = [...(perEntry[0] ?? [])].sort((a, b) => a.id - b.id);
    // A dismissed pair breaks the "every entry matches every transaction" premise.
    const complete = perEntry.every((candidates) => candidates.length === transactions.length);
    if (!complete || transactions.length === 0 || entries.length > transactions.length) return [];

    const single = entries.length === 1 && transactions.length === 1;
    const plans = entries.flatMap((entry) => transactions.map((transaction) => plan(entry, transaction)));
    if (!plans.every((kind) => kind === "keep" || (single && kind === "apply"))) return [];

    // Always in id order, so that two runs over the same data agree.
    return entries.map((entry, index) => ({
      entry,
      transaction: transactions[index]!,
      reason: single ? "Same day and amount" : "Interchangeable: same day and amount",
    }));
  });
}

/** Within the window, only pairs that are unique on both sides: the entry has
 * one candidate, and no other entry wants that candidate. */
function proposeUnique(
  groups: readonly CandidateGroup[],
  plan: (entry: ManualEntry, transaction: Transaction) => CategoryPlan,
): ProposedLink[] {
  const claims = new Map<number, number>();
  for (const { transaction } of groups.flatMap((group) => group.candidates)) {
    claims.set(transaction.id, (claims.get(transaction.id) ?? 0) + 1);
  }
  return groups.flatMap(({ entry, candidates }) => {
    const [only, ...others] = candidates;
    if (only === undefined || others.length > 0 || claims.get(only.transaction.id) !== 1) return [];
    if (plan(entry, only.transaction) === "conflict") return [];
    const days = Math.abs(only.businessDays);
    return [
      {
        entry,
        transaction: only.transaction,
        reason: `Only match, ${days} business ${days === 1 ? "day" : "days"} apart`,
      },
    ];
  });
}
