import { createHash } from "node:crypto";

// The identity of a statement row, unique inside its source. Every importer
// goes through `buildExternalId`; nobody assembles a key by hand.
//
// A receipt number alone is not an identity:
//   - recurring charges reuse the same number every month → add the date;
//   - one receipt can cover two movements on the same day (a purchase and a cash
//     withdrawal at the same till) → add a hash of description and amount.
//
// Installments are the exception. Their date is the closing date of the
// statement that bills them, and correcting it must update the row instead of
// creating another one, so their key is only receipt + installment number.

type RowIdentity = {
  receipt: string | null;
  date: string;
  description: string;
  amountCents: number;
  installment: { number: number; total: number } | null;
};

export function buildExternalId(row: RowIdentity): string {
  if (row.installment !== null) {
    if (row.receipt === null) {
      throw new Error(`Installment "${row.description}" has no receipt number, so it has no stable identity.`);
    }
    return `${row.receipt}-i${String(row.installment.number).padStart(2, "0")}`;
  }
  return `${row.receipt ?? "none"}-${row.date}-${contentHash(row.description, row.amountCents)}`;
}

/** The description is reduced to its plain letters and digits before hashing.
 * Two exports of the same statement may garble an accented letter in different
 * ways, or change spaces and punctuation, and that must not turn a correction
 * into a duplicate. The stored text is untouched. */
function contentHash(description: string, amountCents: number): string {
  const folded = description.toLowerCase().replace(/[^a-z0-9]+/g, "");
  return createHash("sha256").update(`${folded}|${amountCents}`).digest("hex").slice(0, 8);
}

export function isInstallmentId(externalId: string): boolean {
  return /-i\d{2}$/.test(externalId);
}
