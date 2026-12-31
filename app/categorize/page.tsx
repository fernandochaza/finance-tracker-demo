import { asc } from "drizzle-orm";
import { groupUncategorized } from "../../src/categorizer/group-uncategorized.ts";
import { loadRules } from "../../src/categorizer/rules.ts";
import { readDb } from "../../src/db/read-connection.ts";
import { derivedRules, transactions } from "../../src/db/schema.ts";
import { formatCents } from "../../src/money.ts";
import { createRule, deleteRule } from "../actions.ts";
import { CategorySelect, PageShell, type SearchParams } from "../page-shell.tsx";

export default async function CategorizePage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const db = readDb();
  const categories = [...loadRules(db).categories.keys()];
  const groups = groupUncategorized(db.select().from(transactions).orderBy(asc(transactions.date)).all());
  const saved = db.select().from(derivedRules).orderBy(asc(derivedRules.id)).all();

  return (
    <PageShell active="/categorize" title="Categorize" params={params}>
      <p className="muted">
        One decision per shop. Saving it creates a rule that also applies to future statements. To change a single
        transaction, use <a href="/transactions?month=all&category=none">Transactions</a>.
      </p>

      {groups.length === 0 && <p className="card">Every transaction has a category.</p>}
      {groups.map(({ pattern, rows }) => (
        <section key={pattern} className="card">
          <form action={createRule} className="inline" style={{ justifyContent: "space-between" }}>
            <h2>{rows[0]?.description} <span className="tag">{rows.length} rows</span></h2>
            <span className="inline">
              <input name="pattern" defaultValue={pattern} size={26} aria-label="Pattern" required />
              <CategorySelect categories={categories} emptyLabel="Choose a category" />
              <button className="primary">Save rule</button>
            </span>
          </form>
          <details>
            <summary className="small">What this pattern matches</summary>
            <table>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td>{row.date}</td>
                    <td>{row.description}</td>
                    <td className="muted">{row.cardholder}</td>
                    <td className="num">{row.currency} {formatCents(row.amountCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </section>
      ))}

      {saved.length > 0 && (
        <section className="card">
          <h2>Your rules</h2>
          <p className="muted small">They run after the ones in <code>config/rules.yaml</code>, in this order.</p>
          <table>
            <tbody>
              {saved.map((rule) => (
                <tr key={rule.id}>
                  <td><code>{rule.pattern}</code></td>
                  <td>{rule.category}</td>
                  <td className="num">
                    <form action={deleteRule}>
                      <input type="hidden" name="id" value={rule.id} />
                      <button aria-label={`Delete the rule ${rule.pattern}`}>Delete</button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </PageShell>
  );
}
