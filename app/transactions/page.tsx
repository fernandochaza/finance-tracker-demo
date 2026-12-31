import { loadLedger, type LedgerRow } from "../../src/analysis/ledger.ts";
import { loadRules } from "../../src/categorizer/rules.ts";
import { readDb } from "../../src/db/read-connection.ts";
import { formatCents } from "../../src/money.ts";
import { createEntry, deleteEntry, setCategory } from "../actions.ts";
import { CategorySelect, PageShell, textParam, type SearchParams } from "../page-shell.tsx";

const UNCATEGORIZED = "none";

export default async function TransactionsPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const db = readDb();
  const categories = [...loadRules(db).categories.keys()];
  const ledger = loadLedger(db);
  const months = [...new Set(ledger.map((row) => row.date.slice(0, 7)))];

  // By default, the latest month that has a statement.
  const latest = ledger.find((row) => row.origin === "statement")?.date.slice(0, 7);
  const month = textParam(params.month) ?? latest ?? months[0];
  const category = textParam(params.category);
  const search = textParam(params.q)?.toLowerCase();
  const rows = ledger.filter(
    (row) =>
      (month === "all" || month === undefined || row.date.startsWith(month)) &&
      (category === undefined || (row.category ?? UNCATEGORIZED) === category) &&
      (search === undefined || row.description.toLowerCase().includes(search)),
  );
  const filters = new URLSearchParams({
    ...(month !== undefined && { month }),
    ...(category !== undefined && { category }),
    ...(search !== undefined && { q: search }),
  }).toString();

  return (
    <PageShell active="/transactions" title="Transactions" params={params}>
      <details className="card">
        <summary>Add an expense by hand</summary>
        <form action={createEntry} className="inline" style={{ alignItems: "end" }}>
          <input type="hidden" name="filters" value={filters} />
          <label>Date <input type="date" name="date" required /></label>
          <label>Description <input name="description" required /></label>
          <label>Amount <input name="amount" inputMode="decimal" pattern="\d+(\.\d{1,2})?" placeholder="1500.00" required /></label>
          <label>Currency <select name="currency"><option>ARS</option><option>USD</option></select></label>
          <label>
            Paid with
            <select name="paidWith">
              <option value="cash">Cash</option>
              <option value="card">Card (will be on its statement)</option>
              <option value="bank">Bank (will be on its statement)</option>
            </select>
          </label>
          <label>Category <CategorySelect categories={categories} emptyLabel="No category" /></label>
          <button className="primary">Add</button>
        </form>
      </details>

      <form className="inline" role="search">
        <select name="month" defaultValue={month} aria-label="Month">
          <option value="all">All months</option>
          {months.map((value) => <option key={value}>{value}</option>)}
        </select>
        <select name="category" defaultValue={category ?? ""} aria-label="Category">
          <option value="">All categories</option>
          <option value={UNCATEGORIZED}>Without category</option>
          {[...categories].sort().map((value) => <option key={value}>{value}</option>)}
        </select>
        <input name="q" defaultValue={search} placeholder="Description" aria-label="Description" />
        <button>Filter</button>
        <span className="muted small">{rows.length} rows</span>
      </form>

      <div className="card table-wrap">
        <table>
          <thead>
            <tr><th>Date</th><th>Description</th><th>From</th><th className="num">Amount</th><th className="num">USD</th><th>Category</th></tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={`${row.origin}-${row.id}`}>
                <td className="num" style={{ textAlign: "left" }}>{row.date}</td>
                <td>{row.description}</td>
                <td><Origin row={row} /></td>
                <td className="num">{row.currency} {formatCents(row.amountCents)}</td>
                <td className="num">{formatCents(row.amountUsdCents)}</td>
                <td><RowForm row={row} categories={categories} filters={filters} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <p className="muted">No rows match these filters.</p>}
      </div>
    </PageShell>
  );
}

function Origin({ row }: { row: LedgerRow }) {
  if (row.origin === "statement") return <span className="tag">{row.source}</span>;
  return row.source === null
    ? <span className="tag">cash, by hand</span>
    : <span className="tag tag-warn">waiting for {row.source}</span>;
}

/** A statement row can be recategorized; an entry typed by hand, deleted. */
function RowForm({ row, categories, filters }: { row: LedgerRow; categories: string[]; filters: string }) {
  if (row.origin === "manual") {
    return (
      <form action={deleteEntry} className="inline">
        <input type="hidden" name="filters" value={filters} />
        <input type="hidden" name="id" value={row.id} />
        <span>{row.category ?? "No category"}</span>
        <button aria-label={`Delete ${row.description}`}>Delete</button>
      </form>
    );
  }
  return (
    <form action={setCategory} className="inline" style={{ flexWrap: "nowrap" }}>
      <input type="hidden" name="filters" value={filters} />
      <input type="hidden" name="id" value={row.id} />
      <CategorySelect key={row.category} categories={categories} value={row.category} emptyLabel="Let the rules decide" />
      <button>Save</button>
      {row.categorySource === "manual" && <span className="tag">by hand</span>}
    </form>
  );
}
