import { desc } from "drizzle-orm";
import { loadRules } from "../../src/categorizer/rules.ts";
import { readDb } from "../../src/db/read-connection.ts";
import { manualEntries, reconciliationEvents, transactions, type ManualEntry, type Transaction } from "../../src/db/schema.ts";
import { pairFingerprint, type Candidate } from "../../src/manual-ledger/candidates.ts";
import { planCategory } from "../../src/manual-ledger/category-plan.ts";
import { loadCandidates } from "../../src/manual-ledger/run-reconcile.ts";
import { formatCents } from "../../src/money.ts";
import { decidePair } from "../actions.ts";
import { PageShell, type SearchParams } from "../page-shell.tsx";

export default async function ReconcilePage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const db = readDb();
  const rules = loadRules(db);
  const groups = loadCandidates(db);
  const toReview = groups.filter((group) => group.candidates.length > 0);
  const waiting = groups.filter((group) => group.candidates.length === 0);

  return (
    <PageShell active="/reconcile" title="Reconcile" params={params}>
      <p className="muted">
        An expense typed by hand counts until its statement arrives. Then it has to be linked to the real transaction, or
        it would count twice. Clear matches are linked on import; the ones below need you.
      </p>

      {toReview.length === 0 && <p className="card">Nothing to review.</p>}
      {toReview.map(({ entry, candidates }) => (
        <section key={entry.id} className="card">
          <h2>{entry.description}</h2>
          <p className="muted">
            Typed by hand: {entry.date}, {entry.currency} {formatCents(entry.amountCents)}, {entry.category ?? "no category"}
          </p>
          {candidates.map((candidate) => (
            <CandidateForm
              key={candidate.transaction.id}
              entry={entry}
              candidate={candidate}
              conflict={planCategory(entry, candidate.transaction, rules) === "conflict"}
            />
          ))}
        </section>
      ))}

      {waiting.length > 0 && (
        <section className="card">
          <h2>Waiting for a statement</h2>
          <table>
            <tbody>
              {waiting.map(({ entry }) => (
                <tr key={entry.id}>
                  <td>{entry.date}</td>
                  <td>{entry.description}</td>
                  <td><span className="tag">{entry.expectedSource}</span></td>
                  <td className="num">{entry.currency} {formatCents(entry.amountCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <History />
    </PageShell>
  );
}

function CandidateForm({ entry, candidate, conflict }: { entry: ManualEntry; candidate: Candidate; conflict: boolean }) {
  const { transaction, businessDays } = candidate;
  const days = Math.abs(businessDays);
  const distance =
    days === 0 ? "same day" : `${days} business ${days === 1 ? "day" : "days"} ${businessDays > 0 ? "later" : "earlier"}`;
  return (
    <form action={decidePair} className="inline" style={{ justifyContent: "space-between" }}>
      <PairFields entry={entry} transaction={transaction} />
      <span>
        {transaction.date} <span className="tag">{distance}</span> {transaction.description}{" "}
        <span className="muted">
          {transaction.cardholder !== null && `${transaction.cardholder}, `}
          {transaction.category ?? "no category"}
        </span>
      </span>
      <span className="inline">
        {conflict ? (
          <>
            <button name="decision" value="link:keep">Same, keep {transaction.category ?? "no category"}</button>
            <button name="decision" value="link:apply">Same, use {entry.category}</button>
          </>
        ) : (
          <button name="decision" value="link" className="primary">It is the same</button>
        )}
        <button name="decision" value="dismiss">It is not</button>
      </span>
    </form>
  );
}

function PairFields({ entry, transaction }: { entry: ManualEntry; transaction: Transaction }) {
  return (
    <>
      <input type="hidden" name="entryId" value={entry.id} />
      <input type="hidden" name="transactionId" value={transaction.id} />
      <input type="hidden" name="fingerprint" value={pairFingerprint(entry, transaction)} />
    </>
  );
}

const UNDO = { linked: "unlink", dismissed: "reconsider", unlinked: "reconsider", reconsidered: null } as const;

/** Latest decision of each pair. Nothing is ever deleted from the log, so any
 * of them can be undone. */
function History() {
  const db = readDb();
  const entries = new Map(db.select().from(manualEntries).all().map((row) => [row.id, row]));
  const rows = new Map(db.select().from(transactions).all().map((row) => [row.id, row]));
  const seen = new Set<string>();
  const latest = db.select().from(reconciliationEvents).orderBy(desc(reconciliationEvents.id)).all().filter((event) => {
    const key = `${event.manualEntryId}|${event.transactionId}`;
    return seen.has(key) ? false : seen.add(key);
  });

  return (
    <section className="card table-wrap">
      <h2>Decisions</h2>
      <table>
        <thead><tr><th>Entry</th><th>Transaction</th><th>Decision</th><th>Why</th><th /></tr></thead>
        <tbody>
          {latest.map((event) => {
            const entry = entries.get(event.manualEntryId);
            const transaction = rows.get(event.transactionId);
            const undo = UNDO[event.action];
            return (
              <tr key={event.id}>
                <td>{entry?.description ?? "Deleted entry"}</td>
                <td>{transaction && `${transaction.date} ${transaction.description}`}</td>
                <td><span className={event.action === "linked" ? "tag tag-ok" : "tag"}>{event.action}</span></td>
                <td className="muted small">{event.reason}</td>
                <td>
                  {undo !== null && entry !== undefined && transaction !== undefined && (
                    <form action={decidePair}>
                      <PairFields entry={entry} transaction={transaction} />
                      <button name="decision" value={undo}>Undo</button>
                    </form>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
