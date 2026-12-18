import { defineAction, z, type ActionsModule, type Ctx } from "./runtime";
import { asc, desc, eq, inArray } from "drizzle-orm";
import * as schema from "./schema";

// ---------- shared shapes ----------

const signalInput = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(240).default(""),
  weight: z.number().int().min(1).max(5).default(3),
});

const signalOut = z.object({
  id: z.number(),
  name: z.string(),
  description: z.string(),
  weight: z.number(),
  position: z.number(),
});

export function digForCategory(category: string): { digKind: string; digLabel: string } {
  if (category === "Job search" || category === "Companies to watch" || category === "Clients & prospects") {
    return { digKind: "contacts", digLabel: "Contacts" };
  }
  if (category === "Products & prices") return { digKind: "offers", digLabel: "Offers" };
  if (category === "Places to go") return { digKind: "practicals", digLabel: "Practicals" };
  if (category === "Learning & courses") return { digKind: "provider", digLabel: "Provider detail" };
  return { digKind: "sources", digLabel: "Sources" };
}

const contactOut = z.object({
  id: z.number(),
  itemId: z.number(),
  name: z.string(),
  role: z.string(),
  tier: z.number(),
  channel: z.string(),
  status: z.string(),
  notes: z.string(),
  verified: z.boolean(),
  sourceUrl: z.string(),
  origin: z.string(),
  confidence: z.string(),
});

const enrichmentOut = z.object({
  id: z.number(),
  itemId: z.number(),
  kind: z.string(),
  title: z.string(),
  subtitle: z.string(),
  detail: z.string(),
  url: z.string(),
  meta: z.string(),
  verified: z.boolean(),
  confidence: z.string(),
});

const draftOut = z.object({
  id: z.number(),
  itemId: z.number(),
  contactId: z.number().nullable(),
  angle: z.string(),
  body: z.string(),
  createdAt: z.string(),
});

const itemOut = z.object({
  id: z.number(),
  name: z.string(),
  detail: z.string(),
  url: z.string(),
  location: z.string(),
  status: z.string(),
  notes: z.string(),
  digStatus: z.string(),
  digCheckedAt: z.string(),
  digError: z.string(),
  score: z.number(),
  coverage: z.number(),
  keywordHits: z.array(z.string()),
  scores: z.array(z.object({ signalId: z.number(), value: z.number() })),
  contacts: z.array(contactOut),
  enrichments: z.array(enrichmentOut),
  drafts: z.array(draftOut),
});

const dashboardSummary = z.object({
  id: z.number(),
  name: z.string(),
  category: z.string(),
  itemLabel: z.string(),
  purpose: z.string(),
  keywords: z.array(z.string()),
  autoFillEnabled: z.boolean(),
  hasAutoFilled: z.boolean(),
  digKind: z.string(),
  digLabel: z.string(),
  advancedEnabled: z.boolean(),
  visibility: z.string(),
  itemCount: z.number(),
  contactCount: z.number(),
  enrichmentCount: z.number(),
  topScore: z.number(),
  updatedAt: z.string(),
});

const okResponse = z.object({ ok: z.literal(true) });
type Ok = z.infer<typeof okResponse>;

