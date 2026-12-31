import { beforeEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { exchangeRates, manualEntries, transactions } from "../src/db/schema.ts";
import type { WriteDb } from "../src/db/write-connection.ts";
import type { Api, Operation, ServiceResponse } from "../src/write-service/api.ts";
import { createHandler } from "../src/write-service/handler.ts";
import { createOperations } from "../src/write-service/operations.ts";
import { addTransaction, cardStatement, NOW, testDb } from "./helpers.ts";

let db: WriteDb;
let clock: Date;
let handler: (request: Request) => Promise<Response>;

beforeEach(() => {
  db = testDb();
  clock = NOW;
  handler = createHandler(createOperations(db, () => clock));
});

async function call<Name extends Operation>(name: Name, body: Api[Name]["request"]) {
  const response = await handler(
    new Request(`http://service/${name}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
  return { status: response.status, body: (await response.json()) as ServiceResponse<Api[Name]["response"]> };
}

async function expectOk<Name extends Operation>(name: Name, body: Api[Name]["request"]): Promise<Api[Name]["response"]> {
  const response = await call(name, body);
  if (!response.body.ok) throw new Error(response.body.message);
  return response.body.data;
}

const FILE = { fileName: "june.csv", content: cardStatement("25/06/2026", [{ date: "03/06/2026", description: "KIOSK NOVA 1234" }]) };
const ENTRY = {
  date: "2026-06-10", description: "Lunch", amount: "1500.00", currency: "ARS", category: "eating-out", paidWith: "cash",
} as const;

describe("imports", () => {
  test("stage, preview, commit; the preview can only be used once", async () => {
    const { id } = await expectOk("imports/stage", FILE);
    const { plan } = await expectOk("imports/preview", { id });
    expect(db.select().from(transactions).all()).toHaveLength(0);
    expect(await expectOk("imports/commit", { id, fingerprint: plan.fingerprint })).toMatchObject({
      inserted: 1, updated: 0, categorize: { uncategorized: 1 },
    });
    expect((await call("imports/commit", { id, fingerprint: plan.fingerprint })).status).toBe(404);
    expect(db.select().from(transactions).all()).toHaveLength(1);
  });

  test("a preview expires after half an hour", async () => {
    const { id } = await expectOk("imports/stage", FILE);
    clock = new Date(NOW.getTime() + 30 * 60 * 1000);
    expect((await call("imports/preview", { id })).status).toBe(404);
  });

  test("an unreadable file is refused with a message for the user", async () => {
    const response = await call("imports/stage", { fileName: "notes.txt", content: "hello" });
    expect(response.status).toBe(422);
    expect(response.body).toMatchObject({ ok: false, message: expect.stringContaining("not a statement") });
  });
});

describe("rules", () => {
  test("a rule applies to past rows; deleting it gives them back", async () => {
    const kiosk = addTransaction(db, { description: "KIOSK NOVA 1234" });
    const byHand = addTransaction(db, { description: "KIOSK NOVA 9", category: "leisure", categorySource: "manual" });
    const category = (id: number) => db.select().from(transactions).where(eq(transactions.id, id)).get()?.category;

    expect(await expectOk("rules/create", { pattern: "kiosk\\s+nova", category: "groceries" })).toEqual({ changed: 1, uncategorized: 0 });
    expect([category(kiosk.id), category(byHand.id)]).toEqual(["groceries", "leisure"]);
    await expectOk("rules/delete", { id: 1 });
    expect([category(kiosk.id), category(byHand.id)]).toEqual([null, "leisure"]);
  });

  test("cannot override what the rules file says is not spend", async () => {
    const row = addTransaction(db, { description: "KIOSK NOVA 1", cardholder: "SAM RIVERA" });
    await expectOk("rules/create", { pattern: "kiosk", category: "groceries" });
    expect(db.select().from(transactions).where(eq(transactions.id, row.id)).get()?.category).toBe("authorized-user");
  });

  test.each([
    [{ pattern: "(", category: "groceries" }, 422],
    [{ pattern: " ", category: "groceries" }, 422],
    [{ pattern: "x", category: "nope" }, 400],
  ])("refuses %p", async (request, status) => {
    expect((await call("rules/create", request)).status).toBe(status);
  });
});

describe("entries", () => {
  test("cash waits for no statement; a card expense waits for the card", async () => {
    await expectOk("entries/create", ENTRY);
    await expectOk("entries/create", { ...ENTRY, paidWith: "card" });
    expect(db.select().from(manualEntries).all()).toMatchObject([
      { amountCents: -150_000, amountUsdCents: -150, kind: "cash", expectedSource: null },
      { kind: "accrual", expectedSource: "card" },
    ]);
  });

  test("a missing exchange rate falls back to an earlier day, but not further than three", async () => {
    db.update(exchangeRates).set({ arsPerUsd: 750 }).where(eq(exchangeRates.date, "2026-06-07")).run();
    for (const date of ["2026-06-08", "2026-06-09", "2026-06-10"]) {
      db.delete(exchangeRates).where(eq(exchangeRates.date, date)).run();
    }
    await expectOk("entries/create", ENTRY);
    expect(db.select().from(manualEntries).get()).toMatchObject({ exchangeRate: 750, amountUsdCents: -200 });

    db.delete(exchangeRates).where(eq(exchangeRates.date, "2026-06-07")).run();
    expect((await call("entries/create", ENTRY)).status).toBe(422);
  });

  test.each([{ amount: "0" }, { amount: "-5" }, { date: "2026-02-30" }, { description: " " }, { category: "nope" }])(
    "refuses %p",
    async (override) => {
      const response = await call("entries/create", { ...ENTRY, ...override });
      expect(response.status).toBe(400);
      expect(db.select().from(manualEntries).all()).toHaveLength(0);
    },
  );
});

describe("the HTTP shell", () => {
  test("only takes JSON, so another site cannot post a form to it", async () => {
    const request = new Request("http://service/entries/delete", { method: "POST", body: '{"id":1}' });
    expect((await handler(request)).status).toBe(415);
  });

  test("unknown operations and broken JSON", async () => {
    const post = (path: string, body: string) =>
      handler(new Request(`http://service/${path}`, { method: "POST", body, headers: { "content-type": "application/json" } }));
    expect((await post("toString", "{}")).status).toBe(404);
    expect((await post("entries/delete", "{")).status).toBe(400);
  });
});
