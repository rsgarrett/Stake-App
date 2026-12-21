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
