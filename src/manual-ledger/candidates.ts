import { businessDaysBetween } from "../dates/local-date.ts";
import type { ManualEntry, ReconciliationEvent, Transaction } from "../db/schema.ts";
import { isInstallmentId } from "../importers/external-id.ts";

/** A purchase made on a Friday is often posted the following Tuesday, or on
 * Wednesday after a long weekend. Counted in calendar days, the window would
 * have to be wide enough to start matching unrelated expenses. */
export const WINDOW_BUSINESS_DAYS = 3;

export type Candidate = { transaction: Transaction; businessDays: number };
export type CandidateGroup = { entry: ManualEntry; candidates: Candidate[] };

/** Whether `transaction` could be the statement's version of `entry`. The one
 * definition shared by the suggestions and by the write that confirms them. */
export function isCandidate(entry: ManualEntry, transaction: Transaction): boolean {
  return (
    entry.expectedSource === transaction.source &&
    entry.currency === transaction.currency &&
    entry.amountCents === transaction.amountCents &&
    // An installment is dated on the closing date, not on the purchase date.
    !isInstallmentId(transaction.externalId) &&
    Math.abs(businessDaysBetween(entry.date, transaction.date)) <= WINDOW_BUSINESS_DAYS
  );
}

/** Material fields of both rows. A decision about a pair only holds for the
 * version of the pair it was made about. */
export function pairFingerprint(entry: ManualEntry, transaction: Transaction): string {
  const fields = (row: ManualEntry | Transaction) => [row.id, row.date, row.description, row.amountCents, row.currency];
  return JSON.stringify([...fields(entry), entry.expectedSource, ...fields(transaction), transaction.source]);
}

/** True when the last word about this exact pair was "these are not the same". */
export function isRejected(
  entry: ManualEntry,
  transaction: Transaction,
  events: readonly ReconciliationEvent[],
): boolean {
  const latest = events
    .filter((event) => event.manualEntryId === entry.id && event.transactionId === transaction.id)
    .reduce<ReconciliationEvent | null>((last, event) => (last === null || event.id > last.id ? event : last), null);
  return (
    latest !== null &&
    (latest.action === "dismissed" || latest.action === "unlinked") &&
    latest.pairFingerprint === pairFingerprint(entry, transaction)
  );
}

/** Every open entry with the free transactions that could confirm it. */
export function findCandidates(
  entries: readonly ManualEntry[],
  transactions: readonly Transaction[],
  events: readonly ReconciliationEvent[],
): CandidateGroup[] {
  const linked = new Set(entries.map((entry) => entry.reconciledTransactionId));
  const free = transactions.filter((transaction) => !linked.has(transaction.id));
  return entries
    .filter((entry) => entry.expectedSource !== null && entry.reconciledTransactionId === null)
    .map((entry) => ({
      entry,
      candidates: free
        .filter((transaction) => isCandidate(entry, transaction) && !isRejected(entry, transaction, events))
        .map((transaction) => ({ transaction, businessDays: businessDaysBetween(entry.date, transaction.date) })),
    }));
}
