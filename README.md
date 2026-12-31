# Task Matrix

An Eisenhower-matrix task manager for students, built as a static frontend + Cloudflare Worker API + Supabase backend.

## Features

- **Eisenhower Matrix** — 2×2 grid (Do it now / Schedule it / Delegate it / Eliminate it) with points, subtasks, and due dates
- **AI Copilot** — brain dumps, task breakdowns, and board reviews powered by Gemini (`gemini-3.5-flash-lite` by default, configurable via `GEMINI_MODEL`; server-side via Cloudflare Worker, user verified against Supabase Auth before any AI spend)
- **Google Calendar sync** — two-way sync of scheduled tasks and events via Google Identity Services, with an offline queue and retry/backoff
- **My Day** — timeline grouped by date (today, upcoming 14 days, overdue)
- **Calendar** — month view with student event types (class / lab / holiday / event)
- **Focus timer** — pomodoro-style sessions with reflection, quality/completion scoring, levels, and streaks
- **Habits** — daily/weekday habits with streaks and 30-day history
- **Notes & Projects** — quick notes and project task lists with live search and undo
- **Scoring** — per-quadrant points (50/30/20/10), daily score resets, and score ledger
- **Auth** — email/password with OTP verification, password reset, Google OAuth, "keep me signed in" handling
- **Sync & Backup** — local-first with localStorage cache + Supabase outbox pattern for offline changes, plus JSON export in Settings

## Architecture

```
├── index.html                  # Single-page app shell
├── style.css                   # Design system (light/dark/auto, 5 palettes)
├── script.js                   # App logic (tasks, calendar, focus, auth UI, undo, search)
├── db.js                       # Supabase persistence layer (auth + sync + outbox)
├── habits.js                   # Habits module
├── config.js                   # Public client config (Supabase URL/anon key, Google Client ID)
├── worker.js                   # Cloudflare Worker: /api/copilot routing + security headers
├── wrangler.jsonc              # Worker config (assets binding)
├── functions/api/copilot.js    # Copilot endpoint (JWT verify + Gemini call)
├── supabase-habits.sql         # Habit Tracker tables + RLS policies
├── supabase/migrations/        # Core SQL schema + RLS migrations (run in order)
│   ├── 001_initial_schema.sql
│   ├── 002_rls_policies.sql
│   ├── 003_calendar_events_and_types.sql
│   └── 004_extended_schema.sql
├── scripts/generate-config.mjs # Generates config.js from .env / CI env vars
├── .assetsignore               # Keeps server, SQL, scripts, and docs out of static assets
├── .env.example                # Template for env vars
└── .gitignore
```

## Setup

### 1. Supabase

1. Create a project at [supabase.com](https://supabase.com)
2. Run each migration in `supabase/migrations/` in order (SQL Editor → paste → run), plus `supabase-habits.sql`. They are idempotent.
3. Copy your **Project URL** and **anon/publishable key** from Project Settings → API

### 2. Google OAuth (optional, for Calendar sync + Google sign-in)

1. Create an OAuth 2.0 **Web** Client ID in [Google Cloud Console](https://console.cloud.google.com)
2. Authorize your origins (e.g. `http://localhost:8787`, your production domain)

### 3. Gemini API key (optional, for AI Copilot)

1. Get a key from [Google AI Studio](https://aistudio.google.com)
2. This is **server-only** — set it as a Worker secret, never in frontend code

### 4. Configure & run

```bash
# Option A: local .env
cp .env.example .env
# fill in SUPABASE_URL, SUPABASE_ANON_KEY, GOOGLE_CLIENT_ID
node scripts/generate-config.mjs   # writes config.js

# Option B: edit config.js directly (public values only)

# Run locally
npx wrangler dev

# Set server-only secrets (for /api/copilot)
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put SUPABASE_URL
npx wrangler secret put SUPABASE_ANON_KEY

# Deploy
npx wrangler deploy
```

## Environment variables

| Variable | Where | Purpose |
|---|---|---|
| `SUPABASE_URL` | frontend (public) + Worker secret | Supabase project URL |
| `SUPABASE_ANON_KEY` | frontend (public) + Worker secret | Publishable anon key — safe for browsers, protected by RLS |
| `GOOGLE_CLIENT_ID` | frontend (public) | Google OAuth Web Client ID |
| `GEMINI_API_KEY` | **Worker secret only** | Gemini API key for the Copilot |

> **Never** put a Supabase `service_role` key, Google client secret, or refresh token in frontend code. All data access is scoped by Row Level Security (`auth.uid()`), and the Copilot endpoint verifies the caller's Supabase JWT before calling Gemini.

## Development notes

- **No build step** — plain HTML/CSS/JS served as Worker assets; edit and refresh.
- **config.js is generated or hand-edited** — it's safe to commit since it holds only public values, while `.env` and `config.local.js` are gitignored.
- **Migrations are idempotent** — safe to re-run; missing pieces are added, existing ones untouched.
- **Rate limiting** — `/api/copilot` enforces a per-isolate dual cap: 60 req/min per IP in `worker.js` (headroom for shared campus Wi-Fi) and 10 req/min per verified user in `functions/api/copilot.js`.
