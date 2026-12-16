import { addDaysToIsoDate, normalizeStakeConferenceWeekend } from "@/lib/conferences/stake-conference-schedule"

/** One row of the conference planning checklist (table `conference_tasks`, migration 088). */
export interface ConferenceTask {
  id: string
  event_id: string
  title: string
  owner_name: string | null
  due_date: string | null
  done: boolean
  done_at: string | null
  note: string | null
  display_order: number
  created_at: string
  updated_at: string
}

/** The parts of a conference event the checklist needs. */
export interface ChecklistEventInfo {
  event_type: string
  start_date: string
  end_date: string
  presiding_authority?: string | null
  include_sustaining?: boolean | null
}

export const CONFERENCE_TASKS_TABLE = "conference_tasks"

/** Shown wherever a feature needs the table from migration 088 and it is not there yet. */
export const CHECKLIST_NEEDS_UPDATE_NOTE =
  "This needs a one-time database update before it can be used."

/** PostgREST / Postgres errors that mean "this table has not been created yet". */
export function isMissingTableError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false
  if (error.code === "PGRST205" || error.code === "42P01") return true
  return /could not find the table|relation .* does not exist|schema cache/i.test(error.message ?? "")
}

/** Today's calendar date (YYYY-MM-DD) on this device. */
export function todayIsoDate(now: Date = new Date()): string {
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, "0")
  const d = String(now.getDate()).padStart(2, "0")
  return `${y}-${m}-${d}`
}

/** Whole days from one calendar date to another (positive when `toIso` is later). */
export function daysBetweenIsoDates(fromIso: string, toIso: string): number {
  const from = new Date(fromIso.slice(0, 10) + "T12:00:00")
  const to = new Date(toIso.slice(0, 10) + "T12:00:00")
  return Math.round((to.getTime() - from.getTime()) / 86_400_000)
}

/** First day of the conference: the Saturday for a stake conference, otherwise the start date. */
export function conferenceFirstDayIso(event: Pick<ChecklistEventInfo, "event_type" | "start_date">): string {
  const start = (event.start_date || "").slice(0, 10)
  if (event.event_type === "stake_conference") {
    const weekend = normalizeStakeConferenceWeekend(start)
    if (weekend) return weekend.saturday
  }
  return start
}

/** Last day of the conference: the Sunday for a stake conference, otherwise the end date. */
export function conferenceLastDayIso(
  event: Pick<ChecklistEventInfo, "event_type" | "start_date" | "end_date">
): string {
  const start = (event.start_date || "").slice(0, 10)
  if (event.event_type === "stake_conference") {
    const weekend = normalizeStakeConferenceWeekend(start)
    if (weekend) return weekend.sunday
  }
  const end = (event.end_date || "").slice(0, 10)
  return end && end >= start ? end : start
}

export function isTaskOverdue(task: Pick<ConferenceTask, "done" | "due_date">, todayIso: string): boolean {
  return !task.done && Boolean(task.due_date) && (task.due_date as string) < todayIso
}

/** Due date first (tasks without a date last), then the order they were added. */
export function sortConferenceTasks<T extends Pick<ConferenceTask, "due_date" | "display_order" | "created_at" | "id">>(
  tasks: T[]
): T[] {
  return [...tasks].sort((a, b) => {
    const ad = a.due_date || "9999-12-31"
    const bd = b.due_date || "9999-12-31"
    if (ad !== bd) return ad < bd ? -1 : 1
    if (a.display_order !== b.display_order) return a.display_order - b.display_order
    if (a.created_at !== b.created_at) return a.created_at < b.created_at ? -1 : 1
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })
}

/** "3 weeks before", "during the conference", "1 week after": where a due date sits against the conference. */
export function describeDueRelativeToConference(dueIso: string, firstDayIso: string, lastDayIso?: string): string {
  const lastDay = lastDayIso && lastDayIso >= firstDayIso ? lastDayIso : firstDayIso
  const due = dueIso.slice(0, 10)
  if (due >= firstDayIso && due <= lastDay) return "during the conference"
  const days = due < firstDayIso ? daysBetweenIsoDates(due, firstDayIso) : daysBetweenIsoDates(lastDay, due)
  const amount =
    days % 7 === 0 ? `${days / 7} week${days / 7 === 1 ? "" : "s"}` : `${days} day${days === 1 ? "" : "s"}`
  return due < firstDayIso ? `${amount} before` : `${amount} after`
}

export type PresidingKind = "stake_president" | "visiting" | "unknown"

/**
 * Who presides, as far as the event record can tell. The page stores either
 * one of three fixed choices or a typed name, so a typed name is "unknown".
 */
export function presidingKind(presidingAuthority: string | null | undefined): PresidingKind {
  const value = (presidingAuthority || "").trim().toLowerCase()
  if (!value) return "unknown"
  if (value.includes("stake president")) return "stake_president"
  if (value.includes("area") || value.includes("general") || value.includes("seventy") || value.includes("apostle")) {
    return "visiting"
  }
  return "unknown"
}

