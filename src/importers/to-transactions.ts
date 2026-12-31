import type { NewTransaction } from "../db/schema.ts";
import type { Db } from "../db/types.ts";
import { toUsdCents } from "../money.ts";
import { getExchangeRate } from "./exchange-rate.ts";
import { buildExternalId } from "./external-id.ts";
import type { Statement } from "./statement.ts";

/** Gives every statement row its identity, its accounting date and its USD
 * amount. Reads exchange rates; writes nothing. */
export function toTransactions(db: Db, statement: Statement): NewTransaction[] {
  return statement.rows.map((row) => {
    // An installment is an expense of the month that bills it. Dating all six
    // on the day of the purchase would pile them up in a month already closed.
    const date = row.installment === null ? row.date : statement.closingDate;
    const exchangeRate = row.currency === "USD" ? 1 : getExchangeRate(db, date);
    return {
      date,
      purchaseDate: row.installment === null ? null : row.date,
      description:
        row.installment === null
          ? row.description
          : `${row.description} (${row.installment.number}/${row.installment.total})`,
      amountCents: row.amountCents,
      currency: row.currency,
      amountUsdCents: toUsdCents(row.amountCents, row.currency, exchangeRate),
      exchangeRate,
      source: statement.source,
      externalId: buildExternalId(row),
      kind: statement.source === "card" ? "accrual" : "cash",
      cardholder: row.cardholder,
    };
  });
}
