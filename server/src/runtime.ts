// Standalone runtime shim: the small surface the actions module needs from
// its host — action definition, a request context with a database handle,
// an inference (LLM) capability, a web-search tool, a background-task
// spawner, and a cache-invalidation hook. The HTTP server in index.ts
// builds the real context; nothing here talks to the network or disk.

import { z } from "zod";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import type * as schema from "./schema";

export { z };

export interface WebSearchResult {
  title: string;
  url: string;
  snippet: string;
  source: string;
  published_at: string;
}

export interface Ctx {
  db<T extends Record<string, unknown> = typeof schema>(): BunSQLiteDatabase<T>;
  inference: {
    complete<T extends z.ZodType>(
      prompt: string,
      options: { schema: T },
    ): Promise<z.infer<T>>;
  };
  tool: {
    web_search(
      query: string,
    ): Promise<{ content: { results: WebSearchResult[] } }>;
  };
  agent: {
    spawnTask(
      message: string,
      opts?: { expectsAction?: string; dedupeKey?: string },
    ): Promise<{ ok: boolean; error?: string }>;
  };
  invalidateQueries(): void;
}

export interface ActionDefinition<
  Req extends z.ZodType = z.ZodType,
  Res extends z.ZodType = z.ZodType,
> {
  readonly request: Req;
  readonly response: Res;
  readonly description?: string;
  readonly handler: (
    ctx: Ctx,
    args: z.infer<Req>,
  ) => Promise<z.infer<Res>>;
}

export function defineAction<
  Req extends z.ZodType,
  Res extends z.ZodType,
>(spec: {
  request: Req;
  response: Res;
  description?: string;
  handler: (ctx: Ctx, args: z.infer<Req>) => Promise<z.infer<Res>>;
}): ActionDefinition<Req, Res> {
  return spec;
}

export type ActionsModule = Record<
  string,
  Omit<ActionDefinition, "handler"> & {
    handler: (ctx: Ctx, args: never) => Promise<unknown>;
  }
>;
