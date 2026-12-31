# Finance tracker (demo)

There are better apps for tracking expenses. This repository is not trying to compete with them: it is a small, readable
slice of a private app, published to show how a few data problems were solved.

- **Importing the same statement twice must not duplicate anything**, and must still apply corrections.
- **An expense typed by hand must stop counting when the statement brings the real one**, without guessing which one it is.
- **You should see what an import will do before it does it**, and get exactly that.

The private app holds real finances, so its data and its history stay private. This version was rewritten around made-up
statement formats, and **every person, shop, amount and exchange rate is invented** by [a script](src/demo/generate.ts).

![Preview of a card statement: what each row will do, and the key that identifies it](docs/screenshots/import.png)

![Reconciliation: two expenses that need a person, and the decisions already made with their reason](docs/screenshots/reconcile.png)

## Run it

You need [Bun](https://bun.sh) 1.3 and [Node.js](https://nodejs.org) 24. Bun runs the scripts, the tests and the write
service; Node.js runs Next.js.

```sh
bun install
bun run demo   # writes the statements to demo-data/ and creates finance.db
bun run dev    # http://127.0.0.1:3000
```

The database starts with five months imported. The two statements of June are left for you:

1. In **Import**, choose `demo-data/2026-06-card.csv`. Look at the preview, then import it. Do the same with
   `2026-06-bank.csv`.
2. Choose either of them again: every row is now "unchanged".
3. In **Reconcile**, five expenses typed by hand in June are already linked. Two are waiting for you, because each has more
   than one reasonable answer.
4. In **Categorize**, give a shop a category. It applies to past rows and to future statements.

`bun run demo --reset` starts over.

## Design decisions

### 1. The identity of a row is built from its content

Statements have no row id. The key is `receipt-date-hash(description, amount)`, with a unique index per source, and
importing is an upsert on it. The code is in [`external-id.ts`](src/importers/external-id.ts).

| Discarded | Why |
|---|---|
| The receipt number alone | A subscription repeats it every month, and one receipt can cover a purchase and a cash withdrawal. |
| A hash of the whole row | An installment billed again with another date would be added next to the old one. |
| Skipping rows that already exist | A wrong exchange rate could never be fixed by importing again. |

Installments are the exception: their key is receipt + installment number, without the date, because that date can
change. The upsert only updates an [allow-list of columns](src/db/upsert-transactions.ts), so importing again never
overwrites a category chosen by hand.

*The cost:* if the bank changes the date or the amount of an ordinary row, it is imported as another transaction. And two
identical rows without a receipt number cannot be told apart, so the whole file is rejected with a message that names both,
instead of losing one silently.

### 2. The preview is the real import, rolled back

[`previewImport`](src/import/import-statement.ts) runs the same upsert as the import inside a transaction that always rolls
back, and compares the rows before and after. The result has a fingerprint. Confirming runs it again, and if the
fingerprint is different, because something changed in between, nothing is written.

The discarded option was a function that predicts the changes. It is a second version of the upsert's rules, and it starts
lying the day only one of them is edited.

*The cost:* a preview takes SQLite's write lock for a moment. With one user, that is fine.

### 3. Entries are linked automatically only when there is nothing to choose

An expense typed by hand and a statement row can be the same if they agree on account, currency and amount, and are at most
three business days apart. [`proposeLinks`](src/manual-ledger/propose-links.ts) links them alone in two cases:

- **same day**, when there are at least as many transactions as entries. Two $5 coffees are interchangeable: whichever
  gets linked to which, the totals are the same;
- **different days**, when the entry has one candidate and nobody else wants it.

If linking would move the expense to another report, it also asks. The discarded option was to take the closest date or the
most similar description. It is right most of the time, and when it is wrong nobody notices, because the only symptom is a
total that is slightly off. Every link is logged with its reason and can be undone.

*The cost:* some obvious pairs still need a click. Holidays are not known, only weekends.

### Smaller ones

- **Pages cannot write.** They open SQLite in read-only mode. Changes go through a small Bun service, which is the only
  writer.
- **Spend, cash flow and income are three reports**, and [each category](config/rules.yaml) says which ones it stays out
  of. Paying the card is cash flow, but not spend: the purchases already were.
- **Money is stored as integer cents.**
- **Rows without a category are shown apart**, with their total, instead of being counted by default or hidden.

![Overview of June: spend, income and cash flow](docs/screenshots/overview.png)

## Where things are

```
config/rules.yaml     categories and rules
src/importers/        statement parsers, row identity, exchange rates
src/import/           preview and commit
src/manual-ledger/    reconciliation
src/categorizer/      rules, and the pattern suggested for each shop
src/analysis/         monthly report
src/write-service/    the only process that writes
src/demo/             synthetic data
app/                  pages (Next.js, server components)
```

## Tests

```sh
bun run typecheck
bun run lint
bun run test
bun run build
bun run smoke   # needs the build
```

The tests run against a real SQLite database in memory, with the real migrations. They cover the decisions above and their
edge cases: importing twice, a corrected installment, a receipt number that repeats, a preview that went stale, ties and
leftovers in the reconciliation, undoing a link after someone changed the category, and a request sent by another site.

`smoke` starts both processes on the production build with a throwaway database, imports June and checks every page.
[GitHub Actions](.github/workflows/ci.yml) runs the five commands.

There are no automated browser tests.

## What is not here

- Bank integrations, PDF parsing, deployment and login. The app only listens on `127.0.0.1`, and it should stay there.
- Budgets, account balances and editing an entry. You can delete it and type it again.
- Real exchange rates. The demo has a local table; a missing day rejects the import instead of guessing.
