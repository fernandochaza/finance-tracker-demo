import { existsSync } from "node:fs";
import { databasePath } from "../src/db/path.ts";
import { startApp } from "./processes.ts";

if (!existsSync(databasePath())) {
  console.error("There is no database yet. Run `bun run demo` first.");
  process.exit(1);
}

const app = startApp({ production: process.argv.includes("--production") });
process.on("SIGINT", app.stop);
process.on("SIGTERM", app.stop);
process.exit(await app.exited);
