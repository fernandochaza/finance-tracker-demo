/** Turns one description into a pattern that also matches its siblings.
 *
 * Runs of three or more digits (branch, receipt, terminal) change on every row
 * and become `\d+`. Shorter ones stay, since they tend to be part of the name.
 * The user sees every row the pattern matches before saving it. */
export function suggestPattern(description: string): string {
  return description
    .trim()
    .toLowerCase()
    .replace(/[\\^$.|?*+()[\]{}]/g, "\\$&") // escape first, so the next steps can add regex syntax
    .replace(/\d{3,}/g, "\\d+")
    .replace(/\s+/g, "\\s+");
}
