// Writes the whole demo from a seed: exchange rates, statements and entries
// typed by hand. Every person, shop, amount and rate below is made up.

import { addDays, isBusinessDay } from "../dates/local-date.ts";
import type { NewEntryRequest } from "../write-service/api.ts";
import { Random } from "./random.ts";

const HOLDER = "ALEX RIVERA";
const AUTHORIZED_USER = "SAM RIVERA";
const MONTHS = ["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06"] as const;

type BankLine = { date: string; receipt: string; description: string; cents: number }; // negative = debit
type CardLine = {
  date: string;
  receipt: string;
  description: string;
  cents: number; // positive = charge, as printed
  currency?: "USD";
  cardholder?: string;
  installment?: string;
};

export type DemoStatement = { fileName: string; month: string; content: string };
export type DemoData = {
  rates: { date: string; arsPerUsd: number }[];
  statements: DemoStatement[];
  entries: NewEntryRequest[];
};

/** Everyday purchases: [description, how many a month, lowest, highest price in
 * whole pesos]. A `#` becomes a branch or terminal number that changes. */
const CARD_HABITS: readonly [string, number, number, number][] = [
  ["TRES LUNAS MARKET", 4, 28_000, 74_000],
  ["VERDEMAR ORGANICS", 2, 12_000, 31_000],
  ["CAFE MOLINO", 3, 4_500, 9_800],
  ["LA BRASA AZUL", 1, 26_000, 48_000],
  ["PIXEL PIZZA", 2, 14_000, 23_000],
  ["FARO FUEL", 2, 31_000, 46_000],
  ["BOTICA BOREAL", 1, 8_000, 27_000],
  ["TIENDA ZORZAL", 1, 22_000, 65_000],
  // No rule knows these three: they show up in "Categorize".
  ["KIOSK NOVA #", 3, 1_800, 6_400],
  ["LIBROS DEL FARO #", 1, 11_000, 24_000],
  ["GREEN PAW VET #", 1, 19_000, 38_000],
];

const BANK_HABITS: readonly [string, number, number, number][] = [
  ["DEBIT CARD TRES LUNAS MARKET", 3, 9_000, 26_000],
  ["DEBIT CARD LITORAL BUS", 3, 3_000, 4_900],
  ["DEBIT CARD CAFE MOLINO", 2, 4_200, 8_700],
];

export function generateDemo(seed = 20_26): DemoData {
  const random = new Random(seed);
  const statements: DemoStatement[] = [];
  let previousCardTotal = 412_350_00;

  for (const month of MONTHS) {
    const card = cardLines(month, random);
    const bank = bankLines(month, random, previousCardTotal);
    previousCardTotal = card.filter((line) => line.currency !== "USD").reduce((sum, line) => sum + line.cents, 0);
    statements.push(
      { fileName: `${month}-card.csv`, month, content: writeCardStatement(`${month}-25`, card) },
      { fileName: `${month}-bank.csv`, month, content: writeBankStatement(lastDay(month), bank) },
    );
  }
  return { rates: generateRates(random), statements, entries: ENTRIES };
}

function cardLines(month: string, random: Random): CardLine[] {
  // Billed from the 26th to the 25th. The card was new in the first month.
  const isFirst = month === MONTHS[0];
  const from = isFirst ? `${month}-01` : `${previousMonth(month)}-26`;
  const purchaseDate = () => addDays(from, random.integer(0, isFirst ? 24 : 27));
  const lines: CardLine[] = [];
  for (const [description, count, low, high] of CARD_HABITS) {
    for (let i = 0; i < count; i += 1) {
      lines.push({
        date: purchaseDate(),
        receipt: String(random.integer(100_000, 899_999)),
        description: description.replace("#", String(random.integer(1_000, 9_999))),
        cents: price(random, low, high),
      });
    }
  }
  for (let i = 0; i < 2; i += 1) {
    lines.push({
      date: purchaseDate(),
      receipt: String(random.integer(100_000, 899_999)),
      description: random.pick(["TIENDA ZORZAL", "PIXEL PIZZA", "CAFE MOLINO"]),
      cents: price(random, 7_000, 32_000),
      cardholder: AUTHORIZED_USER,
    });
  }

  // Subscriptions repeat the same receipt number every month. With the receipt
  // as the only key, February would overwrite January.
  lines.push(
    { date: `${month}-08`, receipt: "900100", description: "KITESTREAM MONTHLY", cents: 7_500_00 },
    { date: `${month}-15`, receipt: "900200", description: "NIMBUS DRIVE 200GB", cents: 4_50, currency: "USD" },
  );
  lines.push(...installments(month, "710044", "TALLER PAMPA BIKES", "2026-01-10", 6, 58_000_00));
  lines.push(...installments(month, "710392", "CASA OMBU FURNITURE", "2026-03-14", 3, 84_500_00));
  lines.push(...(CARD_SCENES[month] ?? []));
  return lines.sort((a, b) => a.date.localeCompare(b.date) || a.receipt.localeCompare(b.receipt));
}

