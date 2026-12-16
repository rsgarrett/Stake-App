/**
 * Shared assignment list: one row per assignment, kept across meetings until
 * it is marked done.
 */

export const ASSIGNMENT_STATUSES = ["Assigned", "In Progress", "Completed"] as const
export type AssignmentStatus = (typeof ASSIGNMENT_STATUSES)[number]

export interface Assignment {
  id: string
  stake_id: string
  title: string
  assigned_to: string
  assigned_user_id: string | null
  status: AssignmentStatus
  due_date: string | null
  meeting_type: string | null
  source_meeting_id: string | null
  created_by: string | null
  completed_at: string | null
  created_at: string
  updated_at: string
}

/**
 * One key per meeting series, so "Stake Presidency Meeting" stored as
 * `stake_presidency` or `stake_presidency_meeting` shares a single list.
 */
export function meetingSeriesKey(meetingType: string | null | undefined): string | null {
  const slug = String(meetingType ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_")
    .replace(/_meeting$/, "")
  return slug || null
}

const SERIES_LABELS: Record<string, string> = {
  stake_presidency: "Stake Presidency",
  high_council: "High Council",
  stake_council: "Stake Council",
  bishops_council: "Bishops' Council",
  stake_bishops_council: "Bishops' Council",
  coordinating_council: "Coordinating Council",
  elders_quorum_presidents_council: "Elders Quorum Presidents' Council",
  relief_society_presidents_council: "Relief Society Presidents' Council",
  stake_relief_society_presidency: "Relief Society Coordination",
  missionary_correlation: "Missionary Correlation",
  temple_family_history: "Temple & Family History",
  stake_finance: "Stake Finance",
}

export function meetingSeriesLabel(meetingType: string | null | undefined): string {
  const key = meetingSeriesKey(meetingType)
  if (!key) return "General"
  if (SERIES_LABELS[key]) return SERIES_LABELS[key]
  return key
    .split("_")
    .map((w) => (w ? w[0]!.toUpperCase() + w.slice(1) : w))
    .join(" ")
}

export function isOpenAssignment(a: Pick<Assignment, "status">): boolean {
  return a.status !== "Completed"
}

/** Whole days since the assignment was made. */
export function assignmentAgeDays(a: Pick<Assignment, "created_at">, now = new Date()): number {
  const created = new Date(a.created_at).getTime()
  if (Number.isNaN(created)) return 0
  return Math.max(0, Math.floor((now.getTime() - created) / 86_400_000))
}

/** True when a due date has passed and the assignment is still open. */
export function isOverdue(a: Pick<Assignment, "status" | "due_date">, now = new Date()): boolean {
  if (!a.due_date || a.status === "Completed") return false
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`
  return a.due_date < today
}

/** "Dec 18" from a YYYY-MM-DD date (noon avoids a time-zone day shift). */
export function shortDate(isoDate: string | null | undefined): string {
  if (!isoDate) return ""
  const d = new Date(isoDate.slice(0, 10) + "T12:00:00")
  if (Number.isNaN(d.getTime())) return ""
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" })
}
