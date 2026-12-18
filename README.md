# Dashboardify

**By Anas Afadar**

Dashboardify turns any buying or research question into a ranked dashboard.
You define the *signals* that matter — price, range, safety, battery life,
whatever decides it — give each a weight, and Dashboardify gathers real
candidates from the web, scores every one against your signals, and ranks
them. Change a weight and the ranking re-sorts instantly, so you can ask
"what if price mattered less and reliability more?" and see the answer.

It grew out of commercial-intelligence ranking work: the same discipline of
defining explicit signals, weighting them, and scoring evidence against
them, applied to everyday decisions.

> Status: still in progress. The core app — dashboards, signals, scoring,
> what-if re-ranking, a sample gallery, AI-assisted setup and discovery —
> is built and working; polish and deployment hardening continue.

## What it does

- **Signal-based dashboards** — create a dashboard for anything (cars,
  apartments, laptops, streaming plans), define up to 10 weighted signals,
  and score each item 0–5 per signal. Totals are weighted and normalized
  to 100.
- **Sample gallery** — four fully worked examples ship with the app:
  Family Car & EV Hunt, Apartment Hunting, Laptop Buying, and Streaming
  Services Compared, each with 10 scored items.
- **AI-assisted setup** — describe what you want to track and the app
  suggests an item label, search keywords, and weighted signals.
- **Web discovery** — the app searches the web with your keywords, reads
  the results, and scores new candidates against your signals
  automatically.
- **Devil's advocate** — asks the model which criteria you *haven't*
  defined, derived from the items already in your dashboard.
- **Dig / enrichment** — for dashboards that track people or companies,
  an optional research pass enriches items with sourced notes, contacts,
  and outreach drafts.
- **What-if sliders** — drag signal weights and watch the ranking change;
  save the new weights when the order looks right.

## Running it

Requirements: [Bun](https://bun.sh) 1.3+.

```bash
bun install
bun run build      # builds the client into client/dist
bun run start      # serves the app + API on $PORT (default 3000)
```

Open http://localhost:3000.

### Configuration

Two optional environment variables enable the AI and search features.
Without them the app still runs — dashboards, scoring, and the gallery
work fully — but setup suggestions, discovery, and enrichment report
that they are not configured.

| Variable         | Used for                                              |
| ---------------- | ----------------------------------------------------- |
| `GEMINI_API_KEY` | AI setup suggestions, scoring, devil's advocate, dig |
| `BRAVE_API_KEY`  | Web search for discovery and enrichment               |
| `DATABASE_PATH`  | SQLite file location (default `./data/dashboardify.db`) |
| `PORT`           | HTTP port (default 3000)                              |

See `.env.example`.

## How it's built

- **Client** — React 19 + TanStack Query, bundled with Bun and Tailwind
  CSS 4. The client calls a typed action API (`POST /actions`) whose
  request/response types come straight from the server's action module.
- **Server** — a standalone Bun HTTP server (`server/src/index.ts`)
  exposing the action API, backed by SQLite through Drizzle ORM
  (`server/src/schema.ts`, migrations in `drizzle/`). On first boot it
  creates the database and seeds the four sample dashboards from
  `seed/`.
- **AI & search** — the server calls the Gemini API for structured
  completions (setup suggestions, candidate scoring, blind-spot
  criteria, research distillation) and the Brave Search API for web
  results. Keys are read from the environment by the server only and are
  never sent to the client.

## Deploying

The repo includes a `railway.json` for [Railway](https://railway.app):
Nixpacks build, `npm start`, healthcheck at `/api/health`. Set
`GEMINI_API_KEY` and `BRAVE_API_KEY` as service variables, and point
`DATABASE_PATH` at a mounted volume (e.g. `/data/dashboardify.db`) so
dashboards persist across deploys.
