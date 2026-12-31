import { callService } from "../../src/dashboard/write-client.ts";
import type { PlannedRow } from "../../src/import/import-statement.ts";
import { formatCents } from "../../src/money.ts";
import { commitStatement, discardStatement, uploadStatement } from "../actions.ts";
import { PageShell, textParam, type SearchParams } from "../page-shell.tsx";

const STATUS_TAG = { new: "tag tag-ok", updated: "tag tag-warn", unchanged: "tag" } as const;

export default async function ImportPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const id = textParam(params.preview);
  const preview = id === undefined ? null : await callService("imports/preview", { id });

  if (id === undefined || preview === null || !preview.ok) {
    return (
      <PageShell
        active="/import"
        title="Import a statement"
        params={preview?.ok === false && params.error === undefined ? { ...params, error: preview.message } : params}
      >
        <form action={uploadStatement} className="card">
          <p>
            Choose a bank or card statement. The two of June are waiting in <code>demo-data/</code>. You will see what
            changes before anything is saved.
          </p>
          <div className="inline">
            <input type="file" name="file" accept=".csv" required aria-label="Statement" />
            <button className="primary">Preview</button>
          </div>
        </form>
      </PageShell>
    );
  }

  const { fileName, plan } = preview.data;
  const count = (status: PlannedRow["status"]) => plan.rows.filter((row) => row.status === status).length;
  return (
    <PageShell active="/import" title={fileName} params={params}>
      <section className="card">
        <p>
          {plan.source === "card" ? "Card" : "Bank"} statement closed on {plan.closingDate}. Its rows add up to the printed total.
        </p>
        <div className="inline">
          <span className="tag tag-ok">{count("new")} new</span>
          <span className="tag tag-warn">{count("updated")} to correct</span>
          <span className="tag">{count("unchanged")} already imported</span>
        </div>
        <div className="inline">
          <form action={commitStatement}>
            <input type="hidden" name="id" value={id} />
            <input type="hidden" name="fingerprint" value={plan.fingerprint} />
            <button className="primary">Import</button>
          </form>
          <form action={discardStatement}>
            <input type="hidden" name="id" value={id} />
            <button>Discard</button>
          </form>
        </div>
      </section>

      <div className="card table-wrap">
        <table>
          <thead>
            <tr><th /><th>Date</th><th>Description</th><th>Cardholder</th><th className="num">Amount</th><th className="num">USD</th><th>Key</th></tr>
          </thead>
          <tbody>
            {plan.rows.map(({ row, status, changedFields }) => (
              <tr key={row.externalId}>
                <td>
                  <span className={STATUS_TAG[status]}>{status}</span>
                  {changedFields.length > 0 && <div className="muted small">{changedFields.join(", ")}</div>}
                </td>
                <td className="num" style={{ textAlign: "left" }}>{row.date}</td>
                <td>
                  {row.description}
                  {row.purchaseDate != null && <div className="muted small">bought on {row.purchaseDate}</div>}
                </td>
                <td>{row.cardholder}</td>
                <td className="num">{row.currency} {formatCents(row.amountCents)}</td>
                <td className="num">{formatCents(row.amountUsdCents)}</td>
                <td><code className="muted">{row.externalId}</code></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </PageShell>
  );
}
