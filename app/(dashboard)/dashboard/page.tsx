"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { format, isToday, isTomorrow } from "date-fns"
import {
  CalendarDays,
  ChevronRight,
  ClipboardList,
  GraduationCap,
  Hourglass,
  Lightbulb,
  ListChecks,
  UserCheck,
} from "lucide-react"
import { createClient } from "@/lib/supabase/client"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { NeedsDatabaseUpdate } from "@/components/ui/needs-database-update"
import { AssignmentList } from "@/components/assignments/assignment-list"
import { useLiveRefresh } from "@/lib/live/use-live-refresh"
import { useTableAvailable } from "@/lib/live/use-table-available"
import { useCurrentPerson } from "@/lib/people/use-current-person"
import { nameRefersTo } from "@/lib/people/name-match"
import {
  canAccessCallingTracker,
  canAccessInterviews,
  canManageHcCommunication,
  isHighCouncilOnly,
} from "@/lib/auth/module-access"
import { interviewBelongsToPerson, meetingBelongsToPerson } from "@/lib/meetings/person-calendar"
import { meetingSeriesKey, meetingSeriesLabel } from "@/lib/assignments/assignments"
import { getStage, isOnTrackerBoard, ownerForStage, stageAge, stageLabel } from "@/lib/callings/tracker-stages"

/** Where the "new to the app" tour lives (Training section). */
const APP_TUTORIAL_PATH = "/modules/training/getting-started"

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

interface InterviewRow {
  id: string
  interviewee_name: string
  interview_type: string
  scheduled_date: string
  status: string
  interviewer_id: string | null
}

interface CallingRow {
  id: string
  person_name: string | null
  calling_name: string | null
  status: string | null
  type?: string | null
  owner_name?: string | null
  assigned_to_extend?: string | null
  set_apart_by?: string | null
  stage_entered_at?: string | null
  updated_at?: string | null
  created_at?: string | null
  presidency_approval?: boolean | null
  bishop_approval?: boolean | null
  high_council_approval?: boolean | null
  sustained_date?: string | null
  set_apart_date?: string | null
  updated_in_lcr?: boolean | null
}

interface WeekItem {
  key: string
  when: Date
  title: string
  detail: string | null
  href: string
  parts: string[]
}

const DAYS_AHEAD = 7

function dayHeading(d: Date): string {
  if (isToday(d)) return "Today"
  if (isTomorrow(d)) return "Tomorrow"
  return format(d, "EEEE, MMM d")
}

function interviewTypeLabel(type: string): string {
  return type.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
}

/**
 * Home screen: what this person has coming up, what they have been asked to
 * do, and what is waiting on them — instead of a menu of every page.
 */
