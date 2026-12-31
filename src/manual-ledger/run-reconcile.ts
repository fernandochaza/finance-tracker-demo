import { loadRules } from "../categorizer/rules.ts";
import { manualEntries, reconciliationEvents, transactions } from "../db/schema.ts";
import type { Db } from "../db/types.ts";
import { findCandidates, pairFingerprint } from "./candidates.ts";
import { planCategory } from "./category-plan.ts";
import { applyDecision } from "./decide.ts";
import { proposeLinks } from "./propose-links.ts";

export type ReconcileSummary = { linked: number; toReview: number };

/** Links what is safe to link and counts what needs a person. Runs after every
 * import. The caller owns the transaction. */
export function runReconcile(trx: Db, now: Date): ReconcileSummary {
  const rules = loadRules(trx);
  const events = trx.select().from(reconciliationEvents).all();

  // Once a person has rejected a pair, only a person may link it, even if an
  // edit made it eligible as a suggestion again.
  const everRejected = new Set(
    events
      .filter((event) => event.action === "dismissed" || event.action === "unlinked")
      .map((event) => `${event.manualEntryId}|${event.transactionId}`),
  );

  const links = proposeLinks(loadCandidates(trx), (entry, transaction) =>
    planCategory(entry, transaction, rules),
  ).filter(({ entry, transaction }) => !everRejected.has(`${entry.id}|${transaction.id}`));

  for (const { entry, transaction, reason } of links) {
    applyDecision(
      trx,
      {
        action: "link",
        manualEntryId: entry.id,
        transactionId: transaction.id,
        fingerprint: pairFingerprint(entry, transaction),
        reason,
      },
      "import",
      now,
    );
  }

  const toReview = loadCandidates(trx).filter((group) => group.candidates.length > 0).length;
  return { linked: links.length, toReview };
}

export function loadCandidates(db: Db) {
  return findCandidates(
    db.select().from(manualEntries).all(),
    db.select().from(transactions).all(),
    db.select().from(reconciliationEvents).all(),
  );
}
