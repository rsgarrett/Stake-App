-- ============================================================================
-- Stake App database update, December 2026.
--
-- Paste this whole file into the Supabase SQL editor and press Run.
-- It only adds new tables and columns. It deletes nothing, and it is safe to
-- run a second time. It is the five files 087 to 091 in supabase/migrations,
-- joined together in order.
-- ============================================================================

-- >>>>>>>>>> 087_assignments_topics_reminders.sql <<<<<<<<<<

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


-- >>>>>>>>>> 088_conference_tasks.sql <<<<<<<<<<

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


-- >>>>>>>>>> 089_calling_owner_and_stage_age.sql <<<<<<<<<<

-- 089_calling_owner_and_stage_age.sql
--
-- Calling tracker: an owner for each card and the date it entered its current list.
--
--   owner_name        Who has the next step while the card waits in a list that has
--                     no other "who" field. (In "Ward / Stake Sustained" the owner is
--                     assigned_to_extend, and in "Set Apart" it is set_apart_by, so
--                     those two lists do not use this column.) A name picked from the
--                     stake's own leaders; cleared by the app when the card moves.
--   stage_entered_at  When the card entered the list it is in now. The app sets it
--                     every time a card moves forward or back. Drives "12 days here".
--
-- Safe to run more than once: columns are added only if missing, and the backfill
-- touches only rows that have no stage_entered_at yet.
--
-- The app works before this is run (it falls back to updated_at for the waiting time
-- and hides the owner control), and picks the new columns up by itself afterwards.

ALTER TABLE public.callings
  ADD COLUMN IF NOT EXISTS owner_name TEXT,
  ADD COLUMN IF NOT EXISTS stage_entered_at TIMESTAMPTZ;

COMMENT ON COLUMN public.callings.owner_name IS
  'Calling tracker: who has the next step for this card, when the list it is in has no field of its own for that (assigned_to_extend and set_apart_by cover the other lists). Cleared when the card moves.';
COMMENT ON COLUMN public.callings.stage_entered_at IS
  'Calling tracker: when the card entered its current list. Set by the app each time the card moves forward or back.';

-- Backfill: the best date we have for when each existing card reached its current list.
--   Completed (set apart, and entered in LCR or an assignment) -> last change to the row
--   Waiting to be entered in LCR                               -> the set-apart date
--   Waiting to be set apart                                    -> the sustained date
--   Earlier lists                                              -> that approval's date
--   Still in SP Consideration                                  -> when it was submitted
-- Where that date was never recorded, the row's last change is used instead, and
-- nothing is ever dated in the future. Date-only values are taken as midday UTC so
-- they fall on the same calendar day in United States time zones.
UPDATE public.callings AS c
SET stage_entered_at = LEAST(
  NOW(),
  COALESCE(
    CASE
      WHEN c.set_apart_date IS NOT NULL THEN
        CASE
          WHEN c.type = 'Assignment' OR COALESCE(c.updated_in_lcr, FALSE) THEN NULL
          ELSE (c.set_apart_date::timestamp + INTERVAL '12 hours') AT TIME ZONE 'UTC'
        END
      WHEN c.sustained_date IS NOT NULL THEN
        (c.sustained_date::timestamp + INTERVAL '12 hours') AT TIME ZONE 'UTC'
      WHEN COALESCE(c.high_council_approval, FALSE) THEN c.high_council_approval_date::timestamptz
      WHEN COALESCE(c.bishop_approval, FALSE) THEN c.bishop_approval_date::timestamptz
      WHEN COALESCE(c.presidency_approval, FALSE) THEN c.presidency_approval_date::timestamptz
      ELSE COALESCE(c.submitted_date::timestamptz, c.created_at)
    END,
    c.updated_at,
    c.created_at,
    NOW()
  )
)
WHERE c.stage_entered_at IS NULL;

