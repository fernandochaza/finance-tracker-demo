import type { ReactNode } from "react";

const PAGES = [
  { href: "/", label: "Overview" },
  { href: "/transactions", label: "Transactions" },
  { href: "/import", label: "Import" },
  { href: "/reconcile", label: "Reconcile" },
  { href: "/categorize", label: "Categorize" },
] as const;

export type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** A repeated parameter (`?a=1&a=2`) counts as absent. */
export function textParam(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}

type Props = {
  active: (typeof PAGES)[number]["href"];
  title: string;
  aside?: ReactNode;
  /** Result of the last action, carried by the redirect that followed it. */
  params: Awaited<SearchParams>;
  children: ReactNode;
};

export function PageShell({ active, title, aside, params, children }: Props) {
  const done = textParam(params.done);
  const error = textParam(params.error);
  return (
    <div className="shell">
      <nav className="sidebar" aria-label="Main">
        <span className="brand">Finance tracker</span>
        {PAGES.map(({ href, label }) => (
          <a key={href} href={href} aria-current={href === active ? "page" : undefined}>
            {label}
          </a>
        ))}
      </nav>
      <main className="page">
        <header className="page-head">
          <h1>{title}</h1>
          {aside}
        </header>
        {error !== undefined && <p className="banner banner-error" role="alert">{error}</p>}
        {done !== undefined && <p className="banner" role="status">{done}</p>}
        {children}
      </main>
    </div>
  );
}

export function CategorySelect({ categories, value, emptyLabel }: {
  categories: Iterable<string>;
  value?: string | null;
  emptyLabel: string;
}) {
  return (
    <select name="category" defaultValue={value ?? ""} aria-label="Category">
      <option value="">{emptyLabel}</option>
      {[...categories].sort().map((category) => (
        <option key={category} value={category}>{category}</option>
      ))}
    </select>
  );
}
