// Dashboardify on Cloudflare Workers.
//
// The Worker serves the built client (bundled inline by worker/build.mjs)
// and forwards POST /actions to a single Durable Object, which owns the
// app's SQLite database (Durable Object storage) and runs the exact same
// actions module as the standalone Bun server — only the host differs:
//   Bun server:  Bun.serve + drizzle-orm/bun-sqlite on a database file
//   Workers:     fetch handler + drizzle-orm/durable-sqlite in a DO
//
// The Durable Object binding/class names (SSE_HUB / SseHub) are the ones
// the account's deploy tooling provisions; they are internal only.

import { drizzle } from "drizzle-orm/durable-sqlite";
import { Actions } from "../../server/src/actions";
import { inferenceComplete, webSearch } from "../../server/src/platform";
import { startResearchTask } from "../../server/src/research";
import type { Ctx } from "../../server/src/runtime";
import * as schema from "../../server/src/schema";
import { ASSETS, type Asset } from "./assets";
import { runMigrations, seedIfEmpty } from "./db-init";

interface Env {
  SSE_HUB: DurableObjectNamespace;
  BRAVE_API_KEY?: string;
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  [key: string]: unknown;
}

// server/src/platform.ts reads its API keys from process.env (the Bun
// server provides them from the real environment). Workers has no
// process global, so expose the Worker's secret bindings under that
// shape before any platform call happens.
function installEnvShim(env: Env): void {
  const g = globalThis as unknown as {
    process?: { env: Record<string, string> };
  };
  if (!g.process) g.process = { env: {} };
  for (const key of ["BRAVE_API_KEY", "GEMINI_API_KEY", "GEMINI_MODEL"]) {
    const value = env[key];
    if (typeof value === "string" && value) g.process.env[key] = value;
  }
}

function lookupAsset(pathname: string): Asset | undefined {
  const direct = ASSETS[pathname.slice(1)];
  if (direct) return direct;
  // The client's index.html references ./assets/... — if the app is ever
  // opened from a nested path, resolve by the trailing asset segment.
  const marker = "/assets/";
  const idx = pathname.lastIndexOf(marker);
  if (idx >= 0) return ASSETS["assets/" + pathname.slice(idx + marker.length)];
  return undefined;
}

export class SseHub {
  private readonly state: DurableObjectState;
  private readonly db: ReturnType<typeof drizzle<typeof schema>>;
  private ready: Promise<void> | null = null;

  constructor(state: DurableObjectState, env: Env) {
    this.state = state;
    installEnvShim(env);
    this.db = drizzle(state.storage, { schema });
  }

  private ensureReady(): Promise<void> {
    if (!this.ready) {
      this.ready = (async () => {
        runMigrations(this.state.storage);
        await seedIfEmpty(this.db);
      })();
    }
    return this.ready;
  }

  private makeCtx(): Ctx {
    const db = this.db;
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
    return ctx;
  }

  async fetch(req: Request): Promise<Response> {
    await this.ensureReady();
    let body: { action?: string; args?: Record<string, unknown> };
    try {
      body = (await req.json()) as typeof body;
    } catch {
      return Response.json({ error: "Invalid JSON body." }, { status: 400 });
    }
    const def = body.action
      ? (Actions as Record<string, (typeof Actions)[keyof typeof Actions]>)[
          body.action
        ]
      : undefined;
    if (!def) {
      return Response.json(
        { error: `Unknown action: ${body.action ?? "(none)"}` },
        { status: 404 },
      );
    }
    try {
      const args = def.request.parse(body.args ?? {});
      const data = await def.handler(this.makeCtx(), args as never);
      return Response.json({ data });
    } catch (e) {
      const message = e instanceof Error ? e.message : "The action failed.";
      return Response.json({ error: message }, { status: 400 });
    }
  }
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);

    if (url.pathname === "/api/health") {
      return Response.json({ ok: true });
    }

    if (url.pathname === "/actions" && req.method === "POST") {
      const stub = env.SSE_HUB.get(env.SSE_HUB.idFromName("main"));
      return stub.fetch(req);
    }

    const asset = lookupAsset(url.pathname);
    if (asset) {
      return new Response(asset.body, {
        headers: {
          "Content-Type": asset.type,
          "Cache-Control": url.pathname.includes("/assets/")
            ? "public, max-age=31536000, immutable"
            : "no-cache",
        },
      });
    }

    // SPA fallback: the app shell for every other path.
    const index = ASSETS["index.html"];
    if (index) {
      return new Response(index.body, {
        headers: { "Content-Type": index.type, "Cache-Control": "no-cache" },
      });
    }
    return new Response("Client not built. Run: bun run build:worker", {
      status: 503,
    });
  },
};
