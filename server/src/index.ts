// Dashboardify standalone server: serves the built client and the
// action API the client calls (POST /actions with {action, args},
// responding {data} on success or {error} on failure), backed by
// SQLite. Run with: bun run server/src/index.ts

import { join } from "node:path";
import { Actions } from "./actions";
import { db, runMigrations } from "./db";
import { inferenceComplete, webSearch } from "./platform";
import { startResearchTask } from "./research";
import type { Ctx } from "./runtime";
import { seedIfEmpty } from "./seed";

runMigrations();
await seedIfEmpty();

const ctx: Ctx = {
  db: () => db as never,
  inference: {
    complete: (prompt, opts) =>
      inferenceComplete(prompt, opts.schema) as Promise<never>,
  },
  tool: { web_search: webSearch },
  agent: {
    spawnTask: (message) => startResearchTask(ctx, message),
  },
  invalidateQueries: () => {},
};

const DIST = join(import.meta.dir, "..", "..", "client", "dist");
const PORT = Number(process.env.PORT ?? 3000);

interface ActionBody {
  action?: string;
  args?: Record<string, unknown>;
}

const server = Bun.serve({
  port: PORT,
  async fetch(req) {
    const url = new URL(req.url);

    if (url.pathname === "/api/health") {
      return Response.json({ ok: true });
    }

    if (url.pathname === "/actions" && req.method === "POST") {
      let body: ActionBody;
      try {
        body = (await req.json()) as ActionBody;
      } catch {
        return Response.json({ error: "Invalid JSON body." }, { status: 400 });
      }
      const def = body.action
        ? (Actions as Record<string, (typeof Actions)[keyof typeof Actions]>)[body.action]
        : undefined;
      if (!def) {
        return Response.json(
          { error: `Unknown action: ${body.action ?? "(none)"}` },
          { status: 404 },
        );
      }
      try {
        const args = def.request.parse(body.args ?? {});
        const data = await def.handler(ctx, args as never);
        return Response.json({ data });
      } catch (e) {
        const message =
          e instanceof Error ? e.message : "The action failed.";
        return Response.json({ error: message }, { status: 400 });
      }
    }

    // Static client, with an SPA fallback to index.html.
    const rel = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
    const file = Bun.file(join(DIST, rel));
    if (await file.exists()) return new Response(file);
    const index = Bun.file(join(DIST, "index.html"));
    if (await index.exists()) return new Response(index);
    return new Response("Client not built. Run: bun run build", {
      status: 503,
    });
  },
});

console.log(`Dashboardify listening on http://localhost:${server.port}`);