-- New cards start their clock when they are created, whichever screen creates them
-- (the tracker, the recommendation form or the public recommendation link).
-- Set after the backfill so existing rows were not all stamped with today's date.
ALTER TABLE public.callings
  ALTER COLUMN stage_entered_at SET DEFAULT NOW();

-- Let the API see the new columns straight away.
NOTIFY pgrst, 'reload schema';


-- >>>>>>>>>> 090_interview_cadence_and_booking.sql <<<<<<<<<<

-- Interviews: "Who is due" list and self-booking of open times.
--
-- Both tables hold scheduling facts only: who, when, where, what kind of
-- appointment, who is conducting it. There are deliberately NO notes columns
-- (General Handbook 38.8, "Privacy of Members"), and the short length limits
-- below keep the text fields from being used for anything else.
--
-- Additive only. Nothing is dropped or deleted. Safe to run more than once.

-- ---------------------------------------------------------------------------
-- 1. Who is due: leaders the presidency meets with regularly, and when each
--    was last met.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.leader_interview_cadence (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stake_id UUID NOT NULL REFERENCES public.stakes(id) ON DELETE CASCADE,
  person_name TEXT NOT NULL
    CHECK (char_length(btrim(person_name)) BETWEEN 1 AND 120),
  -- e.g. "Bishop, 8th Ward", "High Councilor", "Stake Relief Society President"
  calling_label TEXT
    CHECK (calling_label IS NULL OR char_length(calling_label) <= 120),
  -- Which member of the stake presidency meets with this person.
  interviewer_name TEXT
    CHECK (interviewer_name IS NULL OR char_length(interviewer_name) <= 120),
  cadence_months INTEGER NOT NULL DEFAULT 3
    CHECK (cadence_months BETWEEN 1 AND 24),
  last_met DATE,
  -- "Removed from the list" keeps the row so the last-met date is not lost.
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS leader_interview_cadence_stake_idx
  ON public.leader_interview_cadence (stake_id)
  WHERE active;

COMMENT ON TABLE public.leader_interview_cadence IS
  'Leaders the stake presidency meets with regularly and when each was last met. Scheduling facts only; no notes.';

DROP TRIGGER IF EXISTS leader_interview_cadence_updated_at ON public.leader_interview_cadence;
CREATE TRIGGER leader_interview_cadence_updated_at
  BEFORE UPDATE ON public.leader_interview_cadence
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

-- ---------------------------------------------------------------------------
-- 2. Open times that people can book for themselves on the public /book page.
--    A time is open while booked_at IS NULL.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.interview_slots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stake_id UUID NOT NULL REFERENCES public.stakes(id) ON DELETE CASCADE,
  starts_at TIMESTAMPTZ NOT NULL,
  duration_minutes INTEGER NOT NULL DEFAULT 20
    CHECK (duration_minutes BETWEEN 5 AND 240),
  -- App login of who is conducting, when that person has one.
  interviewer_user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  interviewer_name TEXT NOT NULL DEFAULT ''
    CHECK (char_length(interviewer_name) <= 120),
  location TEXT
    CHECK (location IS NULL OR char_length(location) <= 120),
  booked_name TEXT
    CHECK (booked_name IS NULL OR char_length(booked_name) <= 120),
  -- Optional phone number or email so the executive secretary can reach them.
  booked_contact TEXT
    CHECK (booked_contact IS NULL OR char_length(booked_contact) <= 160),
  -- Kind of appointment; same values as interviews.interview_type.
  booked_type TEXT
    CHECK (booked_type IS NULL OR char_length(booked_type) <= 60),
  booked_at TIMESTAMPTZ,
  -- The calendar entry created when the time was booked.
  interview_id UUID REFERENCES public.interviews(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- The same person cannot be offered twice for the same start time.
CREATE UNIQUE INDEX IF NOT EXISTS interview_slots_unique_start_idx
  ON public.interview_slots (stake_id, starts_at, interviewer_name);

CREATE INDEX IF NOT EXISTS interview_slots_open_idx
  ON public.interview_slots (stake_id, starts_at)
  WHERE booked_at IS NULL;

CREATE INDEX IF NOT EXISTS interview_slots_interview_idx
  ON public.interview_slots (interview_id)
  WHERE interview_id IS NOT NULL;

COMMENT ON TABLE public.interview_slots IS
  'Open interview times posted by the stake presidency; booked through the public /book page. Scheduling facts only; no notes.';

DROP TRIGGER IF EXISTS interview_slots_updated_at ON public.interview_slots;
CREATE TRIGGER interview_slots_updated_at
  BEFORE UPDATE ON public.interview_slots
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

-- ---------------------------------------------------------------------------
-- 3. Access. Same people who can use Interviews today: leaders in the stake
--    whose role may schedule interviews (public.can_schedule_interviews()),
--    never high councilors. Nobody who is not signed in: the public booking
--    page reads and books only through the server route (/api/booking).
-- ---------------------------------------------------------------------------
ALTER TABLE public.leader_interview_cadence ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.interview_slots ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS leader_interview_cadence_leaders ON public.leader_interview_cadence;
CREATE POLICY leader_interview_cadence_leaders ON public.leader_interview_cadence
  FOR ALL TO authenticated
  USING (
    stake_id = public.get_user_stake_id()
    AND public.can_schedule_interviews()
    AND NOT public.is_high_council_role()
  )
  WITH CHECK (
    stake_id = public.get_user_stake_id()
    AND public.can_schedule_interviews()
    AND NOT public.is_high_council_role()
  );

DROP POLICY IF EXISTS interview_slots_leaders ON public.interview_slots;
CREATE POLICY interview_slots_leaders ON public.interview_slots
  FOR ALL TO authenticated
  USING (
    stake_id = public.get_user_stake_id()
    AND public.can_schedule_interviews()
    AND NOT public.is_high_council_role()
  )
  WITH CHECK (
    stake_id = public.get_user_stake_id()
    AND public.can_schedule_interviews()
    AND NOT public.is_high_council_role()
  );

REVOKE ALL ON public.leader_interview_cadence FROM anon;
REVOKE ALL ON public.interview_slots FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.leader_interview_cadence TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.interview_slots TO authenticated;
GRANT ALL ON public.leader_interview_cadence TO service_role;
GRANT ALL ON public.interview_slots TO service_role;

-- ---------------------------------------------------------------------------
-- 4. Realtime, so the lists stay in sync for everyone who has them open.
--    Same pattern as 086.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  tables text[] := ARRAY[
    'leader_interview_cadence',
    'interview_slots'
  ];
  t text;
BEGIN
  FOREACH t IN ARRAY tables LOOP
    IF to_regclass('public.' || t) IS NULL THEN
      CONTINUE;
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

-- Let the API notice the new tables right away.
NOTIFY pgrst, 'reload schema';


-- >>>>>>>>>> 091_calling_authority_columns.sql <<<<<<<<<<

-- 091_calling_authority_columns.sql
--
-- The calling edit page has boxes for "who has authority to extend" and "who
-- has authority to set apart", and records whether the ward has sustained.
-- These three columns were never created in this database, so what was typed
-- there could not be saved. Additive only and safe to run more than once.

ALTER TABLE public.callings
  ADD COLUMN IF NOT EXISTS extend_authority TEXT,
  ADD COLUMN IF NOT EXISTS set_apart_authority TEXT,
  ADD COLUMN IF NOT EXISTS ward_sustained BOOLEAN DEFAULT FALSE;

-- Existing cards that already have a sustained date count as sustained.
UPDATE public.callings
SET ward_sustained = TRUE
WHERE sustained_date IS NOT NULL
  AND COALESCE(ward_sustained, FALSE) = FALSE;

NOTIFY pgrst, 'reload schema';

