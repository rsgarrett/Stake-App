-- Stake conference planning checklist: one row per task (what, who, by when,
-- done or not) for a conference on the Conferences page.
-- Additive only and safe to run more than once.

-- ---------------------------------------------------------------------------
-- 1. Table. Tasks belong to a conference event (special_events) and are
--    removed with it.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.conference_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES public.special_events(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT '',
  -- Free text: a name or a group ("Stake clerk", "Elders quorum"). Not a login.
  owner_name TEXT,
  due_date DATE,
  done BOOLEAN NOT NULL DEFAULT false,
  done_at TIMESTAMPTZ,
  -- Short planning note only (no confidential member information).
  note TEXT,
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- If an earlier draft of this table exists, make sure every column is there.
ALTER TABLE public.conference_tasks ADD COLUMN IF NOT EXISTS title TEXT NOT NULL DEFAULT '';
ALTER TABLE public.conference_tasks ADD COLUMN IF NOT EXISTS owner_name TEXT;
ALTER TABLE public.conference_tasks ADD COLUMN IF NOT EXISTS due_date DATE;
ALTER TABLE public.conference_tasks ADD COLUMN IF NOT EXISTS done BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.conference_tasks ADD COLUMN IF NOT EXISTS done_at TIMESTAMPTZ;
ALTER TABLE public.conference_tasks ADD COLUMN IF NOT EXISTS note TEXT;
ALTER TABLE public.conference_tasks ADD COLUMN IF NOT EXISTS display_order INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.conference_tasks ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE public.conference_tasks ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS conference_tasks_event_due_idx
  ON public.conference_tasks (event_id, due_date);

COMMENT ON TABLE public.conference_tasks IS
  'Planning checklist for a stake conference or special event: task, owner, due date, done.';

-- ---------------------------------------------------------------------------
-- 2. Keep updated_at current (uses the shared trigger function when present).
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regprocedure('public.update_updated_at_column()') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS update_conference_tasks_updated_at ON public.conference_tasks;
    CREATE TRIGGER update_conference_tasks_updated_at
      BEFORE UPDATE ON public.conference_tasks
      FOR EACH ROW
      EXECUTE FUNCTION public.update_updated_at_column();
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 3. Access. Same reach as the other conference planning tables (sessions,
--    program items, notes): any signed-in leader can read and edit them. Here
--    it is tied to the conference itself, so a task is only reachable by
--    people in the stake that owns the conference. Logged-out visitors get
--    nothing.
-- ---------------------------------------------------------------------------
ALTER TABLE public.conference_tasks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS conference_tasks_select ON public.conference_tasks;
CREATE POLICY conference_tasks_select ON public.conference_tasks
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.special_events se
      WHERE se.id = conference_tasks.event_id
        AND se.stake_id IN (SELECT stake_id FROM public.users WHERE id = auth.uid())
    )
  );

DROP POLICY IF EXISTS conference_tasks_write ON public.conference_tasks;
CREATE POLICY conference_tasks_write ON public.conference_tasks
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.special_events se
      WHERE se.id = conference_tasks.event_id
        AND se.stake_id IN (SELECT stake_id FROM public.users WHERE id = auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.special_events se
      WHERE se.id = conference_tasks.event_id
        AND se.stake_id IN (SELECT stake_id FROM public.users WHERE id = auth.uid())
    )
  );

REVOKE ALL ON public.conference_tasks FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.conference_tasks TO authenticated;

-- ---------------------------------------------------------------------------
-- 4. Live updates: publish the table so everyone with the checklist open sees
--    changes right away (same idempotent pattern as 085 / 086).
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.conference_tasks') IS NULL THEN
    RETURN;
  END IF;
  ALTER TABLE public.conference_tasks REPLICA IDENTITY FULL;
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime'
         AND schemaname = 'public'
         AND tablename = 'conference_tasks'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.conference_tasks;
  END IF;
END $$;

-- Let the Data API see the new table right away.
NOTIFY pgrst, 'reload schema';
