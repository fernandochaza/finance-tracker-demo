import { and, desc, eq } from "drizzle-orm";
import { loadRules } from "../categorizer/rules.ts";
import { manualEntries, reconciliationEvents, transactions } from "../db/schema.ts";
import type { Db } from "../db/types.ts";
import { isCandidate, isRejected, pairFingerprint } from "./candidates.ts";
import { planCategory } from "./category-plan.ts";

export type DecisionAction = "link" | "unlink" | "dismiss" | "reconsider";

export type Decision = {
  action: DecisionAction;
  manualEntryId: number;
  transactionId: number;
  /** Fingerprint of the pair as it was shown to whoever decided. */
  fingerprint: string;
  reason: string;
  /** Required to link a pair whose categories conflict. */
  category?: "keep" | "apply";
};

export type DecisionErrorCode = "not-found" | "stale" | "not-eligible" | "category-conflict";

export class DecisionError extends Error {
  constructor(readonly code: DecisionErrorCode, message: string) {
    super(message);
    this.name = "DecisionError";
  }
}

const LOGGED_AS = {
  link: "linked",
  unlink: "unlinked",
  dismiss: "dismissed",
  reconsider: "reconsidered",
} as const;

/** The only code that links or unlinks an entry, for the import and for the
 * user alike. Checks everything again against the current data, because the
 * screen it came from may be old. The caller owns the transaction. */
export function applyDecision(trx: Db, decision: Decision, actor: "import" | "user", now: Date): void {
  const entry = trx.select().from(manualEntries).where(eq(manualEntries.id, decision.manualEntryId)).get();
  const transaction = trx.select().from(transactions).where(eq(transactions.id, decision.transactionId)).get();
  if (entry === undefined || transaction === undefined) {
    throw new DecisionError("not-found", "The entry or the transaction no longer exists.");
  }
  const fingerprint = pairFingerprint(entry, transaction);
  if (fingerprint !== decision.fingerprint) {
    throw new DecisionError("stale", "One of the two rows changed since you opened the page. Review it again.");
  }
  const events = trx
    .select()
    .from(reconciliationEvents)
    .where(
      and(eq(reconciliationEvents.manualEntryId, entry.id), eq(reconciliationEvents.transactionId, transaction.id)),
    )
    .orderBy(desc(reconciliationEvents.id))
    .all();
  const rejected = isRejected(entry, transaction, events);
  let previous: Pick<typeof transaction, "category" | "categorySource"> | null = null;

  if (decision.action === "unlink") {
    if (entry.reconciledTransactionId !== transaction.id) {
      throw new DecisionError("not-eligible", "These two rows are not linked.");
    }
    // Restore the category only if nobody touched it after the link.
    const link = events.find((event) => event.action === "linked");
    if (link?.categoryChanged && transaction.category === entry.category) {
      setCategory(trx, transaction.id, link.previousCategory, link.previousCategorySource);
    }
    trx.update(manualEntries).set({ reconciledTransactionId: null }).where(eq(manualEntries.id, entry.id)).run();
  } else {
    const taken = trx
      .select()
      .from(manualEntries)
      .where(eq(manualEntries.reconciledTransactionId, transaction.id))
      .get();
    if (taken !== undefined || entry.reconciledTransactionId !== null) {
      throw new DecisionError("not-eligible", "One of the two rows is already linked.");
    }
    if (!isCandidate(entry, transaction)) {
      throw new DecisionError("not-eligible", "These two rows do not match.");
    }
    if (decision.action === "reconsider" ? !rejected : rejected) {
      throw new DecisionError("not-eligible", "This pair was already decided. Refresh the page.");
    }
    if (decision.action === "link") {
      const plan = planCategory(entry, transaction, loadRules(trx));
      if (plan === "conflict" && decision.category === undefined) {
        throw new DecisionError("category-conflict", "Choose which category to keep.");
      }
      if ((decision.category ?? plan) === "apply") {
        previous = { category: transaction.category, categorySource: transaction.categorySource };
        setCategory(trx, transaction.id, entry.category, "manual");
      }
      trx
        .update(manualEntries)
        .set({ reconciledTransactionId: transaction.id })
        .where(eq(manualEntries.id, entry.id))
        .run();
    }
  }

  trx
    .insert(reconciliationEvents)
    .values({
      manualEntryId: entry.id,
      transactionId: transaction.id,
      action: LOGGED_AS[decision.action],
      actor,
      reason: decision.reason,
      pairFingerprint: fingerprint,
      categoryChanged: previous !== null,
      previousCategory: previous?.category ?? null,
      previousCategorySource: previous?.categorySource ?? null,
      createdAt: now.toISOString(),
    })
    .run();
}

function setCategory(
  trx: Db,
  transactionId: number,
  category: string | null,
  categorySource: "rule" | "manual" | null,
): void {
  trx.update(transactions).set({ category, categorySource }).where(eq(transactions.id, transactionId)).run();
}
