-- Task Matrix Migration: 005_notebooks.sql
-- Adds Gemini Notebook Studio persistence (notebooks, sources, and generated artifacts)
-- with strict Row Level Security using (select auth.uid()) for optimal Postgres plan caching.
--
-- Idempotent and safe to run multiple times in Supabase Dashboard -> SQL Editor.

CREATE TABLE IF NOT EXISTS public.notebooks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  task_id UUID REFERENCES public.tasks(id) ON DELETE SET NULL,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  summary TEXT NOT NULL DEFAULT '' CHECK (char_length(summary) <= 2000),
  language TEXT NOT NULL DEFAULT 'auto' CHECK (char_length(language) <= 24),
  chat_history JSONB NOT NULL DEFAULT '[]'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notebooks_user_updated
  ON public.notebooks(user_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_notebooks_task_id
  ON public.notebooks(task_id)
  WHERE task_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_notebooks_updated_at ON public.notebooks;
CREATE TRIGGER trg_notebooks_updated_at
  BEFORE UPDATE ON public.notebooks
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.notebook_sources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  notebook_id UUID NOT NULL REFERENCES public.notebooks(id) ON DELETE CASCADE,
  source_type TEXT NOT NULL DEFAULT 'text'
    CHECK (source_type IN ('text', 'url', 'file', 'task', 'note', 'project')),
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 180),
  content TEXT NOT NULL DEFAULT '' CHECK (char_length(content) <= 100000),
  source_url TEXT CHECK (source_url IS NULL OR (char_length(source_url) <= 2048 AND source_url ~* '^https?://')),
  mime_type TEXT CHECK (mime_type IS NULL OR char_length(mime_type) <= 120),
  selected BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notebook_sources_nb_order
  ON public.notebook_sources(notebook_id, sort_order ASC);

CREATE INDEX IF NOT EXISTS idx_notebook_sources_user_id
  ON public.notebook_sources(user_id);

DROP TRIGGER IF EXISTS trg_notebook_sources_updated_at ON public.notebook_sources;
CREATE TRIGGER trg_notebook_sources_updated_at
  BEFORE UPDATE ON public.notebook_sources
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.notebook_artifacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  notebook_id UUID NOT NULL REFERENCES public.notebooks(id) ON DELETE CASCADE,
  artifact_type TEXT NOT NULL
    CHECK (artifact_type IN (
      'briefing', 'study_guide', 'faq', 'timeline',
      'quiz', 'flashcards', 'mind_map', 'audio_script',
      'slides', 'note'
    )),
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 180),
  payload JSONB NOT NULL DEFAULT '{}'::JSONB,
  language TEXT NOT NULL DEFAULT 'en-US' CHECK (char_length(language) <= 24),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notebook_artifacts_nb_created
  ON public.notebook_artifacts(notebook_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notebook_artifacts_user_id
  ON public.notebook_artifacts(user_id);

DROP TRIGGER IF EXISTS trg_notebook_artifacts_updated_at ON public.notebook_artifacts;
CREATE TRIGGER trg_notebook_artifacts_updated_at
  BEFORE UPDATE ON public.notebook_artifacts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Row Level Security (strict per-user isolation with cached auth.uid())
ALTER TABLE public.notebooks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notebook_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notebook_artifacts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "notebooks_select_own" ON public.notebooks;
CREATE POLICY "notebooks_select_own" ON public.notebooks
  FOR SELECT TO authenticated
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "notebooks_insert_own" ON public.notebooks;
CREATE POLICY "notebooks_insert_own" ON public.notebooks
  FOR INSERT TO authenticated
  WITH CHECK (
    (select auth.uid()) = user_id
    AND (
      task_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.tasks t
        WHERE t.id = task_id AND t.user_id = (select auth.uid())
      )
    )
  );

DROP POLICY IF EXISTS "notebooks_update_own" ON public.notebooks;
CREATE POLICY "notebooks_update_own" ON public.notebooks
  FOR UPDATE TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK (
    (select auth.uid()) = user_id
    AND (
      task_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.tasks t
        WHERE t.id = task_id AND t.user_id = (select auth.uid())
      )
    )
  );

DROP POLICY IF EXISTS "notebooks_delete_own" ON public.notebooks;
CREATE POLICY "notebooks_delete_own" ON public.notebooks
  FOR DELETE TO authenticated
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "notebook_sources_select_own" ON public.notebook_sources;
CREATE POLICY "notebook_sources_select_own" ON public.notebook_sources
  FOR SELECT TO authenticated
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "notebook_sources_insert_own" ON public.notebook_sources;
CREATE POLICY "notebook_sources_insert_own" ON public.notebook_sources
  FOR INSERT TO authenticated
  WITH CHECK (
    (select auth.uid()) = user_id
    AND EXISTS (
      SELECT 1 FROM public.notebooks n
      WHERE n.id = notebook_id AND n.user_id = (select auth.uid())
    )
  );

DROP POLICY IF EXISTS "notebook_sources_update_own" ON public.notebook_sources;
CREATE POLICY "notebook_sources_update_own" ON public.notebook_sources
  FOR UPDATE TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK (
    (select auth.uid()) = user_id
    AND EXISTS (
      SELECT 1 FROM public.notebooks n
      WHERE n.id = notebook_id AND n.user_id = (select auth.uid())
    )
  );

DROP POLICY IF EXISTS "notebook_sources_delete_own" ON public.notebook_sources;
CREATE POLICY "notebook_sources_delete_own" ON public.notebook_sources
  FOR DELETE TO authenticated
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "notebook_artifacts_select_own" ON public.notebook_artifacts;
CREATE POLICY "notebook_artifacts_select_own" ON public.notebook_artifacts
  FOR SELECT TO authenticated
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "notebook_artifacts_insert_own" ON public.notebook_artifacts;
CREATE POLICY "notebook_artifacts_insert_own" ON public.notebook_artifacts
  FOR INSERT TO authenticated
  WITH CHECK (
    (select auth.uid()) = user_id
    AND EXISTS (
      SELECT 1 FROM public.notebooks n
      WHERE n.id = notebook_id AND n.user_id = (select auth.uid())
    )
  );

DROP POLICY IF EXISTS "notebook_artifacts_update_own" ON public.notebook_artifacts;
CREATE POLICY "notebook_artifacts_update_own" ON public.notebook_artifacts
  FOR UPDATE TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK (
    (select auth.uid()) = user_id
    AND EXISTS (
      SELECT 1 FROM public.notebooks n
      WHERE n.id = notebook_id AND n.user_id = (select auth.uid())
    )
  );

DROP POLICY IF EXISTS "notebook_artifacts_delete_own" ON public.notebook_artifacts;
CREATE POLICY "notebook_artifacts_delete_own" ON public.notebook_artifacts
  FOR DELETE TO authenticated
  USING ((select auth.uid()) = user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.notebooks,
  public.notebook_sources,
  public.notebook_artifacts
TO authenticated;

NOTIFY pgrst, 'reload schema';
