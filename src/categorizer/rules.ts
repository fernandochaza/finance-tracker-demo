import { readFileSync } from "node:fs";
import { asc } from "drizzle-orm";
import { parse } from "yaml";
import { derivedRules } from "../db/schema.ts";
import type { Db } from "../db/types.ts";

export const METRICS = ["spend", "cashflow", "income"] as const;
export type Metric = (typeof METRICS)[number];

/** All declared conditions must hold; an absent one is not a condition. */
export type Rule = {
  category: string;
  match?: RegExp;
  source?: string;
  direction?: "in" | "out";
  cardholder?: "holder" | "authorized-user";
};

export type RuleSet = {
  holder: string;
  /** Category → reports it is left out of. */
  categories: ReadonlyMap<string, ReadonlySet<Metric>>;
  rules: readonly Rule[];
};

export class InvalidRulesError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidRulesError";
  }
}

/** The hand-written rules followed by the ones created from the UI.
 *
 * That order matters. The file opens with the rules that define what is NOT
 * spend, and a rule derived from a single row must never jump ahead of them. */
export function loadRules(db: Db): RuleSet {
  const path = process.env.RULES_PATH ?? "./config/rules.yaml";
  const base = parseRules(readFileSync(path, "utf-8"));
  const derived = db.select().from(derivedRules).orderBy(asc(derivedRules.id)).all();
  return {
    ...base,
    rules: [
      ...base.rules,
      ...derived.map((row) => buildRule({ category: row.category, match: row.pattern }, base.categories, `rule #${row.id}`)),
    ],
  };
}

export function parseRules(yamlText: string): RuleSet {
  const file: unknown = parse(yamlText);
  if (!isRecord(file) || typeof file.holder !== "string" || !isRecord(file.categories) || !Array.isArray(file.rules)) {
    throw new InvalidRulesError('The rules file needs "holder", "categories" and "rules".');
  }

  const categories = new Map<string, ReadonlySet<Metric>>();
  for (const [name, meta] of Object.entries(file.categories)) {
    const exclude: unknown = isRecord(meta) ? meta.exclude : undefined;
    if (!Array.isArray(exclude) || !exclude.every(isMetric)) {
      throw new InvalidRulesError(`Category "${name}": "exclude" must be a list of ${METRICS.join(", ")}.`);
    }
    categories.set(name, new Set(exclude));
  }

  const rules = file.rules.map((rule: unknown, index) => buildRule(rule, categories, `rules[${index}]`));
  return { holder: file.holder, categories, rules };
}

const RULE_KEYS = new Set(["category", "match", "source", "direction", "cardholder"]);

function buildRule(raw: unknown, categories: RuleSet["categories"], label: string): Rule {
  if (!isRecord(raw) || typeof raw.category !== "string") {
    throw new InvalidRulesError(`${label}: a rule needs a category.`);
  }
  // A misspelled condition would be ignored and the rule would match too much.
  const unknownKey = Object.keys(raw).find((key) => !RULE_KEYS.has(key));
  if (unknownKey !== undefined) throw new InvalidRulesError(`${label}: unknown condition "${unknownKey}".`);
  if (Object.keys(raw).length === 1) throw new InvalidRulesError(`${label}: a rule needs at least one condition.`);
  if (!categories.has(raw.category)) {
    throw new InvalidRulesError(`${label}: category "${raw.category}" is not declared.`);
  }

  const { category, match, source, direction, cardholder } = raw;
  if (match !== undefined && typeof match !== "string") throw new InvalidRulesError(`${label}: "match" must be text.`);
  if (source !== undefined && source !== "bank" && source !== "card") {
    throw new InvalidRulesError(`${label}: "source" must be bank or card.`);
  }
  if (direction !== undefined && direction !== "in" && direction !== "out") {
    throw new InvalidRulesError(`${label}: "direction" must be in or out.`);
  }
  if (cardholder !== undefined && cardholder !== "holder" && cardholder !== "authorized-user") {
    throw new InvalidRulesError(`${label}: "cardholder" must be holder or authorized-user.`);
  }
  return {
    category,
    ...(match !== undefined && { match: compilePattern(match, label) }),
    ...(source !== undefined && { source }),
    ...(direction !== undefined && { direction }),
    ...(cardholder !== undefined && { cardholder }),
  };
}

export function compilePattern(pattern: string, label = "Pattern"): RegExp {
  if (pattern.trim() === "") throw new InvalidRulesError(`${label}: the pattern is empty, so it would match everything.`);
  try {
    return new RegExp(pattern, "i");
  } catch (error) {
    throw new InvalidRulesError(`${label}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** Whether a report leaves this category out. Fails on an unknown category
 * instead of assuming "counts everywhere", which would move a total silently. */
export function isExcluded(rules: RuleSet, category: string, metric: Metric): boolean {
  const excluded = rules.categories.get(category);
  if (excluded === undefined) throw new InvalidRulesError(`Category "${category}" is not declared.`);
  return excluded.has(metric);
}

function isMetric(value: unknown): value is Metric {
  return METRICS.some((metric) => metric === value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
