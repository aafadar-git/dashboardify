// Background deep-research fills. The hosted version delegated these to
// a research agent; the standalone server runs the same job in-process:
// broader web searches, full-page reads of the most promising results,
// an AI distillation pass that scores each item against the dashboard's
// signals, and a save through the normal saveDiscoveredItems action so
// dedupe and validation behave exactly like the manual path.

import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { Actions } from "./actions";
import * as schema from "./schema";
import { fetchPageText, inferenceComplete, webSearch } from "./platform";
import type { Ctx } from "./runtime";

const inFlight = new Set<number>();

function parseKeywords(raw: string): string[] {
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v)
      ? v.filter((x): x is string => typeof x === "string")
      : [];
  } catch {
    return [];
  }
}

async function runResearchFill(
  ctx: Ctx,
  dashboardId: number,
  count: number,
): Promise<void> {
  const db = ctx.db<typeof schema>();
  const dashRows = await db
    .select()
    .from(schema.dashboards)
    .where(eq(schema.dashboards.id, dashboardId))
    .limit(1);
  const dash = dashRows[0];
  if (!dash) return;
  const sigs = await db
    .select()
    .from(schema.signals)
    .where(eq(schema.signals.dashboardId, dashboardId))
    .orderBy(asc(schema.signals.position), asc(schema.signals.id));
  const existing = await db
    .select({ name: schema.items.name })
    .from(schema.items)
    .where(eq(schema.items.dashboardId, dashboardId));
  const keywords = parseKeywords(dash.keywords);

  const queries: string[] = [];
  const pushQ = (q: string) => {
    const t = q.trim();
    if (t && !queries.some((x) => x.toLowerCase() === t.toLowerCase())) {
      queries.push(t);
    }
  };
  if (dash.purpose) pushQ(dash.purpose);
  for (const k of keywords) pushQ(k);
  if (queries.length === 0) pushQ(`${dash.name} ${dash.category}`);
  const useQueries = queries.slice(0, 6);

  type Found = { title: string; url: string; snippet: string };
  const byUrl = new Map<string, Found>();
  const settled = await Promise.allSettled(
    useQueries.map((q) => webSearch(q)),
  );
  for (const s of settled) {
    if (s.status !== "fulfilled") continue;
    for (const r of s.value.content.results) {
      if (r.url && !byUrl.has(r.url)) {
        byUrl.set(r.url, {
          title: r.title,
          url: r.url,
          snippet: r.snippet.slice(0, 900),
        });
      }
    }
  }
  const found = [...byUrl.values()].slice(0, 40);
  if (found.length === 0) return;

  // Open the most promising pages for full text.
  const pages = await Promise.all(
    found.slice(0, 12).map(async (f) => ({
      ...f,
      text: await fetchPageText(f.url),
    })),
  );
  const withText = pages.filter((p) => p.text.length > 200);
  const sourceLines = (withText.length > 0 ? withText : found.slice(0, 12))
    .map(
      (p, i) =>
        `[${i + 1}] ${p.title}\nURL: ${p.url}\n${"text" in p && p.text ? `Page text: ${p.text}` : `Snippet: ${p.snippet}`}`,
    )
    .join("\n\n");
  const validUrls = new Set(found.map((f) => f.url));

  const itemSchema = z.object({
    items: z
      .array(
        z.object({
          name: z.string().min(1).max(120),
          detail: z.string().max(200),
          location: z.string().max(120),
          url: z.string().max(500),
          notes: z.string().max(1000),
          scores: z.array(
            z.object({
              signalId: z.number().int(),
              value: z.number().int().min(0).max(5),
            }),
          ),
        }),
      )
      .max(15),
  });

  const distilled = (await inferenceComplete(
    `You are filling a personal tracking dashboard with REAL items found on the web.\n\nDashboard: "${dash.name}" (${dash.category}). Each item is a "${dash.itemLabel}".\nPurpose, in the owner's words: ${dash.purpose || "(not specified)"}\nKeywords: ${keywords.join(", ") || "(none)"}${existing.length > 0 ? `\nAlready tracked — do NOT return any of these again: ${existing.map((e) => e.name).join("; ")}.` : ""}\n\nScore every item 0–5 on each of these signals (use the signalId given): ${sigs.map((s) => `#${s.id} "${s.name}" (weight ${s.weight}) — ${s.description}`).join(" | ")}. Score 0 only when the source gives no evidence at all.\n\nUse ONLY the sources below. Every item's url must be copied exactly from one of them, and every fact must come from that source. Never invent entries, URLs, prices, specs, dates, or details.\n\n${sourceLines}\n\nReturn up to ${count} distinct items, best matches first. For each: name = the ${dash.itemLabel.toLowerCase()} itself, detail = one short factual line, location = only if the source states it (else empty), url = exact source URL, notes = 2–3 sentences grounded in the source, scores = one entry per signal.`,
    itemSchema,
  )) as z.infer<typeof itemSchema>;

  const items = distilled.items.map((it) => ({
    ...it,
    url: validUrls.has(it.url) ? it.url : "",
  }));
  if (items.length === 0) return;
  await Actions.saveDiscoveredItems.handler(ctx, {
    dashboardId,
    items,
  });
}

// Drop-in replacement for the hosted agent spawner. The task messages are
// produced by the actions module itself, so the dashboard id and item
// count are read back out of the message; the work then runs in the
// background and the caller returns immediately, exactly like the
// original contract.
export async function startResearchTask(
  ctx: Ctx,
  message: string,
): Promise<{ ok: boolean; error?: string }> {
  const idMatch = /dashboardId (\d+)/.exec(message);
  const countMatch = /Find (\d+) REAL/.exec(message);
  if (!idMatch) {
    return { ok: false, error: "Could not tell which dashboard to research." };
  }
  const dashboardId = Number(idMatch[1]);
  const count = countMatch ? Number(countMatch[1]) : 10;
  if (inFlight.has(dashboardId)) return { ok: true };
  inFlight.add(dashboardId);
  void runResearchFill(ctx, dashboardId, count)
    .catch(() => {
      // Background fills are best-effort; failures surface as "no new
      // items" and the dashboard can be refilled manually.
    })
    .finally(() => {
      inFlight.delete(dashboardId);
    });
  return { ok: true };
}
