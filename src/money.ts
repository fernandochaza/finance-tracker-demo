// Money is an integer number of cents everywhere: in the database, in the
// importers and in every calculation. Only the parser and the formatter below
// know about decimal text.

export type Currency = "ARS" | "USD";

export class InvalidAmountError extends Error {
  constructor(readonly input: string) {
    super(`"${input}" is not a valid amount. Expected something like 1234.56`);
    this.name = "InvalidAmountError";
  }
}

/** "-1234.5" → -123450. Rejects thousands separators instead of guessing which
 * character is the decimal one, and a third decimal instead of rounding it. */
export function parseCents(text: string): number {
  const match = /^([+-]?)(\d{1,11})(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (match === null) throw new InvalidAmountError(text);
  const [, sign, whole = "0", decimals = ""] = match;
  const cents = Number(whole) * 100 + Number(decimals.padEnd(2, "0"));
  return sign === "-" && cents !== 0 ? -cents : cents;
}

/** `rate` is how many ARS buy one USD. */
export function toUsdCents(cents: number, currency: Currency, rate: number): number {
  if (currency === "USD") return cents;
  const converted = Math.round(cents / rate);
  return converted === 0 ? 0 : converted; // no negative zero
}

export function formatCents(cents: number, options: { decimals?: boolean } = {}): string {
  const decimals = options.decimals === false ? 0 : 2;
  const text = (Math.abs(cents) / 100).toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  // Typographic minus: same width as the digits in tabular figures.
  return cents < 0 && /[1-9]/.test(text) ? `−${text}` : text;
}
