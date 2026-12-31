import { join } from "node:path";
import { DEFAULT_SERVICE_PORT } from "../src/write-service/api.ts";

const root = join(import.meta.dir, "..");

export type AppOptions = { production: boolean; port?: string; servicePort?: string; database?: string };

/** Starts the two processes of the app: the pages (Next.js, under Node.js) and
 * the write service (Bun). If one of them stops, the other one is stopped too. */
export function startApp({ production, port, servicePort, database }: AppOptions) {
  const env = {
    ...process.env,
    SERVICE_PORT: servicePort ?? process.env.SERVICE_PORT ?? String(DEFAULT_SERVICE_PORT),
    ...(database !== undefined && { DATABASE_PATH: database }),
  };
  const spawn = (cmd: string[]) => Bun.spawn({ cmd, cwd: root, env, stdio: ["ignore", "inherit", "inherit"] });

  const processes = [
    spawn([process.execPath, "scripts/service.ts"]),
    // Called directly, not through a package runner: on Windows, stopping the
    // runner would leave Next.js alive. It listens on every interface unless
    // told otherwise, and the demo has no login.
    spawn([
      "node", "node_modules/next/dist/bin/next", production ? "start" : "dev",
      "--hostname", "127.0.0.1", "--port", port ?? process.env.PORT ?? "3000",
    ]),
  ];

  const stop = () => processes.forEach((child) => child.kill());
  const exited = Promise.race(processes.map((child) => child.exited)).then(async (code) => {
    stop();
    await Promise.all(processes.map((child) => child.exited));
    return code;
  });
  return { stop, exited };
}
