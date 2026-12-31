import { and, eq, isNull } from "drizzle-orm";
import { compilePattern, loadRules } from "../categorizer/rules.ts";
import { runCategorize } from "../categorizer/run-categorize.ts";
import { isCalendarDate } from "../dates/local-date.ts";
import { derivedRules, manualEntries, transactions } from "../db/schema.ts";
import type { Db } from "../db/types.ts";
import type { WriteDb } from "../db/write-connection.ts";
import { commitImport, previewImport } from "../import/import-statement.ts";
import { getNearestExchangeRate } from "../importers/exchange-rate.ts";
import { applyDecision } from "../manual-ledger/decide.ts";
import { parseCents, toUsdCents } from "../money.ts";
import type { Api, NewEntryRequest, Operation } from "./api.ts";
import { StagedFiles } from "./staged-files.ts";

/** A request that cannot be fulfilled, with a message for the user. */
export class RequestError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
    this.name = "RequestError";
  }
}

export type Operations = {
  [Name in Operation]: (request: Api[Name]["request"]) => Api[Name]["response"];
};

/** Everything that can change the database. The clock is injected. */
export function createOperations(db: WriteDb, now: () => Date): Operations {
  const staged = new StagedFiles();
  const getStaged = (id: string) => {
    const file = staged.get(id, now());
    if (file === undefined) throw new RequestError("This preview expired. Upload the file again.", 404);
    return file;
  };
  const write = <T>(action: (trx: Db) => T): T => db.transaction((trx) => action(trx), { behavior: "immediate" });

  return {
    "imports/stage": ({ fileName, content }) => {
      previewImport(db, content); // reject an unreadable file before keeping it
      return { id: staged.add(fileName, content, now()) };
    },

    // Computed again on every view, so the page always shows the current plan.
    "imports/preview": ({ id }) => {
      const { fileName, content } = getStaged(id);
      return { fileName, plan: previewImport(db, content) };
    },

    "imports/commit": ({ id, fingerprint }) => {
      const { plan, categorize, reconcile } = commitImport(db, getStaged(id).content, fingerprint, now());
      staged.remove(id);
      const count = (status: string) => plan.rows.filter((row) => row.status === status).length;
      return { inserted: count("new"), updated: count("updated"), categorize, reconcile };
    },

    "imports/discard": ({ id }) => {
      staged.remove(id);
      return null;
    },

    /** Null hands the row back to the rules. */
    "transactions/categorize": ({ id, category }) =>
      write((trx) => {
        if (category !== null) assertCategory(trx, category);
        const updated = trx
          .update(transactions)
          .set({ category, categorySource: category === null ? null : "manual" })
          .where(eq(transactions.id, id))
          .returning({ id: transactions.id })
          .all();
        if (updated.length === 0) throw new RequestError("That transaction does not exist.", 404);
        if (category === null) runCategorize(trx);
        return null;
      }),

    "rules/create": ({ pattern, category }) =>
      write((trx) => {
        assertCategory(trx, category);
        compilePattern(pattern); // throws on an invalid or empty pattern
        const duplicate = trx.select().from(derivedRules).where(eq(derivedRules.pattern, pattern)).get();
        if (duplicate !== undefined) throw new RequestError("There is already a rule with that pattern.", 409);
        trx.insert(derivedRules).values({ pattern, category }).run();
        return runCategorize(trx);
      }),

    "rules/delete": ({ id }) =>
      write((trx) => {
        trx.delete(derivedRules).where(eq(derivedRules.id, id)).run();
        return runCategorize(trx);
      }),

    "entries/create": (request) => write((trx) => ({ id: insertEntry(trx, request) })),

    "entries/delete": ({ id }) =>
      write((trx) => {
        const deleted = trx
          .delete(manualEntries)
          .where(and(eq(manualEntries.id, id), isNull(manualEntries.reconciledTransactionId)))
          .returning({ id: manualEntries.id })
          .all();
        if (deleted.length === 0) throw new RequestError("That entry does not exist or is already reconciled.", 409);
        return null;
      }),

    "reconciliation/decide": (decision) =>
      write((trx) => {
        applyDecision(trx, { ...decision, reason: "Decided by hand" }, "user", now());
        return null;
      }),
  };
}

export function insertEntry(trx: Db, request: NewEntryRequest): number {
  const description = request.description.trim();
  if (description === "") throw new RequestError("Write a description.");
  if (!isCalendarDate(request.date)) throw new RequestError("Choose a valid date.");
  if (request.category !== null) assertCategory(trx, request.category);
  const amountCents = -parseCents(request.amount);
  if (amountCents >= 0) throw new RequestError("The amount must be greater than zero.");
  const exchangeRate = request.currency === "USD" ? 1 : getNearestExchangeRate(trx, request.date);

  return trx
    .insert(manualEntries)
    .values({
      date: request.date,
      description,
      amountCents,
      currency: request.currency,
      amountUsdCents: toUsdCents(amountCents, request.currency, exchangeRate),
      exchangeRate,
      kind: request.paidWith === "card" ? "accrual" : "cash",
      category: request.category,
      // Cash never shows up on a statement, so nothing will ever confirm it.
      expectedSource: request.paidWith === "cash" ? null : request.paidWith,
    })
    .returning({ id: manualEntries.id })
    .get().id;
}

function assertCategory(db: Db, category: string): void {
  if (!loadRules(db).categories.has(category)) throw new RequestError(`Unknown category "${category}".`);
}
