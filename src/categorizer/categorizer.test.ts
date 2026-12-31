import { describe, expect, test } from "bun:test";
import type { Transaction } from "../db/schema.ts";
import { categorize } from "./categorize.ts";
import { groupUncategorized } from "./group-uncategorized.ts";
import { InvalidRulesError, isExcluded, parseRules } from "./rules.ts";
import { suggestPattern } from "./suggest-pattern.ts";

const RULES = parseRules(`
holder: ALEX RIVERA
categories:
  other-person: { exclude: [spend] }
  food: { exclude: [] }
  salary: { exclude: [spend] }
rules:
  - { category: other-person, cardholder: authorized-user }
  - { category: salary, source: bank, direction: in, match: "^payroll" }
  - { category: food, match: "pizza|market" }
`);

const row = { description: "PIXEL PIZZA", source: "card", amountCents: -1000, cardholder: "ALEX RIVERA" } as const;

describe("categorize", () => {
  test("the first matching rule wins", () => {
    expect(categorize(row, RULES)).toBe("food");
    expect(categorize({ ...row, cardholder: "SAM RIVERA" }, RULES)).toBe("other-person");
  });

  test("every condition of a rule has to hold", () => {
    const payroll = { description: "PAYROLL", source: "bank", amountCents: 1000, cardholder: null } as const;
    expect(categorize(payroll, RULES)).toBe("salary");
    expect(categorize({ ...payroll, amountCents: -1000 }, RULES)).toBeNull();
    expect(categorize({ ...payroll, source: "card" }, RULES)).toBeNull();
  });

  test("a row without a cardholder is not the authorized user's", () => {
    expect(categorize({ ...row, cardholder: null }, RULES)).toBe("food");
  });
});

describe("parseRules", () => {
  const withRule = (rule: string) => `holder: A\ncategories: { food: { exclude: [] } }\nrules:\n  - ${rule}\n`;

  test.each([
    ["an undeclared category", "{ category: fod, match: x }", 'category "fod" is not declared'],
    ["an invalid expression", '{ category: food, match: "(" }', "rules[0]"],
    ["an empty pattern", '{ category: food, match: "" }', "would match everything"],
    ["a misspelled condition", "{ category: food, mach: x }", 'unknown condition "mach"'],
    ["a rule without conditions", "{ category: food }", "at least one condition"],
  ])("rejects %s", (_name, rule, message) => {
    expect(() => parseRules(withRule(rule))).toThrow(InvalidRulesError);
    expect(() => parseRules(withRule(rule))).toThrow(message);
  });

  test("rejects a report that does not exist", () => {
    expect(() => parseRules("holder: A\ncategories: { food: { exclude: [spending] } }\nrules: []")).toThrow('"food"');
  });
});

test("isExcluded fails on an unknown category instead of counting it everywhere", () => {
  expect(isExcluded(RULES, "salary", "spend")).toBe(true);
  expect(isExcluded(RULES, "salary", "income")).toBe(false);
  expect(() => isExcluded(RULES, "sallary", "spend")).toThrow("not declared");
});

describe("suggestPattern", () => {
  test("covers the other branches of the same shop", () => {
    const pattern = new RegExp(suggestPattern("KIOSK NOVA 2607"), "i");
    expect(pattern.test("Kiosk  Nova 88131")).toBe(true);
    expect(pattern.test("KIOSK NORTE 2607")).toBe(false);
  });

  test("keeps short numbers, which are part of the name", () => {
    expect(suggestPattern("ROUTE 66 DINER")).toBe("route\\s+66\\s+diner");
  });

  test("treats punctuation as text", () => {
    const description = "PAY*SHOP (AR) $5.00 [1]";
    expect(new RegExp(suggestPattern(description), "i").test(description)).toBe(true);
  });
});

test("groupUncategorized makes one group per shop, largest first", () => {
  const make = (id: number, description: string, category: string | null = null) =>
    ({ id, description, category }) as Transaction;
  const groups = groupUncategorized([
    make(1, "GREEN PAW VET 1001"),
    make(2, "KIOSK NOVA 2001"),
    make(3, "KIOSK NOVA 2002"),
    make(4, "KIOSK NOVA 2003", "food"),
  ]);
  expect(groups.map((group) => group.rows.map((found) => found.id))).toEqual([[2, 3], [1]]);
});
