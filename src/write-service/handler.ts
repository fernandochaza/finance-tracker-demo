import { InvalidRulesError } from "../categorizer/rules.ts";
import { DuplicateKeyError } from "../db/upsert-transactions.ts";
import { PlanChangedError } from "../import/import-statement.ts";
import { ExchangeRateNotPublishedError } from "../importers/exchange-rate.ts";
import { StatementError } from "../importers/statement.ts";
import { DecisionError } from "../manual-ledger/decide.ts";
import { InvalidAmountError } from "../money.ts";
import type { Operation, ServiceResponse } from "./api.ts";
import { RequestError, type Operations } from "./operations.ts";

/** HTTP shell of the write service: `POST /<operation>` with a JSON body.
 * Errors are classified by type, never by reading their message. */
export function createHandler(operations: Operations) {
  return async (request: Request): Promise<Response> => {
    const name = new URL(request.url).pathname.slice(1);
    if (request.method === "GET" && name === "health") return reply(200, { ok: true, data: null });
    if (request.method !== "POST" || !isOperation(name, operations)) {
      return reply(404, { ok: false, message: "Unknown operation." });
    }
    // A page on another site can send a plain-text POST to localhost, but not a
    // JSON one: that needs a CORS preflight, which this service never answers.
    if (request.headers.get("content-type") !== "application/json") {
      return reply(415, { ok: false, message: "Expected a JSON body." });
    }
    try {
      const body: unknown = await request.json();
      // The only caller is `dashboard/write-client.ts`, typed by the same `Api`.
      const run = operations[name] as (body: unknown) => unknown;
      return reply(200, { ok: true, data: run(body) });
    } catch (error) {
      const status = statusOf(error);
      if (status === 500) console.error(error);
      const message = status === 500 || !(error instanceof Error) ? "Unexpected error in the write service." : error.message;
      return reply(status, { ok: false, message });
    }
  };
}

function statusOf(error: unknown): number {
  if (error instanceof SyntaxError) return 400; // malformed JSON
  if (error instanceof RequestError) return error.status;
  if (error instanceof DecisionError) return error.code === "not-found" ? 404 : 409;
  if (error instanceof PlanChangedError) return 409;
  if (
    error instanceof StatementError ||
    error instanceof InvalidAmountError ||
    error instanceof InvalidRulesError ||
    error instanceof DuplicateKeyError ||
    error instanceof ExchangeRateNotPublishedError
  ) {
    return 422;
  }
  return 500;
}

function isOperation(name: string, operations: Operations): name is Operation {
  return Object.hasOwn(operations, name);
}

function reply(status: number, body: ServiceResponse<unknown>): Response {
  return Response.json(body, { status });
}
