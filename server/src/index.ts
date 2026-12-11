import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";

const port = Number(process.env.PORT ?? 8787);
const hostname = process.env.HOST ?? "0.0.0.0";

const server = serve({ fetch: createApp().fetch, port, hostname }, (info) => {
  console.log(`[saff] listening on http://${hostname}:${info.port}`);
});

// Recognition of a long recording can take a while; don't let Node cut the request off.
server.setTimeout?.(0);
if ("requestTimeout" in server) (server as { requestTimeout: number }).requestTimeout = 10 * 60 * 1000;

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => {
    server.close();
    process.exit(0);
  });
}
