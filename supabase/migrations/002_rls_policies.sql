-- Task Matrix Row Level Security (RLS) Policies
-- Migration: 002_rls_policies.sql
-- Enforces strict per-user data isolation on the PostgreSQL database layer using auth.uid().
-- Every table enforces SELECT, INSERT, UPDATE, DELETE only for records owned by the authenticated user.

-- ---------------------------------------------------------------------------
-- Helper: Enable RLS on every application table
-- ---------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subtasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_tags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calendar_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gcal_sync_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.suggestion_dismissals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reminder_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_score_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.focus_sessions ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 1. profiles (owner column: id)
-- ---------------------------------------------------------------------------
CREATE POLICY profiles_select_own ON public.profiles
  FOR SELECT USING (auth.uid() = id);
CREATE POLICY profiles_insert_own ON public.profiles
  FOR INSERT WITH CHECK (auth.uid() = id);
CREATE POLICY profiles_update_own ON public.profiles
  FOR UPDATE USING (auth.uid() = id) WITH CHECK (auth.uid() = id);
CREATE POLICY profiles_delete_own ON public.profiles
  FOR DELETE USING (auth.uid() = id);

-- ---------------------------------------------------------------------------
-- 2. user_settings (owner column: user_id)
-- ---------------------------------------------------------------------------
CREATE POLICY user_settings_select_own ON public.user_settings
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY user_settings_insert_own ON public.user_settings
  FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY user_settings_update_own ON public.user_settings
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY user_settings_delete_own ON public.user_settings
  FOR DELETE USING (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- 3. categories & tags & task_tags
-- ---------------------------------------------------------------------------
CREATE POLICY categories_select_own ON public.categories
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY categories_insert_own ON public.categories
  FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY categories_update_own ON public.categories
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY categories_delete_own ON public.categories
  FOR DELETE USING (auth.uid() = user_id);

CREATE POLICY tags_select_own ON public.tags
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY tags_insert_own ON public.tags
  FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY tags_update_own ON public.tags
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY tags_delete_own ON public.tags
  FOR DELETE USING (auth.uid() = user_id);

CREATE POLICY task_tags_select_own ON public.task_tags
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY task_tags_insert_own ON public.task_tags
  FOR INSERT WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (SELECT 1 FROM public.tasks t WHERE t.id = task_id AND t.user_id = auth.uid())
    AND EXISTS (SELECT 1 FROM public.tags g WHERE g.id = tag_id AND g.user_id = auth.uid())
  );
CREATE POLICY task_tags_delete_own ON public.task_tags
  FOR DELETE USING (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- 4. projects & project_tasks
-- ---------------------------------------------------------------------------
CREATE POLICY projects_select_own ON public.projects
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY projects_insert_own ON public.projects
  FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY projects_update_own ON public.projects
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY projects_delete_own ON public.projects
  FOR DELETE USING (auth.uid() = user_id);

CREATE POLICY project_tasks_select_own ON public.project_tasks
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY project_tasks_insert_own ON public.project_tasks
  FOR INSERT WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_id AND p.user_id = auth.uid())
  );
CREATE POLICY project_tasks_update_own ON public.project_tasks
  FOR UPDATE USING (auth.uid() = user_id)
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_id AND p.user_id = auth.uid())
  );
CREATE POLICY project_tasks_delete_own ON public.project_tasks
  FOR DELETE USING (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- 5. tasks & subtasks
-- ---------------------------------------------------------------------------
CREATE POLICY tasks_select_own ON public.tasks
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY tasks_insert_own ON public.tasks
  FOR INSERT WITH CHECK (
    auth.uid() = user_id
    AND (project_id IS NULL OR EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_id AND p.user_id = auth.uid()))
    AND (category_id IS NULL OR EXISTS (SELECT 1 FROM public.categories c WHERE c.id = category_id AND c.user_id = auth.uid()))
  );
CREATE POLICY tasks_update_own ON public.tasks
  FOR UPDATE USING (auth.uid() = user_id)
  WITH CHECK (
    auth.uid() = user_id
    AND (project_id IS NULL OR EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_id AND p.user_id = auth.uid()))
    AND (category_id IS NULL OR EXISTS (SELECT 1 FROM public.categories c WHERE c.id = category_id AND c.user_id = auth.uid()))
  );
CREATE POLICY tasks_delete_own ON public.tasks
  FOR DELETE USING (auth.uid() = user_id);

CREATE POLICY subtasks_select_own ON public.subtasks
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY subtasks_insert_own ON public.subtasks
  FOR INSERT WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (SELECT 1 FROM public.tasks t WHERE t.id = task_id AND t.user_id = auth.uid())
  );
