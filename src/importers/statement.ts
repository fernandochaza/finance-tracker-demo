import Papa from "papaparse";
import { isCalendarDate } from "../dates/local-date.ts";
import type { Source } from "../db/schema.ts";
import { parseCents, type Currency } from "../money.ts";

// Parsers for the two statement formats of the demo. Both are invented; see
// `src/demo/generate.ts` for the writer. A parser only reads text: it knows
// nothing about the database, exchange rates or row identity.

export type StatementRow = {
  date: string;
  receipt: string | null;
  description: string;
  amountCents: number; // negative = money out
  currency: Currency;
  cardholder: string | null;
  installment: { number: number; total: number } | null;
};

export type Statement = { source: Source; closingDate: string; rows: StatementRow[] };

export class StatementError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StatementError";
  }
}

const BANK_TITLE = "ACCOUNT STATEMENT";
const CARD_TITLE = "CARD STATEMENT";
const BANK_COLUMNS = ["Date", "Receipt", "Description", "Debit", "Credit"];
const CARD_COLUMNS = ["Date", "Receipt", "Description", "Installment", "Cardholder", "Currency", "Amount"];

/** The first line says which kind of statement it is, so the user never has to
 * choose a source and cannot choose the wrong one. */
export function parseStatement(content: string): Statement {
  const { data: lines } = Papa.parse<string[]>(content.replace(/^\uFEFF/, "").trim(), {
    delimiter: ";",
    skipEmptyLines: true,
  });
  const [title, columns, ...body] = lines;
  const kind = title?.[0];
  if (kind !== BANK_TITLE && kind !== CARD_TITLE) {
    throw new StatementError("This file is not a statement the app knows how to read.");
  }
  const expected = kind === BANK_TITLE ? BANK_COLUMNS : CARD_COLUMNS;
  if (columns?.join() !== expected.join()) {
    throw new StatementError(`Unexpected columns. Expected: ${expected.join(", ")}.`);
  }

  const closingDate = parseDate(title?.[1] ?? "", 1);
  const firstTotal = body.findIndex((line) => line[0] === "TOTAL");
  if (firstTotal === -1) throw new StatementError("The statement has no TOTAL line, so it may be cut short.");

  const parseRow = kind === BANK_TITLE ? parseBankRow : parseCardRow;
  const rows = body.slice(0, firstTotal).map((line, index) => parseRow(line, index + 3));
  checkTotals(rows, body.slice(firstTotal), kind === BANK_TITLE ? 3 : 5);
  return { source: kind === BANK_TITLE ? "bank" : "card", closingDate, rows };
}

function parseBankRow(line: string[], lineNumber: number): StatementRow {
  const [date = "", receipt = "", description = "", debit = "", credit = ""] = line;
  if ((debit === "") === (credit === "")) {
    throw new StatementError(`Line ${lineNumber}: expected either a debit or a credit.`);
  }
  return {
    date: parseDate(date, lineNumber),
    receipt: receipt === "" ? null : receipt,
    description: description.trim(),
    amountCents: debit === "" ? parseCents(credit) : -parseCents(debit),
    currency: "ARS",
    cardholder: null,
    installment: null,
  };
}

function parseCardRow(line: string[], lineNumber: number): StatementRow {
  const [date = "", receipt = "", description = "", installment = "", cardholder = "", currency = "", amount = ""] = line;
  if (currency !== "ARS" && currency !== "USD") {
    throw new StatementError(`Line ${lineNumber}: unknown currency "${currency}".`);
  }
  return {
    date: parseDate(date, lineNumber),
    receipt: receipt === "" ? null : receipt,
    description: description.trim(),
    amountCents: -parseCents(amount), // a statement prints charges as positive
    currency,
    cardholder: cardholder === "" ? null : cardholder,
    installment: parseInstallment(installment, lineNumber),
  };
}

function parseInstallment(text: string, lineNumber: number): StatementRow["installment"] {
  if (text === "") return null;
  const match = /^(\d{1,2})\/(\d{1,2})$/.exec(text);
  const number = Number(match?.[1]);
  const total = Number(match?.[2]);
  if (match === null || number < 1 || number > total) {
    throw new StatementError(`Line ${lineNumber}: "${text}" is not an installment like 2/6.`);
  }
  return { number, total };
}

/** DD/MM/YYYY → YYYY-MM-DD */
function parseDate(text: string, lineNumber: number): string {
  const iso = text.trim().split("/").reverse().join("-");
  if (!isCalendarDate(iso)) throw new StatementError(`Line ${lineNumber}: "${text}" is not a DD/MM/YYYY date.`);
  return iso;
}

/** The rows have to add up to the totals printed on the statement. A line that
 * was dropped or misread stops the import instead of leaving a silent gap. */
function checkTotals(rows: readonly StatementRow[], totals: readonly string[][], firstAmountColumn: number): void {
  const mismatch = (label: string, printed: number, found: number) =>
    new StatementError(
      `The rows do not add up to the printed ${label} total ` +
        `(printed ${(printed / 100).toFixed(2)}, found ${(found / 100).toFixed(2)}). Nothing was imported.`,
    );

  if (firstAmountColumn === 3) {
    const printedDebit = parseCents(totals[0]?.[3] ?? "");
    const printedCredit = parseCents(totals[0]?.[4] ?? "");
    const debit = sum(rows.filter((row) => row.amountCents < 0).map((row) => -row.amountCents));
    const credit = sum(rows.filter((row) => row.amountCents > 0).map((row) => row.amountCents));
    if (debit !== printedDebit) throw mismatch("debit", printedDebit, debit);
    if (credit !== printedCredit) throw mismatch("credit", printedCredit, credit);
    return;
  }

  for (const currency of ["ARS", "USD"] as const) {
    const line = totals.find((total) => total[5] === currency);
    if (line === undefined) throw new StatementError(`The statement has no ${currency} total.`);
    const printed = parseCents(line[6] ?? "");
    const found = -sum(rows.filter((row) => row.currency === currency).map((row) => row.amountCents));
    if (found !== printed) throw mismatch(currency, printed, found);
  }
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}
