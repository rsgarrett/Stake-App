/**
 * "Who is due": the leaders the stake presidency meets with regularly,
 * when each was last met, and how often they should be met.
 *
 * Scheduling facts only. There is deliberately no notes field.
 */

import { addMonthsToKey, daysBetweenKeys } from "@/lib/interviews/stake-time"

export const CADENCE_TABLE = "leader_interview_cadence"

export interface CadenceRow {
  id: string
  stake_id: string
  person_name: string
  calling_label: string | null
  interviewer_name: string | null
  cadence_months: number
  /** Calendar day, YYYY-MM-DD. */
  last_met: string | null
  active: boolean
  created_at: string
  updated_at: string
}

export const CADENCE_CHOICES = [1, 2, 3, 4, 6, 12] as const

export function cadenceLabel(months: number): string {
  if (months === 1) return "Every month"
  if (months === 12) return "Once a year"
  return `Every ${months} months`
}

export type DueState = "overdue" | "never" | "due_soon" | "current"

export interface DueStatus {
  state: DueState
  /** Day the next visit is due (YYYY-MM-DD); null when no date has been recorded. */
  dueOn: string | null
  /** Days until due; negative when overdue. Null when no date has been recorded. */
  daysUntilDue: number | null
  /** Short label for the row, e.g. "Overdue by 3 weeks". */
  label: string
}

/** How close to the due date counts as "due soon". Shorter for people met more often. */
function dueSoonWindowDays(cadenceMonths: number): number {
  if (cadenceMonths <= 1) return 7
  if (cadenceMonths <= 3) return 14
  return 30
}

function spanLabel(days: number): string {
  if (days === 1) return "1 day"
  if (days < 14) return `${days} days`
  if (days < 60) return `${Math.round(days / 7)} weeks`
  // Whole months, rounded down so the list never overstates how late someone is.
  const months = Math.max(2, Math.floor(days / 30.44))
  return months >= 24 ? `${Math.floor(months / 12)} years` : `${months} months`
}

export function dueStatus(
  row: Pick<CadenceRow, "last_met" | "cadence_months">,
  today: string
): DueStatus {
  if (!row.last_met) {
    return { state: "never", dueOn: null, daysUntilDue: null, label: "No date yet" }
  }
  const dueOn = addMonthsToKey(row.last_met, Math.max(1, row.cadence_months))
  const daysUntilDue = daysBetweenKeys(today, dueOn)
  if (daysUntilDue < 0) {
    return { state: "overdue", dueOn, daysUntilDue, label: `Overdue by ${spanLabel(-daysUntilDue)}` }
  }
  if (daysUntilDue <= dueSoonWindowDays(row.cadence_months)) {
    return {
      state: "due_soon",
      dueOn,
      daysUntilDue,
      label: daysUntilDue === 0 ? "Due today" : `Due in ${spanLabel(daysUntilDue)}`,
    }
  }
  return { state: "current", dueOn, daysUntilDue, label: "Current" }
}

const STATE_ORDER: Record<DueState, number> = { overdue: 0, never: 1, due_soon: 2, current: 3 }

/** Most overdue first, then people with no date yet, then due soon, then current (soonest due first). */
export function sortByMostOverdue<T extends CadenceRow>(rows: T[], today: string): T[] {
  return rows
    .map((row) => ({ row, status: dueStatus(row, today) }))
    .sort((a, b) => {
      const byState = STATE_ORDER[a.status.state] - STATE_ORDER[b.status.state]
      if (byState !== 0) return byState
      const byDue = (a.status.daysUntilDue ?? 0) - (b.status.daysUntilDue ?? 0)
      if (byDue !== 0) return byDue
      return a.row.person_name.localeCompare(b.row.person_name)
    })
    .map((entry) => entry.row)
}

// ---------------------------------------------------------------------------
// Name matching
// ---------------------------------------------------------------------------

const TITLE_WORDS = new Set([
  "president",
  "pres",
  "bishop",
  "elder",
  "brother",
  "bro",
  "sister",
  "sis",
  "patriarch",
  "dr",
  "mr",
  "mrs",
  "ms",
])
const SUFFIX_WORDS = new Set(["jr", "sr", "ii", "iii", "iv"])

