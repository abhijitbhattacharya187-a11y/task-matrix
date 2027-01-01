# Task Matrix

An Eisenhower-matrix task manager for students, built as a static frontend + Cloudflare Worker API + Supabase backend.

## Features

- **Eisenhower Matrix** — 2×2 grid (Do it now / Schedule it / Delegate it / Eliminate it) with points, subtasks, and due dates; quick capture, `/` keyboard focus, due-first ordering, and overdue cues
- **AI Copilot** — brain dumps, task breakdowns, board reviews, and direct multilingual task commands powered by Gemini (`gemini-3.5-flash-lite` by default, configurable via `GEMINI_MODEL`; server-side via Cloudflare Worker, user verified against Supabase Auth before any AI spend)
- **Gemini Notebook Studio (NotebookLM-style)** — built into every task (`Notebook` button) and the sidebar (`Notebook` tab): multi-source notebooks (tasks, notes, projects, pasted text, uploaded TXT/MD/CSV/JSON/PDF/images/audio, SSRF-hardened public URLs), source-cited Q&A chat, Briefing Docs, Study Guides, FAQs, Timelines, interactive Quizzes, flip Flashcards, SVG Mind Maps, Slide Deck outlines, and 2-host Audio Overviews (Gemini multi-speaker TTS WAV with automatic browser dual-voice fallback). Syncs via `005_notebooks.sql` or falls back cleanly to per-user `localStorage`. *(Google's official Gemini Notebook personal API Public Preview currently only creates notebooks and adds sources, so this Studio runs natively on your existing `GEMINI_API_KEY` with a direct link to open the official web app.)*
- **Personal Guide & Achievements** — animated human companion (Maya by default, customizable name & coaching tone) with proactive next-step guidance, spoken & visual appreciation for completed tasks/subtasks/focus sessions/habits, confetti & gentle chimes, and 12 unlockable achievement badges
- **Multilingual Voice Commands** — speak in any language (auto-detected via Gemini audio `inlineData`, or live browser `SpeechRecognition` for 30+ selected languages) to add, remove, rename, move, reschedule, complete, or reopen tasks, manage subtasks, add calendar events, start focus timers, or navigate — with Undo and bulk-delete confirmation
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
├── css/                        # Design system (light/dark/auto, 5 palettes)
├── js/                         # App logic (tasks, calendar, focus, auth UI, undo, search)
├── sw.js, pwa.js, manifest.webmanifest  # Offline support and install
├── db.js                       # Supabase persistence layer (auth + sync + outbox)
├── habits.js                   # Habits module
├── coach.js                    # Personal Guide, achievements, celebrations & voice commands
├── notebook.js                 # Gemini Notebook (NotebookLM) Studio UI module
├── config.js                   # Public client config (Supabase URL/anon key, Google Client ID)
├── worker.js                   # Cloudflare Worker: /api/copilot, /api/notebook, /api/health, CSP & headers
├── wrangler.jsonc              # Worker config (assets binding + logs/traces observability)
├── functions/api/copilot.js    # Copilot & voice endpoint (JWT verify + Gemini call)
├── functions/api/notebook.js   # Notebook Studio endpoint (JWT verify + SSRF-safe URL fetch + Gemini/TTS)
├── supabase-habits.sql         # Habit Tracker tables + RLS policies
├── supabase/migrations/        # Core SQL schema + RLS migrations (run in order)
│   ├── 001_initial_schema.sql
│   ├── 002_rls_policies.sql
│   ├── 003_calendar_events_and_types.sql
│   ├── 004_extended_schema.sql
│   └── 005_notebooks.sql       # Optional cross-device sync for Gemini Notebook Studio
├── scripts/generate-config.mjs # Generates config.js from .env / CI env vars
├── scripts/smoke-test.mjs      # Offline production smoke & security checks (excluded from assets)
├── .assetsignore               # Keeps server, SQL, scripts, and docs out of static assets
├── .env.example                # Template for env vars
└── .gitignore
```

## Setup

### 1. Supabase

1. Create a project at [supabase.com](https://supabase.com)
2. Run each migration in `supabase/migrations/` in order (`001` through `006`, SQL Editor → paste → run), plus `supabase-habits.sql`. All migrations are idempotent.
3. Copy your **Project URL** and **anon/publishable key** from Project Settings → API

### 2. Google OAuth (optional, for Calendar sync + Google sign-in)

1. Create an OAuth 2.0 **Web** Client ID in [Google Cloud Console](https://console.cloud.google.com)
2. Authorize your origins (e.g. `http://localhost:8787`, your production domain)

### 3. Gemini API key (for AI Copilot, Voice Commands & Notebook Studio)

1. Get a key from [Google AI Studio](https://aistudio.google.com)
2. This is **server-only** — set it as a Worker secret, never in frontend code

### 4. Configure, verify & deploy

```bash
# Option A: local .env
cp .env.example .env
# fill in SUPABASE_URL, SUPABASE_ANON_KEY, GOOGLE_CLIENT_ID
node scripts/generate-config.mjs   # writes config.js

# Run production smoke tests locally (no secrets required)
node scripts/smoke-test.mjs

# Set server-only secrets
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put SUPABASE_URL
npx wrangler secret put SUPABASE_ANON_KEY
# Optional model overrides:
# npx wrangler secret put GEMINI_MODEL       # default: gemini-3.5-flash-lite
# npx wrangler secret put GEMINI_TTS_MODEL   # default: gemini-3.8-flash-tts

# Deploy
npx wrangler deploy

# Post-deploy health check
curl -sS https://YOUR_WORKER_DOMAIN/api/health
```

## Environment variables

| Variable | Where | Purpose |
|---|---|---|
| `SUPABASE_URL` | frontend (public) + Worker secret/var | Supabase project URL |
| `SUPABASE_ANON_KEY` | frontend (public) + Worker secret/var | Publishable anon key — safe for browsers, protected by RLS |
| `GOOGLE_CLIENT_ID` | frontend (public) | Google OAuth Web Client ID |
| `GEMINI_API_KEY` | **Worker secret only** | Gemini API key for Copilot, Voice & Notebook Studio |
| `GEMINI_MODEL` | Worker secret/var (optional) | Defaults to `gemini-3.5-flash-lite` |
| `GEMINI_TTS_MODEL` | Worker secret/var (optional) | Defaults to `gemini-3.8-flash-tts` (falls back to browser dual voices if unavailable) |

> **Never** put a Supabase `service_role` key, Google client secret, or refresh token in frontend code. All data access is scoped by Row Level Security (`auth.uid()`), and `/api/copilot` and `/api/notebook` verify the caller's Supabase JWT before calling Gemini.

## Production Checklist

- Run `supabase/migrations/005_notebooks.sql` in Supabase SQL Editor for cross-device Notebook sync (the app works locally if skipped).
- Set `GEMINI_API_KEY` via `npx wrangler secret put GEMINI_API_KEY` and confirm `/api/health` returns `"gemini": true` and `"supabase": true`.
- Verify `wrangler.jsonc` keeps `observability.enabled` and `observability.traces.enabled` set to `true` for live logs and traces.
- **No build step** — plain HTML/CSS/JS served as Worker assets; edit and refresh.
- **Rate limiting** — `/api/copilot` enforces 60 req/min per IP and 20 req/min per user; `/api/notebook` enforces 60 req/min per IP, 15 req/min per user (general), and 4 req/min per user (`audio_tts`).
- **Security headers** — `worker.js` serves strict CSP, HSTS, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Cross-Origin-Opener-Policy: same-origin-allow-popups`, and `Permissions-Policy: camera=(), microphone=(self), geolocation=()`.
