# Dashboardify — Deploying to Railway

A click-by-click guide. No commands to type anywhere: the repo already
contains everything Railway needs (build and start are pre-configured in
`railway.json`). Total time: ~10 minutes, most of it waiting for the
first build.

## Before you start

You need two API keys handy (keep them in Apple Passwords; never paste
them into chat — only into Railway's Variables screen in Step 3):

- **Gemini** — an API key from Google AI Studio (aistudio.google.com →
  Get API key). Powers setup suggestions, discovery scoring, the
  devil's-advocate criteria, and the dig/enrichment pass.
- **Brave Search** — an API key from brave.com/search/api (a free plan
  is enough to start). Powers web discovery and enrichment search.

Both are optional for a first deploy: without them the gallery,
dashboards, and manual scoring work, and the AI/search features simply
report that they are not configured.

## Step 1 — Put the code on GitHub

1. Go to [github.com](https://github.com) and sign in.
2. Click the **+** at the top right → **New repository**.
3. Name it `dashboardify`. Leave everything else at the defaults
   (Public; do **not** tick "Add a README").
4. Click **Create repository**.
5. Tell Muse the repo exists — Muse will upload the code into it.

## Step 2 — Create the Railway project

1. Go to [railway.com](https://railway.com) → **Login** → **Login with
   GitHub**. Approve the GitHub authorization screen.
2. Click **New Project**.
3. Choose **Deploy from GitHub repo** and pick `dashboardify`.
4. Railway reads `railway.json` and starts the first build
   automatically.

## Step 3 — Set the variables

In the service → **Variables** tab, add:

| Variable         | Value                                   |
| ---------------- | --------------------------------------- |
| `GEMINI_API_KEY` | your Gemini API key                     |
| `BRAVE_API_KEY`  | your Brave Search API key               |
| `DATABASE_PATH`  | `/data/dashboardify.db` (see Step 4)    |

## Step 4 — Add a volume so dashboards persist

Without a volume, the SQLite database resets on every deploy (the four
sample dashboards re-seed themselves, but your own dashboards would be
lost).

1. Right-click the service → **Attach Volume** (or Settings → Volumes).
2. Mount path: `/data`.
3. Make sure `DATABASE_PATH` is set to `/data/dashboardify.db` (Step 3).

## Step 5 — Get the public URL

Service → **Settings** → **Networking** → **Generate Domain**. Open the
URL: the home page should show "Your dashboards" and the sample gallery
with the four samples (Family Car & EV Hunt, Apartment Hunting, Laptop
Buying, Streaming Services Compared), each with 10 items.

## If the build cannot find Bun

The app runs on Bun (it uses `bun:sqlite`). The repo declares
`packageManager: bun@1.3.10`, which Nixpacks normally honours. If the
build log says `bun: command not found`, switch the service's builder
to the included `Dockerfile` (Settings → Build → Builder: Dockerfile)
and redeploy.