export default function MyWeekPage() {
  const supabase = useMemo(() => createClient(), [])
  const { loading: personLoading, me } = useCurrentPerson()
  const assignmentsAvailable = useTableAvailable("assignments")
  const topicsAvailable = useTableAvailable("agenda_topic_submissions")

  const [loading, setLoading] = useState(true)
  const [week, setWeek] = useState<WeekItem[]>([])
  const [laterParts, setLaterParts] = useState<WeekItem[]>([])
  const [callings, setCallings] = useState<CallingRow[]>([])
  const [newTopics, setNewTopics] = useState<{ meeting_type: string; count: number; href: string }[]>([])
  const [reportDue, setReportDue] = useState(false)

  const elevated = canManageHcCommunication(me?.role)

  const load = useCallback(async () => {
    if (!me) return
    const now = new Date()
    const weekEnd = new Date(now.getTime() + DAYS_AHEAD * 86_400_000)
    const partsEnd = new Date(now.getTime() + 35 * 86_400_000)
    // Include meetings that started within the past two hours (likely still going).
    const from = new Date(now.getTime() - 2 * 3_600_000).toISOString()

    const { data: meetingData } = await supabase
      .from("meetings")
      .select("id, title, meeting_type, scheduled_date, location, viewable_by_roles, presiding, conducting")
      .gte("scheduled_date", from)
      .lte("scheduled_date", partsEnd.toISOString())
      .order("scheduled_date", { ascending: true })
      .limit(400)
    const meetings = (meetingData as MeetingRow[] | null) ?? []

    const agendaByMeeting = new Map<string, AgendaRow[]>()
    const ids = meetings.map((m) => m.id)
    for (let i = 0; i < ids.length; i += 100) {
      const { data: agendaData } = await supabase
        .from("meeting_agendas")
        .select("meeting_id, title, assigned_to, presenter")
        .in("meeting_id", ids.slice(i, i + 100))
      for (const row of (agendaData as AgendaRow[] | null) ?? []) {
        const list = agendaByMeeting.get(row.meeting_id) ?? []
        list.push(row)
        agendaByMeeting.set(row.meeting_id, list)
      }
    }

    const person = { name: me.name, userId: me.userId, role: me.role }
    const thisWeek: WeekItem[] = []
    const later: WeekItem[] = []

    for (const m of meetings) {
      const rows = agendaByMeeting.get(m.id) ?? []
      const when = new Date(m.scheduled_date)
      const isVisit = m.meeting_type === "ward_visit" || m.meeting_type === "teaching"

      // What this person has been asked to do in the meeting.
      const parts: string[] = []
      if (me.name) {
        if (nameRefersTo(m.presiding, me.name)) parts.push("Presiding")
        if (nameRefersTo(m.conducting, me.name)) parts.push("Conducting")
        if (!isVisit) {
          for (const r of rows) {
            if (nameRefersTo(r.assigned_to, me.name) || nameRefersTo(r.presenter, me.name)) {
              if (!parts.includes(r.title)) parts.push(r.title)
            }
          }
        }
      }

      const mine = meetingBelongsToPerson(m, rows, person)
      const item: WeekItem = {
        key: `m:${m.id}`,
        when,
        title: m.title,
        detail: m.location,
        href: `/modules/meetings/${m.id}?tab=agenda`,
        parts,
      }
      if (when <= weekEnd) {
        if (mine || parts.length > 0) thisWeek.push(item)
      } else if (parts.length > 0) {
        later.push(item)
      }
    }

    if (canAccessInterviews(me.role)) {
      const { data: interviewData } = await supabase
        .from("interviews")
        .select("id, interviewee_name, interview_type, scheduled_date, status, interviewer_id")
        .eq("status", "scheduled")
        .gte("scheduled_date", from)
        .lte("scheduled_date", weekEnd.toISOString())
        .order("scheduled_date", { ascending: true })
      for (const i of (interviewData as InterviewRow[] | null) ?? []) {
        if (!interviewBelongsToPerson(i, person)) continue
        thisWeek.push({
          key: `i:${i.id}`,
          when: new Date(i.scheduled_date),
          title: `Interview: ${i.interviewee_name}`,
          detail: interviewTypeLabel(i.interview_type),
          href: "/modules/interviews",
          parts: [],
        })
      }
    }

    thisWeek.sort((a, b) => a.when.getTime() - b.when.getTime())
    setWeek(thisWeek)
    setLaterParts(later.slice(0, 8))

    if (canAccessCallingTracker(me.role) && me.name) {
      const { data: callingData } = await supabase.from("callings").select("*").neq("status", "released")
      const waiting = ((callingData as CallingRow[] | null) ?? []).filter((c) => {
        if (!isOnTrackerBoard(c)) return false
        const owner = ownerForStage(c, getStage(c))
        return Boolean(owner.name) && nameRefersTo(owner.name, me.name)
      })
      setCallings(waiting)
    }

    if (elevated && topicsAvailable) {
      const { data: topicData } = await supabase
        .from("agenda_topic_submissions")
        .select("meeting_type")
        .eq("status", "new")
      const counts = new Map<string, number>()
      for (const t of (topicData as { meeting_type: string }[] | null) ?? []) {
        counts.set(t.meeting_type, (counts.get(t.meeting_type) ?? 0) + 1)
      }
      setNewTopics(
        Array.from(counts, ([meeting_type, count]) => {
          // Send them to the next agenda for that council, where suggestions are reviewed.
          const next = meetings.find(
            (m) => meetingSeriesKey(m.meeting_type) === meeting_type && new Date(m.scheduled_date) >= now
          )
          return {
            meeting_type,
            count,
            href: next ? `/modules/meetings/${next.id}?tab=agenda` : "/modules/meetings",
          }
        })
      )
    }

    if (isHighCouncilOnly(me.role)) {
      // Has this high councilor sent a Return and Report in the past week?
      const { data: members } = await supabase
        .from("high_council_members")
        .select("id, member_name, email")
        .eq("status", "active")
      const mineIds = ((members as { id: string; member_name: string; email: string | null }[] | null) ?? [])
        .filter(
          (m) =>
            (m.email && me.email && m.email.toLowerCase() === me.email.toLowerCase()) ||
            nameRefersTo(m.member_name, me.name)
        )
        .map((m) => m.id)
      if (mineIds.length > 0) {
        const { data: recent } = await supabase
          .from("hc_weekly_reports")
          .select("id")
          .in("member_id", mineIds)
          .gte("created_at", new Date(now.getTime() - 7 * 86_400_000).toISOString())
          .limit(1)
        setReportDue(((recent as { id: string }[] | null) ?? []).length === 0)
      }
    }

    setLoading(false)
  }, [supabase, me, elevated, topicsAvailable])

  useEffect(() => {
    if (personLoading) return
    if (!me) {
      setLoading(false)
      return
    }
    void load()
  }, [personLoading, me, load])

  useLiveRefresh({
    tables: ["meetings", "meeting_agendas", "callings", "interviews"],
    enabled: Boolean(me),
    refresh: load,
    pollMs: 30_000,
  })

  const days = useMemo(() => {
    const groups: { label: string; items: WeekItem[] }[] = []
    for (const item of week) {
      const label = dayHeading(item.when)
      const last = groups[groups.length - 1]
      if (last && last.label === label) last.items.push(item)
      else groups.push({ label, items: [item] })
    }
    return groups
  }, [week])

  const firstName = (me?.name ?? "").trim()
  const waitingCount = callings.length + newTopics.length + (reportDue ? 1 : 0)

  return (
    <div className="mx-auto max-w-5xl p-4 sm:p-6">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900 sm:text-3xl">My Week</h1>
        <p className="mt-1 text-sm text-gray-600 sm:text-base">
          {firstName ? `${firstName} — ` : ""}
          {format(new Date(), "EEEE, MMMM d")}. What is coming up, what you have been asked to do, and what is
          waiting on you.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Coming up */}
        <Card className="lg:row-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <CalendarDays className="h-5 w-5 text-indigo-600" /> Next {DAYS_AHEAD} days
            </CardTitle>
            <CardDescription>Your meetings and interviews. Tap one to open its agenda.</CardDescription>
          </CardHeader>
          <CardContent>
            {loading ? (
              <p className="py-6 text-center text-sm text-gray-500">Loading…</p>
            ) : days.length === 0 ? (
              <p className="py-6 text-center text-sm text-gray-500">
                Nothing on your calendar in the next {DAYS_AHEAD} days.
              </p>
            ) : (
              <div className="space-y-4">
                {days.map((day) => (
                  <div key={day.label}>
                    <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">{day.label}</h3>
                    <ul className="divide-y divide-gray-100 rounded-md border border-gray-200">
                      {day.items.map((item) => (
                        <li key={item.key}>
                          <Link
                            href={item.href}
                            className="flex min-h-[44px] items-center gap-3 px-3 py-2 hover:bg-gray-50"
                          >
                            <span className="w-16 shrink-0 text-sm tabular-nums text-gray-500">
                              {format(item.when, "h:mm a")}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-medium text-gray-900">{item.title}</span>
                              {item.detail && (
                                <span className="block truncate text-xs text-gray-500">{item.detail}</span>
                              )}
                              {item.parts.length > 0 && (
                                <span className="mt-1 flex flex-wrap gap-1">
                                  {item.parts.map((p) => (
                                    <span
                                      key={p}
                                      className="rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700"
                                    >
                                      You: {p}
                                    </span>
                                  ))}
                                </span>
                              )}
                            </span>
                            <ChevronRight className="h-4 w-4 shrink-0 text-gray-300" />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}

            {laterParts.length > 0 && (
              <div className="mt-5">
                <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Further ahead — you have a part
                </h3>
                <ul className="divide-y divide-gray-100 rounded-md border border-gray-200">
                  {laterParts.map((item) => (
                    <li key={item.key}>
                      <Link href={item.href} className="flex min-h-[44px] items-center gap-3 px-3 py-2 hover:bg-gray-50">
                        <span className="w-16 shrink-0 text-sm tabular-nums text-gray-500">
                          {format(item.when, "MMM d")}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-gray-900">{item.title}</span>
                          <span className="block truncate text-xs text-indigo-700">{item.parts.join(" · ")}</span>
                        </span>
                        <ChevronRight className="h-4 w-4 shrink-0 text-gray-300" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <Link
              href="/modules/meetings"
              className="mt-4 inline-flex min-h-[44px] items-center text-sm font-medium text-indigo-600 hover:underline sm:min-h-0"
            >
              Open the full calendar <ChevronRight className="ml-0.5 h-4 w-4" />
            </Link>
          </CardContent>
        </Card>

        {/* My assignments */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <ListChecks className="h-5 w-5 text-indigo-600" /> My assignments
            </CardTitle>
            <CardDescription>
              Everything you have been asked to do, from every meeting. Mark each one as you go.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {assignmentsAvailable === null ? (
              <p className="py-4 text-center text-sm text-gray-500">Loading…</p>
            ) : assignmentsAvailable ? (
              <>
                <AssignmentList onlyMine showSeries emptyText="Nothing is assigned to you right now." />
                <Link
                  href="/modules/assignments"
                  className="mt-3 inline-flex min-h-[44px] items-center text-sm font-medium text-indigo-600 hover:underline sm:min-h-0"
                >
                  See everyone&apos;s assignments <ChevronRight className="ml-0.5 h-4 w-4" />
                </Link>
              </>
            ) : (
              <NeedsDatabaseUpdate feature="The shared assignment list" compact />
            )}
          </CardContent>
        </Card>

        {/* Waiting on me */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Hourglass className="h-5 w-5 text-indigo-600" /> Waiting on you
            </CardTitle>
            <CardDescription>Things that will not move until you act.</CardDescription>
          </CardHeader>
          <CardContent>
            {loading ? (
              <p className="py-4 text-center text-sm text-gray-500">Loading…</p>
            ) : waitingCount === 0 ? (
              <p className="py-4 text-center text-sm text-gray-500">Nothing is waiting on you.</p>
            ) : (
              <ul className="divide-y divide-gray-100 rounded-md border border-gray-200">
                {callings.map((c) => {
                  const stage = getStage(c)
                  const age = stageAge(c)
                  return (
                    <li key={c.id}>
                      <Link
                        href={`/modules/leadership/${c.id}/edit`}
                        className="flex min-h-[44px] items-center gap-3 px-3 py-2 hover:bg-gray-50"
                      >
                        <UserCheck className="h-4 w-4 shrink-0 text-gray-400" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-gray-900">
                            {c.person_name || "Name not entered"} — {c.calling_name || "calling not entered"}
                          </span>
                          <span className="block truncate text-xs text-gray-500">
                            Next step: {stageLabel(stage)}
                            {age ? ` · ${age.days} day${age.days === 1 ? "" : "s"}` : ""}
                          </span>
                        </span>
                        <ChevronRight className="h-4 w-4 shrink-0 text-gray-300" />
                      </Link>
                    </li>
                  )
                })}
                {newTopics.map((t) => (
                  <li key={t.meeting_type}>
                    <Link href={t.href} className="flex min-h-[44px] items-center gap-3 px-3 py-2 hover:bg-gray-50">
                      <Lightbulb className="h-4 w-4 shrink-0 text-amber-500" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-gray-900">
                          {t.count} suggested topic{t.count === 1 ? "" : "s"} for {meetingSeriesLabel(t.meeting_type)}
                        </span>
                        <span className="block truncate text-xs text-gray-500">
                          Open the agenda to put them on or set them aside.
                        </span>
                      </span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-gray-300" />
                    </Link>
                  </li>
                ))}
                {reportDue && (
                  <li>
                    <Link
                      href="/modules/leadership/hc-communication"
                      className="flex min-h-[44px] items-center gap-3 px-3 py-2 hover:bg-gray-50"
                    >
                      <ClipboardList className="h-4 w-4 shrink-0 text-gray-400" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-gray-900">
                          Send your Return and Report
                        </span>
                        <span className="block truncate text-xs text-gray-500">
                          Nothing received from you in the past week.
                        </span>
                      </span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-gray-300" />
                    </Link>
                  </li>
                )}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <Link
        href={APP_TUTORIAL_PATH}
        className="mt-6 flex min-h-[44px] items-center gap-3 rounded-lg border border-gray-200 bg-white px-4 py-3 hover:border-indigo-300 hover:bg-indigo-50/40"
      >
        <GraduationCap className="h-5 w-5 shrink-0 text-indigo-600" />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium text-gray-900">New to the app?</span>
          <span className="block text-xs text-gray-500">A short tour of what each page is for and how to use it.</span>
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-gray-300" />
      </Link>
    </div>
  )
}