/** Lower-case name words with titles, suffixes, accents and punctuation removed. */
export function personNameTokens(name: string | null | undefined): string[] {
  return String(name ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s'-]/g, " ")
    .split(/\s+/)
    .map((word) => word.replace(/^['-]+|['-]+$/g, ""))
    .filter((word) => word.length > 0 && !TITLE_WORDS.has(word) && !SUFFIX_WORDS.has(word))
}

/** A comparable form of a name: "Bishop John  Smith Jr." and "john smith" are the same person. */
export function personNameKey(name: string | null | undefined): string {
  return personNameTokens(name).join(" ")
}

export interface CadenceNameMatch<T> {
  /** Set only when exactly one person on the list has this same full name. */
  exact: T | null
  /** Likely matches that a leader should confirm (never applied automatically). */
  possible: T[]
}

/** Everyday short forms that are not simply the start of the full name. */
const SHORT_FORMS: Record<string, string[]> = {
  mike: ["michael"],
  bill: ["william"],
  billy: ["william"],
  bob: ["robert"],
  bobby: ["robert"],
  jim: ["james"],
  jimmy: ["james"],
  dave: ["david"],
  steve: ["stephen", "steven"],
  rick: ["richard"],
  dick: ["richard"],
  larry: ["lawrence", "laurence"],
  chuck: ["charles"],
  jack: ["john", "jackson"],
  ted: ["theodore", "edward"],
  tony: ["anthony"],
  andy: ["andrew"],
  drew: ["andrew"],
  nate: ["nathan", "nathaniel"],
  danny: ["daniel"],
  tommy: ["thomas"],
  joey: ["joseph"],
  jerry: ["gerald", "jerome"],
  kate: ["katherine", "kathryn", "catherine"],
  katie: ["katherine", "kathryn", "catherine"],
  kathy: ["katherine", "kathryn", "catherine"],
  liz: ["elizabeth"],
  beth: ["elizabeth"],
  becky: ["rebecca"],
  cindy: ["cynthia"],
  peggy: ["margaret"],
  sue: ["susan", "suzanne"],
}

/** "J" / "John", "Chris" / "Christopher", "Mike" / "Michael". */
function firstNamesAgree(a: string, b: string): boolean {
  if (a === b) return true
  const [short, long] = a.length <= b.length ? [a, b] : [b, a]
  if (long.startsWith(short)) return true
  return Boolean(SHORT_FORMS[a]?.includes(b) || SHORT_FORMS[b]?.includes(a))
}

/**
 * Find the person on the "Who is due" list that an interview name refers to.
 *
 * - Exact: the full names are the same once titles ("Bishop", "President")
 *   and punctuation are ignored, and only one person on the list has that name.
 * - Possible: the same last name, and either only a last name was written
 *   ("Bishop Smith") or the first names agree ("J. Smith" / "John Smith",
 *   "Mike Neff" / "Michael Neff", a missing middle name). These are offered
 *   for confirmation only, never applied automatically.
 */
export function matchCadenceByName<T extends Pick<CadenceRow, "person_name">>(
  name: string | null | undefined,
  rows: T[]
): CadenceNameMatch<T> {
  const written = personNameTokens(name)
  if (written.length === 0) return { exact: null, possible: [] }
  const writtenKey = written.join(" ")

  const same = rows.filter((row) => personNameKey(row.person_name) === writtenKey)
  if (same.length === 1) return { exact: same[0], possible: [] }
  if (same.length > 1) return { exact: null, possible: same }

  const writtenLast = written[written.length - 1]
  const possible = rows.filter((row) => {
    const tokens = personNameTokens(row.person_name)
    if (tokens.length === 0) return false
    if (tokens[tokens.length - 1] !== writtenLast) return false
    if (written.length === 1 || tokens.length === 1) return true
    return firstNamesAgree(tokens[0], written[0])
  })
  return { exact: null, possible }
}

// ---------------------------------------------------------------------------
// Stake roster suggestions
// ---------------------------------------------------------------------------

export type RosterGroup = "bishop" | "high_council" | "organization_president"

/**
 * Which regular-interview group a calling belongs to, judged by its name on
 * the stake roster. Matches the names used in `stake_calling_holders`
 * ("High Councilor", "Stake Relief Society President", "Stake Young Men
 * President", ...). Counselors, secretaries and the stake president himself
 * are left out.
 */
export function rosterGroupForCalling(callingName: string | null | undefined): RosterGroup | null {
  const name = String(callingName ?? "").trim().toLowerCase().replace(/\s+/g, " ")
  if (!name) return null
  if (/counselor|secretary|clerk|assistant|presidency|bishopric/.test(name)) return null
  if (name === "bishop" || name.startsWith("bishop ") || name.startsWith("bishop,") || name === "branch president") {
    return "bishop"
  }
  if (/^high counc(il|ill)or$/.test(name)) return "high_council"
  if (name === "stake president") return null
  if (/\bpresident$/.test(name)) return "organization_president"
  return null
}

/** Interview type to prefill when scheduling from the "Who is due" list. */
export function interviewTypeForCalling(callingLabel: string | null | undefined): string {
  return rosterGroupForCalling(String(callingLabel ?? "").split(",")[0]) === "bishop"
    ? "bishop_1_on_1"
    : "leader_1_on_1"
}
