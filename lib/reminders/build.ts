import type { SupabaseClient } from "@supabase/supabase-js"
import { meetingBelongsToPerson } from "@/lib/meetings/person-calendar"
import { getTemplateForMeetingType, isCouncilMeetingType } from "@/lib/meetings/agenda-field-config"
import { nameRefersTo } from "@/lib/people/name-match"
import { assignmentAgeDays, meetingSeriesKey, meetingSeriesLabel } from "@/lib/assignments/assignments"
import {
  getStage,
  isOnTrackerBoard,
  ownerForStage,
  type OwnerFields,
  type TrackerStageFields,
} from "@/lib/callings/tracker-stages"
import { isMissingTableError } from "@/lib/supabase/missing-table"
import {
  daysBetweenKeys,
  formatDateKeyShortWeekday,
  formatStakeTime,
  stakeDateKey,
  stakeToday,
} from "@/lib/interviews/stake-time"
import { unsubscribeUrl } from "@/lib/reminders/config"

/**
 * Works out who should be emailed today and what each email says.
 *
 * At most one email per person per day, and only when there is something to
 * say:
 *  - "agenda": one or two days before a council or presidency meeting — when
 *    it is, the person's part (prayer, training, conducting), and a link to
 *    read the reports and calendar beforehand.
 *  - "weekly": once a week — the week ahead, open assignments, and anything
 *    waiting on them.
 *
 * Emails never include members' personal information: callings waiting on
 * someone are given as a count, not as names.
 */

export interface ReminderLine {
  text: string
  link?: { label: string; href: string }
}

export interface ReminderSection {
  heading: string
  lines: ReminderLine[]
}

export interface ReminderMessage {
  email: string
  name: string
  subject: string
  sections: ReminderSection[]
  /** What this email covers, recorded so it is never sent twice. */
  refs: { kind: "agenda" | "weekly"; ref: string }[]
  unsubscribe: string
}

export interface BuildOptions {
  now?: Date
  baseUrl: string
  /** Day of the week the weekly email goes out (0 = Sunday … 6 = Saturday). */
  weeklyDay: number
  /** Build only for this address (used for "send me a test"). */
  onlyEmail?: string
  /**
   * Ignore the calendar rules and what has already been sent: include the
   * coming week's meetings and the weekly summary. Used for the test email.
   */
  sample?: boolean
}

export interface BuildResult {
  /** False until the one-time database update has been applied. */
  ready: boolean
  messages: ReminderMessage[]
}

interface Person {
  email: string
  name: string
  role: string | null
  userId: string | null
  hcMemberIds: string[]
}

interface MeetingRow {
  id: string
  title: string
  meeting_type: string
  scheduled_date: string
  location: string | null
  viewable_by_roles: string[] | null
  presiding: string | null
  conducting: string | null
}

interface AgendaRow {
  meeting_id: string
  title: string
  assigned_to: string | null
  presenter: string | null
}

interface AssignmentRow {
  id: string
  title: string
  assigned_to: string
  assigned_user_id: string | null
  status: string
  due_date: string | null
  meeting_type: string | null
  created_at: string
}

function isVisit(meetingType: string): boolean {
  const mt = meetingType.toLowerCase()
  return mt === "ward_visit" || mt === "teaching" || mt.includes("ministering")
}

function partsFor(meeting: MeetingRow, rows: AgendaRow[], name: string): string[] {
  const parts: string[] = []
  if (!name) return parts
  if (nameRefersTo(meeting.presiding, name)) parts.push("Presiding")
  if (nameRefersTo(meeting.conducting, name)) parts.push("Conducting")
  if (!isVisit(meeting.meeting_type)) {
    for (const r of rows) {
      if (nameRefersTo(r.assigned_to, name) || nameRefersTo(r.presenter, name)) {
        if (!parts.includes(r.title)) parts.push(r.title)
      }
    }
  }
  return parts
}

function whenLabel(meeting: MeetingRow): string {
  return `${formatDateKeyShortWeekday(stakeDateKey(meeting.scheduled_date))}, ${formatStakeTime(meeting.scheduled_date)}`
}

