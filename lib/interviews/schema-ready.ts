/**
 * "Who is due" and self-booking need tables that are added by a one-time
 * database update (supabase/migrations/090_interview_cadence_and_booking.sql).
 * Until it has been applied, those features show this note and stay out of
 * the way; everything else in Interviews keeps working.
 */

export const NEEDS_DATABASE_UPDATE_NOTE =
  "This needs a one-time database update before it can be used."

type DbError = { code?: string | null; message?: string | null } | null | undefined

/** True when the error means the table (or one of its columns) has not been created yet. */
export function isMissingSchemaError(error: DbError): boolean {
  if (!error) return false
  const code = error.code ?? ""
  if (code === "PGRST205" || code === "PGRST204" || code === "42P01" || code === "42703") return true
  return /could not find the (table|column)|relation .* does not exist|column .* does not exist/i.test(
    error.message ?? ""
  )
}
