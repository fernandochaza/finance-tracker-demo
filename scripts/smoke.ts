// Runs the production build with both processes against a throwaway database and
// checks that every page answers with real data. Run `bun run build` first.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateDemo } from "../src/demo/generate.ts";
import type { ImportPlan } from "../src/import/import-statement.ts";
import { startApp } from "./processes.ts";

const WEB = "http://127.0.0.1:3900";
const SERVICE = "http://127.0.0.1:3901";

const directory = await mkdtemp(join(tmpdir(), "finance-demo-"));
const database = join(directory, "smoke.db");

// Seeded by another process, so that this one never holds the file open.
const seed = Bun.spawnSync({
  cmd: [process.execPath, "scripts/demo.ts"],
  cwd: join(import.meta.dir, ".."),
  env: { ...process.env, DATABASE_PATH: database },
  stdio: ["ignore", "inherit", "inherit"],
});
if (seed.exitCode !== 0) throw new Error("The demo data could not be created.");
const pending = generateDemo().statements.slice(-2);

const app = startApp({ production: true, port: "3900", servicePort: "3901", database });
let stopped = false;
void app.exited.then(() => (stopped = true));

async function waitFor(url: string): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (stopped) throw new Error("The app stopped before answering.");
    if (await fetch(url).then((response) => response.ok, () => false)) return;
    await Bun.sleep(200);
  }
  throw new Error(`${url} did not answer in 20 seconds.`);
}

async function expectPage(path: string, ...texts: string[]): Promise<void> {
  const response = await fetch(WEB + path);
  const html = await response.text();
  for (const text of texts) {
    if (response.status !== 200 || !html.includes(text)) throw new Error(`${path} (${response.status}) does not show "${text}".`);
  }
  console.log(`ok ${path}`);
}

async function call<T>(operation: string, body: unknown): Promise<T> {
  const response = await fetch(`${SERVICE}/${operation}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = (await response.json()) as { ok: boolean; message?: string; data: T };
  if (!result.ok) throw new Error(`${operation}: ${result.message}`);
  return result.data;
}

try {
  await Promise.all([waitFor(WEB), waitFor(`${SERVICE}/health`)]);
  await expectPage("/", "May 2026", "groceries");
  await expectPage("/transactions", "waiting for", "TRES LUNAS MARKET");
  await expectPage("/reconcile", "Bus card top-up", "Waiting for a statement");
  await expectPage("/categorize", "KIOSK NOVA");

  // A write made by one process has to show up in the pages of the other.
  for (const { fileName, content } of pending) {
    const { id } = await call<{ id: string }>("imports/stage", { fileName, content });
    await expectPage(`/import?preview=${id}`, fileName);
    const { plan } = await call<{ plan: ImportPlan }>("imports/preview", { id });
    await call("imports/commit", { id, fingerprint: plan.fingerprint });
  }
  await expectPage("/", "June 2026");
  await expectPage("/reconcile", "Jacket", "Interchangeable");
} finally {
  app.stop();
  await app.exited;
  await rm(directory, { recursive: true, force: true });
}
