import { loadLedger } from "../src/analysis/ledger.ts";
import { computeMonthlyReports } from "../src/analysis/monthly-report.ts";
import { isExcluded, loadRules } from "../src/categorizer/rules.ts";
import { addDays } from "../src/dates/local-date.ts";
import { readDb } from "../src/db/read-connection.ts";
import { loadCandidates } from "../src/manual-ledger/run-reconcile.ts";
import { formatCents } from "../src/money.ts";
import { PageShell, textParam, type SearchParams } from "./page-shell.tsx";

const MONTHS_SHOWN = 6;

export default async function OverviewPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const db = readDb();
  const rules = loadRules(db);
  const ledger = loadLedger(db);

  // The latest month a statement covers, not the month of a loose entry.
  const latest = ledger.find((row) => row.origin === "statement")?.date.slice(0, 7);
  if (latest === undefined) {
    return (
      <PageShell active="/" title="Overview" params={params}>
        <p>There is nothing here yet. <a href="/import">Import a statement</a> to start.</p>
      </PageShell>
    );
  }
  const requested = textParam(params.month);
  const month = requested !== undefined && /^\d{4}-(0[1-9]|1[0-2])$/.test(requested) ? requested : latest;

  const earliest = ledger.at(-1)!.date.slice(0, 7);
  const months = lastMonths(month, MONTHS_SHOWN).filter((value) => value >= earliest || value === month);
  const reports = computeMonthlyReports(ledger, months, (category, metric) => isExcluded(rules, category, metric));
  const current = reports.at(-1)!;
  const largestCategory = Math.max(1, ...current.spendByCategory.map((row) => row.amount));
  const largestMonth = Math.max(1, ...reports.flatMap((report) => [report.spend, report.income]));
  const toReview = loadCandidates(db).filter((group) => group.candidates.length > 0).length;

  return (
    <PageShell
      active="/"
      title={monthName(month)}
      params={params}
      aside={
        <div className="inline">
          <a className="button" href={`/?month=${shiftMonth(month, -1)}`}>← Previous</a>
          {month < latest && <a className="button" href={`/?month=${shiftMonth(month, 1)}`}>Next →</a>}
        </div>
      }
    >
      <section className="columns" aria-label="Totals of the month, in USD">
        <Stat label="Spend" cents={current.spend} note="Card charges when they are made, plus cash" />
        <Stat label="Income" cents={current.income} note="Without refunds or own transfers" />
        <Stat label="Cash flow" cents={current.cashflow} note="Money that really moved, card payment included" />
      </section>

      {(toReview > 0 || current.uncategorized.count > 0) && (
        <section className="card" aria-label="To do">
          {toReview > 0 && (
            <p>
              <span className="tag tag-warn">{toReview}</span> to reconcile: typed by hand, and maybe already on a statement.{" "}
              <a href="/reconcile">Review</a>
            </p>
          )}
          {current.uncategorized.count > 0 && (
            <p>
              <span className="tag tag-warn">{current.uncategorized.count}</span> without a category this month: USD{" "}
              {formatCents(current.uncategorized.amount)}, not included in spend. <a href="/categorize">Categorize</a>
            </p>
          )}
        </section>
      )}

      <div className="columns">
        <section className="card">
          <h2>Spend by category, USD</h2>
          <table>
            <thead><tr><th>Category</th><th aria-hidden /><th className="num">Spend</th></tr></thead>
            <tbody>
              {current.spendByCategory.map(({ category, amount }) => (
                <tr key={category}>
                  <td><a href={`/transactions?month=${month}&category=${category}`}>{category}</a></td>
                  <td style={{ width: "50%" }}><Bar share={amount / largestCategory} /></td>
                  <td className="num">{formatCents(amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="card">
          <h2>Month by month, USD</h2>
          <table>
            <thead>
              <tr><th>Month</th><th colSpan={2}>Spend</th><th colSpan={2}>Income</th></tr>
            </thead>
            <tbody>
              {reports.map((report) => (
                <tr key={report.month}>
                  <td><a href={`/?month=${report.month}`}>{monthName(report.month).slice(0, 3)}</a></td>
                  <td style={{ width: "28%" }}><Bar share={report.spend / largestMonth} /></td>
                  <td className="num">{formatCents(report.spend, { decimals: false })}</td>
                  <td style={{ width: "28%" }}><Bar share={report.income / largestMonth} neutral /></td>
                  <td className="num">{formatCents(report.income, { decimals: false })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </PageShell>
  );
}

function Stat({ label, cents, note }: { label: string; cents: number; note: string }) {
  return (
    <div className="card stat">
      <h2>{label}</h2>
      <strong>{formatCents(cents)}</strong>
      <span className="muted small">{note}</span>
    </div>
  );
}

/** Decorative: the value is printed in the next cell. */
function Bar({ share, neutral = false }: { share: number; neutral?: boolean }) {
  return (
    <span className={neutral ? "bar bar-neutral" : "bar"} aria-hidden>
      <span style={{ width: `${Math.max(0, share) * 100}%` }} />
    </span>
  );
}

function shiftMonth(month: string, by: 1 | -1): string {
  return (by === 1 ? addDays(`${month}-01`, 31) : addDays(`${month}-01`, -1)).slice(0, 7);
}

function lastMonths(month: string, count: number): string[] {
  const months = [month];
  while (months.length < count) months.unshift(shiftMonth(months[0]!, -1));
  return months;
}

function monthName(month: string): string {
  return new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}
