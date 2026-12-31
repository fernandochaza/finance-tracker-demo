// Rebuilds the demo from scratch: statement files in `demo-data/` and a
// database that has already imported all of them but the last month's.
import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { databasePath } from "../src/db/path.ts";
import { openDatabase } from "../src/db/write-connection.ts";
import { generateDemo } from "../src/demo/generate.ts";
import { seedDemo } from "../src/demo/seed.ts";

const path = databasePath();
if (existsSync(path)) {
  if (!process.argv.includes("--reset")) {
    console.error(`${path} already exists. Run \`bun run demo --reset\` to delete it and start again.`);
    process.exit(1);
  }
  for (const suffix of ["", "-wal", "-shm"]) await rm(path + suffix, { force: true });
}

const demo = generateDemo();
for (const { fileName, content } of demo.statements) await Bun.write(join("demo-data", fileName), content);
const { imported, pending } = seedDemo(openDatabase(path), demo, new Date());

console.log(`Created ${path} with ${imported.length} statements imported.`);
console.log("Left for you to import from the app:");
for (const { fileName } of pending) console.log(`  demo-data/${fileName}`);
