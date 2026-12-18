// Cloudflare Workers data-layer init: schema migrations and first-boot
// seeding for the Durable Object's SQLite storage. This mirrors the Bun
// server's db.ts/seed.ts behaviour exactly — same migration files, same
// seed payloads, same insertion logic — but runs against
// ctx.storage.sql / drizzle-orm/durable-sqlite instead of bun:sqlite.

import type { drizzle } from "drizzle-orm/durable-sqlite";
import * as schema from "../../server/src/schema";

import m0001 from "../../drizzle/0001_initial.sql" with { type: "text" };
import m0002 from "../../drizzle/0002_dashboards_signals_items_contacts_drafts.sql" with { type: "text" };
import m0003 from "../../drizzle/0003_auto_fill_and_dig_deeper_enrichments.sql" with { type: "text" };
import m0004 from "../../drizzle/0004_advanced_mode.sql" with { type: "text" };
import m0005 from "../../drizzle/0005_add_dashboard_visibility_sample_private.sql" with { type: "text" };

import apartmentHunting from "../../seed/apartment-hunting.json";
import familyCar from "../../seed/family-car-ev-hunt.json";
import laptopBuying from "../../seed/laptop-buying.json";
import streaming from "../../seed/streaming-services-compared.json";

const MIGRATIONS: string[] = [m0001, m0002, m0003, m0004, m0005];

type DoDb = ReturnType<typeof drizzle<typeof schema>>;

export function runMigrations(storage: DurableObjectStorage): void {
  const existing = storage.sql
    .exec(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'dashboards'",
    )
    .toArray();
  if (existing.length > 0) return;
  for (const sql of MIGRATIONS) {
    for (const stmt of sql.split("--> statement-breakpoint")) {
      const trimmed = stmt.trim();
      if (trimmed) storage.sql.exec(trimmed);
    }
  }
}

interface SeedItem {
  name: string;
  detail: string;
  url: string;
  location: string;
  status: string;
  notes: string;
  digStatus?: string;
  digError?: string;
  digCheckedAt?: string;
  scores: { signalId: number; value: number }[];
  contacts?: {
    name: string;
    role: string;
    tier: number;
    channel: string;
    status: string;
    notes: string;
    verified: boolean;
    sourceUrl: string;
    origin: string;
    confidence: string;
  }[];
  enrichments?: {
    kind: string;
    title: string;
    subtitle: string;
    detail: string;
    url: string;
    meta: string;
    verified: boolean;
    confidence: string;
  }[];
  drafts?: { contactId: number | null; angle: string; body: string }[];
}

interface SeedDashboard {
  dashboard: {
    name: string;
    category: string;
    itemLabel: string;
    purpose: string;
    keywords: string[];
    autoFillEnabled: boolean;
    hasAutoFilled: boolean;
    digKind: string;
    digLabel: string;
    advancedEnabled: boolean;
    visibility: string;
    createdAt: string;
    updatedAt: string;
  };
  signals: {
    id: number;
    name: string;
    description: string;
    weight: number;
    position: number;
  }[];
  items: SeedItem[];
}

// Same order the Bun seed uses (seed/*.json sorted by filename).
const SEEDS: SeedDashboard[] = [
  apartmentHunting as SeedDashboard,
  familyCar as SeedDashboard,
  laptopBuying as SeedDashboard,
  streaming as SeedDashboard,
];

export async function seedIfEmpty(db: DoDb): Promise<void> {
  const existing = await db
    .select({ id: schema.dashboards.id })
    .from(schema.dashboards)
    .limit(1);
  if (existing.length > 0) return;

  for (const payload of SEEDS) {
    const d = payload.dashboard;
    const inserted = await db
      .insert(schema.dashboards)
      .values({
        name: d.name,
        category: d.category,
        itemLabel: d.itemLabel,
        purpose: d.purpose,
        keywords: JSON.stringify(d.keywords),
        autoFillEnabled: d.autoFillEnabled ? 1 : 0,
        hasAutoFilled: d.hasAutoFilled ? 1 : 0,
        digKind: d.digKind,
        digLabel: d.digLabel,
        advancedEnabled: d.advancedEnabled ? 1 : 0,
        visibility: d.visibility === "sample" ? "sample" : "private",
        createdAt: new Date(d.createdAt),
        updatedAt: new Date(d.updatedAt),
      })
      .returning({ id: schema.dashboards.id });
    const dash = inserted[0];
    if (!dash) continue;

    const signalIdByOldId = new Map<number, number>();
    for (const s of payload.signals) {
      const row = await db
        .insert(schema.signals)
        .values({
          dashboardId: dash.id,
          name: s.name,
          description: s.description,
          weight: s.weight,
          position: s.position,
        })
        .returning({ id: schema.signals.id });
      if (row[0]) signalIdByOldId.set(s.id, row[0].id);
    }

    for (const it of payload.items) {
      const row = await db
        .insert(schema.items)
        .values({
          dashboardId: dash.id,
          name: it.name,
          detail: it.detail,
          url: it.url,
          location: it.location,
          status: (it.status || "watching") as
            | "watching"
            | "shortlisted"
            | "contacted"
            | "replied"
            | "done"
            | "passed",
          notes: it.notes,
          digStatus: it.digStatus ?? "idle",
          digError: it.digError ?? "",
          digCheckedAt: it.digCheckedAt ? new Date(it.digCheckedAt) : null,
        })
        .returning({ id: schema.items.id });
      const item = row[0];
      if (!item) continue;
      for (const s of it.scores) {
        const newSignalId = signalIdByOldId.get(s.signalId);
        if (!newSignalId || s.value <= 0) continue;
        await db.insert(schema.itemScores).values({
          itemId: item.id,
          signalId: newSignalId,
          value: s.value,
        });
      }
      for (const c of it.contacts ?? []) {
        await db.insert(schema.contacts).values({
          itemId: item.id,
          name: c.name,
          role: c.role,
          tier: c.tier,
          channel: c.channel,
          status: (c.status || "not-contacted") as
            | "not-contacted"
            | "drafted"
            | "sent"
            | "replied",
          notes: c.notes,
          verified: c.verified ? 1 : 0,
          sourceUrl: c.sourceUrl,
          origin: c.origin,
          confidence: c.confidence,
        });
      }
      let position = 0;
      for (const e of it.enrichments ?? []) {
        await db.insert(schema.enrichments).values({
          itemId: item.id,
          kind: e.kind,
          title: e.title,
          subtitle: e.subtitle,
          detail: e.detail,
          url: e.url,
          meta: e.meta,
          verified: e.verified ? 1 : 0,
          confidence: e.confidence,
          position: position++,
        });
      }
      for (const dr of it.drafts ?? []) {
        await db.insert(schema.drafts).values({
          itemId: item.id,
          contactId: null,
          angle: (dr.angle || "trigger") as "trigger" | "credibility",
          body: dr.body,
        });
      }
    }
  }
}
