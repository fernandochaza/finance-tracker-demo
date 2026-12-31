"use server";

// Every form of the app posts here. An action turns the form into a typed
// request, asks the write service to run it and redirects with the outcome.
// Nothing in this file touches the database.

import { redirect } from "next/navigation";
import { callService } from "../src/dashboard/write-client.ts";
import type { NewEntryRequest } from "../src/write-service/api.ts";

type Outcome = { done: string } | { error: string };

function redirectWith(path: string, outcome: Outcome): never {
  const [pathname, query] = path.split("?");
  const params = new URLSearchParams(query);
  params.delete("done");
  params.delete("error");
  for (const [key, value] of Object.entries(outcome)) params.set(key, value);
  redirect(`${pathname}?${params}`);
}

function text(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

export async function uploadStatement(form: FormData): Promise<void> {
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) redirectWith("/import", { error: "Choose a statement first." });
  const result = await callService("imports/stage", { fileName: file.name, content: await file.text() });
  if (!result.ok) redirectWith("/import", { error: result.message });
  redirect(`/import?preview=${result.data.id}`);
}

export async function commitStatement(form: FormData): Promise<void> {
  const id = text(form, "id");
  const result = await callService("imports/commit", { id, fingerprint: text(form, "fingerprint") });
  if (!result.ok) redirectWith(`/import?preview=${encodeURIComponent(id)}`, { error: result.message });
  const { inserted, updated, categorize, reconcile } = result.data;
  redirectWith("/import", {
    done:
      `${plural(inserted, "new row")}, ${updated} corrected. ` +
      `${plural(reconcile.linked, "entry", "entries")} reconciled, ${reconcile.toReview} to review. ` +
      `${plural(categorize.uncategorized, "transaction")} without a category.`,
  });
}

export async function discardStatement(form: FormData): Promise<void> {
  await callService("imports/discard", { id: text(form, "id") });
  redirect("/import");
}

export async function setCategory(form: FormData): Promise<void> {
  const result = await callService("transactions/categorize", {
    id: Number(text(form, "id")),
    category: text(form, "category") || null,
  });
  redirectWith(ledgerPath(form), result.ok ? { done: "Category saved." } : { error: result.message });
}

export async function createEntry(form: FormData): Promise<void> {
  const currency = text(form, "currency") === "USD" ? "USD" : "ARS";
  const paidWith = text(form, "paidWith");
  const request: NewEntryRequest = {
    date: text(form, "date"),
    description: text(form, "description"),
    amount: text(form, "amount"),
    currency,
    category: text(form, "category") || null,
    paidWith: paidWith === "bank" || paidWith === "card" ? paidWith : "cash",
  };
  const result = await callService("entries/create", request);
  redirectWith(ledgerPath(form), result.ok ? { done: "Entry added." } : { error: result.message });
}

export async function deleteEntry(form: FormData): Promise<void> {
  const result = await callService("entries/delete", { id: Number(text(form, "id")) });
  redirectWith(ledgerPath(form), result.ok ? { done: "Entry deleted." } : { error: result.message });
}

export async function createRule(form: FormData): Promise<void> {
  const category = text(form, "category");
  if (category === "") redirectWith("/categorize", { error: "Choose a category for the rule." });
  const result = await callService("rules/create", { pattern: text(form, "pattern"), category });
  redirectWith(
    "/categorize",
    result.ok ? { done: `Rule saved. ${plural(result.data.changed, "transaction")} categorized.` } : { error: result.message },
  );
}

export async function deleteRule(form: FormData): Promise<void> {
  const result = await callService("rules/delete", { id: Number(text(form, "id")) });
  redirectWith("/categorize", result.ok ? { done: "Rule deleted." } : { error: result.message });
}

const DONE = { link: "Linked.", unlink: "Link undone.", dismiss: "Marked as different.", reconsider: "Back in the list." };

export async function decidePair(form: FormData): Promise<void> {
  // "link:apply" also says which category to keep.
  const [action, category] = text(form, "decision").split(":");
  if (action !== "link" && action !== "unlink" && action !== "dismiss" && action !== "reconsider") {
    redirectWith("/reconcile", { error: "Unknown decision." });
  }
  const result = await callService("reconciliation/decide", {
    action,
    manualEntryId: Number(text(form, "entryId")),
    transactionId: Number(text(form, "transactionId")),
    fingerprint: text(form, "fingerprint"),
    ...((category === "keep" || category === "apply") && { category }),
  });
  redirectWith("/reconcile", result.ok ? { done: DONE[action] } : { error: result.message });
}

/** Back to the ledger with the same filters. Only the query comes from the
 * form, so the redirect cannot leave the page. */
function ledgerPath(form: FormData): string {
  return `/transactions?${new URLSearchParams(text(form, "filters"))}`;
}
