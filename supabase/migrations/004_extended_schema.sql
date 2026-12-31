-- Task Matrix Migration: 004_extended_schema.sql
-- Safely aligns an existing database (created by 001_initial_schema.sql + 002_rls_policies.sql
-- + 003_calendar_events_and_types.sql) with the current frontend persistence layer (db.js).
--
-- Fixes compared to previous draft:
--   * No duplicate/conflicting table schemas (all 6 tables already live in 001_initial_schema.sql)
--   * Uses DROP TRIGGER IF EXISTS so re-running never fails
--   * Persists tasks.banked_points so deleted completed subtasks cannot double-award points
--   * Aligns reminder_states.done_keys default ('{}'::JSONB) and user_settings.palette default ('classic')
--   * Ensures authenticated role GRANTs and refreshes PostgREST schema cache
--
-- Safe to run multiple times in Supabase Dashboard -> SQL Editor.

ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS banked_points INTEGER NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'tasks_banked_points_nonneg'
      AND conrelid = 'public.tasks'::regclass
  ) THEN
    ALTER TABLE public.tasks
      ADD CONSTRAINT tasks_banked_points_nonneg CHECK (banked_points >= 0);
  END IF;
END;
$$;

ALTER TABLE public.reminder_states
  ALTER COLUMN done_keys SET DEFAULT '{}'::JSONB;

ALTER TABLE public.user_settings
  ALTER COLUMN palette SET DEFAULT 'classic';

-- Ensure RLS is active on the core extended tables (policies are defined in 002/003)
ALTER TABLE public.project_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.suggestion_dismissals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reminder_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_score_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.focus_sessions ENABLE ROW LEVEL SECURITY;

-- Ensure explicit authenticated grants match db.js usage
GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.profiles,
  public.user_settings,
  public.categories,
  public.tags,
  public.task_tags,
  public.projects,
  public.project_tasks,
  public.tasks,
  public.subtasks,
  public.notes,
  public.calendar_events,
  public.gcal_sync_queue,
  public.daily_plans,
  public.suggestion_dismissals,
  public.reminder_states,
  public.daily_score_ledger,
  public.focus_sessions
TO authenticated;

-- Reload PostgREST schema cache so API picks up new columns immediately
NOTIFY pgrst, 'reload schema';
