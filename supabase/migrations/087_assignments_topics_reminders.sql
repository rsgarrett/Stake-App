-- One assignment list across every meeting, council topic suggestions,
-- and the bookkeeping for email reminders.
-- Additive only and safe to run more than once.

-- ---------------------------------------------------------------------------
-- 1. Assignments: every assignment made in any meeting lives here, follows the
--    person until it is done, and shows on the next agenda of that meeting.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stake_id UUID NOT NULL REFERENCES public.stakes(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT '',
  assigned_to TEXT NOT NULL DEFAULT '',
  -- Set by the app when the name belongs to someone with a login.
  assigned_user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'Assigned'
    CHECK (status IN ('Assigned', 'In Progress', 'Completed')),
  due_date DATE,
  -- Meeting series the assignment belongs to (e.g. high_council). NULL = general.
  meeting_type TEXT,
  source_meeting_id UUID REFERENCES public.meetings(id) ON DELETE SET NULL,
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS assignments_open_idx
  ON public.assignments (stake_id, meeting_type)
  WHERE status <> 'Completed';
CREATE INDEX IF NOT EXISTS assignments_assigned_user_idx
  ON public.assignments (assigned_user_id)
  WHERE status <> 'Completed';

COMMENT ON TABLE public.assignments IS
  'Assignments made in meetings; one shared list that carries from agenda to agenda until done.';

ALTER TABLE public.assignments ENABLE ROW LEVEL SECURITY;

-- Presidency, clerks and secretaries see everything. Everyone else sees what is
-- assigned to them, what they added, and assignments from the councils they
-- attend (same rule that decides which meetings a high councilor can open).
DROP POLICY IF EXISTS assignments_select ON public.assignments;
CREATE POLICY assignments_select ON public.assignments
  FOR SELECT TO authenticated
  USING (
    stake_id IN (SELECT stake_id FROM public.users WHERE id = auth.uid())
    AND (
      public.has_elevated_role()
      OR assigned_user_id = auth.uid()
      OR created_by = auth.uid()
      OR (meeting_type IS NOT NULL AND public.high_council_can_view_meeting_type(meeting_type))
    )
  );

DROP POLICY IF EXISTS assignments_insert ON public.assignments;
CREATE POLICY assignments_insert ON public.assignments
  FOR INSERT TO authenticated
  WITH CHECK (
    stake_id IN (SELECT stake_id FROM public.users WHERE id = auth.uid())
    AND (
      public.has_elevated_role()
      OR (meeting_type IS NOT NULL AND public.high_council_can_view_meeting_type(meeting_type))
    )
  );

DROP POLICY IF EXISTS assignments_update ON public.assignments;
CREATE POLICY assignments_update ON public.assignments
  FOR UPDATE TO authenticated
  USING (
    stake_id IN (SELECT stake_id FROM public.users WHERE id = auth.uid())
    AND (
      public.has_elevated_role()
      OR assigned_user_id = auth.uid()
      OR created_by = auth.uid()
      OR (meeting_type IS NOT NULL AND public.high_council_can_view_meeting_type(meeting_type))
    )
  )
  WITH CHECK (
    stake_id IN (SELECT stake_id FROM public.users WHERE id = auth.uid())
  );

DROP POLICY IF EXISTS assignments_delete ON public.assignments;
CREATE POLICY assignments_delete ON public.assignments
  FOR DELETE TO authenticated
  USING (
    stake_id IN (SELECT stake_id FROM public.users WHERE id = auth.uid())
    AND (public.has_elevated_role() OR created_by = auth.uid())
  );

-- ---------------------------------------------------------------------------
-- 2. Topics suggested for a council before it meets (from the no-login link
--    or from inside the app).
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.agenda_topic_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stake_id UUID NOT NULL REFERENCES public.stakes(id) ON DELETE CASCADE,
  meeting_type TEXT NOT NULL,
  topic TEXT NOT NULL,
  desired_outcome TEXT NOT NULL DEFAULT 'Counsel'
    CHECK (desired_outcome IN ('Counsel', 'Decision', 'Information')),
  background TEXT,
  submitted_by_name TEXT NOT NULL,
  submitted_by_user UUID REFERENCES public.users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'scheduled', 'declined')),
  meeting_id UUID REFERENCES public.meetings(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS agenda_topic_submissions_open_idx
  ON public.agenda_topic_submissions (stake_id, meeting_type, status);

COMMENT ON TABLE public.agenda_topic_submissions IS
  'Topics council members suggest ahead of a council meeting.';

ALTER TABLE public.agenda_topic_submissions ENABLE ROW LEVEL SECURITY;

-- Presidency, clerks and secretaries review every suggestion. Others see their
-- own, plus suggestions already placed on a council agenda they attend.
DROP POLICY IF EXISTS agenda_topic_submissions_select ON public.agenda_topic_submissions;
CREATE POLICY agenda_topic_submissions_select ON public.agenda_topic_submissions
  FOR SELECT TO authenticated
  USING (
    stake_id IN (SELECT stake_id FROM public.users WHERE id = auth.uid())
    AND (
      public.has_elevated_role()
      OR submitted_by_user = auth.uid()
      OR (status = 'scheduled' AND public.high_council_can_view_meeting_type(meeting_type))
    )
  );

DROP POLICY IF EXISTS agenda_topic_submissions_insert ON public.agenda_topic_submissions;
CREATE POLICY agenda_topic_submissions_insert ON public.agenda_topic_submissions
  FOR INSERT TO authenticated
  WITH CHECK (
    stake_id IN (SELECT stake_id FROM public.users WHERE id = auth.uid())
    AND (public.has_elevated_role() OR submitted_by_user = auth.uid())
  );

DROP POLICY IF EXISTS agenda_topic_submissions_update ON public.agenda_topic_submissions;
CREATE POLICY agenda_topic_submissions_update ON public.agenda_topic_submissions
  FOR UPDATE TO authenticated
  USING (
    public.has_elevated_role()
    AND stake_id IN (SELECT stake_id FROM public.users WHERE id = auth.uid())
  )
  WITH CHECK (
    public.has_elevated_role()
    AND stake_id IN (SELECT stake_id FROM public.users WHERE id = auth.uid())
  );

DROP POLICY IF EXISTS agenda_topic_submissions_delete ON public.agenda_topic_submissions;
CREATE POLICY agenda_topic_submissions_delete ON public.agenda_topic_submissions
  FOR DELETE TO authenticated
  USING (
    public.has_elevated_role()
    AND stake_id IN (SELECT stake_id FROM public.users WHERE id = auth.uid())
  );

-- ---------------------------------------------------------------------------
-- 3. Email reminders: a log so nobody is sent the same reminder twice, and a
--    list of people who asked not to be emailed.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.reminder_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stake_id UUID NOT NULL REFERENCES public.stakes(id) ON DELETE CASCADE,
  recipient_email TEXT NOT NULL,
  kind TEXT NOT NULL,
  -- What the reminder was about, e.g. a meeting id or a week ("2026-W51").
  ref TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'failed')),
  error TEXT,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS reminder_log_once_idx
  ON public.reminder_log (lower(recipient_email), kind, ref)
  WHERE status = 'sent';

