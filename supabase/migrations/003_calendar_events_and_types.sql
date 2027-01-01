-- Task Matrix Migration: 003_calendar_events_and_types.sql
-- Idempotently ensures public.calendar_events (plus event_type for student schedules:
-- event / class / lab / holiday) and public.gcal_sync_queue exist with strict RLS,
-- grants, indexes, and updated_at triggers, then refreshes the PostgREST schema cache.
--
-- Safe to run multiple times in Supabase Dashboard -> SQL Editor.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Ensure updated_at trigger helper exists (in case 001 was partially applied)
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

-- 1. public.calendar_events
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
  event_type TEXT NOT NULL DEFAULT 'event' CHECK (event_type IN ('event', 'class', 'lab', 'holiday')),
  done BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT NOT NULL DEFAULT '',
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

-- Add event_type safely if calendar_events already existed from 001
ALTER TABLE public.calendar_events
  ADD COLUMN IF NOT EXISTS event_type TEXT NOT NULL DEFAULT 'event';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'calendar_events_event_type_check'
      AND conrelid = 'public.calendar_events'::regclass
  ) THEN
    ALTER TABLE public.calendar_events
      ADD CONSTRAINT calendar_events_event_type_check
      CHECK (event_type IN ('event', 'class', 'lab', 'holiday'));
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS idx_calendar_events_user_date
  ON public.calendar_events(user_id, event_date);

CREATE UNIQUE INDEX IF NOT EXISTS idx_calendar_events_user_gcal
  ON public.calendar_events(user_id, gcal_event_id)
  WHERE gcal_event_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_calendar_events_updated_at ON public.calendar_events;
CREATE TRIGGER trg_calendar_events_updated_at
  BEFORE UPDATE ON public.calendar_events
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.calendar_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS calendar_events_select_own ON public.calendar_events;
CREATE POLICY calendar_events_select_own ON public.calendar_events
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS calendar_events_insert_own ON public.calendar_events;
CREATE POLICY calendar_events_insert_own ON public.calendar_events
  FOR INSERT WITH CHECK (
    auth.uid() = user_id
    AND (task_id IS NULL OR EXISTS (SELECT 1 FROM public.tasks t WHERE t.id = task_id AND t.user_id = auth.uid()))
  );

DROP POLICY IF EXISTS calendar_events_update_own ON public.calendar_events;
CREATE POLICY calendar_events_update_own ON public.calendar_events
  FOR UPDATE USING (auth.uid() = user_id)
  WITH CHECK (
    auth.uid() = user_id
    AND (task_id IS NULL OR EXISTS (SELECT 1 FROM public.tasks t WHERE t.id = task_id AND t.user_id = auth.uid()))
  );

DROP POLICY IF EXISTS calendar_events_delete_own ON public.calendar_events;
CREATE POLICY calendar_events_delete_own ON public.calendar_events
  FOR DELETE USING (auth.uid() = user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.calendar_events TO authenticated;

-- 2. public.gcal_sync_queue (depends on calendar_events)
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

CREATE INDEX IF NOT EXISTS idx_gcal_sync_queue_user
  ON public.gcal_sync_queue(user_id, created_at);

DROP TRIGGER IF EXISTS trg_gcal_sync_queue_updated_at ON public.gcal_sync_queue;
CREATE TRIGGER trg_gcal_sync_queue_updated_at
  BEFORE UPDATE ON public.gcal_sync_queue
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.gcal_sync_queue ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS gcal_sync_queue_select_own ON public.gcal_sync_queue;
CREATE POLICY gcal_sync_queue_select_own ON public.gcal_sync_queue
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS gcal_sync_queue_insert_own ON public.gcal_sync_queue;
CREATE POLICY gcal_sync_queue_insert_own ON public.gcal_sync_queue
  FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS gcal_sync_queue_update_own ON public.gcal_sync_queue;
CREATE POLICY gcal_sync_queue_update_own ON public.gcal_sync_queue
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS gcal_sync_queue_delete_own ON public.gcal_sync_queue;
CREATE POLICY gcal_sync_queue_delete_own ON public.gcal_sync_queue
  FOR DELETE USING (auth.uid() = user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.gcal_sync_queue TO authenticated;

-- 3. Reload PostgREST schema cache so API picks up new/updated tables immediately
NOTIFY pgrst, 'reload schema';
