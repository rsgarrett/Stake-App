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
