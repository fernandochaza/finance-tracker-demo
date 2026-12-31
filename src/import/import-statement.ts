import { createHash } from "node:crypto";
import { runCategorize, type CategorizeSummary } from "../categorizer/run-categorize.ts";
import type { NewTransaction, Source, Transaction } from "../db/schema.ts";
import type { Db } from "../db/types.ts";
import { findByKey, transactionKey, upsertTransactions } from "../db/upsert-transactions.ts";
import type { WriteDb } from "../db/write-connection.ts";
import { parseStatement } from "../importers/statement.ts";
import { toTransactions } from "../importers/to-transactions.ts";
import { runReconcile, type ReconcileSummary } from "../manual-ledger/run-reconcile.ts";

export type PlannedRow = {
  row: NewTransaction;
  status: "new" | "updated" | "unchanged";
  changedFields: string[];
};

export type ImportPlan = {
  source: Source;
  closingDate: string;
  rows: PlannedRow[];
  /** Hash of the rows and of what the import will do to each one. */
  fingerprint: string;
};

export type ImportResult = {
  plan: ImportPlan;
  categorize: CategorizeSummary;
  reconcile: ReconcileSummary;
};

/** What the user approved is no longer what the import would do. */
export class PlanChangedError extends Error {
  constructor() {
    super("The data changed since the preview, so nothing was imported. Review the new preview.");
    this.name = "PlanChangedError";
  }
}

/** Thrown only to undo the preview's transaction. */
class PreviewRollback extends Error {}

/** Says exactly what an import would do, without leaving a trace.
 *
 * It does not predict: it runs the real upsert inside a transaction that is
 * always rolled back. A second implementation of "what would change" would
 * drift from the first one the day the upsert's allow-list changes. */
export function previewImport(db: WriteDb, content: string): ImportPlan {
  let plan: ImportPlan | undefined;
  try {
    db.transaction(
      (trx) => {
        plan = applyAndMeasure(trx, content);
        throw new PreviewRollback();
      },
      { behavior: "immediate" },
    );
  } catch (error) {
    if (!(error instanceof PreviewRollback)) throw error;
  }
  if (plan === undefined) throw new Error("The preview did not run.");
  return plan;
}

/** Imports a statement, then lets the rules and the reconciliation run over the
 * new rows. One transaction: it either all happens or none of it does. */
export function commitImport(db: WriteDb, content: string, approvedFingerprint: string, now: Date): ImportResult {
  return db.transaction(
    (trx) => {
      const plan = applyAndMeasure(trx, content);
      if (plan.fingerprint !== approvedFingerprint) throw new PlanChangedError();
      return { plan, categorize: runCategorize(trx), reconcile: runReconcile(trx, now) };
    },
    // Take the write lock up front: a transaction that reads first and upgrades
    // later can fail with SQLITE_BUSY_SNAPSHOT, which no timeout retries.
    { behavior: "immediate" },
  );
}

function applyAndMeasure(trx: Db, content: string): ImportPlan {
  const statement = parseStatement(content);
  const rows = toTransactions(trx, statement);

  const before = findByKey(trx, rows);
  upsertTransactions(trx, rows);
  const after = findByKey(trx, rows);

  const planned = rows.map((row): PlannedRow => {
    const previous = before.get(transactionKey(row));
    const current = after.get(transactionKey(row));
    if (current === undefined) throw new Error(`Row ${transactionKey(row)} is missing after the upsert.`);
    if (previous === undefined) return { row, status: "new", changedFields: [] };
    const changedFields = (Object.keys(current) as (keyof Transaction)[]).filter(
      (field) => previous[field] !== current[field],
    );
    return { row, status: changedFields.length === 0 ? "unchanged" : "updated", changedFields };
  });

  return {
    source: statement.source,
    closingDate: statement.closingDate,
    rows: planned,
    fingerprint: createHash("sha256").update(JSON.stringify(planned)).digest("hex"),
  };
}
