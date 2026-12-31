import { describe, expect, test } from "bun:test";
import { buildExternalId, isInstallmentId } from "./external-id.ts";

const purchase = {
  receipt: "900100",
  date: "2026-01-08",
  description: "KITESTREAM MONTHLY",
  amountCents: -750_000,
  installment: null,
};

describe("ordinary rows", () => {
  test("the same row always gets the same key", () => {
    expect(buildExternalId(purchase)).toBe(buildExternalId({ ...purchase }));
  });

  test("a recurring charge that reuses its receipt number gets one key per month", () => {
    expect(buildExternalId({ ...purchase, date: "2026-02-08" })).not.toBe(buildExternalId(purchase));
  });

  test("two movements under one receipt on the same day get different keys", () => {
    const withdrawal = { ...purchase, description: "CASH WITHDRAWAL", amountCents: -4_000_000 };
    expect(buildExternalId(withdrawal)).not.toBe(buildExternalId(purchase));
  });

  test("garbled accents, spacing and punctuation do not change the key", () => {
    const original = buildExternalId({ ...purchase, description: "Botica Ñandú - Suc. 031" });
    expect(buildExternalId({ ...purchase, description: "BOTICA  \u0000AND\u0000 SUC 031" })).toBe(original);
  });

  test("digits in the description do", () => {
    expect(buildExternalId({ ...purchase, description: "PHONE 0001" })).not.toBe(
      buildExternalId({ ...purchase, description: "PHONE 0002" }),
    );
  });

  test("a row without a receipt is still identified", () => {
    expect(buildExternalId({ ...purchase, receipt: null })).toMatch(/^none-2026-01-08-[0-9a-f]{8}$/);
  });
});

describe("installments", () => {
  const installment = { ...purchase, installment: { number: 2, total: 6 } };

  test("the key ignores the date, so correcting it updates the row", () => {
    expect(buildExternalId(installment)).toBe("900100-i02");
    expect(buildExternalId({ ...installment, date: "2026-05-25" })).toBe("900100-i02");
  });

  test("without a receipt there is no stable key, so it fails", () => {
    expect(() => buildExternalId({ ...installment, receipt: null })).toThrow("no receipt number");
  });

  test("isInstallmentId tells both kinds apart", () => {
    expect(isInstallmentId(buildExternalId(installment))).toBe(true);
    expect(isInstallmentId(buildExternalId(purchase))).toBe(false);
  });
});
