import { DEFAULT_SERVICE_PORT, type Api, type Operation, type ServiceResponse } from "../write-service/api.ts";

/** How the pages reach the write service. They have no other way to change
 * anything: their own database connection is read-only. */
export async function callService<Name extends Operation>(
  operation: Name,
  request: Api[Name]["request"],
): Promise<ServiceResponse<Api[Name]["response"]>> {
  const port = process.env.SERVICE_PORT ?? DEFAULT_SERVICE_PORT;
  try {
    const response = await fetch(`http://127.0.0.1:${port}/${operation}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(request),
      cache: "no-store",
    });
    return (await response.json()) as ServiceResponse<Api[Name]["response"]>;
  } catch {
    return { ok: false, message: "The write service is not running. Start both processes with `bun run dev`." };
  }
}