export async function buildReminders(
  admin: SupabaseClient,
  stakeId: string,
  options: BuildOptions
): Promise<BuildResult> {
  const now = options.now ?? new Date()
  const today = stakeToday(now)
  const base = options.baseUrl

  // Without the log there is no way to avoid sending the same email twice, so nothing is sent.
  const { data: logRows, error: logError } = await admin
    .from("reminder_log")
    .select("recipient_email, kind, ref")
    .eq("stake_id", stakeId)
    .eq("status", "sent")
    .gte("sent_at", new Date(now.getTime() - 21 * 86_400_000).toISOString())
  if (logError) {
    if (isMissingTableError(logError)) return { ready: false, messages: [] }
    throw new Error(logError.message)
  }
  const alreadySent = new Set(
    (logRows ?? []).map((r) => `${String(r.recipient_email).toLowerCase()}|${r.kind}|${r.ref}`)
  )

  const { data: optoutRows } = await admin.from("reminder_optouts").select("email").eq("stake_id", stakeId)
  const optedOut = new Set((optoutRows ?? []).map((r) => String(r.email).toLowerCase()))

  const [usersRes, rosterRes, hcRes, meetingsRes, callingsRes, assignmentsRes] = await Promise.all([
    admin.from("users").select("id, email, full_name, role").eq("stake_id", stakeId),
    admin
      .from("stake_permission_roster")
      .select("assigned_user_id, person_name, sort_order")
      .eq("stake_id", stakeId)
      .order("sort_order"),
    admin.from("high_council_members").select("id, member_name, email, status").eq("stake_id", stakeId),
    admin
      .from("meetings")
      .select("id, title, meeting_type, scheduled_date, location, viewable_by_roles, presiding, conducting")
      .eq("stake_id", stakeId)
      .gte("scheduled_date", now.toISOString())
      .lte("scheduled_date", new Date(now.getTime() + 8 * 86_400_000).toISOString())
      .order("scheduled_date", { ascending: true }),
    admin.from("callings").select("*").eq("stake_id", stakeId).neq("status", "released"),
    admin.from("assignments").select("*").eq("stake_id", stakeId).neq("status", "Completed"),
  ])

  const meetings = (meetingsRes.data as MeetingRow[] | null) ?? []
  const callings = (callingsRes.data as (TrackerStageFields & OwnerFields & { status?: string | null })[] | null) ?? []
  // The assignment list is optional (same database update); reminders still work without it.
  const assignments = assignmentsRes.error ? [] : ((assignmentsRes.data as AssignmentRow[] | null) ?? [])

  const agendaByMeeting = new Map<string, AgendaRow[]>()
  const meetingIds = meetings.map((m) => m.id)
  for (let i = 0; i < meetingIds.length; i += 100) {
    const { data } = await admin
      .from("meeting_agendas")
      .select("meeting_id, title, assigned_to, presenter")
      .in("meeting_id", meetingIds.slice(i, i + 100))
    for (const row of (data as AgendaRow[] | null) ?? []) {
      const list = agendaByMeeting.get(row.meeting_id) ?? []
      list.push(row)
      agendaByMeeting.set(row.meeting_id, list)
    }
  }

  // --- Who can be emailed -----------------------------------------------------
  const seatName = new Map<string, string>()
  for (const seat of rosterRes.data ?? []) {
    const name = String(seat.person_name ?? "").trim()
    if (seat.assigned_user_id && name && !seatName.has(seat.assigned_user_id)) {
      seatName.set(seat.assigned_user_id, name)
    }
  }
  const hcMembers = ((hcRes.data ?? []) as { id: string; member_name: string; email: string | null; status: string }[])
    .filter((m) => m.status === "active")

  const people = new Map<string, Person>()
  for (const u of usersRes.data ?? []) {
    const email = String(u.email ?? "").trim().toLowerCase()
    if (!email) continue
    const name = (seatName.get(u.id) || u.full_name || "").trim()
    const hcMemberIds =
      u.role === "high_council"
        ? hcMembers
            .filter((m) => (m.email ?? "").trim().toLowerCase() === email || nameRefersTo(m.member_name, name))
            .map((m) => m.id)
        : []
    people.set(email, { email, name, role: u.role ?? null, userId: u.id, hcMemberIds })
  }
  // High councilors without a login still get reminders at the address on the roster.
  for (const m of hcMembers) {
    const email = (m.email ?? "").trim().toLowerCase()
    if (!email || people.has(email)) continue
    people.set(email, { email, name: m.member_name, role: "high_council", userId: null, hcMemberIds: [m.id] })
  }

  // Return and Report: who has sent one in the past week.
  const reportedMemberIds = new Set<string>()
  if (hcMembers.length > 0) {
    const { data: recentReports } = await admin
      .from("hc_weekly_reports")
      .select("member_id")
      .in(
        "member_id",
        hcMembers.map((m) => m.id)
      )
      .gte("created_at", new Date(now.getTime() - 7 * 86_400_000).toISOString())
    for (const r of recentReports ?? []) reportedMemberIds.add(String(r.member_id))
  }

  const isWeeklyDay = options.sample || new Date(`${today}T12:00:00Z`).getUTCDay() === options.weeklyDay
  const onlyEmail = options.onlyEmail?.trim().toLowerCase()
  const messages: ReminderMessage[] = []

  for (const person of people.values()) {
    if (onlyEmail && person.email !== onlyEmail) continue
    if (!options.sample && optedOut.has(person.email)) continue
    const sent = (kind: string, ref: string) =>
      !options.sample && alreadySent.has(`${person.email}|${kind}|${ref}`)

    const calendarPerson = { name: person.name || null, userId: person.userId, role: person.role }
    const sections: ReminderSection[] = []
    const refs: ReminderMessage["refs"] = []
    const subjectBits: string[] = []

    // --- Meetings one or two days out ("agenda") -------------------------------
    const agendaMeetings: MeetingRow[] = []
    for (const m of meetings) {
      if (isVisit(m.meeting_type)) continue
      const daysAhead = daysBetweenKeys(today, stakeDateKey(m.scheduled_date))
      const inWindow = options.sample ? daysAhead >= 0 && daysAhead <= 7 : daysAhead === 1 || daysAhead === 2
      if (!inWindow) continue
      const rows = agendaByMeeting.get(m.id) ?? []
      const parts = partsFor(m, rows, person.name)
      const hasAgenda = Boolean(getTemplateForMeetingType(m.meeting_type)) || isCouncilMeetingType(m.meeting_type)
      const attends = meetingBelongsToPerson(m, rows, calendarPerson)
      if (!(parts.length > 0 || (hasAgenda && attends))) continue
      if (sent("agenda", m.id)) continue
      agendaMeetings.push(m)

      const lines: ReminderLine[] = []
      if (m.location) lines.push({ text: m.location })
      if (parts.length > 0) lines.push({ text: `Your part: ${parts.join(", ")}` })
      const agendaHref = `${base}/modules/meetings/${m.id}?tab=agenda`
      if (isCouncilMeetingType(m.meeting_type)) {
        lines.push({
          text: "Before the meeting, read the calendar and reports and update your assignments, so the time together is spent counseling.",
          link: { label: "Open the agenda", href: agendaHref },
        })
        const series = meetingSeriesKey(m.meeting_type)
        if (series) {
          lines.push({
            text: "Something the council should counsel about?",
            link: { label: "Suggest a topic", href: `${base}/submit-topic?council=${series}` },
          })
        }
      } else {
        lines.push({ text: "", link: { label: "Open the agenda", href: agendaHref } })
      }
      sections.push({ heading: `${whenLabel(m)} — ${m.title}`, lines })
      refs.push({ kind: "agenda", ref: m.id })
    }
    if (agendaMeetings.length === 1) {
      subjectBits.push(`${agendaMeetings[0].title}, ${formatDateKeyShortWeekday(stakeDateKey(agendaMeetings[0].scheduled_date))}`)
    } else if (agendaMeetings.length > 1) {
      subjectBits.push(`${agendaMeetings.length} meetings coming up`)
    }

    // --- Weekly summary ("weekly") ---------------------------------------------
    if (isWeeklyDay && !sent("weekly", today)) {
      const weekLines: ReminderLine[] = []
      for (const m of meetings) {
        const daysAhead = daysBetweenKeys(today, stakeDateKey(m.scheduled_date))
        if (daysAhead < 0 || daysAhead > 7) continue
        const rows = agendaByMeeting.get(m.id) ?? []
        const parts = partsFor(m, rows, person.name)
        if (!meetingBelongsToPerson(m, rows, calendarPerson) && parts.length === 0) continue
        weekLines.push({
          text: `${whenLabel(m)} — ${m.title}${parts.length > 0 ? ` (your part: ${parts.join(", ")})` : ""}`,
        })
      }

      const mine = assignments.filter(
        (a) =>
          (person.userId && a.assigned_user_id === person.userId) ||
          (!a.assigned_user_id && person.name && nameRefersTo(a.assigned_to, person.name))
      )
      const assignmentLines: ReminderLine[] = mine.slice(0, 15).map((a) => {
        const age = assignmentAgeDays(a, now)
        const from = a.meeting_type ? meetingSeriesLabel(a.meeting_type) : "General"
        const due = a.due_date ? `, due ${formatDateKeyShortWeekday(a.due_date)}` : ""
        return { text: `${a.title || "Untitled assignment"} (${from}, ${age} day${age === 1 ? "" : "s"}${due})` }
      })
      if (mine.length > 0) {
        assignmentLines.push({
          text: mine.length > 15 ? `…and ${mine.length - 15} more.` : "",
          link: { label: "Update your assignments", href: `${base}/modules/assignments` },
        })
      }

      const waitingLines: ReminderLine[] = []
      if (person.role !== "high_council" && person.name) {
        const waiting = callings.filter((c) => {
          if (!isOnTrackerBoard(c)) return false
          const owner = ownerForStage(c, getStage(c))
          return Boolean(owner.name) && nameRefersTo(owner.name, person.name)
        })
        if (waiting.length > 0) {
          waitingLines.push({
            text: `${waiting.length} calling${waiting.length === 1 ? " is" : "s are"} waiting on your next step.`,
            link: { label: "Open the calling tracker", href: `${base}/modules/leadership` },
          })
        }
      }
      if (person.hcMemberIds.length > 0 && !person.hcMemberIds.some((id) => reportedMemberIds.has(id))) {
        waitingLines.push({
          text: "We have not received your Return and Report this week.",
          link: { label: "Send your report", href: `${base}/modules/leadership/hc-communication` },
        })
      }

      // A weekly email with only a calendar is noise; send it when something needs doing.
      const worthSending = assignmentLines.length > 0 || waitingLines.length > 0 || options.sample
      if (worthSending) {
        if (weekLines.length > 0) sections.push({ heading: "Your week ahead", lines: weekLines })
        if (assignmentLines.length > 0) sections.push({ heading: "Your open assignments", lines: assignmentLines })
        if (waitingLines.length > 0) sections.push({ heading: "Waiting on you", lines: waitingLines })
        if (weekLines.length + assignmentLines.length + waitingLines.length > 0) {
          refs.push({ kind: "weekly", ref: today })
          subjectBits.push(
            mine.length > 0
              ? `${mine.length} open assignment${mine.length === 1 ? "" : "s"}`
              : "your week ahead"
          )
        }
      }
    }

    if (refs.length === 0 || sections.length === 0) continue
    messages.push({
      email: person.email,
      name: person.name,
      subject: `Stake reminder: ${subjectBits.join(" · ")}`,
      sections,
      refs,
      unsubscribe: unsubscribeUrl(base, person.email),
    })
  }

  return { ready: true, messages }
}

