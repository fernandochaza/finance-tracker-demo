import { databasePath } from "../src/db/path.ts";
import { openDatabase } from "../src/db/write-connection.ts";
import { DEFAULT_SERVICE_PORT } from "../src/write-service/api.ts";
import { createHandler } from "../src/write-service/handler.ts";
import { createOperations } from "../src/write-service/operations.ts";

const server = Bun.serve({
  // Not configurable on purpose: this process can write to the database and has
  // no authentication, so it must never listen on a public interface.
  hostname: "127.0.0.1",
  port: Number(process.env.SERVICE_PORT ?? DEFAULT_SERVICE_PORT),
  fetch: createHandler(createOperations(openDatabase(databasePath()), () => new Date())),
});

console.log(`Write service listening on ${server.url}`);
