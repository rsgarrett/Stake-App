/** PostgREST / Postgres errors that mean "this table has not been created yet". */
export function isMissingTableError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false
  if (error.code === "PGRST205" || error.code === "42P01") return true
  return /could not find the table|relation .* does not exist|schema cache/i.test(error.message ?? "")
}

/** A column the app expects is not there yet (an older database). */
export function isMissingColumnError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false
  if (error.code === "42703" || error.code === "PGRST204") return true
  return /column .* does not exist|could not find the .* column/i.test(error.message ?? "")
}
