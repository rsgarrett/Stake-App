-- Migration: protect_users_privilege_columns
-- 1) Signed-in users can no longer change privilege columns on public.users
--    (id, role, stake_id, created_at) on any row, including their own.
--    Profile columns (email, full_name, ward_id) keep working under existing policies.
-- 2) Nobody except the current stake president seat holder may give a login the
--    stake_president role, or change the role of the stake president login.
--    Exception: an outgoing president who handed the seat on may demote himself.
-- Only requests through the Data API as anon/authenticated are restricted.
-- The service role, postgres (SQL editor / owner) and migrations are not restricted.

CREATE OR REPLACE FUNCTION public.is_client_api_request()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT COALESCE(
    NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role',
    current_setting('request.jwt.claim.role', true),
    ''
  ) IN ('anon', 'authenticated');
$$;

CREATE OR REPLACE FUNCTION public.is_stake_president_seat_holder()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.stake_permission_roster r
    WHERE r.office_slug = 'stake_president'
      AND r.assigned_user_id = (SELECT auth.uid())
      AND (SELECT auth.uid()) IS NOT NULL
  );
$$;

CREATE OR REPLACE FUNCTION public.protect_users_privilege_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  target_is_sp_login boolean := false;
  outgoing_step_down boolean := false;
BEGIN
  IF NOT public.is_client_api_request()
     OR current_setting('stake.internal_sp_sync', true) = '1' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.role::text = 'stake_president' AND NOT public.is_stake_president_seat_holder() THEN
      RAISE EXCEPTION 'Only the stake president can give a login the stake president role.'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  -- UPDATE
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.stake_id IS DISTINCT FROM OLD.stake_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Changing this account field is not allowed.'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.role IS DISTINCT FROM OLD.role THEN
    IF OLD.id = (SELECT auth.uid())
       AND current_setting('stake.internal_sp_sync', true) IS DISTINCT FROM '1' THEN
      -- Exception: an outgoing stake president who has just handed the seat to
      -- someone else may step down (set own role away from stake_president).
      IF NOT (
        OLD.role::text = 'stake_president'
        AND NEW.role::text <> 'stake_president'
        AND NOT public.is_stake_president_seat_holder()
        AND EXISTS (
          SELECT 1 FROM public.stake_permission_roster r
          WHERE r.office_slug = 'stake_president'
            AND r.assigned_user_id IS NOT NULL
            AND r.assigned_user_id <> OLD.id
        )
      ) THEN
      RAISE EXCEPTION 'You cannot change your own role.'
        USING ERRCODE = '42501';
      END IF;
    END IF;

    SELECT OLD.role::text = 'stake_president'
        OR EXISTS (
             SELECT 1 FROM public.stake_permission_roster r
             WHERE r.office_slug = 'stake_president'
               AND r.assigned_user_id = OLD.id
           )
      INTO target_is_sp_login;

    outgoing_step_down := OLD.id = (SELECT auth.uid())
      AND OLD.role::text = 'stake_president'
      AND NEW.role::text <> 'stake_president'
      AND NOT public.is_stake_president_seat_holder()
      AND EXISTS (
        SELECT 1 FROM public.stake_permission_roster r
        WHERE r.office_slug = 'stake_president'
          AND r.assigned_user_id IS NOT NULL
          AND r.assigned_user_id <> OLD.id
      );

    IF (NEW.role::text = 'stake_president' OR target_is_sp_login)
       AND NOT public.is_stake_president_seat_holder()
       AND NOT outgoing_step_down THEN
      RAISE EXCEPTION 'Only the stake president can change the stake president role or login.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.is_client_api_request() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.is_stake_president_seat_holder() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.protect_users_privilege_columns() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS protect_users_privilege_columns ON public.users;
CREATE TRIGGER protect_users_privilege_columns
  BEFORE INSERT OR UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.protect_users_privilege_columns();
