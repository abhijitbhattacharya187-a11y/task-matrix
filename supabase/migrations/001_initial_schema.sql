-- Task Matrix PostgreSQL Schema for Supabase
-- Migration: 001_initial_schema.sql
-- Supports: User Profiles, Categories & Tags, Priorities, Projects, Tasks & Subtasks,
-- Notes, Calendar Events & GCal Queue, Daily Planning & Smart Suggestions,
-- User Settings, Dashboard Score Ledger, Focus Sessions, and Reminder States.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ---------------------------------------------------------------------------
-- 1. Shared updated_at trigger function
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. User Profiles (1:1 with auth.users)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  full_name TEXT NOT NULL DEFAULT '',
  avatar_url TEXT,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT profiles_email_unique UNIQUE (email)
);

CREATE INDEX IF NOT EXISTS idx_profiles_email ON public.profiles(email);

CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 3. User Settings & Preferences (1:1 with auth.users)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_settings (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  theme TEXT NOT NULL DEFAULT 'auto' CHECK (theme IN ('auto', 'light', 'dark')),
  palette TEXT NOT NULL DEFAULT 'warm',
  hour_format TEXT NOT NULL DEFAULT '12' CHECK (hour_format IN ('12', '24')),
  sound_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  default_duration_min INTEGER NOT NULL DEFAULT 30 CHECK (default_duration_min > 0 AND default_duration_min <= 480),
  daily_points_goal INTEGER NOT NULL DEFAULT 10 CHECK (daily_points_goal >= 1 AND daily_points_goal <= 500),
  show_matrix BOOLEAN NOT NULL DEFAULT TRUE,
  show_calendar BOOLEAN NOT NULL DEFAULT TRUE,
  show_myday BOOLEAN NOT NULL DEFAULT TRUE,
  show_suggestions BOOLEAN NOT NULL DEFAULT TRUE,
  show_focus BOOLEAN NOT NULL DEFAULT TRUE,
  show_notes BOOLEAN NOT NULL DEFAULT TRUE,
  show_projects BOOLEAN NOT NULL DEFAULT TRUE,
  gcal_calendar_id TEXT NOT NULL DEFAULT 'primary',
  gcal_auto_sync BOOLEAN NOT NULL DEFAULT FALSE,
  last_rollover_day DATE,
  extra_prefs JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_user_settings_updated_at
  BEFORE UPDATE ON public.user_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 4. Categories & Tags
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#c26d4a',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT categories_user_name_unique UNIQUE (user_id, name)
);

CREATE INDEX IF NOT EXISTS idx_categories_user_id ON public.categories(user_id);

CREATE TRIGGER trg_categories_updated_at
  BEFORE UPDATE ON public.categories
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.tags (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#6b7280',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT tags_user_name_unique UNIQUE (user_id, name)
);

CREATE INDEX IF NOT EXISTS idx_tags_user_id ON public.tags(user_id);

-- ---------------------------------------------------------------------------
-- 5. Projects & Project Tasks
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'completed', 'archived')),
  color TEXT NOT NULL DEFAULT '#4a8b78',
  due_date DATE,
  due_at TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  client_ts BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_projects_user_status ON public.projects(user_id, status);

CREATE TRIGGER trg_projects_updated_at
  BEFORE UPDATE ON public.projects
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.project_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  done BOOLEAN NOT NULL DEFAULT FALSE,
  done_day DATE,
  pts INTEGER,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_project_tasks_project ON public.project_tasks(user_id, project_id, sort_order);

