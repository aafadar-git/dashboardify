// Typed RPC client. Types come straight from `server/src/actions.ts` — no
// codegen. The client POSTs `{action, args}` to `./actions` and unwraps
// the `{data}` envelope, throwing an ActionError carrying the server's
// message on failure.

import type { Actions } from "../../server/src/actions";
import type { z } from "zod";

export class ActionError extends Error {
  override name = "ActionError";
}

type Req<D> =
  D extends { request: infer R }
    ? R extends z.ZodType
      ? z.input<R>
      : never
    : never;

type Res<D> =
  D extends { handler: (ctx: never, args: never) => Promise<infer R> }
    ? R
    : never;

export type Api = {
  [K in keyof typeof Actions]: (
    args: Req<(typeof Actions)[K]>,
  ) => Promise<Res<(typeof Actions)[K]>>;
};

export type ApiRequest<
  C extends Record<string, (args: never) => Promise<unknown>>,
  K extends keyof C,
> = Parameters<C[K]>[0];

export type ApiResponse<
  C extends Record<string, (args: never) => Promise<unknown>>,
  K extends keyof C,
> = Awaited<ReturnType<C[K]>>;

function resolveEndpoint(relative: string): string {
  const href = globalThis.location?.href;
  if (typeof href !== "string" || href.length === 0) return relative;
  const base = new URL(href);
  base.hash = "";
  base.search = "";
  return new URL(relative, base).toString();
}

async function callAction(action: string, args: unknown): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(resolveEndpoint("./actions"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action, args: args ?? {} }),
    });
  } catch {
    throw new ActionError(
      "The app could not reach the server. Check your connection and try again.",
    );
  }
  const body = (await response.json().catch(() => null)) as {
    data?: unknown;
    error?: unknown;
  } | null;
  if (!response.ok || (body && typeof body === "object" && "error" in body && body.error)) {
    const message =
      body && typeof body.error === "string" && body.error.length > 0
        ? body.error
        : "Something went wrong. Please try again.";
    throw new ActionError(message);
  }
  return body?.data;
}

export const api: Api = new Proxy(
  {},
  {
    get(_target, name) {
      if (typeof name !== "string") return undefined;
      if (name === "then" || name === "catch" || name === "finally") {
        return undefined;
      }
      return (args: unknown) => callAction(name, args);
    },
  },
) as Api;
