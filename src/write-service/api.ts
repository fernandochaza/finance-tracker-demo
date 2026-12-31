// The contract between the pages and the write service. Types and constants
// only: the pages import it from Node.js, so nothing here may touch Bun.
import type { CategorizeSummary } from "../categorizer/run-categorize.ts";
import type { ImportPlan } from "../import/import-statement.ts";
import type { Decision } from "../manual-ledger/decide.ts";
import type { ReconcileSummary } from "../manual-ledger/run-reconcile.ts";
import type { Currency } from "../money.ts";

export type NewEntryRequest = {
  date: string;
  description: string;
  /** Decimal text as typed, always positive. */
  amount: string;
  currency: Currency;
  category: string | null;
  paidWith: "cash" | "bank" | "card";
};

export type Api = {
  "imports/stage": { request: { fileName: string; content: string }; response: { id: string } };
  "imports/preview": { request: { id: string }; response: { fileName: string; plan: ImportPlan } };
  "imports/commit": {
    request: { id: string; fingerprint: string };
    response: { inserted: number; updated: number; categorize: CategorizeSummary; reconcile: ReconcileSummary };
  };
  "imports/discard": { request: { id: string }; response: null };
  "transactions/categorize": { request: { id: number; category: string | null }; response: null };
  "rules/create": { request: { pattern: string; category: string }; response: CategorizeSummary };
  "rules/delete": { request: { id: number }; response: CategorizeSummary };
  "entries/create": { request: NewEntryRequest; response: { id: number } };
  "entries/delete": { request: { id: number }; response: null };
  "reconciliation/decide": { request: Omit<Decision, "reason">; response: null };
};

export type Operation = keyof Api;

export type ServiceResponse<T> = { ok: true; data: T } | { ok: false; message: string };

export const DEFAULT_SERVICE_PORT = 3001;
