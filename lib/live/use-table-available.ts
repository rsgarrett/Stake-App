"use client"

import { useEffect, useState } from "react"
import { createClient } from "@/lib/supabase/client"
import { isMissingTableError } from "@/lib/supabase/missing-table"

export { isMissingTableError }

const known = new Map<string, boolean>()

/**
 * Whether a newer table exists yet. Features that depend on a one-time
 * database update use this to stay out of the way until it has been applied.
 *
 * Returns null while checking, then true / false.
 */
export function useTableAvailable(table: string): boolean | null {
  const [available, setAvailable] = useState<boolean | null>(() =>
    known.get(table) === true ? true : null
  )

  useEffect(() => {
    if (known.get(table) === true) {
      setAvailable(true)
      return
    }
    let cancelled = false
    ;(async () => {
      const supabase = createClient()
      // A plain select (not a HEAD request) so the "table not found" message comes back in the body.
      const { error } = await supabase.from(table).select("*").limit(1)
      const ok = !isMissingTableError(error)
      // Only remember success, so the feature appears without a redeploy once the update is applied.
      if (ok) known.set(table, true)
      if (!cancelled) setAvailable(ok)
    })()
    return () => {
      cancelled = true
    }
  }, [table])

  return available
}