COMMENT ON TABLE public.reminder_log IS
  'Email reminders already sent; written only by the server.';

ALTER TABLE public.reminder_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS reminder_log_select ON public.reminder_log;
CREATE POLICY reminder_log_select ON public.reminder_log
  FOR SELECT TO authenticated
  USING (
    public.has_elevated_role()
    AND stake_id IN (SELECT stake_id FROM public.users WHERE id = auth.uid())
  );

-- Anyone who has asked not to be emailed. Keyed by address because many
-- recipients (high councilors) have no login. Read and written only by the
-- server, on behalf of the person signed in or the person who followed the
-- "stop these emails" link in a reminder.
CREATE TABLE IF NOT EXISTS public.reminder_optouts (
  email TEXT PRIMARY KEY CHECK (email = lower(email)),
  stake_id UUID NOT NULL REFERENCES public.stakes(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.reminder_optouts IS
  'Email addresses that asked not to receive reminders; written only by the server.';

ALTER TABLE public.reminder_optouts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS reminder_optouts_select ON public.reminder_optouts;
CREATE POLICY reminder_optouts_select ON public.reminder_optouts
  FOR SELECT TO authenticated
  USING (
    public.has_elevated_role()
    AND stake_id IN (SELECT stake_id FROM public.users WHERE id = auth.uid())
  );

-- ---------------------------------------------------------------------------
-- 4. Keep updated_at current and push changes to open screens.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['assignments', 'agenda_topic_submissions'] LOOP
    IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'update_updated_at_column') THEN
      EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', 'update_' || t || '_updated_at', t);
      EXECUTE format(
        'CREATE TRIGGER %I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION update_updated_at_column()',
        'update_' || t || '_updated_at', t
      );
    END IF;

    EXECUTE format('ALTER TABLE public.%I REPLICA IDENTITY FULL', t);
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = t
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;
