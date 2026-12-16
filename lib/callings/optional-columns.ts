/**
 * Writes that keep working whether or not a newer column exists yet.
 *
 * New columns reach the database only when the owner runs a migration in the
 * Supabase SQL editor, so the app is often ahead of the schema. PostgREST
 * rejects an insert or update that names a column it does not know, which
 * would otherwise lose the whole save. These helpers spot that rejection,
 * drop the unknown column and try again.
 */

/** Added by migration 089_calling_owner_and_stage_age.sql. */
export const TRACKER_OPTIONAL_COLUMNS = ["owner_name", "stage_entered_at"] as const

function errorText(err: unknown): { message: string; code: string } {
  if (err && typeof err === "object") {
    const e = err as { message?: unknown; code?: unknown; details?: unknown; hint?: unknown }
    return {
      message: [e.message, e.details, e.hint].filter((part) => typeof part === "string").join(" "),
      code: typeof e.code === "string" ? e.code : "",
    }
  }
  return { message: String(err ?? ""), code: "" }
}

/**
 * The column a failed write says does not exist, or null when the failure is
 * something else. Recognizes both wordings:
 *  - PostgREST (PGRST204): Could not find the 'owner_name' column of 'callings' in the schema cache
 *  - Postgres (42703): column "owner_name" of relation "callings" does not exist
 *                      column callings.owner_name does not exist
 */
export function missingColumnFromError(err: unknown): string | null {
  const { message } = errorText(err)
  const postgrest = /could not find the ['"]?([a-z0-9_]+)['"]? column/i.exec(message)
  if (postgrest) return postgrest[1]
  const postgres = /column ['"]?(?:[a-z0-9_]+\.)?([a-z0-9_]+)['"]?(?: of relation ['"]?[a-z0-9_]+['"]?)? does not exist/i.exec(
    message
  )
  if (postgres) return postgres[1]
  return null
}

export function isMissingColumnError(err: unknown): boolean {
  const { code } = errorText(err)
  return code === "PGRST204" || code === "42703" || missingColumnFromError(err) !== null
}

/**
 * Runs `write(values)`. When it fails because one of `optionalColumns` does
 * not exist yet, that column is dropped and the write is tried again (once
 * per missing column). Any other failure is thrown unchanged, and so is a
 * failure about a column that is not in `optionalColumns`, or a write that
 * would have nothing left to save.
 *
 * `write` must throw on failure (wrap Supabase calls: `if (error) throw error`).
 * Returns what `write` returned plus the columns that had to be left out.
 */
export async function writeWithOptionalColumns<T>(
  values: Record<string, unknown>,
  optionalColumns: readonly string[],
  write: (values: Record<string, unknown>) => Promise<T>
): Promise<{ result: T; skipped: string[] }> {
  let current = { ...values }
  const skipped: string[] = []
  // Each retry removes at least one column, so this ends.
  for (;;) {
    try {
      const result = await write(current)
      return { result, skipped }
    } catch (err) {
      if (!isMissingColumnError(err)) throw err
      const named = missingColumnFromError(err)
      let drop: string[]
      if (named) {
        drop = optionalColumns.includes(named) && named in current ? [named] : []
      } else {
        // The database said "unknown column" without a readable name: leave out every optional one.
        drop = optionalColumns.filter((column) => column in current)
      }
      if (drop.length === 0) throw err
      const next = { ...current }
      for (const column of drop) delete next[column]
      // The write was only about columns that do not exist yet: report the failure rather than
      // pretend something was saved.
      if (Object.keys(next).length === 0) throw err
      skipped.push(...drop)
      current = next
    }
  }
}
