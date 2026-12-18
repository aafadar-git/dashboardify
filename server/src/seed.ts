// First-boot seeding: if the database has no dashboards yet, load the
// curated sample dashboards from seed/*.json (the same dashboards the
// public gallery shows) so a fresh deployment starts with the gallery
// populated. The owner's own dashboards are created in the app and are
// never seeded.

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { db } from "./db";
import * as schema from "./schema";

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

export async function seedIfEmpty(): Promise<void> {
  const existing = await db.select({ id: schema.dashboards.id }).from(schema.dashboards).limit(1);
  if (existing.length > 0) return;

  const dir = join(import.meta.dir, "..", "..", "seed");
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort();
  for (const file of files) {
    const payload = JSON.parse(
      readFileSync(join(dir, file), "utf8"),
    ) as SeedDashboard;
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
