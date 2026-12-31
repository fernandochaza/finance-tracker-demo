import { expect, test } from "bun:test";
import { formatCents, InvalidAmountError, parseCents, toUsdCents } from "./money.ts";

test.each([
  ["0", 0],
  ["1234.5", 123_450],
  ["-0.01", -1],
  ["+7.10", 710],
  ["1.15", 115], // 1.15 * 100 is 114.99999999999999 in floating point
  ["19.99", 1999],
])("parseCents(%p) is %p", (text, cents) => {
  expect(parseCents(text)).toBe(cents);
});

test.each(["", "abc", "1,234.50", "1.234,50", "1.005", "1e3", "--1"])("parseCents rejects %p", (text) => {
  expect(() => parseCents(text)).toThrow(InvalidAmountError);
});

test("toUsdCents rounds to the cent and leaves USD alone", () => {
  expect(toUsdCents(-1_000_00, "ARS", 1050)).toBe(-95);
  expect(toUsdCents(-450, "USD", 1)).toBe(-450);
  expect(Object.is(toUsdCents(-1, "ARS", 1000), 0)).toBe(true);
});

test("formatCents", () => {
  expect(formatCents(1_234_567)).toBe("12,345.67");
  expect(formatCents(-5)).toBe("−0.05");
  expect(formatCents(-40, { decimals: false })).toBe("0");
});
