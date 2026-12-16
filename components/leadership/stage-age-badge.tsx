import { Clock } from "lucide-react"
import { stageAge, stageAgeLabel, type StageAgeLevel } from "@/lib/callings/tracker-stages"

const LEVEL_STYLES: Record<StageAgeLevel, string> = {
  ok: "text-gray-500",
  warn: "rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-800",
  overdue: "rounded-full bg-red-100 px-2 py-0.5 font-medium text-red-700",
}

/** "12 days here" on a tracker card; amber and red once it has waited too long. */
export function StageAgeBadge({
  calling,
}: {
  calling: { stage_entered_at?: string | null; updated_at?: string | null; created_at?: string | null }
}) {
  const age = stageAge(calling)
  if (!age) return null
  const since = age.since.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs ${LEVEL_STYLES[age.level]}`}
      title={age.exact ? `In this list since ${since}` : `Last changed ${since}`}
    >
      <Clock className="h-3 w-3 shrink-0" aria-hidden />
      {stageAgeLabel(age)}
    </span>
  )
}
