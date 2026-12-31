import { describe, expect, test } from "bun:test";
import { addDays, businessDaysBetween, isCalendarDate, localDateString } from "./local-date.ts";

test("localDateString uses the local calendar, not UTC", () => {
  expect(localDateString(new Date(2026, 0, 31, 23, 59))).toBe("2026-01-31");
  expect(localDateString(new Date(2026, 1, 1, 0, 0))).toBe("2026-02-01");
});

test.each([
  ["2026-02-28", true],
  ["2028-02-29", true],
  ["2026-02-29", false],
  ["2026-13-01", false],
  ["2026-1-1", false],
  ["01/02/2026", false],
])("isCalendarDate(%s) is %p", (date, expected) => {
  expect(isCalendarDate(date)).toBe(expected);
});

test("addDays crosses months, years and leap days", () => {
  expect(addDays("2026-01-31", 1)).toBe("2026-02-01");
  expect(addDays("2026-01-01", -1)).toBe("2025-12-31");
  expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
});

describe("businessDaysBetween", () => {
  test.each([
    ["2026-06-12", "2026-06-12", 0], // same Friday
    ["2026-06-12", "2026-06-14", 0], // Friday → Sunday
    ["2026-06-12", "2026-06-15", 1], // Friday → Monday
    ["2026-06-12", "2026-06-16", 2], // Friday → Tuesday
    ["2026-06-16", "2026-06-12", -2],
    ["2026-06-01", "2026-06-29", 20], // four whole weeks
  ])("%s → %s is %p", (from, to, expected) => {
    expect(businessDaysBetween(from, to)).toBe(expected);
  });
});