export const OFFICERS_SUSTAINED_TASK_TITLE = "Stake clerk prepares the Officers Sustained form"

interface StandardTaskTemplate {
  title: string
  /** Days from the first day of the conference (negative = before). */
  offsetDays: number
  /** Count from the last day instead of the first (used for after-conference tasks). */
  fromLastDay?: boolean
  only?: "visiting" | "sustaining"
}

/**
 * The standard plan, backward-planned from the conference (General Handbook
 * 29.3.1 plus ordinary logistics). One short line each; every line can be
 * edited or deleted once it is on the checklist.
 */
const STANDARD_TASKS: StandardTaskTemplate[] = [
  { title: "Confirm the conference dates and the presiding authority's schedule", offsetDays: -84 },
  { title: "Choose the theme, topics and speakers", offsetDays: -70 },
  { title: "Choose the hymns and other music", offsetDays: -70 },
  { title: "Get the presiding authority's approval of speakers, prayers and music", offsetDays: -63 },
  { title: "Invite the speakers", offsetDays: -56 },
  { title: "Invite those who will offer prayers", offsetDays: -56 },
  { title: "Arrange the choir, organist and music leader", offsetDays: -56 },
  { title: "Arrange travel, lodging and meals for the visiting authority", offsetDays: -56, only: "visiting" },
  {
    title: "Set the time and place for the visiting authority's meeting with the stake presidency",
    offsetDays: -42,
    only: "visiting",
  },
  { title: "Send invitations to the leadership session", offsetDays: -42 },
  { title: "Plan the Saturday evening session for members 18 and older", offsetDays: -42 },
  { title: "Plan the conference dinner, if one is being held", offsetDays: -42 },
  { title: "Decide which sessions will be streamed and assign a technician", offsetDays: -35 },
  { title: "Assign ushers and greeters", offsetDays: -28 },
  { title: "Plan seating and extra chairs", offsetDays: -28 },
  { title: "Plan parking", offsetDays: -28 },
  { title: "Assign building setup and cleaning afterward", offsetDays: -28 },
  { title: OFFICERS_SUSTAINED_TASK_TITLE, offsetDays: -21, only: "sustaining" },
  { title: "List the stake callings, releases and ordinations to present", offsetDays: -21 },
  { title: "Announce the conference in the wards", offsetDays: -21 },
  { title: "Confirm every speaker, prayer and musical number", offsetDays: -14 },
  { title: "Test the microphones and streaming equipment", offsetDays: -7 },
  { title: "Print the conducting sheets", offsetDays: -3 },
  { title: "Remove the stream recordings (within one day after the meeting)", offsetDays: 1, fromLastDay: true },
  { title: "Send thank-you notes", offsetDays: 7, fromLastDay: true },
  { title: "Record follow-up items on the Notes tab", offsetDays: 7, fromLastDay: true },
]

export interface NewConferenceTask {
  event_id: string
  title: string
  owner_name: string | null
  due_date: string | null
  done: boolean
  note: string | null
  display_order: number
}

/**
 * Rows for "Start with the standard checklist".
 * - Visiting-authority tasks are left out when the stake president presides,
 *   included as-is when an Area Seventy or General Authority presides, and
 *   marked "If a visiting authority presides" when the record does not say.
 * - The Officers Sustained form task is included only when the conference is
 *   marked as including the sustaining of officers.
 */
export function buildStandardChecklist(eventId: string, event: ChecklistEventInfo): NewConferenceTask[] {
  const firstDay = conferenceFirstDayIso(event)
  const lastDay = conferenceLastDayIso(event)
  const presiding = presidingKind(event.presiding_authority)
  const rows: NewConferenceTask[] = []
  for (const template of STANDARD_TASKS) {
    let title = template.title
    if (template.only === "visiting") {
      if (presiding === "stake_president") continue
      if (presiding === "unknown") title = `If a visiting authority presides: ${lowerFirst(title)}`
    }
    if (template.only === "sustaining" && !event.include_sustaining) continue
    const anchor = template.fromLastDay ? lastDay : firstDay
    rows.push({
      event_id: eventId,
      title,
      owner_name: null,
      due_date: anchor ? addDaysToIsoDate(anchor, template.offsetDays) : null,
      done: false,
      note: null,
      display_order: rows.length + 1,
    })
  }
  return rows
}

/** Due date for the Officers Sustained task when it is added on its own later. */
export function officersSustainedDueDate(event: ChecklistEventInfo): string | null {
  const firstDay = conferenceFirstDayIso(event)
  return firstDay ? addDaysToIsoDate(firstDay, -21) : null
}

function lowerFirst(text: string): string {
  return text ? text.charAt(0).toLowerCase() + text.slice(1) : text
}

export function formatTaskDate(iso: string): string {
  return new Date(iso.slice(0, 10) + "T12:00:00").toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  })
}