CREATE POLICY subtasks_update_own ON public.subtasks
  FOR UPDATE USING (auth.uid() = user_id)
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (SELECT 1 FROM public.tasks t WHERE t.id = task_id AND t.user_id = auth.uid())
  );
CREATE POLICY subtasks_delete_own ON public.subtasks
  FOR DELETE USING (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- 6. notes
-- ---------------------------------------------------------------------------
CREATE POLICY notes_select_own ON public.notes
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY notes_insert_own ON public.notes
  FOR INSERT WITH CHECK (
    auth.uid() = user_id
    AND (project_id IS NULL OR EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_id AND p.user_id = auth.uid()))
  );
CREATE POLICY notes_update_own ON public.notes
  FOR UPDATE USING (auth.uid() = user_id)
  WITH CHECK (
    auth.uid() = user_id
    AND (project_id IS NULL OR EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_id AND p.user_id = auth.uid()))
  );
CREATE POLICY notes_delete_own ON public.notes
  FOR DELETE USING (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- 7. calendar_events & gcal_sync_queue
-- ---------------------------------------------------------------------------
CREATE POLICY calendar_events_select_own ON public.calendar_events
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY calendar_events_insert_own ON public.calendar_events
  FOR INSERT WITH CHECK (
    auth.uid() = user_id
    AND (task_id IS NULL OR EXISTS (SELECT 1 FROM public.tasks t WHERE t.id = task_id AND t.user_id = auth.uid()))
  );
CREATE POLICY calendar_events_update_own ON public.calendar_events
  FOR UPDATE USING (auth.uid() = user_id)
  WITH CHECK (
    auth.uid() = user_id
    AND (task_id IS NULL OR EXISTS (SELECT 1 FROM public.tasks t WHERE t.id = task_id AND t.user_id = auth.uid()))
  );
CREATE POLICY calendar_events_delete_own ON public.calendar_events
  FOR DELETE USING (auth.uid() = user_id);

CREATE POLICY gcal_sync_queue_select_own ON public.gcal_sync_queue
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY gcal_sync_queue_insert_own ON public.gcal_sync_queue
  FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY gcal_sync_queue_update_own ON public.gcal_sync_queue
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY gcal_sync_queue_delete_own ON public.gcal_sync_queue
  FOR DELETE USING (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- 8. daily_plans, suggestion_dismissals, reminder_states
-- ---------------------------------------------------------------------------
CREATE POLICY daily_plans_select_own ON public.daily_plans
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY daily_plans_insert_own ON public.daily_plans
  FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY daily_plans_update_own ON public.daily_plans
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY daily_plans_delete_own ON public.daily_plans
  FOR DELETE USING (auth.uid() = user_id);

CREATE POLICY suggestion_dismissals_select_own ON public.suggestion_dismissals
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY suggestion_dismissals_insert_own ON public.suggestion_dismissals
  FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY suggestion_dismissals_update_own ON public.suggestion_dismissals
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY suggestion_dismissals_delete_own ON public.suggestion_dismissals
  FOR DELETE USING (auth.uid() = user_id);

CREATE POLICY reminder_states_select_own ON public.reminder_states
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY reminder_states_insert_own ON public.reminder_states
  FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY reminder_states_update_own ON public.reminder_states
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY reminder_states_delete_own ON public.reminder_states
  FOR DELETE USING (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- 9. daily_score_ledger & focus_sessions
-- ---------------------------------------------------------------------------
CREATE POLICY daily_score_ledger_select_own ON public.daily_score_ledger
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY daily_score_ledger_insert_own ON public.daily_score_ledger
  FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY daily_score_ledger_update_own ON public.daily_score_ledger
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY daily_score_ledger_delete_own ON public.daily_score_ledger
  FOR DELETE USING (auth.uid() = user_id);

CREATE POLICY focus_sessions_select_own ON public.focus_sessions
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY focus_sessions_insert_own ON public.focus_sessions
  FOR INSERT WITH CHECK (
    auth.uid() = user_id
    AND (task_id IS NULL OR EXISTS (SELECT 1 FROM public.tasks t WHERE t.id = task_id AND t.user_id = auth.uid()))
  );
CREATE POLICY focus_sessions_update_own ON public.focus_sessions
  FOR UPDATE USING (auth.uid() = user_id)
  WITH CHECK (
    auth.uid() = user_id
    AND (task_id IS NULL OR EXISTS (SELECT 1 FROM public.tasks t WHERE t.id = task_id AND t.user_id = auth.uid()))
  );
CREATE POLICY focus_sessions_delete_own ON public.focus_sessions
  FOR DELETE USING (auth.uid() = user_id);
