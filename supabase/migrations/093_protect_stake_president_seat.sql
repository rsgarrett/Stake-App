-- Migration: protect_stake_president_seat
-- 1) Only the current stake president seat holder may change, clear, reassign,
--    rename or delete the stake_president roster row, or turn another row into it.
--    If the seat is empty, a login that already has the stake_president role may
--    seat itself (existing Settings behavior), but may not seat anyone else.
-- 2) When the stake president himself hands the seat to another login, that login
--    gets the stake_president role in the same database step, so the handover
--    does not depend on later role updates by the (by then former) president.
-- Only requests through the Data API as anon/authenticated are restricted by (1).
-- The service role and postgres bypass (1); (2) runs only for the president's own request.

CREATE OR REPLACE FUNCTION public.protect_stake_president_seat()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  actor uuid := (SELECT auth.uid());
  touches_sp boolean;
BEGIN
  IF NOT public.is_client_api_request() THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF TG_OP = 'INSERT' THEN
    touches_sp := NEW.office_slug = 'stake_president';
  ELSIF TG_OP = 'DELETE' THEN
    touches_sp := OLD.office_slug = 'stake_president';
  ELSE
    touches_sp := OLD.office_slug = 'stake_president' OR NEW.office_slug = 'stake_president';
  END IF;

  IF NOT touches_sp OR public.is_stake_president_seat_holder() THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  -- Seat currently empty: allow a stake_president-role login to seat itself.
  IF TG_OP = 'UPDATE'
     AND OLD.office_slug = 'stake_president'
     AND NEW.office_slug = 'stake_president'
     AND OLD.assigned_user_id IS NULL
     AND NEW.assigned_user_id = actor
     AND actor IS NOT NULL
     AND NEW.stake_id IS NOT DISTINCT FROM OLD.stake_id
     AND NEW.person_name IS NOT DISTINCT FROM OLD.person_name
     AND NEW.sort_order IS NOT DISTINCT FROM OLD.sort_order
     AND NEW.id = OLD.id
     AND EXISTS (
       SELECT 1 FROM public.users u
       WHERE u.id = actor AND u.role::text = 'stake_president'
     ) THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Only the stake president can change the stake president seat.'
    USING ERRCODE = '42501';
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_stake_president_seat_role()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF public.is_client_api_request()
     AND NEW.office_slug = 'stake_president'
     AND NEW.assigned_user_id IS NOT NULL
     AND NEW.assigned_user_id IS DISTINCT FROM OLD.assigned_user_id
     AND OLD.assigned_user_id = (SELECT auth.uid()) THEN
    PERFORM set_config('stake.internal_sp_sync', '1', true);
    UPDATE public.users
       SET role = 'stake_president'
     WHERE id = NEW.assigned_user_id
       AND role::text IS DISTINCT FROM 'stake_president';
    PERFORM set_config('stake.internal_sp_sync', '0', true);
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_stake_president_seat() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_stake_president_seat_role() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS protect_stake_president_seat ON public.stake_permission_roster;
CREATE TRIGGER protect_stake_president_seat
  BEFORE INSERT OR UPDATE OR DELETE ON public.stake_permission_roster
  FOR EACH ROW EXECUTE FUNCTION public.protect_stake_president_seat();

DROP TRIGGER IF EXISTS sync_stake_president_seat_role ON public.stake_permission_roster;
CREATE TRIGGER sync_stake_president_seat_role
  AFTER UPDATE ON public.stake_permission_roster
  FOR EACH ROW EXECUTE FUNCTION public.sync_stake_president_seat_role();