function bankLines(month: string, random: Random, cardTotal: number): BankLine[] {
  const lines: BankLine[] = [
    { date: businessDay(`${month}-01`), receipt: "200001", description: "PAYROLL DEPOSIT", cents: 2_150_000_00 },
    { date: businessDay(`${month}-04`), receipt: "200002", description: "RENT GARDEN STREET FLAT", cents: -540_000_00 },
    { date: businessDay(`${month}-06`), receipt: "200003", description: "CARD PAYMENT", cents: -cardTotal },
    { date: businessDay(`${month}-10`), receipt: "200004", description: "ELECTRICITY COOP", cents: -price(random, 34_000, 58_000) },
    { date: businessDay(`${month}-12`), receipt: "200005", description: "FIBRA SUR INTERNET", cents: -29_900_00 },
    { date: businessDay(`${month}-14`), receipt: "200006", description: "TRANSFER TO OWN SAVINGS ACCOUNT", cents: -250_000_00 },
    { date: businessDay(`${month}-20`), receipt: "200007", description: "SAM RIVERA PAYS BACK", cents: price(random, 20_000, 45_000) },
    { date: lastDay(month), receipt: "", description: "ACCOUNT FEE", cents: -6_200_00 },
  ];
  for (const [description, count, low, high] of BANK_HABITS) {
    for (let i = 0; i < count; i += 1) {
      lines.push({
        date: businessDay(`${month}-${String(random.integer(1, 26)).padStart(2, "0")}`),
        receipt: String(random.integer(300_000, 399_999)),
        description,
        cents: -price(random, low, high),
      });
    }
  }
  // A purchase and a cash withdrawal at the same till: same receipt, same day.
  const till = { date: businessDay(`${month}-18`), receipt: String(random.integer(300_000, 399_999)) };
  lines.push(
    { ...till, description: "DEBIT CARD TRES LUNAS MARKET", cents: -price(random, 9_000, 26_000) },
    { ...till, description: "CASH WITHDRAWAL TRES LUNAS MARKET", cents: -40_000_00 },
  );
  lines.push(...(BANK_SCENES[month] ?? []));
  return lines.sort((a, b) => a.date.localeCompare(b.date) || a.receipt.localeCompare(b.receipt));
}

/** The installment that this month's statement bills, if any. */
function installments(
  month: string, receipt: string, description: string, date: string, total: number, cents: number,
): CardLine[] {
  const number = MONTHS.findIndex((m) => m === month) - MONTHS.findIndex((m) => date.startsWith(m)) + 1;
  return number >= 1 && number <= total ? [{ date, receipt, description, cents, installment: `${number}/${total}` }] : [];
}

// ── Scenes ───────────────────────────────────────────────────────────────────
// Rows placed by hand so that each case of the reconciliation shows up once.
// The matching entries are in ENTRIES, in the same order.

const CARD_SCENES: Record<string, CardLine[]> = {
  "2026-04": [{ date: "2026-04-11", receipt: "640011", description: "LA BRASA AZUL", cents: 38_400_00 }],
  "2026-06": [
    { date: "2026-06-03", receipt: "640101", description: "PIXEL PIZZA", cents: 21_350_00 },
    { date: "2026-06-05", receipt: "640102", description: "CAFE MOLINO", cents: 5_200_00 },
    { date: "2026-06-05", receipt: "640103", description: "CAFE MOLINO", cents: 5_200_00 },
    { date: "2026-06-10", receipt: "640104", description: "LIBROS DEL FARO 4410", cents: 18_750_00 },
    { date: "2026-06-17", receipt: "640105", description: "TIENDA ZORZAL", cents: 47_900_00, cardholder: AUTHORIZED_USER },
  ],
};

const BANK_SCENES: Record<string, BankLine[]> = {
  "2026-04": [{ date: "2026-04-22", receipt: "340001", description: "REFUND TIENDA ZORZAL", cents: 23_600_00 }],
  "2026-05": [
    { date: "2026-05-12", receipt: "340011", description: "DEBIT CARD LITORAL BUS", cents: -5_000_00 },
    { date: "2026-05-14", receipt: "340012", description: "DEBIT CARD LITORAL BUS", cents: -5_000_00 },
  ],
  "2026-06": [{ date: "2026-06-16", receipt: "340101", description: "DEBIT CARD TRES LUNAS MARKET", cents: -33_480_00 }],
};

