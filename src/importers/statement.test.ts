import { expect, test } from "bun:test";
import { parseStatement, StatementError } from "./statement.ts";

const CARD = `CARD STATEMENT;25/06/2026
Date;Receipt;Description;Installment;Cardholder;Currency;Amount
10/01/2026;710044;BIKE SHOP;6/6;ALEX RIVERA;ARS;58000.00
03/06/2026;640101;PIZZA PLACE;;SAM RIVERA;ARS;21350.50
15/06/2026;900200;CLOUD DRIVE;;ALEX RIVERA;USD;4.50
TOTAL;;;;;ARS;79350.50
TOTAL;;;;;USD;4.50
`;

const BANK = `ACCOUNT STATEMENT;30/06/2026
Date;Receipt;Description;Debit;Credit
01/06/2026;200001;PAYROLL;;1000.00
30/06/2026;;ACCOUNT FEE;62.00;
TOTAL;;;62.00;1000.00
`;

test("reads a card statement: charges become negative, dates ISO", () => {
  const statement = parseStatement(CARD);
  expect(statement).toMatchObject({ source: "card", closingDate: "2026-06-25" });
  expect(statement.rows[0]).toEqual({
    date: "2026-01-10",
    receipt: "710044",
    description: "BIKE SHOP",
    amountCents: -5_800_000,
    currency: "ARS",
    cardholder: "ALEX RIVERA",
    installment: { number: 6, total: 6 },
  });
  expect(statement.rows[2]).toMatchObject({ currency: "USD", amountCents: -450, installment: null });
});

test("reads a bank statement, with a BOM and Windows line endings", () => {
  const statement = parseStatement(`\uFEFF${BANK.replaceAll("\n", "\r\n")}`);
  expect(statement.source).toBe("bank");
  expect(statement.rows.map((row) => [row.receipt, row.amountCents])).toEqual([["200001", 100_000], [null, -6_200]]);
});

test.each([
  ["a file of another kind", "hello;world\n1;2\n", "not a statement"],
  ["a different column order", BANK.replace("Debit;Credit", "Credit;Debit"), "Unexpected columns"],
  ["a missing total", BANK.replace(/TOTAL.*\n/, ""), "no TOTAL line"],
  ["a dropped row", BANK.replace("30/06/2026;;ACCOUNT FEE;62.00;\n", ""), "printed debit total"],
  ["a misread amount", CARD.replace("21350.50", "2135.05"), "printed ARS total"],
  ["an impossible date", BANK.replace("01/06/2026", "31/06/2026"), "Line 3"],
  ["a debit and a credit at once", BANK.replace(";;1000.00", ";5.00;1000.00"), "either a debit or a credit"],
  ["an impossible installment", CARD.replace("6/6", "7/6"), "not an installment"],
])("rejects %s", (_name, content, message) => {
  expect(() => parseStatement(content)).toThrow(StatementError);
  expect(() => parseStatement(content)).toThrow(message);
});
