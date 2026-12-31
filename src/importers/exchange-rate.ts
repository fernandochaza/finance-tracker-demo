import { eq } from "drizzle-orm";
import { addDays } from "../dates/local-date.ts";
import { exchangeRates } from "../db/schema.ts";
import type { Db } from "../db/types.ts";

export class ExchangeRateNotPublishedError extends Error {
  constructor(readonly date: string) {
    super(`There is no ARS/USD exchange rate for ${date}.`);
    this.name = "ExchangeRateNotPublishedError";
  }
}

/** Strict lookup, for imports. A missing day has to be visible: it decides the
 * USD amount of every row dated on it. */
export function getExchangeRate(db: Db, date: string): number {
  const row = db.select().from(exchangeRates).where(eq(exchangeRates.date, date)).get();
  if (row === undefined) throw new ExchangeRateNotPublishedError(date);
  return row.arsPerUsd;
}

/** Lenient lookup, for entries typed by hand: one missing day must not stop
 * someone from writing down an expense. Looks back a few days at most. */
export function getNearestExchangeRate(db: Db, date: string, maxDaysBack = 3): number {
  for (let back = 0; back <= maxDaysBack; back += 1) {
    try {
      return getExchangeRate(db, addDays(date, -back));
    } catch (error) {
      if (!(error instanceof ExchangeRateNotPublishedError)) throw error;
    }
  }
  throw new ExchangeRateNotPublishedError(date);
}
