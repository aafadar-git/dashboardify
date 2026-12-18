import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const dashboards = sqliteTable("dashboards", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  category: text("category").notNull().default("Custom"),
  itemLabel: text("item_label").notNull().default("Item"),
  purpose: text("purpose").notNull().default(""),
  // JSON array of keyword strings.
  keywords: text("keywords").notNull().default("[]"),
  autoFillEnabled: integer("auto_fill_enabled").notNull().default(1),
  hasAutoFilled: integer("has_auto_filled").notNull().default(0),
  digKind: text("dig_kind").notNull().default("sources"),
  digLabel: text("dig_label").notNull().default("Sources"),
  advancedEnabled: integer("advanced_enabled").notNull().default(0),
  visibility: text("visibility", { enum: ["sample", "private"] })
    .notNull()
    .default("private"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const signals = sqliteTable("signals", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  dashboardId: integer("dashboard_id")
    .notNull()
    .references(() => dashboards.id),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  weight: integer("weight").notNull().default(3),
  position: integer("position").notNull().default(0),
});

export const items = sqliteTable("items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  dashboardId: integer("dashboard_id")
    .notNull()
    .references(() => dashboards.id),
  name: text("name").notNull(),
  detail: text("detail").notNull().default(""),
  url: text("url").notNull().default(""),
  location: text("location").notNull().default(""),
  status: text("status", {
    enum: ["watching", "shortlisted", "contacted", "replied", "done", "passed"],
  })
    .notNull()
    .default("watching"),
  notes: text("notes").notNull().default(""),
  digStatus: text("dig_status").notNull().default("idle"),
  digCheckedAt: integer("dig_checked_at", { mode: "timestamp_ms" }),
  digError: text("dig_error").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const itemScores = sqliteTable("item_scores", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  itemId: integer("item_id")
    .notNull()
    .references(() => items.id),
  signalId: integer("signal_id")
    .notNull()
    .references(() => signals.id),
  value: integer("value").notNull().default(0),
});

export const contacts = sqliteTable("contacts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  itemId: integer("item_id")
    .notNull()
    .references(() => items.id),
  name: text("name").notNull(),
  role: text("role").notNull().default(""),
  tier: integer("tier").notNull().default(2),
  channel: text("channel").notNull().default("LinkedIn"),
  status: text("status", {
    enum: ["not-contacted", "drafted", "sent", "replied"],
  })
    .notNull()
    .default("not-contacted"),
  notes: text("notes").notNull().default(""),
  verified: integer("verified").notNull().default(0),
  sourceUrl: text("source_url").notNull().default(""),
  origin: text("origin").notNull().default("manual"),
  confidence: text("confidence").notNull().default("medium"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const enrichments = sqliteTable("enrichments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  itemId: integer("item_id")
    .notNull()
    .references(() => items.id),
  kind: text("kind").notNull().default("sources"),
  title: text("title").notNull(),
  subtitle: text("subtitle").notNull().default(""),
  detail: text("detail").notNull().default(""),
  url: text("url").notNull().default(""),
  meta: text("meta").notNull().default(""),
  verified: integer("verified").notNull().default(0),
  confidence: text("confidence").notNull().default("medium"),
  position: integer("position").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const signalWeightHistory = sqliteTable("signal_weight_history", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  dashboardId: integer("dashboard_id")
    .notNull()
    .references(() => dashboards.id),
  signalId: integer("signal_id").notNull(),
  signalName: text("signal_name").notNull().default(""),
  oldWeight: integer("old_weight").notNull().default(0),
  newWeight: integer("new_weight").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const reviewQueue = sqliteTable("review_queue", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  dashboardId: integer("dashboard_id")
    .notNull()
    .references(() => dashboards.id),
  itemId: integer("item_id")
    .notNull()
    .references(() => items.id),
  reason: text("reason").notNull().default(""),
  detail: text("detail").notNull().default(""),
  status: text("status", { enum: ["queued", "dismissed", "resolved"] })
    .notNull()
    .default("queued"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const drafts = sqliteTable("drafts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  itemId: integer("item_id")
    .notNull()
    .references(() => items.id),
  contactId: integer("contact_id"),
  angle: text("angle", { enum: ["trigger", "credibility"] })
    .notNull()
    .default("trigger"),
  body: text("body").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});