CREATE TRIGGER trg_project_tasks_updated_at
  BEFORE UPDATE ON public.project_tasks
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 6. Tasks & Subtasks (Core Task Matrix + My Day + Priorities + Rollover)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  project_id UUID REFERENCES public.projects(id) ON DELETE SET NULL,
  category_id UUID REFERENCES public.categories(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  -- Eisenhower Matrix quadrant keys matching existing app:
  -- 'imp-long' (Do it now), 'imp-short' (Schedule it), 'low-long' (Delegate it), 'low-short' (Eliminate it)
  quadrant TEXT NOT NULL DEFAULT 'imp-long' CHECK (quadrant IN ('imp-long', 'imp-short', 'low-long', 'low-short')),
  priority_level TEXT NOT NULL DEFAULT 'high' CHECK (priority_level IN ('critical', 'high', 'medium', 'low')),
  priority_points INTEGER NOT NULL DEFAULT 50 CHECK (priority_points >= 0 AND priority_points <= 200),
  importance BOOLEAN NOT NULL DEFAULT TRUE,
  urgency BOOLEAN NOT NULL DEFAULT TRUE,
  horizon TEXT NOT NULL DEFAULT 'long' CHECK (horizon IN ('long', 'short')),
  category_label TEXT NOT NULL DEFAULT '',
  due_date DATE,
  scheduled_date DATE,
  scheduled_time TEXT,
  duration_min INTEGER NOT NULL DEFAULT 30 CHECK (duration_min >= 5 AND duration_min <= 480),
  done BOOLEAN NOT NULL DEFAULT FALSE,
  completed_at TIMESTAMPTZ,
  done_day DATE,
  client_ts BIGINT,
  in_my_day BOOLEAN NOT NULL DEFAULT FALSE,
  my_day_date DATE,
  -- Smart Suggestions & End-of-Day Rollover fields
  is_suggestion BOOLEAN NOT NULL DEFAULT FALSE,
  suggestion_source TEXT CHECK (suggestion_source IN ('rollover', 'contextual', 'manual')),
  rolled_from_date DATE,
  rollover_count INTEGER NOT NULL DEFAULT 0,
  recurrence TEXT NOT NULL DEFAULT 'none' CHECK (recurrence IN ('none', 'daily', 'weekdays', 'weekly')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tasks_user_quadrant_done ON public.tasks(user_id, quadrant, done);
CREATE INDEX IF NOT EXISTS idx_tasks_user_scheduled ON public.tasks(user_id, scheduled_date, done);
CREATE INDEX IF NOT EXISTS idx_tasks_user_due ON public.tasks(user_id, due_date, done);
CREATE INDEX IF NOT EXISTS idx_tasks_user_suggestion ON public.tasks(user_id, is_suggestion, rolled_from_date);

CREATE TRIGGER trg_tasks_updated_at
  BEFORE UPDATE ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.subtasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  task_id UUID NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  done BOOLEAN NOT NULL DEFAULT FALSE,
  done_day DATE,
  pts INTEGER,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_subtasks_task_id ON public.subtasks(user_id, task_id, sort_order);

CREATE TRIGGER trg_subtasks_updated_at
  BEFORE UPDATE ON public.subtasks
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.task_tags (
  task_id UUID NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  tag_id UUID NOT NULL REFERENCES public.tags(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (task_id, tag_id)
);

CREATE INDEX IF NOT EXISTS idx_task_tags_user_tag ON public.task_tags(user_id, tag_id);

-- ---------------------------------------------------------------------------
-- 7. Notes
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  project_id UUID REFERENCES public.projects(id) ON DELETE SET NULL,
  title TEXT NOT NULL DEFAULT 'Untitled Note',
  content TEXT NOT NULL DEFAULT '',
  pinned BOOLEAN NOT NULL DEFAULT FALSE,
  color TEXT,
  due_at TEXT NOT NULL DEFAULT '',
  client_ts BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notes_user_pinned_updated ON public.notes(user_id, pinned DESC, updated_at DESC);

CREATE TRIGGER trg_notes_updated_at
  BEFORE UPDATE ON public.notes
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 8. Calendar Events & Google Calendar Sync Queue
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.calendar_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  task_id UUID REFERENCES public.tasks(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  event_date DATE NOT NULL,
  start_time TEXT NOT NULL DEFAULT '09:00',
  end_time TEXT NOT NULL DEFAULT '',
  duration_min INTEGER NOT NULL DEFAULT 30 CHECK (duration_min >= 5 AND duration_min <= 720),
  quadrant TEXT CHECK (quadrant IN ('imp-long', 'imp-short', 'low-long', 'low-short')),
  done BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT NOT NULL DEFAULT '',
  -- Google Calendar sync metadata
  gcal_event_id TEXT,
  gcal_calendar_id TEXT DEFAULT 'primary',
  sync_state TEXT NOT NULL DEFAULT 'local' CHECK (sync_state IN ('local', 'synced', 'pending', 'error')),
  sync_err TEXT NOT NULL DEFAULT '',
  gcal_etag TEXT,
  client_ts BIGINT,
  last_synced_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_calendar_events_user_date ON public.calendar_events(user_id, event_date);
CREATE UNIQUE INDEX IF NOT EXISTS idx_calendar_events_user_gcal ON public.calendar_events(user_id, gcal_event_id) WHERE gcal_event_id IS NOT NULL;

CREATE TRIGGER trg_calendar_events_updated_at
  BEFORE UPDATE ON public.calendar_events
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.gcal_sync_queue (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  event_id UUID REFERENCES public.calendar_events(id) ON DELETE CASCADE,
  gcal_event_id TEXT,
  operation TEXT NOT NULL CHECK (operation IN ('create', 'update', 'delete')),
  payload JSONB NOT NULL DEFAULT '{}'::JSONB,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_gcal_sync_queue_user ON public.gcal_sync_queue(user_id, created_at);

CREATE TRIGGER trg_gcal_sync_queue_updated_at
  BEFORE UPDATE ON public.gcal_sync_queue
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 9. Daily Planning, Smart Suggestions Dismissals, and Reminder States
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.daily_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  plan_date DATE NOT NULL,
  top_focus TEXT NOT NULL DEFAULT '',
  reflection TEXT NOT NULL DEFAULT '',
  task_ids JSONB NOT NULL DEFAULT '[]'::JSONB,
  completed_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT daily_plans_user_date_unique UNIQUE (user_id, plan_date)
);

CREATE INDEX IF NOT EXISTS idx_daily_plans_user_date ON public.daily_plans(user_id, plan_date DESC);

CREATE TRIGGER trg_daily_plans_updated_at
  BEFORE UPDATE ON public.daily_plans
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.suggestion_dismissals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  suggestion_key TEXT NOT NULL,
  quadrant TEXT NOT NULL CHECK (quadrant IN ('imp-long', 'imp-short', 'low-long', 'low-short')),
  dismissed_date DATE NOT NULL DEFAULT CURRENT_DATE,
  expires_at BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT suggestion_dismissals_unique UNIQUE (user_id, suggestion_key)
);

CREATE INDEX IF NOT EXISTS idx_suggestion_dismissals_user ON public.suggestion_dismissals(user_id);

CREATE TABLE IF NOT EXISTS public.reminder_states (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reminder_date DATE NOT NULL,
  done_keys JSONB NOT NULL DEFAULT '[]'::JSONB,
  snoozed_until JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT reminder_states_user_date_unique UNIQUE (user_id, reminder_date)
);

CREATE TRIGGER trg_reminder_states_updated_at
  BEFORE UPDATE ON public.reminder_states
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 10. Dashboard Statistics: Daily Score Ledger & Focus Sessions
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.daily_score_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  score_date DATE NOT NULL,
  total_points INTEGER NOT NULL DEFAULT 0 CHECK (total_points >= 0),
  quadrant_points JSONB NOT NULL DEFAULT '{"imp-long":0,"imp-short":0,"low-long":0,"low-short":0}'::JSONB,
  tasks_completed INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT daily_score_ledger_user_date_unique UNIQUE (user_id, score_date)
);

CREATE INDEX IF NOT EXISTS idx_daily_score_ledger_user_date ON public.daily_score_ledger(user_id, score_date DESC);

CREATE TRIGGER trg_daily_score_ledger_updated_at
  BEFORE UPDATE ON public.daily_score_ledger
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.focus_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  task_id UUID REFERENCES public.tasks(id) ON DELETE SET NULL,
  task_title TEXT NOT NULL DEFAULT '',
  quadrant TEXT CHECK (quadrant IN ('imp-long', 'imp-short', 'low-long', 'low-short')),
  session_date DATE NOT NULL DEFAULT CURRENT_DATE,
  started_at BIGINT,
  duration_sec INTEGER NOT NULL DEFAULT 0 CHECK (duration_sec >= 0),
  planned_minutes INTEGER NOT NULL DEFAULT 25 CHECK (planned_minutes >= 0 AND planned_minutes <= 360),
  actual_minutes INTEGER NOT NULL DEFAULT 0 CHECK (actual_minutes >= 0 AND actual_minutes <= 360),
  quality SMALLINT CHECK (quality >= 0 AND quality <= 5),
  percent_complete SMALLINT CHECK (percent_complete >= 0 AND percent_complete <= 100),
  distractions SMALLINT NOT NULL DEFAULT 0 CHECK (distractions >= 0),
  completed BOOLEAN NOT NULL DEFAULT FALSE,
  reflection TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_focus_sessions_user_date ON public.focus_sessions(user_id, session_date DESC);

CREATE TRIGGER trg_focus_sessions_updated_at
  BEFORE UPDATE ON public.focus_sessions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 11. Automatic Profile & Default Settings Creation on Supabase Auth Signup
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name)
  VALUES (
    NEW.id,
    COALESCE(NEW.email, ''),
    COALESCE(NEW.raw_user_meta_data->>'full_name', '')
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.user_settings (user_id)
  VALUES (NEW.id)
  ON CONFLICT (user_id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
