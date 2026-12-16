import type { ConferenceProgramItem, ProgramItemType } from "@/types"
import { programItemMinutesForTotal } from "@/lib/conferences/program-item-duration"
import { programItemTopicText } from "@/lib/conferences/program-item-fields"
import { PROGRAM_ITEM_LABELS } from "@/lib/conferences/program-item-labels"
import { sortProgramItemsByOrder } from "@/lib/conferences/standard-opening-block"

/**
 * Rows that name a role for the whole meeting rather than a moment in it.
 * They are not steps the conductor moves through, so the clock leaves them out.
 */
const ROLE_ROWS = new Set<ProgramItemType>([
  "prelude_music",
  "presiding",
  "conducting",
  "pianist",
  "organist",
  "music_leader",
])

/** One step of the session as the conductor sees it on the live clock. */
export interface ClockStep {
  id: string
  label: string
  /** Person assigned, when there is one. */
  who: string
  /** Topic or hymn. */
  detail: string
  /** Planned length in minutes (0 for prayers and other untimed steps). */
  minutes: number
  /** Minutes after the session start when this step is planned to begin. */
  offsetMinutes: number
}

export interface ClockPlan {
  steps: ClockStep[]
  /** Sum of every step's planned minutes. */
  totalMinutes: number
}

/** "10:00" or "10:00:00" to minutes after midnight; null when there is no usable time. */
export function timeToMinutes(time: string | null | undefined): number | null {
  if (!time) return null
  const match = /^(\d{1,2}):(\d{2})/.exec(time.trim())
  if (!match) return null
  const h = Number(match[1])
  const m = Number(match[2])
  if (h > 23 || m > 59) return null
  return h * 60 + m
}

/**
 * The session as a list of steps with planned start offsets. Uses the same
 * rule as the session total: only items that carry time add minutes.
 */
export function buildClockPlan(items: ConferenceProgramItem[]): ClockPlan {
  const steps: ClockStep[] = []
  let offset = 0
  for (const item of sortProgramItemsByOrder(items)) {
    if (ROLE_ROWS.has(item.item_type)) continue
    const minutes = programItemMinutesForTotal(item)
    steps.push({
      id: item.id,
      label: PROGRAM_ITEM_LABELS[item.item_type] || item.item_type,
      who: (item.assigned_to || "").trim(),
      detail: programItemTopicText(item),
      minutes,
      offsetMinutes: offset,
    })
    offset += minutes
  }
  return { steps, totalMinutes: offset }
}

/** Index of the step the plan says should be happening at `minutesIntoSession`, or -1. */
export function plannedStepIndexAt(plan: ClockPlan, minutesIntoSession: number): number {
  if (minutesIntoSession < 0 || minutesIntoSession >= plan.totalMinutes) return -1
  for (let i = 0; i < plan.steps.length; i++) {
    const step = plan.steps[i]
    if (step.minutes <= 0) continue
    if (minutesIntoSession >= step.offsetMinutes && minutesIntoSession < step.offsetMinutes + step.minutes) return i
  }
  return -1
}

export interface ClockProjection {
  /** Milliseconds the session is expected to end after (positive) or before (negative) the planned end. */
  behindMs: number
  /** When the session is now expected to end (epoch ms). */
  projectedEndMs: number
  /** Milliseconds left in the step in progress (negative once it has run over). */
  stepRemainingMs: number
}

/**
 * Where the session stands once the conductor has marked a step as in progress.
 *
 * The step in progress is given its planned length from the moment it was
 * marked; if it has already run past that, the extra counts too. Everything
 * after it is assumed to take its planned length.
 */
export function projectSession(
  plan: ClockPlan,
  stepIndex: number,
  stepStartedMs: number,
  nowMs: number,
  plannedEndMs: number
): ClockProjection {
  const step = plan.steps[stepIndex]
  const stepEndMs = stepStartedMs + step.minutes * 60_000
  const afterMinutes = plan.totalMinutes - (step.offsetMinutes + step.minutes)
  const projectedEndMs = Math.max(nowMs, stepEndMs) + afterMinutes * 60_000
  return {
    behindMs: projectedEndMs - plannedEndMs,
    projectedEndMs,
    stepRemainingMs: stepEndMs - nowMs,
  }
}

/** "10:05 am" from minutes after midnight. */
export function formatClockMinutes(minutesAfterMidnight: number): string {
  const total = ((Math.round(minutesAfterMidnight) % 1440) + 1440) % 1440
  const h = Math.floor(total / 60)
  const m = total % 60
  const ampm = h >= 12 ? "pm" : "am"
  const hour = h % 12 === 0 ? 12 : h % 12
  return `${hour}:${String(m).padStart(2, "0")} ${ampm}`
}

/** Minutes after local midnight for an epoch time. */
export function minutesOfDay(ms: number): number {
  const d = new Date(ms)
  return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60
}