// --- Rendering -----------------------------------------------------------------

export function renderReminderText(message: ReminderMessage, stakeName: string): string {
  const out: string[] = []
  if (message.name) out.push(`${message.name},`, "")
  for (const section of message.sections) {
    out.push(section.heading.toUpperCase())
    for (const line of section.lines) {
      const link = line.link ? `${line.link.label}: ${line.link.href}` : ""
      out.push(`- ${[line.text, link].filter(Boolean).join(" ")}`)
    }
    out.push("")
  }
  out.push("—", `Sent by the Stake App for ${stakeName}.`, `Stop these emails: ${message.unsubscribe}`)
  return out.join("\n")
}

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
}

export function renderReminderHtml(message: ReminderMessage, stakeName: string): string {
  const sections = message.sections
    .map((section) => {
      const lines = section.lines
        .map((line) => {
          const link = line.link
            ? ` <a href="${esc(line.link.href)}" style="color:#4338ca;font-weight:600">${esc(line.link.label)}</a>`
            : ""
          return `<li style="margin:4px 0">${esc(line.text)}${link}</li>`
        })
        .join("")
      return `<h3 style="font-size:15px;margin:20px 0 6px;color:#111827">${esc(section.heading)}</h3><ul style="margin:0;padding-left:20px;color:#374151;font-size:14px;line-height:1.5">${lines}</ul>`
    })
    .join("")
  const greeting = message.name ? `<p style="font-size:14px;color:#111827">${esc(message.name)},</p>` : ""
  return `<div style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;padding:8px">${greeting}${sections}<p style="margin-top:28px;border-top:1px solid #e5e7eb;padding-top:12px;font-size:12px;color:#6b7280">Sent by the Stake App for ${esc(stakeName)}. <a href="${esc(message.unsubscribe)}" style="color:#6b7280">Stop these emails</a></p></div>`
}