function parseKeywords(raw: string): string[] {
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function computeScore(
  scores: { signalId: number; value: number }[],
  sigs: { id: number; weight: number }[],
): { score: number; coverage: number } {
  if (sigs.length === 0) return { score: 0, coverage: 0 };
  const byId = new Map(scores.map((s) => [s.signalId, s.value]));
  let weighted = 0;
  let weightSum = 0;
  let covered = 0;
  for (const sig of sigs) {
    const v = byId.get(sig.id);
    if (v !== undefined) {
      covered += 1;
      weighted += (v / 5) * sig.weight;
      weightSum += sig.weight;
    }
  }
  return {
    score: weightSum > 0 ? Math.round((weighted / weightSum) * 100) : 0,
    coverage: Math.round((covered / sigs.length) * 100),
  };
}

function keywordHitsFor(
  item: { name: string; detail: string; location: string; notes: string },
  keywords: string[],
): string[] {
  const hay = `${item.name} ${item.detail} ${item.location} ${item.notes}`.toLowerCase();
  return keywords.filter((k) => k.trim() !== "" && hay.includes(k.toLowerCase()));
}

async function loadDashboardFull(ctx: Ctx, dashboardId: number) {
  const db = ctx.db<typeof schema>();
  const dashRows = await db
    .select()
    .from(schema.dashboards)
    .where(eq(schema.dashboards.id, dashboardId))
    .limit(1);
  const dash = dashRows[0];
  if (!dash) return null;

  const sigs = await db
    .select()
    .from(schema.signals)
    .where(eq(schema.signals.dashboardId, dashboardId))
    .orderBy(asc(schema.signals.position), asc(schema.signals.id));

  const itemRows = await db
    .select()
    .from(schema.items)
    .where(eq(schema.items.dashboardId, dashboardId))
    .orderBy(desc(schema.items.id));

  const itemIds = itemRows.map((i) => i.id);
  const scoreRows =
    itemIds.length > 0
      ? await db.select().from(schema.itemScores).where(inArray(schema.itemScores.itemId, itemIds))
      : [];
  const contactRows =
    itemIds.length > 0
      ? await db.select().from(schema.contacts).where(inArray(schema.contacts.itemId, itemIds)).orderBy(asc(schema.contacts.tier), asc(schema.contacts.id))
      : [];
  const draftRows =
    itemIds.length > 0
      ? await db.select().from(schema.drafts).where(inArray(schema.drafts.itemId, itemIds)).orderBy(desc(schema.drafts.id))
      : [];
  const enrichmentRows =
    itemIds.length > 0
      ? await db.select().from(schema.enrichments).where(inArray(schema.enrichments.itemId, itemIds)).orderBy(asc(schema.enrichments.position), asc(schema.enrichments.id))
      : [];

  const keywords = parseKeywords(dash.keywords);
  const items = itemRows.map((it) => {
    const sc = scoreRows
      .filter((s) => s.itemId === it.id)
      .map((s) => ({ signalId: s.signalId, value: s.value }));
    const { score, coverage } = computeScore(sc, sigs);
    return {
      id: it.id,
      name: it.name,
      detail: it.detail,
      url: it.url,
      location: it.location,
      status: it.status,
      notes: it.notes,
      digStatus: it.digStatus ?? "idle",
      digCheckedAt: it.digCheckedAt ? it.digCheckedAt.toISOString() : "",
      digError: it.digError ?? "",
      score,
      coverage,
      keywordHits: keywordHitsFor(it, keywords),
      scores: sc,
      contacts: contactRows
        .filter((c) => c.itemId === it.id)
        .map((c) => ({
          id: c.id,
          itemId: c.itemId,
          name: c.name,
          role: c.role,
          tier: c.tier,
          channel: c.channel,
          status: c.status,
          notes: c.notes,
          verified: c.verified === 1,
          sourceUrl: c.sourceUrl ?? "",
          origin: c.origin ?? "manual",
          confidence: (c as { confidence?: string }).confidence ?? "medium",
        })),
      enrichments: enrichmentRows
        .filter((e) => e.itemId === it.id)
        .map((e) => ({
          id: e.id,
          itemId: e.itemId,
          kind: e.kind,
          title: e.title,
          subtitle: e.subtitle,
          detail: e.detail,
          url: e.url,
          meta: e.meta,
          verified: e.verified === 1,
          confidence: (e as { confidence?: string }).confidence ?? "medium",
        })),
      drafts: draftRows
        .filter((d) => d.itemId === it.id)
        .map((d) => ({
          id: d.id,
          itemId: d.itemId,
          contactId: d.contactId,
          angle: d.angle,
          body: d.body,
          createdAt: d.createdAt.toISOString(),
        })),
    };
  });
  items.sort((a, b) => b.score - a.score || b.id - a.id);

  const fallbackDig = digForCategory(dash.category);
  return {
    dashboard: {
      id: dash.id,
      name: dash.name,
      category: dash.category,
      itemLabel: dash.itemLabel,
      purpose: dash.purpose,
      keywords,
      autoFillEnabled: dash.autoFillEnabled === 1,
      hasAutoFilled: dash.hasAutoFilled === 1,
      digKind: dash.digKind || fallbackDig.digKind,
      digLabel: dash.digLabel || fallbackDig.digLabel,
      advancedEnabled: (dash as { advancedEnabled?: number }).advancedEnabled === 1,
      visibility: (dash as { visibility?: string }).visibility === "sample" ? "sample" : "private",
      createdAt: dash.createdAt.toISOString(),
      updatedAt: dash.updatedAt.toISOString(),
    },
    signals: sigs.map((s) => ({
      id: s.id,
      name: s.name,
      description: s.description,
      weight: s.weight,
      position: s.position,
    })),
    items,
  };
}

const fullResponse = z.object({
  dashboard: z.object({
    id: z.number(),
    name: z.string(),
    category: z.string(),
    itemLabel: z.string(),
    purpose: z.string(),
    keywords: z.array(z.string()),
    autoFillEnabled: z.boolean(),
    hasAutoFilled: z.boolean(),
    digKind: z.string(),
    digLabel: z.string(),
    advancedEnabled: z.boolean(),
    visibility: z.string(),
    createdAt: z.string(),
    updatedAt: z.string(),
  }),
  signals: z.array(signalOut),
  items: z.array(itemOut),
});

async function touchDashboard(ctx: Ctx, dashboardId: number) {
  const db = ctx.db<typeof schema>();
  await db
    .update(schema.dashboards)
    .set({ updatedAt: new Date() })
    .where(eq(schema.dashboards.id, dashboardId));
}

export const Actions = {
  listDashboards: defineAction({
    description: "Lists all of the user's personal dashboards with item counts and top score.",
    request: z.object({}),
    response: z.object({ dashboards: z.array(dashboardSummary) }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.dashboards)
        .orderBy(desc(schema.dashboards.updatedAt));
      const out: z.infer<typeof dashboardSummary>[] = [];
      for (const d of rows) {
        const full = await loadDashboardFull(ctx, d.id);
        const items = full?.items ?? [];
        const fb = digForCategory(d.category);
        out.push({
          id: d.id,
          name: d.name,
          category: d.category,
          itemLabel: d.itemLabel,
          purpose: d.purpose,
          keywords: parseKeywords(d.keywords),
          autoFillEnabled: d.autoFillEnabled === 1,
          hasAutoFilled: d.hasAutoFilled === 1,
          digKind: d.digKind || fb.digKind,
          digLabel: d.digLabel || fb.digLabel,
          advancedEnabled: (d as { advancedEnabled?: number }).advancedEnabled === 1,
          visibility: (d as { visibility?: string }).visibility === "sample" ? "sample" : "private",
          itemCount: items.length,
          contactCount: items.reduce((n, i) => n + i.contacts.length, 0),
          enrichmentCount: items.reduce((n, i) => n + i.enrichments.length + i.contacts.length, 0),
          topScore: items.length > 0 ? Math.max(...items.map((i) => i.score)) : 0,
          updatedAt: d.updatedAt.toISOString(),
        });
      }
      return { dashboards: out };
    },
  }),

  getDashboard: defineAction({
    description: "Returns one dashboard with its signals, scored items, contacts, and saved drafts.",
    request: z.object({ id: z.number().int().positive() }),
    response: fullResponse,
    async handler(ctx, args): Promise<z.infer<typeof fullResponse>> {
      const full = await loadDashboardFull(ctx, args.id);
      if (!full) throw new Error("Dashboard not found.");
      return full;
    },
  }),

  listSampleDashboards: defineAction({
    description: "Lists only sample dashboards for the public read-only gallery, with item counts and top score. Private dashboards are never included.",
    request: z.object({}),
    response: z.object({ dashboards: z.array(dashboardSummary) }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.dashboards)
        .where(eq(schema.dashboards.visibility, "sample"))
        .orderBy(desc(schema.dashboards.updatedAt));
      const out: z.infer<typeof dashboardSummary>[] = [];
      for (const d of rows) {
        const full = await loadDashboardFull(ctx, d.id);
        const items = full?.items ?? [];
        const fb = digForCategory(d.category);
        out.push({
          id: d.id,
          name: d.name,
          category: d.category,
          itemLabel: d.itemLabel,
          purpose: d.purpose,
          keywords: parseKeywords(d.keywords),
          autoFillEnabled: d.autoFillEnabled === 1,
          hasAutoFilled: d.hasAutoFilled === 1,
          digKind: d.digKind || fb.digKind,
          digLabel: d.digLabel || fb.digLabel,
          advancedEnabled: (d as { advancedEnabled?: number }).advancedEnabled === 1,
          visibility: "sample",
          itemCount: items.length,
          contactCount: items.reduce((n, i) => n + i.contacts.length, 0),
          enrichmentCount: items.reduce((n, i) => n + i.enrichments.length + i.contacts.length, 0),
          topScore: items.length > 0 ? Math.max(...items.map((i) => i.score)) : 0,
          updatedAt: d.updatedAt.toISOString(),
        });
      }
      return { dashboards: out };
    },
  }),

  getSampleDashboard: defineAction({
    description: "Returns one sample dashboard read-only for the public gallery. Fails if the dashboard is private or does not exist, so private dashboards cannot be reached from the gallery.",
    request: z.object({ id: z.number().int().positive() }),
    response: fullResponse,
    async handler(ctx, args): Promise<z.infer<typeof fullResponse>> {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.dashboards).where(eq(schema.dashboards.id, args.id)).limit(1);
      const dash = rows[0];
      if (!dash || (dash as { visibility?: string }).visibility !== "sample") {
        throw new Error("Sample dashboard not found.");
      }
      const full = await loadDashboardFull(ctx, args.id);
      if (!full) throw new Error("Sample dashboard not found.");
      return full;
    },
  }),

  setVisibility: defineAction({
    description: "Switches a dashboard between sample (shown in the public read-only gallery) and private (only in Your dashboards). New dashboards start private.",
    request: z.object({ id: z.number().int().positive(), visibility: z.enum(["sample", "private"]) }),
    response: okResponse,
    async handler(ctx, args): Promise<Ok> {
      const db = ctx.db<typeof schema>();
      await db.update(schema.dashboards).set({ visibility: args.visibility, updatedAt: new Date() }).where(eq(schema.dashboards.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  suggestSetup: defineAction({
    description:
      "Suggests an item label, keywords, and weighted signals for a new dashboard, based on what the user wants to track.",
    request: z.object({
      category: z.string().trim().min(1).max(60),
      purpose: z.string().trim().max(400).default(""),
    }),
    response: z.object({
      itemLabel: z.string(),
      keywords: z.array(z.string()),
      signals: z.array(
        z.object({ name: z.string(), description: z.string(), weight: z.number() }),
      ),
    }),
    async handler(ctx, args) {
      const result = await ctx.inference.complete(
        `Someone is setting up a personal tracking dashboard.\nCategory: ${args.category}\nWhat they want to track, in their words: ${args.purpose || "(not specified)"}\n\nSuggest a practical setup for tracking this online: a short singular label for the things being tracked (for example "Company", "Role", "Product"), 6 to 10 concrete search keywords or phrases they would actually use, and 4 to 6 signals worth scoring each candidate against. Each signal needs a short name, a one-sentence description of what a strong match looks like, and a weight from 1 (nice to have) to 5 (decisive). Ground everything in the category and purpose given; do not invent specific real companies, people, prices, or listings.`,
        {
          schema: z.object({
            itemLabel: z.string().min(1).max(30),
            keywords: z.array(z.string().min(1).max(60)).min(3).max(12),
            signals: z
              .array(
                z.object({
                  name: z.string().min(1).max(60),
                  description: z.string().max(200),
                  weight: z.number().int().min(1).max(5),
                }),
              )
              .min(3)
              .max(8),
          }),
        },
      );
      return result;
    },
  }),

  createDashboard: defineAction({
    description: "Creates a dashboard from the setup wizard: name, category, keywords, and weighted signals. Auto-fill is on by default so the dashboard fills its first 10 on open.",
    request: z.object({
      name: z.string().trim().min(1).max(90),
      category: z.string().trim().min(1).max(60),
      itemLabel: z.string().trim().min(1).max(30),
      purpose: z.string().trim().max(400).default(""),
      keywords: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
      signals: z.array(signalInput).min(1).max(10),
      autoFillEnabled: z.boolean().default(true),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const dig = digForCategory(args.category);
      const inserted = await db
        .insert(schema.dashboards)
        .values({
          name: args.name,
          category: args.category,
          itemLabel: args.itemLabel,
          purpose: args.purpose,
          keywords: JSON.stringify(args.keywords),
          autoFillEnabled: args.autoFillEnabled ? 1 : 0,
          hasAutoFilled: 0,
          digKind: dig.digKind,
          digLabel: dig.digLabel,
          visibility: "private",
        })
        .returning({ id: schema.dashboards.id });
      const dash = inserted[0];
      if (!dash) throw new Error("Could not create the dashboard.");
      for (let i = 0; i < args.signals.length; i++) {
        const s = args.signals[i];
        if (!s) continue;
        await db.insert(schema.signals).values({
          dashboardId: dash.id,
          name: s.name,
          description: s.description,
          weight: s.weight,
          position: i,
        });
      }
      ctx.invalidateQueries();
      return { id: dash.id };
    },
  }),

  updateDashboard: defineAction({
    description: "Edits a dashboard's name, purpose, item label, keyword list, auto-fill toggle, Dig deeper type, or visibility (sample vs private).",
    request: z.object({
      id: z.number().int().positive(),
      name: z.string().trim().min(1).max(90).optional(),
      purpose: z.string().trim().max(400).optional(),
      itemLabel: z.string().trim().min(1).max(30).optional(),
      keywords: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
      autoFillEnabled: z.boolean().optional(),
      digKind: z.string().trim().max(30).optional(),
      digLabel: z.string().trim().max(40).optional(),
      category: z.string().trim().max(60).optional(),
      visibility: z.enum(["sample", "private"]).optional(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<Ok> {
      const db = ctx.db<typeof schema>();
      const patch: Partial<{
        name: string;
        purpose: string;
        itemLabel: string;
        keywords: string;
        category: string;
        autoFillEnabled: number;
        digKind: string;
        digLabel: string;
        visibility: "sample" | "private";
        updatedAt: Date;
      }> = { updatedAt: new Date() };
      if (args.name !== undefined) patch.name = args.name;
      if (args.purpose !== undefined) patch.purpose = args.purpose;
      if (args.itemLabel !== undefined) patch.itemLabel = args.itemLabel;
      if (args.keywords !== undefined) patch.keywords = JSON.stringify(args.keywords);
      if (args.autoFillEnabled !== undefined) patch.autoFillEnabled = args.autoFillEnabled ? 1 : 0;
      if (args.digKind !== undefined) patch.digKind = args.digKind;
      if (args.digLabel !== undefined) patch.digLabel = args.digLabel;
      if (args.visibility !== undefined) patch.visibility = args.visibility;
      if (args.category !== undefined) {
        patch.category = args.category;
        if (args.digKind === undefined) {
          const dig = digForCategory(args.category);
          patch.digKind = dig.digKind;
          patch.digLabel = dig.digLabel;
        }
      }
      await db.update(schema.dashboards).set(patch).where(eq(schema.dashboards.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setAutoFill: defineAction({
    description: "Turns automatic first-fill on or off for a dashboard. When on, a never-filled empty dashboard fills its first 10 on open.",
    request: z.object({ id: z.number().int().positive(), enabled: z.boolean() }),
    response: okResponse,
    async handler(ctx, args): Promise<Ok> {
      const db = ctx.db<typeof schema>();
      await db.update(schema.dashboards).set({ autoFillEnabled: args.enabled ? 1 : 0, updatedAt: new Date() }).where(eq(schema.dashboards.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setAdvancedMode: defineAction({
    description: "Turns Advanced Mode on or off for a dashboard. Standard mode behaviour is unchanged when off.",
    request: z.object({ id: z.number().int().positive(), enabled: z.boolean() }),
    response: okResponse,
    async handler(ctx, args): Promise<Ok> {
      const db = ctx.db<typeof schema>();
      await db.update(schema.dashboards).set({ advancedEnabled: args.enabled ? 1 : 0, updatedAt: new Date() }).where(eq(schema.dashboards.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  getAdvancedData: defineAction({
    description: "Returns Advanced Mode data for a dashboard: weight history, review queue, and confidence summary.",
    request: z.object({ dashboardId: z.number().int().positive() }),
    response: z.object({
      history: z.array(z.object({ id: z.number(), signalId: z.number(), signalName: z.string(), oldWeight: z.number(), newWeight: z.number(), createdAt: z.string() })),
      reviewQueue: z.array(z.object({ id: z.number(), itemId: z.number(), itemName: z.string(), reason: z.string(), detail: z.string(), status: z.string(), createdAt: z.string() })),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      // Ensure baseline history exists
      const existingHist = await db.select().from(schema.signalWeightHistory).where(eq(schema.signalWeightHistory.dashboardId, args.dashboardId)).limit(1);
      if (existingHist.length === 0) {
        const sigs = await db.select().from(schema.signals).where(eq(schema.signals.dashboardId, args.dashboardId));
        for (const s of sigs) {
          await db.insert(schema.signalWeightHistory).values({ dashboardId: args.dashboardId, signalId: s.id, signalName: s.name, oldWeight: s.weight, newWeight: s.weight });
        }
      }
      const hist = await db.select().from(schema.signalWeightHistory).where(eq(schema.signalWeightHistory.dashboardId, args.dashboardId)).orderBy(desc(schema.signalWeightHistory.id));
      const queue = await db.select().from(schema.reviewQueue).where(eq(schema.reviewQueue.dashboardId, args.dashboardId)).orderBy(desc(schema.reviewQueue.id));
      const itemRows = await db.select({ id: schema.items.id, name: schema.items.name }).from(schema.items).where(eq(schema.items.dashboardId, args.dashboardId));
      const nameById = new Map(itemRows.map((r) => [r.id, r.name]));
      return {
        history: hist.map((h) => ({ id: h.id, signalId: h.signalId, signalName: h.signalName, oldWeight: h.oldWeight, newWeight: h.newWeight, createdAt: h.createdAt.toISOString() })),
        reviewQueue: queue.map((q) => ({ id: q.id, itemId: q.itemId, itemName: nameById.get(q.itemId) ?? "Item", reason: q.reason, detail: q.detail, status: q.status, createdAt: q.createdAt.toISOString() })),
      };
    },
  }),

  addToReviewQueue: defineAction({
    description: "Adds an item to the Advanced Mode review queue with a disagreement reason.",
    request: z.object({ dashboardId: z.number().int().positive(), itemId: z.number().int().positive(), reason: z.string().trim().min(1).max(120), detail: z.string().trim().max(600).default("") }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const existing = await db.select().from(schema.reviewQueue).where(eq(schema.reviewQueue.dashboardId, args.dashboardId));
      const dup = existing.find((r) => r.itemId === args.itemId && r.reason === args.reason && r.status === "queued");
      if (dup) return { id: dup.id };
      const inserted = await db.insert(schema.reviewQueue).values({ dashboardId: args.dashboardId, itemId: args.itemId, reason: args.reason, detail: args.detail, status: "queued" }).returning({ id: schema.reviewQueue.id });
      const row = inserted[0];
      if (!row) throw new Error("Could not queue for review.");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  updateReviewQueue: defineAction({
    description: "Dismisses or resolves a review queue entry.",
    request: z.object({ id: z.number().int().positive(), dashboardId: z.number().int().positive(), status: z.enum(["queued", "dismissed", "resolved"]) }),
    response: okResponse,
    async handler(ctx, args): Promise<Ok> {
      const db = ctx.db<typeof schema>();
      await db.update(schema.reviewQueue).set({ status: args.status }).where(eq(schema.reviewQueue.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setEvidenceConfidence: defineAction({
    description: "Sets confidence (high/medium/low) on an evidence item — a contact or an enrichment.",
    request: z.object({ dashboardId: z.number().int().positive(), kind: z.enum(["contact", "enrichment"]), id: z.number().int().positive(), confidence: z.enum(["high", "medium", "low"]) }),
    response: okResponse,
    async handler(ctx, args): Promise<Ok> {
      const db = ctx.db<typeof schema>();
      if (args.kind === "contact") {
        await db.update(schema.contacts).set({ confidence: args.confidence }).where(eq(schema.contacts.id, args.id));
      } else {
        await db.update(schema.enrichments).set({ confidence: args.confidence }).where(eq(schema.enrichments.id, args.id));
      }
      await touchDashboard(ctx, args.dashboardId);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  suggestMissingCriteria: defineAction({
    description: "Devil's advocate: suggests criteria the user has not defined, derived from the items in this dashboard.",
    request: z.object({ dashboardId: z.number().int().positive() }),
    response: z.object({ suggestions: z.array(z.object({ name: z.string(), description: z.string(), weight: z.number(), rationale: z.string() })) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const dashRows = await db.select().from(schema.dashboards).where(eq(schema.dashboards.id, args.dashboardId)).limit(1);
      const dash = dashRows[0];
      if (!dash) throw new Error("Dashboard not found.");
      const sigs = await db.select().from(schema.signals).where(eq(schema.signals.dashboardId, args.dashboardId));
      const items = await db.select().from(schema.items).where(eq(schema.items.dashboardId, args.dashboardId)).limit(30);
      const itemLines = items.map((it) => `- ${it.name}${it.detail ? ` — ${it.detail}` : ""}${it.notes ? `: ${it.notes.slice(0, 220)}` : ""}`).join("\n") || "(no items yet)";
      const existingNames = sigs.map((s) => s.name).join(", ") || "(none)";
      const result = await ctx.inference.complete(
        `You are the devil's advocate for a personal tracking dashboard. Look for blind spots — useful criteria the owner has NOT defined yet.\n\nDashboard: "${dash.name}" (${dash.category}) — purpose: ${dash.purpose || "(not specified)"}. Each item is a "${dash.itemLabel}".\nExisting signals (do NOT repeat these or near-synonyms): ${existingNames}\n\nItems currently tracked:\n${itemLines}\n\nSuggest 3 to 4 NEW signals that would change how these items rank if they were scored — criteria a thoughtful sceptic would ask about (risk, effort, reversibility, timing risk, hidden cost, credibility of source, diversity, long-term fit — only where they genuinely apply to these items). Each needs: name (2-4 words), description (one sentence: what a strong match looks like), weight 1-5 (how decisive it should be), rationale (one sentence grounded in the items above: why this dashboard needs it). Do not invent facts about specific items beyond what is listed.`,
        { schema: z.object({ suggestions: z.array(z.object({ name: z.string().min(1).max(60), description: z.string().max(220), weight: z.number().int().min(1).max(5), rationale: z.string().max(300) })).min(1).max(4) }) },
      );
      return result;
    },
  }),

  deleteDashboard: defineAction({
    description: "Deletes a dashboard and all of its signals, items, scores, contacts, and drafts.",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<Ok> {
      const db = ctx.db<typeof schema>();
      const itemRows = await db
        .select({ id: schema.items.id })
        .from(schema.items)
        .where(eq(schema.items.dashboardId, args.id));
      const itemIds = itemRows.map((r) => r.id);
      if (itemIds.length > 0) {
        await db.delete(schema.itemScores).where(inArray(schema.itemScores.itemId, itemIds));
        await db.delete(schema.contacts).where(inArray(schema.contacts.itemId, itemIds));
        await db.delete(schema.enrichments).where(inArray(schema.enrichments.itemId, itemIds));
        await db.delete(schema.drafts).where(inArray(schema.drafts.itemId, itemIds));
        await db.delete(schema.items).where(inArray(schema.items.id, itemIds));
      }
      await db.delete(schema.reviewQueue).where(eq(schema.reviewQueue.dashboardId, args.id));
      await db.delete(schema.signalWeightHistory).where(eq(schema.signalWeightHistory.dashboardId, args.id));
      await db.delete(schema.signals).where(eq(schema.signals.dashboardId, args.id));
      await db.delete(schema.dashboards).where(eq(schema.dashboards.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  addSignal: defineAction({
    description: "Adds a scoring signal to a dashboard.",
    request: z.object({
      dashboardId: z.number().int().positive(),
      name: z.string().trim().min(1).max(80),
      description: z.string().trim().max(240).default(""),
      weight: z.number().int().min(1).max(5).default(3),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const existing = await db
        .select({ id: schema.signals.id })
        .from(schema.signals)
        .where(eq(schema.signals.dashboardId, args.dashboardId));
      const inserted = await db
        .insert(schema.signals)
        .values({
          dashboardId: args.dashboardId,
          name: args.name,
          description: args.description,
          weight: args.weight,
          position: existing.length,
        })
        .returning({ id: schema.signals.id });
      const row = inserted[0];
      if (!row) throw new Error("Could not add the signal.");
      await touchDashboard(ctx, args.dashboardId);
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  updateSignal: defineAction({
    description: "Edits a signal's name, description, or weight; scores re-weight immediately.",
    request: z.object({
      id: z.number().int().positive(),
      dashboardId: z.number().int().positive(),
      name: z.string().trim().min(1).max(80).optional(),
      description: z.string().trim().max(240).optional(),
      weight: z.number().int().min(1).max(5).optional(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<Ok> {
      const db = ctx.db<typeof schema>();
      const patch: Partial<{ name: string; description: string; weight: number }> = {};
      if (args.name !== undefined) patch.name = args.name;
      if (args.description !== undefined) patch.description = args.description;
      if (args.weight !== undefined) patch.weight = args.weight;
      if (Object.keys(patch).length > 0) {
        // Log weight drift for Advanced Mode timeline
        if (args.weight !== undefined) {
          const cur = await db.select().from(schema.signals).where(eq(schema.signals.id, args.id)).limit(1);
          const curRow = cur[0];
          if (curRow && curRow.weight !== args.weight) {
            await db.insert(schema.signalWeightHistory).values({ dashboardId: args.dashboardId, signalId: args.id, signalName: curRow.name, oldWeight: curRow.weight, newWeight: args.weight });
          }
        }
        await db.update(schema.signals).set(patch).where(eq(schema.signals.id, args.id));
      }
      await touchDashboard(ctx, args.dashboardId);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteSignal: defineAction({
    description: "Removes a signal from a dashboard, along with its per-item scores.",
    request: z.object({
      id: z.number().int().positive(),
      dashboardId: z.number().int().positive(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<Ok> {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.itemScores).where(eq(schema.itemScores.signalId, args.id));
      await db.delete(schema.signals).where(eq(schema.signals.id, args.id));
      await touchDashboard(ctx, args.dashboardId);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  addItem: defineAction({
    description: "Adds an item to a dashboard with optional per-signal scores from 0 to 5.",
    request: z.object({
      dashboardId: z.number().int().positive(),
      name: z.string().trim().min(1).max(120),
      detail: z.string().trim().max(200).default(""),
      url: z.string().trim().max(500).default(""),
      location: z.string().trim().max(120).default(""),
      notes: z.string().trim().max(1000).default(""),
      scores: z
        .array(
          z.object({
            signalId: z.number().int().positive(),
            value: z.number().int().min(0).max(5),
          }),
        )
        .max(12)
        .default([]),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const inserted = await db
        .insert(schema.items)
        .values({
          dashboardId: args.dashboardId,
          name: args.name,
          detail: args.detail,
          url: args.url,
          location: args.location,
          notes: args.notes,
        })
        .returning({ id: schema.items.id });
      const row = inserted[0];
      if (!row) throw new Error("Could not add the item.");
      for (const s of args.scores) {
        if (s.value <= 0) continue;
        await db.insert(schema.itemScores).values({
          itemId: row.id,
          signalId: s.signalId,
          value: s.value,
        });
      }
      await touchDashboard(ctx, args.dashboardId);
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  updateItem: defineAction({
    description: "Edits an item's fields or moves it along the status pipeline.",
    request: z.object({
      id: z.number().int().positive(),
      dashboardId: z.number().int().positive(),
      name: z.string().trim().min(1).max(120).optional(),
      detail: z.string().trim().max(200).optional(),
      url: z.string().trim().max(500).optional(),
      location: z.string().trim().max(120).optional(),
      notes: z.string().trim().max(1000).optional(),
      status: z
        .enum(["watching", "shortlisted", "contacted", "replied", "done", "passed"])
        .optional(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<Ok> {
      const db = ctx.db<typeof schema>();
      const patch: Partial<{
        name: string;
        detail: string;
        url: string;
        location: string;
        notes: string;
        status: "watching" | "shortlisted" | "contacted" | "replied" | "done" | "passed";
      }> = {};
      if (args.name !== undefined) patch.name = args.name;
      if (args.detail !== undefined) patch.detail = args.detail;
      if (args.url !== undefined) patch.url = args.url;
      if (args.location !== undefined) patch.location = args.location;
      if (args.notes !== undefined) patch.notes = args.notes;
      if (args.status !== undefined) patch.status = args.status;
      if (Object.keys(patch).length > 0) {
        await db.update(schema.items).set(patch).where(eq(schema.items.id, args.id));
      }
      await touchDashboard(ctx, args.dashboardId);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setItemScore: defineAction({
    description: "Sets one item's score (0-5) on one signal; 0 clears the rating.",
    request: z.object({
      itemId: z.number().int().positive(),
      signalId: z.number().int().positive(),
      dashboardId: z.number().int().positive(),
      value: z.number().int().min(0).max(5),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<Ok> {
      const db = ctx.db<typeof schema>();
      const existing = await db
        .select()
        .from(schema.itemScores)
        .where(eq(schema.itemScores.itemId, args.itemId));
      const row = existing.find((r) => r.signalId === args.signalId);
      if (args.value === 0) {
        if (row) await db.delete(schema.itemScores).where(eq(schema.itemScores.id, row.id));
      } else if (row) {
        await db
          .update(schema.itemScores)
          .set({ value: args.value })
          .where(eq(schema.itemScores.id, row.id));
      } else {
        await db.insert(schema.itemScores).values({
          itemId: args.itemId,
          signalId: args.signalId,
          value: args.value,
        });
      }
      await touchDashboard(ctx, args.dashboardId);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteItem: defineAction({
    description: "Deletes an item with its scores, contacts, enrichments, and drafts.",
    request: z.object({
      id: z.number().int().positive(),
      dashboardId: z.number().int().positive(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<Ok> {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.itemScores).where(eq(schema.itemScores.itemId, args.id));
      await db.delete(schema.contacts).where(eq(schema.contacts.itemId, args.id));
      await db.delete(schema.enrichments).where(eq(schema.enrichments.itemId, args.id));
      await db.delete(schema.drafts).where(eq(schema.drafts.itemId, args.id));
      await db.delete(schema.reviewQueue).where(eq(schema.reviewQueue.itemId, args.id));
      await db.delete(schema.items).where(eq(schema.items.id, args.id));
      await touchDashboard(ctx, args.dashboardId);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  addContact: defineAction({
    description: "Adds an outreach contact to an item, with a tier (1 = best path in).",
    request: z.object({
      itemId: z.number().int().positive(),
      dashboardId: z.number().int().positive(),
      name: z.string().trim().min(1).max(120),
      role: z.string().trim().max(120).default(""),
      tier: z.number().int().min(1).max(3).default(2),
      channel: z.string().trim().min(1).max(40).default("LinkedIn"),
      notes: z.string().trim().max(500).default(""),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const inserted = await db
        .insert(schema.contacts)
        .values({
          itemId: args.itemId,
          name: args.name,
          role: args.role,
          tier: args.tier,
          channel: args.channel,
          notes: args.notes,
        })
        .returning({ id: schema.contacts.id });
      const row = inserted[0];
      if (!row) throw new Error("Could not add the contact.");
      await touchDashboard(ctx, args.dashboardId);
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  updateContact: defineAction({
    description: "Updates a contact's outreach status, tier, or notes.",
    request: z.object({
      id: z.number().int().positive(),
      dashboardId: z.number().int().positive(),
      status: z.enum(["not-contacted", "drafted", "sent", "replied"]).optional(),
      tier: z.number().int().min(1).max(3).optional(),
      notes: z.string().trim().max(500).optional(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<Ok> {
      const db = ctx.db<typeof schema>();
      const patch: Partial<{
        status: "not-contacted" | "drafted" | "sent" | "replied";
        tier: number;
        notes: string;
      }> = {};
      if (args.status !== undefined) patch.status = args.status;
      if (args.tier !== undefined) patch.tier = args.tier;
      if (args.notes !== undefined) patch.notes = args.notes;
      if (Object.keys(patch).length > 0) {
        await db.update(schema.contacts).set(patch).where(eq(schema.contacts.id, args.id));
      }
      await touchDashboard(ctx, args.dashboardId);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteContact: defineAction({
    description: "Removes a contact from an item.",
    request: z.object({
      id: z.number().int().positive(),
      dashboardId: z.number().int().positive(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<Ok> {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.contacts).where(eq(schema.contacts.id, args.id));
      await touchDashboard(ctx, args.dashboardId);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  enrichItem: defineAction({
    description: "Dig deeper on one item: searches the web for its typed secondary results (Contacts, Offers, Practicals, Provider detail, or Sources depending on the dashboard), caches 3-5 results, and returns the count. First-open only unless force is set; never sends any message.",
    request: z.object({
      itemId: z.number().int().positive(),
      dashboardId: z.number().int().positive(),
      force: z.boolean().default(false),
    }),
    response: z.object({ status: z.string(), count: z.number(), digKind: z.string(), digLabel: z.string(), message: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const itemRows = await db.select().from(schema.items).where(eq(schema.items.id, args.itemId)).limit(1);
      const item = itemRows[0];
      if (!item) throw new Error("Item not found.");
      const dashRows = await db.select().from(schema.dashboards).where(eq(schema.dashboards.id, args.dashboardId)).limit(1);
      const dash = dashRows[0];
      if (!dash) throw new Error("Dashboard not found.");
      const fb = digForCategory(dash.category);
      const digKind = dash.digKind || fb.digKind;
      const digLabel = dash.digLabel || fb.digLabel;

      if (!args.force && (item.digStatus === "done" || item.digStatus === "empty")) {
        const existingContacts = await db.select({ id: schema.contacts.id }).from(schema.contacts).where(eq(schema.contacts.itemId, args.itemId));
        const existingEnr = await db.select({ id: schema.enrichments.id }).from(schema.enrichments).where(eq(schema.enrichments.itemId, args.itemId));
        return { status: item.digStatus, count: existingContacts.length + existingEnr.length, digKind, digLabel, message: "Already dug — showing cached results." };
      }

      // Re-run: clear previous auto results only, keep manual contacts.
      if (args.force) {
        await db.delete(schema.enrichments).where(eq(schema.enrichments.itemId, args.itemId));
        const autoContacts = await db.select({ id: schema.contacts.id }).from(schema.contacts).where(eq(schema.contacts.itemId, args.itemId));
        // origin column distinguishes auto vs manual; delete auto in JS filter via full rows
        const allContacts = await db.select().from(schema.contacts).where(eq(schema.contacts.itemId, args.itemId));
        for (const c of allContacts) {
          if (c.origin === "auto") await db.delete(schema.contacts).where(eq(schema.contacts.id, c.id));
        }
        void autoContacts;
      }

      const setStatus = async (status: string, error = "") => {
        await db.update(schema.items).set({ digStatus: status, digError: error, digCheckedAt: new Date() }).where(eq(schema.items.id, args.itemId));
      };

      try {
        const queries = buildDigQueries(item, dash, digKind);
        type Found = { title: string; url: string; snippet: string; source: string; published: string };
        const byUrl = new Map<string, Found>();
        const settled = await Promise.allSettled(queries.map((q) => ctx.tool.web_search(q)));
        for (const s of settled) {
          if (s.status !== "fulfilled") continue;
          for (const r of s.value.content?.results ?? []) {
            if (!r.url || byUrl.has(r.url)) continue;
            byUrl.set(r.url, { title: r.title, url: r.url, snippet: (r.snippet ?? "").slice(0, 900), source: r.source ?? "", published: r.published_at ?? "" });
          }
        }
        const found = [...byUrl.values()].slice(0, 40);
        if (found.length === 0) {
          await setStatus("empty");
          ctx.invalidateQueries();
          return { status: "empty", count: 0, digKind, digLabel, message: `No ${digLabel.toLowerCase()} found in search for this one yet — try Re-run later.` };
        }
        const validUrls = new Set(found.map((f) => f.url));
        const resultLines = found.map((f, i) => `[${i + 1}] ${f.title}\nURL: ${f.url}\nSource: ${f.source || "web"}${f.published ? ` · Published: ${f.published}` : ""}\nSnippet: ${f.snippet}`).join("\n\n");

        if (digKind === "contacts") {
          const distilled = await ctx.inference.complete(
            `You are finding real people who are the way in to one tracked item. Only use the search results below — every fact and URL must come from them. Never invent a person, name, title, or LinkedIn URL.\n\nItem: "${item.name}"${item.detail ? ` — ${item.detail}` : ""}${item.location ? ` (${item.location})` : ""}\nDashboard: "${dash.name}" (${dash.category}) — ${dash.purpose || ""}\nItem link: ${item.url || "(none)"}\nNotes: ${item.notes || ""}\n\nReturn 3 to 5 people at most, best path in first. For each: name exactly as in the source, role/title exactly as in the source, tier 1 = hiring manager / decision-maker / direct team lead, 2 = recruiter / team member, 3 = adjacent / long shot, channel = LinkedIn if the source is LinkedIn else the source type, notes = one sentence grounded in the snippet, sourceUrl = the exact result URL for that person, verified = true ONLY if the source is a company page, LinkedIn profile, or official team page naming that person in that role; otherwise false (the UI will label them unverified). If no real named person appears in the results, return an empty list — do not fill it with generic inboxes.\n\nSearch results:\n${resultLines}`,
            { schema: z.object({ contacts: z.array(z.object({ name: z.string().min(1).max(120), role: z.string().max(120), tier: z.number().int().min(1).max(3), channel: z.string().max(40), notes: z.string().max(500), sourceUrl: z.string().max(500), verified: z.boolean() })).max(5) }) },
          );
          let count = 0;
          const seenNames = new Set<string>();
          const existingManual = await db.select({ name: schema.contacts.name }).from(schema.contacts).where(eq(schema.contacts.itemId, args.itemId));
          for (const n of existingManual) seenNames.add(n.name.trim().toLowerCase());
          for (const c of distilled.contacts) {
            const key = c.name.trim().toLowerCase();
            if (!key || seenNames.has(key)) continue;
            seenNames.add(key);
            const url = validUrls.has(c.sourceUrl) ? c.sourceUrl : "";
            const isVerified = c.verified && url !== "" && (url.includes("linkedin.com") || url.includes("about") || url.includes("team") || url.includes("people"));
            await db.insert(schema.contacts).values({ itemId: args.itemId, name: c.name.trim().slice(0, 120), role: c.role.trim().slice(0, 120), tier: c.tier, channel: (c.channel || "LinkedIn").slice(0, 40), notes: c.notes.trim().slice(0, 500), verified: isVerified ? 1 : 0, sourceUrl: url, origin: "auto", confidence: isVerified ? "high" : "medium" });
            count += 1;
          }
          await setStatus(count > 0 ? "done" : "empty");
          await touchDashboard(ctx, args.dashboardId);
          ctx.invalidateQueries();
          return { status: count > 0 ? "done" : "empty", count, digKind, digLabel, message: count > 0 ? `Found ${count} ${digLabel.toLowerCase()}.` : "No named contacts appeared in the sources for this one — nothing was invented to fill the gap." };
        }

        const kindGuidance: Record<string, string> = {
          offers: "Each result is an Offer: title = seller / retailer name, subtitle = price and condition if the snippet states them (else empty — never invent a price), detail = one factual line (stock, shipping, model variant), meta = price again in short form if stated else stock/condition, url = exact listing URL.",
          practicals: "Each result is a Practical: title = the practical itself (a stay, tour, guide, transport option, or ticket/hours source), subtitle = provider or place, detail = one factual line (hours, price, duration, or what it covers — only if stated), meta = short tag like 'Tickets', 'Stay', 'Tour', 'Transport', 'Hours', url = exact source URL.",
          provider: "Each result is Provider detail: title = instructor / provider / platform, subtitle = what they teach or the course variant, detail = one factual line (syllabus point, review signal, next start — only if stated), meta = price or next start if stated else format, url = exact source URL.",
          sources: "Each result is a Source: title = the source or document headline, subtitle = publisher / authority, detail = one factual line (what it confirms, its date, or how it corroborates / extends the item), meta = 'Primary', 'Corroborating', or 'Related' plus date if stated, url = exact source URL.",
        };
        const guidance = kindGuidance[digKind] ?? kindGuidance["sources"]!;
        const distilled = await ctx.inference.complete(
          `You are digging deeper on one tracked item. Only use the search results below — every fact and URL must come from them. Never invent a price, date, person, or detail that is not in a snippet.\n\nItem: "${item.name}"${item.detail ? ` — ${item.detail}` : ""}${item.location ? ` (${item.location})` : ""}\nDashboard: "${dash.name}" (${dash.category}) — ${dash.purpose || ""}\nDig type: ${digLabel}. ${guidance}\n\nReturn 3 to 5 results, most useful first. verified = true ONLY if the URL is the primary/official source for that result (retailer listing, official page, primary document); otherwise false.\n\nSearch results:\n${resultLines}`,
          { schema: z.object({ results: z.array(z.object({ title: z.string().min(1).max(160), subtitle: z.string().max(160), detail: z.string().max(400), url: z.string().max(500), meta: z.string().max(120), verified: z.boolean() })).max(5) }) },
        );
        let count = 0;
        for (let i = 0; i < distilled.results.length; i++) {
          const r = distilled.results[i];
          if (!r) continue;
          const url = validUrls.has(r.url) ? r.url : "";
          await db.insert(schema.enrichments).values({ itemId: args.itemId, kind: digKind, title: r.title.trim().slice(0, 160), subtitle: r.subtitle.trim().slice(0, 160), detail: r.detail.trim().slice(0, 400), url, meta: r.meta.trim().slice(0, 120), verified: r.verified && url !== "" ? 1 : 0, confidence: r.verified && url !== "" ? "high" : "medium", position: i });
          count += 1;
        }
        await setStatus(count > 0 ? "done" : "empty");
        await touchDashboard(ctx, args.dashboardId);
        ctx.invalidateQueries();
        return { status: count > 0 ? "done" : "empty", count, digKind, digLabel, message: count > 0 ? `Found ${count} ${digLabel.toLowerCase()}.` : `No ${digLabel.toLowerCase()} distilled from the search results.` };
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Dig deeper failed.";
        await setStatus("error", msg);
        ctx.invalidateQueries();
        return { status: "error", count: 0, digKind, digLabel, message: msg };
      }
    },
  }),

  clearItemDig: defineAction({
    description: "Clears an item's cached Dig deeper results (auto-found contacts and enrichments) so it can be dug again. Manual contacts are kept.",
    request: z.object({ itemId: z.number().int().positive(), dashboardId: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<Ok> {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.enrichments).where(eq(schema.enrichments.itemId, args.itemId));
      const all = await db.select().from(schema.contacts).where(eq(schema.contacts.itemId, args.itemId));
      for (const c of all) {
        if (c.origin === "auto") await db.delete(schema.contacts).where(eq(schema.contacts.id, c.id));
      }
      await db.update(schema.items).set({ digStatus: "idle", digError: "", digCheckedAt: null }).where(eq(schema.items.id, args.itemId));
      await touchDashboard(ctx, args.dashboardId);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteEnrichment: defineAction({
    description: "Deletes a single Dig deeper enrichment result from an item.",
    request: z.object({ id: z.number().int().positive(), dashboardId: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<Ok> {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.enrichments).where(eq(schema.enrichments.id, args.id));
      await touchDashboard(ctx, args.dashboardId);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  saveDraft: defineAction({
    description: "Saves an outreach draft (trigger-led or credibility-led) against an item and optional contact.",
    request: z.object({
      itemId: z.number().int().positive(),
      dashboardId: z.number().int().positive(),
      contactId: z.number().int().positive().nullable().default(null),
      angle: z.enum(["trigger", "credibility"]),
      body: z.string().trim().min(1).max(2000),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const inserted = await db
        .insert(schema.drafts)
        .values({
          itemId: args.itemId,
          contactId: args.contactId,
          angle: args.angle,
          body: args.body,
        })
        .returning({ id: schema.drafts.id });
      const row = inserted[0];
      if (!row) throw new Error("Could not save the draft.");
      await touchDashboard(ctx, args.dashboardId);
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  deleteDraft: defineAction({
    description: "Deletes a saved outreach draft.",
    request: z.object({
      id: z.number().int().positive(),
      dashboardId: z.number().int().positive(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<Ok> {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.drafts).where(eq(schema.drafts.id, args.id));
      await touchDashboard(ctx, args.dashboardId);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  saveDiscoveredItems: defineAction({
    description:
      "Saves researched items found by a background research task into a dashboard, deduped by name, with per-signal scores.",
    request: z.object({
      dashboardId: z.number().int().positive(),
      items: z
        .array(
          z.object({
            name: z.string().trim().min(1).max(120),
            detail: z.string().trim().max(200).default(""),
            url: z.string().trim().max(500).default(""),
            location: z.string().trim().max(120).default(""),
            notes: z.string().trim().max(1000).default(""),
            scores: z
              .array(
                z.object({
                  signalId: z.number().int().positive(),
                  value: z.number().int().min(0).max(5),
                }),
              )
              .max(12)
              .default([]),
          }),
        )
        .min(1)
        .max(20),
    }),
    response: z.object({ added: z.number(), skipped: z.number(), names: z.array(z.string()) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const existing = await db
        .select({ name: schema.items.name })
        .from(schema.items)
        .where(eq(schema.items.dashboardId, args.dashboardId));
      const seen = new Set(existing.map((r) => nameKey(r.name)));
      const validSignals = new Set(
        (
          await db
            .select({ id: schema.signals.id })
            .from(schema.signals)
            .where(eq(schema.signals.dashboardId, args.dashboardId))
        ).map((s) => s.id),
      );
      let added = 0;
      let skipped = 0;
      const names: string[] = [];
      for (const it of args.items) {
        const key = nameKey(it.name);
        if (seen.has(key)) {
          skipped += 1;
          continue;
        }
        seen.add(key);
        const inserted = await db
          .insert(schema.items)
          .values({
            dashboardId: args.dashboardId,
            name: it.name,
            detail: it.detail,
            url: it.url,
            location: it.location,
            notes: it.notes,
          })
          .returning({ id: schema.items.id });
        const row = inserted[0];
        if (!row) {
          skipped += 1;
          continue;
        }
        for (const s of it.scores) {
          if (s.value <= 0 || !validSignals.has(s.signalId)) continue;
          await db.insert(schema.itemScores).values({
            itemId: row.id,
            signalId: s.signalId,
            value: s.value,
          });
        }
        added += 1;
        names.push(it.name);
      }
      if (added > 0) {
        await db.update(schema.dashboards).set({ hasAutoFilled: 1 }).where(eq(schema.dashboards.id, args.dashboardId));
        await touchDashboard(ctx, args.dashboardId);
      }
      ctx.invalidateQueries();
      return { added, skipped, names };
    },
  }),

  discoverItems: defineAction({
    description:
      "Searches the web for real items matching a dashboard's purpose and keywords, scores them against its signals, and adds them (deduped). Use to fill, expand, or refresh a dashboard without manual entry.",
    request: z.object({
      dashboardId: z.number().int().positive(),
      count: z.number().int().min(1).max(15).default(10),
      focus: z.string().trim().max(200).default(""),
    }),
    response: z.object({
      added: z.number(),
      skipped: z.number(),
      names: z.array(z.string()),
      searchedQueries: z.array(z.string()),
    }),
    async handler(ctx, args) {
      const result = await discoverForDashboard(ctx, args.dashboardId, args.count, args.focus);
      ctx.invalidateQueries();
      return result;
    },
  }),

  requestResearchFill: defineAction({
    description:
      "Starts a background research task that opens full pages to find real items for a dashboard and saves them via saveDiscoveredItems. Use for deeper fills beyond quick search.",
    request: z.object({
      dashboardId: z.number().int().positive(),
      count: z.number().int().min(1).max(15).default(10),
      focus: z.string().trim().max(200).default(""),
    }),
    response: z.object({ started: z.boolean(), message: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const dashRows = await db
        .select()
        .from(schema.dashboards)
        .where(eq(schema.dashboards.id, args.dashboardId))
        .limit(1);
      const dash = dashRows[0];
      if (!dash) throw new Error("Dashboard not found.");
      const sigs = await db
        .select()
        .from(schema.signals)
        .where(eq(schema.signals.dashboardId, args.dashboardId))
        .orderBy(asc(schema.signals.position), asc(schema.signals.id));
      const existing = await db
        .select({ name: schema.items.name })
        .from(schema.items)
        .where(eq(schema.items.dashboardId, args.dashboardId));
      const keywords = parseKeywords(dash.keywords);
      const message = [
        `Research task for the "${dash.name}" dashboard (dashboardId ${dash.id}) in the Dashboardify artifact.`,
        `Category: ${dash.category}. Each item is a "${dash.itemLabel}". Purpose, in the owner's words: ${dash.purpose || "(not specified)"}.`,
        `Keywords: ${keywords.join(", ") || "(none)"}.`,
        args.focus ? `Extra focus for this run: ${args.focus}.` : "",
        `Find ${args.count} REAL, currently verifiable ${dash.itemLabel.toLowerCase()}s that match the purpose. Search the web and open the most promising pages to verify each one is real and current. Do not invent entries, URLs, employers, companies, dates, or policy details — every item must come from a page you actually found, and its url must be that page's exact URL.`,
        existing.length > 0
          ? `Already tracked (do NOT repeat these): ${existing.map((e) => e.name).join("; ")}.`
          : `The dashboard is currently empty.`,
        `Score every item 0–5 on each of these signals (use the signalId given): ${sigs.map((s) => `#${s.id} "${s.name}" (weight ${s.weight}) — ${s.description}`).join(" | ")}. Score 0 only when the source gives no evidence at all; otherwise judge from the evidence on the page.`,
        `For each item write: name (the ${dash.itemLabel.toLowerCase()} itself), detail (one short factual line from the source), location (if the source states one, else empty), url (exact source URL), notes (2–3 sentences: why it matches, the key facts and any date the source shows — no invented facts), and scores for every signal.`,
        `When you have the items, save them by calling the saveDiscoveredItems action with dashboardId ${dash.id} and the items array. That call is how this task succeeds.`,
      ]
        .filter(Boolean)
        .join("\n");
      const res = await ctx.agent.spawnTask(message, {
        expectsAction: "saveDiscoveredItems",
        dedupeKey: `fill-${dash.id}-${args.count}-${args.focus.toLowerCase()}`,
      });
      if (!res.ok) {
        return { started: false, message: res.error || "The research task could not be started." };
      }
      return {
        started: true,
        message:
          "Research started in the background — it opens full pages, so give it a few minutes, then pull to refresh this dashboard. New items appear here automatically.",
      };
    },
  }),

  fillEmptyDashboards: defineAction({
    description:
      "Tops up every dashboard that has fewer than the target number of items by searching for real matching items. Used to populate empty dashboards and safe to re-run — it dedupes and never deletes.",
    request: z.object({ target: z.number().int().min(1).max(15).default(10) }),
    response: z.object({
      results: z.array(
        z.object({
          dashboardId: z.number(),
          name: z.string(),
          added: z.number(),
          skipped: z.number(),
          error: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.dashboards);
      const results: {
        dashboardId: number;
        name: string;
        added: number;
        skipped: number;
        error: string;
      }[] = [];
      for (const d of rows) {
        const existing = await db
          .select({ id: schema.items.id })
          .from(schema.items)
          .where(eq(schema.items.dashboardId, d.id));
        const need = args.target - existing.length;
        if (need <= 0) {
          results.push({ dashboardId: d.id, name: d.name, added: 0, skipped: 0, error: "" });
          continue;
        }
        try {
          const r = await discoverForDashboard(ctx, d.id, need, "");
          results.push({
            dashboardId: d.id,
            name: d.name,
            added: r.added,
            skipped: r.skipped,
            error: "",
          });
        } catch (e) {
          results.push({
            dashboardId: d.id,
            name: d.name,
            added: 0,
            skipped: 0,
            error: e instanceof Error ? e.message : "Fill failed.",
          });
        }
      }
      ctx.invalidateQueries();
      return { results };
    },
  }),

  seedGallerySamples: defineAction({
    description:
      "One-time gallery setup: sets the dashboards named Job test, Web Standards and Kyrgyzstan to Private - not in gallery, creates the four curated sample dashboards (Family Car & EV Hunt, Apartment Hunting, Laptop Buying, Streaming Services Compared) as Sample - in gallery with their weighted signals, and fills each with real discovered items and scores via the normal discovery fill. Idempotent: existing samples are kept and only topped up when they hold fewer than 6 items.",
    request: z.object({ fillName: z.string().trim().max(90).optional() }),
    response: z.object({
      privated: z.array(z.string()),
      results: z.array(
        z.object({
          name: z.string(),
          dashboardId: z.number(),
          created: z.boolean(),
          added: z.number(),
          itemCount: z.number(),
          fillStarted: z.boolean(),
          error: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      // 1) The three named dashboards belong to the owner only. "Web
      // Standards" is matched by prefix — its full name is "Web Standards
      // for Authoring/Building Pages".
      const privated: string[] = [];
      const allDashboards = await db.select().from(schema.dashboards);
      for (const name of ["Job test", "Web Standards", "Kyrgyzstan"]) {
        const rows = allDashboards.filter(
          (d) => d.name === name || d.name.startsWith(`${name} `),
        );
        for (const row of rows) {
          if ((row as { visibility?: string }).visibility !== "private") {
            await db
              .update(schema.dashboards)
              .set({ visibility: "private", updatedAt: new Date() })
              .where(eq(schema.dashboards.id, row.id));
          }
          if (!privated.includes(name)) privated.push(name);
        }
      }

      // 2) The four curated samples.
      const specs: {
        name: string;
        category: string;
        itemLabel: string;
        purpose: string;
        keywords: string[];
        retryFocus: string;
        signals: { name: string; description: string; weight: number }[];
      }[] = [
        {
          name: "Family Car & EV Hunt",
          category: "Products & prices",
          itemLabel: "Car",
          purpose:
            "Compare family cars and EVs for everyday family use — school runs, road trips and commuting — balancing price, driving range, safety, running costs and reliability.",
          keywords: [
            "best family SUV 2026",
            "electric family car longest range",
            "family SUV safety rating",
            "hybrid family SUV price",
            "EV SUV running costs",
          ],
          retryFocus: "family SUV EV price range safety",
          signals: [
            { name: "Price", description: "Purchase price for a well-equipped trim — 5 means excellent value for a family budget, 1 means premium-priced.", weight: 5 },
            { name: "Driving range", description: "Range on a full charge or tank — 5 means 300+ miles, enough for family road trips without frequent stops.", weight: 4 },
            { name: "Safety rating", description: "Crash-test and driver-assistance standing — 5 means top marks such as an IIHS Top Safety Pick or a 5-star overall rating.", weight: 5 },
            { name: "Running costs", description: "Fuel or charging, insurance and maintenance — 5 means among the cheapest family cars to run.", weight: 4 },
            { name: "Reliability", description: "Predicted reliability and owner satisfaction — 5 means top-rated reliability backed by a strong warranty.", weight: 4 },
          ],
        },
        {
          name: "Apartment Hunting",
          category: "Places to go",
          itemLabel: "Apartment",
          purpose:
            "Compare rental apartments for a move — weighing monthly rent, commute time, neighbourhood safety, amenities and lease flexibility to find the best home.",
          keywords: [
            "apartments for rent 2 bedroom",
            "apartment listings rent price",
            "apartments for rent near transit",
            "new apartment listings for rent",
            "best rental apartments amenities",
          ],
          retryFocus: "apartments for rent with monthly prices",
          signals: [
            { name: "Monthly rent", description: "Total monthly rent for the size needed — 5 means comfortably within a typical rental budget, 1 means a stretch.", weight: 5 },
            { name: "Commute time", description: "Door-to-door commute to work or campus — 5 means under 30 minutes, 1 means over an hour each way.", weight: 4 },
            { name: "Neighbourhood safety", description: "How safe the area is and feels — 5 means a well-regarded, low-crime neighbourhood.", weight: 5 },
            { name: "Amenities", description: "In-unit laundry, parking, gym, outdoor space and building facilities — 5 means it has nearly everything on the list.", weight: 3 },
            { name: "Lease flexibility", description: "Lease length options, break clauses and pet policy — 5 means short or flexible terms, 1 means a rigid long lease.", weight: 3 },
          ],
        },
        {
          name: "Laptop Buying",
          category: "Products & prices",
          itemLabel: "Laptop",
          purpose:
            "Compare laptops for work and everyday use — balancing price, performance, battery life, portability and warranty cover to find the best buy.",
          keywords: [
            "best laptops 2026",
            "laptop price performance review",
            "long battery life laptop",
            "lightweight ultrabook price",
            "business laptop warranty",
          ],
          retryFocus: "best laptops price battery life review",
          signals: [
            { name: "Price", description: "Street price for a sensible configuration — 5 means excellent value for the spec, 1 means premium-priced.", weight: 5 },
            { name: "Performance", description: "Processor, memory and storage for demanding everyday work — 5 means fast with headroom to spare.", weight: 5 },
            { name: "Battery life", description: "Real-world battery life away from a charger — 5 means a full workday and more, 1 means it needs the plug by lunch.", weight: 4 },
            { name: "Weight / portability", description: "Weight and size for carrying daily — 5 means ultraportable, 1 means a desk-bound machine.", weight: 3 },
            { name: "Warranty", description: "Length and quality of warranty and support cover — 5 means multi-year cover included, 1 means the bare minimum.", weight: 2 },
          ],
        },
        {
          name: "Streaming Services Compared",
          category: "Products & prices",
          itemLabel: "Service",
          purpose:
            "Compare streaming services on price, catalog depth, simultaneous streams and the ad-free experience to pick the best-value subscription.",
          keywords: [
            "streaming services compared prices",
            "streaming plans price comparison",
            "best streaming service catalog",
            "streaming plans simultaneous streams",
            "ad-free streaming plans price",
          ],
          retryFocus: "Netflix Max Disney+ Hulu plan prices compared",
          signals: [
            { name: "Price", description: "Monthly cost of the standard plan — 5 means excellent value, 1 means premium-priced.", weight: 4 },
            { name: "Catalog depth", description: "Breadth and quality of the film and TV library — 5 means a deep catalog with strong originals.", weight: 5 },
            { name: "Simultaneous streams", description: "How many screens can stream at once on the plan — 5 means four or more, 1 means a single screen.", weight: 3 },
            { name: "Ad-free experience", description: "Whether the plan is fully ad-free — 5 means no ads at all, 1 means ad-supported only.", weight: 4 },
          ],
        },
      ];

      const results: {
        name: string;
        dashboardId: number;
        created: boolean;
        added: number;
        itemCount: number;
        fillStarted: boolean;
        error: string;
      }[] = [];

      for (const spec of specs) {
        const dig = digForCategory(spec.category);
        const existingRows = await db
          .select()
          .from(schema.dashboards)
          .where(eq(schema.dashboards.name, spec.name));
        let dashId = existingRows[0]?.id ?? 0;
        let created = false;
        if (!existingRows[0]) {
          const inserted = await db
            .insert(schema.dashboards)
            .values({
              name: spec.name,
              category: spec.category,
              itemLabel: spec.itemLabel,
              purpose: spec.purpose,
              keywords: JSON.stringify(spec.keywords),
              autoFillEnabled: 1,
              hasAutoFilled: 0,
              digKind: dig.digKind,
              digLabel: dig.digLabel,
              visibility: "sample",
            })
            .returning({ id: schema.dashboards.id });
          const row = inserted[0];
          if (!row) {
            results.push({ name: spec.name, dashboardId: 0, created: false, added: 0, itemCount: 0, fillStarted: false, error: "Could not create the dashboard." });
            continue;
          }
          dashId = row.id;
          created = true;
        } else {
          // Keep the sample's setup aligned with the curated spec.
          await db
            .update(schema.dashboards)
            .set({ visibility: "sample", updatedAt: new Date() })
            .where(eq(schema.dashboards.id, dashId));
        }
        const sigRows = await db
          .select()
          .from(schema.signals)
          .where(eq(schema.signals.dashboardId, dashId));
        if (sigRows.length === 0) {
          for (let i = 0; i < spec.signals.length; i++) {
            const s = spec.signals[i];
            if (!s) continue;
            await db.insert(schema.signals).values({
              dashboardId: dashId,
              name: s.name,
              description: s.description,
              weight: s.weight,
              position: i,
            });
          }
        }
        // Fill with real items; top up only. Filling all four inline would
        // outrun the action deadline, so by default each under-filled
        // sample gets a background research task (the same path as
        // requestResearchFill, saving through saveDiscoveredItems). When
        // fillName names this one sample, it is filled inline instead.
        let added = 0;
        let error = "";
        let fillStarted = false;
        const countItems = async () =>
          (
            await db
              .select({ id: schema.items.id })
              .from(schema.items)
              .where(eq(schema.items.dashboardId, dashId))
          ).length;
        let itemCount = await countItems();
        if (itemCount < 6 && args.fillName === spec.name) {
          try {
            const r = await discoverForDashboard(ctx, dashId, 10 - itemCount, "");
            added += r.added;
          } catch (e) {
            error = e instanceof Error ? e.message : "Fill failed.";
          }
          itemCount = await countItems();
          if (itemCount < 4) {
            try {
              const r2 = await discoverForDashboard(ctx, dashId, 10 - itemCount, spec.retryFocus);
              added += r2.added;
              error = "";
            } catch (e) {
              if (!error) error = e instanceof Error ? e.message : "Fill failed.";
            }
            itemCount = await countItems();
          }
        } else if (itemCount < 6) {
          const sigsNow = await db
            .select()
            .from(schema.signals)
            .where(eq(schema.signals.dashboardId, dashId))
            .orderBy(asc(schema.signals.position), asc(schema.signals.id));
          const existingNames = (
            await db
              .select({ name: schema.items.name })
              .from(schema.items)
              .where(eq(schema.items.dashboardId, dashId))
          ).map((r) => r.name);
          const message = [
            `Research task for the "${spec.name}" dashboard (dashboardId ${dashId}) in the Dashboardify artifact.`,
            `Category: ${spec.category}. Each item is a "${spec.itemLabel}". Purpose, in the owner's words: ${spec.purpose}`,
            `Keywords: ${spec.keywords.join(", ")}.`,
            `Find ${10 - itemCount} REAL, currently verifiable ${spec.itemLabel.toLowerCase()}s that match the purpose. Search the web and open the most promising pages to verify each one is real and current. Do not invent entries, URLs, prices, specs, or details — every item must come from a page you actually found, and its url must be that page's exact URL.`,
            existingNames.length > 0
              ? `Already tracked (do NOT repeat these): ${existingNames.join("; ")}.`
              : `The dashboard is currently empty.`,
            `Score every item 0–5 on each of these signals (use the signalId given): ${sigsNow.map((s) => `#${s.id} "${s.name}" (weight ${s.weight}) — ${s.description}`).join(" | ")}. Score 0 only when the source gives no evidence at all; otherwise judge from the evidence on the page.`,
            `For each item write: name (the ${spec.itemLabel.toLowerCase()} itself), detail (one short factual line from the source), location (if the source states one, else empty), url (exact source URL), notes (2–3 sentences: why it matches, the key facts and any date the source shows — no invented facts), and scores for every signal.`,
            `When you have the items, save them by calling the saveDiscoveredItems action with dashboardId ${dashId} and the items array. That call is how this task succeeds.`,
          ]
            .filter(Boolean)
            .join("\n");
          const res = await ctx.agent.spawnTask(message, {
            expectsAction: "saveDiscoveredItems",
            dedupeKey: `seed-fill-${dashId}`,
          });
          fillStarted = res.ok;
          if (!res.ok) error = res.error || "Background fill could not be started.";
        }
        results.push({ name: spec.name, dashboardId: dashId, created, added, itemCount, fillStarted, error });
      }
      ctx.invalidateQueries();
      return { privated, results };
    },
  }),

  clearDashboardItems: defineAction({
    description:
      "Removes every item (with its scores, contacts, enrichments, and drafts) from a dashboard so it can be refilled from scratch. The dashboard setup itself is kept.",
    request: z.object({ dashboardId: z.number().int().positive() }),
    response: z.object({ removed: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const itemRows = await db
        .select({ id: schema.items.id })
        .from(schema.items)
        .where(eq(schema.items.dashboardId, args.dashboardId));
      const itemIds = itemRows.map((r) => r.id);
      if (itemIds.length > 0) {
        await db.delete(schema.itemScores).where(inArray(schema.itemScores.itemId, itemIds));
        await db.delete(schema.contacts).where(inArray(schema.contacts.itemId, itemIds));
        await db.delete(schema.enrichments).where(inArray(schema.enrichments.itemId, itemIds));
        await db.delete(schema.drafts).where(inArray(schema.drafts.itemId, itemIds));
        await db.delete(schema.items).where(inArray(schema.items.id, itemIds));
      }
      await touchDashboard(ctx, args.dashboardId);
      ctx.invalidateQueries();
      return { removed: itemIds.length };
    },
  }),
} satisfies ActionsModule;

// ---------- discovery (web search + distillation) ----------

// Dedup key: case-insensitive, with a trailing "(…)" suffix (usually a
// location the same listing tacks on) stripped, so the same opening found
// on two boards counts once.
function nameKey(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/\s*\([^)]*\)\s*$/, "")
    .trim();
}

type DiscoverResult = {
  added: number;
  skipped: number;
  names: string[];
  searchedQueries: string[];
};

function buildDigQueries(
  item: { name: string; detail: string; location: string; url: string },
  dash: { name: string; category: string; purpose: string },
  digKind: string,
): string[] {
  const base = `${item.name} ${item.detail}`.trim();
  const loc = item.location ? ` ${item.location}` : "";
  switch (digKind) {
    case "contacts":
      if (dash.category === "Job search") return [`${base} recruiter hiring manager LinkedIn`, `${base} hiring team contact`, `${item.name} careers team lead`];
      return [`${base} partnerships lead contact LinkedIn`, `${base} investment lead contact`, `${item.name} leadership team`];
    case "offers":
      return [`${base} price buy`, `${base} for sale retailer price`, `${item.name} best price in stock`];
    case "practicals":
      return [`${base}${loc} hours tickets`, `${base}${loc} tours guides`, `${base}${loc} where to stay transport`];
    case "provider":
      return [`${base} instructor syllabus`, `${base} reviews price next cohort`, `${item.name} course provider details`];
    default:
      return [`${base} official source`, `${base} latest update corroborating`, `${item.name} ${dash.purpose.slice(0, 80)}`];
  }
}

async function discoverForDashboard(
  ctx: Ctx,
  dashboardId: number,
  count: number,
  focus: string,
): Promise<DiscoverResult> {
  const db = ctx.db<typeof schema>();
  const dashRows = await db
    .select()
    .from(schema.dashboards)
    .where(eq(schema.dashboards.id, dashboardId))
    .limit(1);
  const dash = dashRows[0];
  if (!dash) throw new Error("Dashboard not found.");
  // Mark the auto-fill attempt up front so opening an empty dashboard
  // does not retrigger on every visit, even if this run finds nothing.
  if (dash.hasAutoFilled === 0) {
    await db.update(schema.dashboards).set({ hasAutoFilled: 1 }).where(eq(schema.dashboards.id, dashboardId));
  }
  const sigs = await db
    .select()
    .from(schema.signals)
    .where(eq(schema.signals.dashboardId, dashboardId))
    .orderBy(asc(schema.signals.position), asc(schema.signals.id));
  const existing = await db
    .select({ name: schema.items.name })
    .from(schema.items)
    .where(eq(schema.items.dashboardId, dashboardId));
  const existingNames = existing.map((e) => e.name);
  const existingLower = new Set(existingNames.map((n) => nameKey(n)));
  const keywords = parseKeywords(dash.keywords);

  // Rotate the keyword window by how much is already tracked, so repeated
  // fills and refreshes search different phrasings instead of re-finding
  // the same top results.
  const queries: string[] = [];
  const pushQ = (q: string) => {
    const t = q.trim();
    if (t && !queries.some((x) => x.toLowerCase() === t.toLowerCase())) queries.push(t);
  };
  if (focus) pushQ(focus);
  if (dash.purpose) pushQ(dash.purpose);
  if (keywords.length > 0) {
    const start = existing.length % keywords.length;
    for (let i = 0; i < Math.min(3, keywords.length); i++) {
      const k = keywords[(start + i) % keywords.length];
      if (k) pushQ(k);
    }
  }
  if (queries.length === 0) pushQ(`${dash.name} ${dash.category}`);
  // Category-aware phrasing: bare keywords return homepages and explainers;
  // hiring / investing / price phrasing returns concrete, actionable items.
  if (dash.category === "Job search") {
    const base = keywords[0] ?? dash.purpose;
    if (base) pushQ(`${base} jobs hiring`);
    if (keywords[1]) pushQ(`${keywords[1]} job opening`);
  } else if (dash.category === "Companies to watch" || dash.category === "Clients & prospects") {
    const base = keywords[0] ?? dash.purpose;
    if (base) pushQ(`${base} companies investors`);
  }
  const useQueries = queries.slice(0, 5);

  type Found = {
    title: string;
    url: string;
    snippet: string;
    source: string;
    published: string;
  };
  const foundByUrl = new Map<string, Found>();
  const searchSettled = await Promise.allSettled(
    useQueries.map((q) => ctx.tool.web_search(q)),
  );
  let firstSearchError = "";
  for (const s of searchSettled) {
    if (s.status !== "fulfilled") {
      // Keep the first failure (its message carries the HTTP status,
      // e.g. "Web search failed (401).") so an all-queries failure can
      // be told apart from a genuinely empty result set below.
      if (!firstSearchError) {
        firstSearchError =
          s.reason instanceof Error ? s.reason.message : String(s.reason);
      }
      continue;
    }
    const results = s.value.content?.results ?? [];
    for (const r of results) {
      if (!r.url) continue;
      if (!foundByUrl.has(r.url)) {
        foundByUrl.set(r.url, {
          title: r.title,
          url: r.url,
          snippet: (r.snippet ?? "").slice(0, 900),
          source: r.source ?? "",
          published: r.published_at ?? "",
        });
      }
    }
  }
  const found = [...foundByUrl.values()].slice(0, 50);
  if (found.length === 0) {
    if (firstSearchError) {
      throw new Error(
        `The web search itself failed, so discovery could not run: ${firstSearchError}`,
      );
    }
    throw new Error(
      "Search came back empty for this dashboard's keywords. Try adding a focus phrase, or check the keywords in Edit setup.",
    );
  }
  const validUrls = new Set(found.map((f) => f.url));

  const signalLines = sigs
    .map((s) => `- signalId ${s.id}: "${s.name}" (weight ${s.weight}) — ${s.description}`)
    .join("\n");
  const resultLines = found
    .map(
      (f, i) =>
        `[${i + 1}] ${f.title}\nURL: ${f.url}\nSource: ${f.source || "web"}${f.published ? ` · Published: ${f.published}` : ""}\nSnippet: ${f.snippet}`,
    )
    .join("\n\n");
  const avoidLine =
    existingNames.length > 0
      ? `\nAlready tracked — do NOT return any of these again: ${existingNames.join("; ")}.`
      : "";

  const distilled = await ctx.inference.complete(
    `You are filling a personal tracking dashboard with REAL items found in web search results.\n\nDashboard: "${dash.name}" (${dash.category}). Each item is a "${dash.itemLabel}".\nPurpose, in the owner's words: ${dash.purpose || "(not specified)"}\nKeywords: ${keywords.join(", ") || "(none)"}${focus ? `\nExtra focus for this run: ${focus}` : ""}${avoidLine}\n\nSignals to score each item against (0 = no evidence in the source, 5 = strongest possible match):\n${signalLines}\n\nSearch results — the ONLY source you may use. Every item's url must be copied exactly from one of these results, and every fact in detail/notes must come from that result's title or snippet. Never invent an employer, company, policy, date, price, or URL that is not in the results. A result whose title or snippet names a specific opening, role, company, product, or update IS an item — including postings hosted on job boards (LinkedIn, Indeed, Glassdoor, employer career pages) and stories on news sites; use that result's URL as the item's link. Skip only results that name no concrete item at all (generic category pages, homepages, or explainers with no specific matching entry in title or snippet). Aim to return the full ${count} items whenever the results support it — prefer a slightly weaker match over returning almost nothing.\n\n${resultLines}\n\nReturn up to ${count} distinct items, best matches first. For each: name = the ${dash.itemLabel.toLowerCase()} itself (for a role, the job title plus employer if the snippet names one; for a company, the company name; for a policy update, a short headline naming the update and its source). detail = one short factual line from the source. location = only if the source states it, else empty. notes = 2–3 sentences grounded in the snippet: why it matches the purpose and the key facts, including any date the source shows. scores = one entry per signal above, judged strictly from the snippet's evidence.`,
    {
      schema: z.object({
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
      }),
    },
  );

  let added = 0;
  let skipped = 0;
  const names: string[] = [];
  const seen = new Set(existingLower);
  const validSignalIds = new Set(sigs.map((s) => s.id));
  for (const it of distilled.items) {
    if (added >= count) break;
    const key = nameKey(it.name);
    if (!key || seen.has(key)) {
      skipped += 1;
      continue;
    }
    // Grounding guard: only keep links that really came back from search.
    const url = validUrls.has(it.url) ? it.url : "";
    seen.add(key);
    const inserted = await db
      .insert(schema.items)
      .values({
        dashboardId,
        name: it.name.trim().slice(0, 120),
        detail: it.detail.trim().slice(0, 200),
        url,
        location: it.location.trim().slice(0, 120),
        notes: it.notes.trim().slice(0, 1000),
      })
      .returning({ id: schema.items.id });
    const row = inserted[0];
    if (!row) {
      skipped += 1;
      continue;
    }
    for (const s of it.scores) {
      if (s.value <= 0 || !validSignalIds.has(s.signalId)) continue;
      await db.insert(schema.itemScores).values({
        itemId: row.id,
        signalId: s.signalId,
        value: s.value,
      });
    }
    added += 1;
    names.push(it.name.trim());
  }
  if (added > 0) await touchDashboard(ctx, dashboardId);
  if (added === 0) {
    throw new Error(
      "Search found pages, but none distilled into new items that aren't already tracked. Try a different focus phrase, or use background research for a deeper pass.",
    );
  }
  return { added, skipped, names, searchedQueries: useQueries };
}
