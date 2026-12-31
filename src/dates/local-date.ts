// Calendar-date helpers. Dates travel through the app as "YYYY-MM-DD" strings;
// a `Date` only exists at the edges (the clock in the server entry point).

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** The calendar date in the process time zone.
 *
 * `toISOString().slice(0, 10)` would return the UTC date: an expense entered at
 * 22:00 in a UTC-3 zone would be dated tomorrow, and converted with tomorrow's
 * exchange rate. */
export function localDateString(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** Rejects well-formed but impossible dates such as "2026-02-30". */
export function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  return !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && fromDayNumber(toDayNumber(value)) === value;
}

// Days since 1970-01-01 (a Thursday). A date that was born as a string is
// handled in UTC, so daylight saving never shifts the count.
function toDayNumber(date: string): number {
  return Math.round(Date.parse(`${date}T00:00:00Z`) / MS_PER_DAY);
}

function fromDayNumber(day: number): string {
  return new Date(day * MS_PER_DAY).toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  return fromDayNumber(toDayNumber(date) + days);
}

/** Monday to Friday. */
export function isBusinessDay(date: string): boolean {
  const weekday = (((toDayNumber(date) + 4) % 7) + 7) % 7; // 0 = Sunday
  return weekday !== 0 && weekday !== 6;
}

/** Signed count of business days in (from, to]. Zero for the same date, and
 * also for Friday → Sunday. Bank holidays are not modelled. */
export function businessDaysBetween(from: string, to: string): number {
  const sign = from <= to ? 1 : -1;
  const [low, high] = sign === 1 ? [from, to] : [to, from];
  let count = 0;
  for (let day = addDays(low, 1); day <= high; day = addDays(day, 1)) {
    if (isBusinessDay(day)) count += 1;
  }
  return count === 0 ? 0 : sign * count;
}