const ENTRIES: NewEntryRequest[] = [
  entry("2026-04-11", "Anniversary dinner", "38400", "eating-out", "card"),
  // Two bus rides could be this one, on the day before and the day after.
  entry("2026-05-13", "Bus card top-up", "5000", "transport", "bank"),
  // June. Its statements are left for the visitor to import.
  entry("2026-06-03", "Pizza night", "21350", "eating-out", "card"), //  same day → linked
  entry("2026-06-05", "Coffee, morning", "5200", "eating-out", "card"), // two equal rows → interchangeable
  entry("2026-06-05", "Coffee, afternoon", "5200", "eating-out", "card"),
  entry("2026-06-10", "Birthday present", "18750", "leisure", "card"), // no rule knows the shop → takes this category
  entry("2026-06-12", "Groceries for the weekend", "33480", "groceries", "bank"), // Friday, posted on Tuesday
  entry("2026-06-17", "Jacket", "47900", "shopping", "card"), // charged by the authorized user → a person decides
  entry("2026-06-19", "Order I cancelled", "26990", "shopping", "card"), // never arrives
  entry("2026-05-16", "Farmers market", "14500", "groceries", "cash"),
  entry("2026-06-13", "Farmers market", "17200", "groceries", "cash"),
  entry("2026-06-20", "Tip for the movers", "10000", "home", "cash"),
];

function entry(
  date: string, description: string, amount: string, category: string, paidWith: NewEntryRequest["paidWith"],
): NewEntryRequest {
  return { date, description, amount, currency: "ARS", category, paidWith };
}

// ── Output ───────────────────────────────────────────────────────────────────

function writeCardStatement(closingDate: string, lines: readonly CardLine[]): string {
  const total = (currency: "USD" | undefined) =>
    lines.filter((line) => line.currency === currency).reduce((sum, line) => sum + line.cents, 0);
  return toCsv([
    ["CARD STATEMENT", printDate(closingDate)],
    ["Date", "Receipt", "Description", "Installment", "Cardholder", "Currency", "Amount"],
    ...lines.map((line) => [
      printDate(line.date), line.receipt, line.description, line.installment ?? "",
      line.cardholder ?? HOLDER, line.currency ?? "ARS", printCents(line.cents),
    ]),
    ["TOTAL", "", "", "", "", "ARS", printCents(total(undefined))],
    ["TOTAL", "", "", "", "", "USD", printCents(total("USD"))],
  ]);
}

function writeBankStatement(closingDate: string, lines: readonly BankLine[]): string {
  const total = (sign: 1 | -1) =>
    lines.filter((line) => Math.sign(line.cents) === sign).reduce((sum, line) => sum + sign * line.cents, 0);
  return toCsv([
    ["ACCOUNT STATEMENT", printDate(closingDate)],
    ["Date", "Receipt", "Description", "Debit", "Credit"],
    ...lines.map((line) => [
      printDate(line.date), line.receipt, line.description,
      line.cents < 0 ? printCents(-line.cents) : "", line.cents > 0 ? printCents(line.cents) : "",
    ]),
    ["TOTAL", "", "", printCents(total(-1)), printCents(total(1))],
  ]);
}

/** A slow random walk around an arbitrary 1,000 ARS per USD. */
function generateRates(random: Random): DemoData["rates"] {
  const rates: DemoData["rates"] = [];
  let rate = 1000;
  for (let date = `${previousMonth(MONTHS[0])}-01`; date <= "2026-06-30"; date = addDays(date, 1)) {
    rates.push({ date, arsPerUsd: Math.round(rate * 100) / 100 });
    rate *= 1 + (random.next() - 0.42) / 100;
  }
  return rates;
}

function price(random: Random, lowPesos: number, highPesos: number): number {
  return random.integer(lowPesos / 10, highPesos / 10) * 10_00;
}

function businessDay(date: string): string {
  return isBusinessDay(date) ? date : businessDay(addDays(date, 1));
}

function previousMonth(month: string): string {
  return addDays(`${month}-01`, -1).slice(0, 7);
}

function lastDay(month: string): string {
  return addDays(`${addDays(`${month}-01`, 31).slice(0, 7)}-01`, -1);
}

function printDate(date: string): string {
  return date.split("-").reverse().join("/");
}

function printCents(cents: number): string {
  return (cents / 100).toFixed(2);
}

function toCsv(lines: readonly (readonly string[])[]): string {
  return `${lines.map((line) => line.join(";")).join("\n")}\n`;
}
