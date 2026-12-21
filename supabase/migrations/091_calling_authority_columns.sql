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
