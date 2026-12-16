/**
 * Shown in place of a newer feature until its one-time database update has
 * been applied, so the rest of the app keeps working in the meantime.
 */
export function NeedsDatabaseUpdate({ feature, compact = false }: { feature: string; compact?: boolean }) {
  return (
    <div
      className={`rounded-md border border-amber-200 bg-amber-50 text-amber-900 ${
        compact ? "px-3 py-2 text-xs" : "px-4 py-3 text-sm"
      }`}
    >
      {feature} needs a one-time database update before it can be used. Once the update has been run in
      Supabase, reload this page.
    </div>
  )
}
