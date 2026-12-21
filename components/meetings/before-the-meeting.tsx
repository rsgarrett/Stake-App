"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { format } from "date-fns"
import { BookOpenCheck, Check, ChevronDown, ChevronRight, Copy, Lightbulb, X } from "lucide-react"
import { createClient } from "@/lib/supabase/client"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { useLiveRefresh } from "@/lib/live/use-live-refresh"
import { useTableAvailable } from "@/lib/live/use-table-available"
import { useCurrentPerson } from "@/lib/people/use-current-person"
import { canAccessCallingTracker, canManageHcCommunication } from "@/lib/auth/module-access"
import { meetingSeriesKey, meetingSeriesLabel, type Assignment } from "@/lib/assignments/assignments"
import {
  TOPIC_OUTCOMES,
  type TopicOutcome,
  type TopicSubmission,
} from "@/lib/meetings/topic-submissions"

interface MeetingLite {
  id: string
  title: string
  meeting_type: string
  scheduled_date: string
}

interface UpcomingEvent {
  id: string
  title: string
  scheduled_date: string
}

interface ReportStatus {
  reported: number
  total: number
  missing: string[]
  since: string
}

/** Calendar entries that are personal assignments rather than stake events. */
function isRoutineVisit(meetingType: string): boolean {
  const mt = meetingType.toLowerCase()
  return mt === "ward_visit" || mt === "teaching" || mt.includes("ministering")
}

const inputClass =
  "block w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 min-h-[44px] sm:min-h-0"

/**
 * Everything a council member should look at before the meeting, gathered
 * automatically, so the meeting itself is spent counseling together instead of
 * reading a calendar and hearing reports.
 */
export function BeforeTheMeeting({
  meeting,
  canManage,
  preReadMinutes,
  onAddTopicToAgenda,
  children,
}: {
  meeting: MeetingLite
  canManage: boolean
  /** Minutes of agenda sections that now live here instead of in the meeting. */
  preReadMinutes: number
  /** Puts a suggested topic on this agenda; returns false when there is nowhere to put it. */
  onAddTopicToAgenda?: (text: string) => Promise<boolean> | boolean
  /** The agenda sections that are read ahead of time. */
  children?: React.ReactNode
}) {
  const supabase = useMemo(() => createClient(), [])
  const { me } = useCurrentPerson()
  const series = meetingSeriesKey(meeting.meeting_type)
  const assignmentsAvailable = useTableAvailable("assignments")
  const topicsAvailable = useTableAvailable("agenda_topic_submissions")

  const meetingTime = new Date(meeting.scheduled_date).getTime()
  const isPast = meetingTime < Date.now() - 86_400_000
  const [open, setOpen] = useState(!isPast)

  const [upcoming, setUpcoming] = useState<UpcomingEvent[]>([])
  const [openAssignments, setOpenAssignments] = useState<Assignment[]>([])
  const [reports, setReports] = useState<ReportStatus | null>(null)
  const [callingsToSustain, setCallingsToSustain] = useState<number | null>(null)
  const [topics, setTopics] = useState<TopicSubmission[]>([])
  const [notice, setNotice] = useState<string | null>(null)

  const [suggesting, setSuggesting] = useState(false)
  const [topicText, setTopicText] = useState("")
  const [topicOutcome, setTopicOutcome] = useState<TopicOutcome>("Counsel")
  const [savingTopic, setSavingTopic] = useState(false)
  const [copied, setCopied] = useState(false)

  const isHighCouncilSeries = series === "high_council" || series === "stake_council"
  const seesAllReports = canManageHcCommunication(me?.role)
  const seesCallings = canAccessCallingTracker(me?.role) && me?.role != null

  const load = useCallback(async () => {
    // Stake events in the 30 days after this meeting (what "Calendar Review" used to walk through).
    const from = new Date(Math.max(meetingTime, Date.now())).toISOString()
    const to = new Date(Math.max(meetingTime, Date.now()) + 30 * 86_400_000).toISOString()
    const { data: events } = await supabase
      .from("meetings")
      .select("id, title, meeting_type, scheduled_date")
      .gt("scheduled_date", from)
      .lte("scheduled_date", to)
      .order("scheduled_date", { ascending: true })
      .limit(80)
    setUpcoming(
      ((events as (UpcomingEvent & { meeting_type: string })[] | null) ?? [])
        .filter((e) => e.id !== meeting.id && !isRoutineVisit(e.meeting_type))
        .slice(0, 10)
    )

    if (assignmentsAvailable && series) {
      const { data } = await supabase
        .from("assignments")
        .select("*")
        .eq("meeting_type", series)
        .neq("status", "Completed")
        .order("created_at", { ascending: true })
      setOpenAssignments((data as Assignment[] | null) ?? [])
    }

    if (isHighCouncilSeries && seesAllReports) {
      // Return and Report since the last meeting of this council (or the past two weeks).
      const { data: prior } = await supabase
        .from("meetings")
        .select("scheduled_date")
        .eq("meeting_type", meeting.meeting_type)
        .lt("scheduled_date", meeting.scheduled_date)
        .order("scheduled_date", { ascending: false })
        .limit(1)
        .maybeSingle()
      const fallback = new Date(meetingTime - 14 * 86_400_000).toISOString()
      const since = (prior?.scheduled_date as string | undefined) ?? fallback
      const [{ data: members }, { data: submitted }] = await Promise.all([
        supabase.from("high_council_members").select("id, member_name, status").eq("status", "active"),
        supabase
          .from("hc_weekly_reports")
          .select("member_id, submitted_at, created_at")
          .gte("created_at", since),
      ])
      const active = (members as { id: string; member_name: string }[] | null) ?? []
      const reportedIds = new Set(((submitted as { member_id: string }[] | null) ?? []).map((r) => r.member_id))
      if (active.length > 0) {
        setReports({
          total: active.length,
          reported: active.filter((m) => reportedIds.has(m.id)).length,
          missing: active.filter((m) => !reportedIds.has(m.id)).map((m) => m.member_name),
          since,
        })
      }
    }

    if (series === "high_council" && seesCallings) {
      const { data: callings } = await supabase
        .from("callings")
        .select("id, bishop_approval, high_council_approval, status")
        .eq("bishop_approval", true)
        .neq("status", "released")
      setCallingsToSustain(
        ((callings as { high_council_approval: boolean | null }[] | null) ?? []).filter(
          (c) => !c.high_council_approval
        ).length
      )
    }

    if (topicsAvailable && series) {
      const { data } = await supabase
        .from("agenda_topic_submissions")
        .select("*")
        .eq("meeting_type", series)
        .order("created_at", { ascending: true })
      setTopics((data as TopicSubmission[] | null) ?? [])
    }
  }, [
    supabase,
    meeting.id,
    meeting.meeting_type,
    meeting.scheduled_date,
    meetingTime,
    series,
    assignmentsAvailable,
    topicsAvailable,
    isHighCouncilSeries,
    seesAllReports,
    seesCallings,
  ])

  useEffect(() => {
    void load()
  }, [load])

  const liveTables = useMemo(() => {
    const tables: string[] = []
    if (assignmentsAvailable) tables.push("assignments")
    if (topicsAvailable) tables.push("agenda_topic_submissions")
    return tables
  }, [assignmentsAvailable, topicsAvailable])
  useLiveRefresh({ tables: liveTables, enabled: liveTables.length > 0, refresh: load, pollMs: 8000 })

  const newTopics = topics.filter((t) => t.status === "new")
  const scheduledHere = topics.filter((t) => t.status === "scheduled" && t.meeting_id === meeting.id)

  const scheduleTopic = async (topic: TopicSubmission) => {
    setNotice(null)
    const line = `${topic.topic} — suggested by ${topic.submitted_by_name} (${topic.desired_outcome})`
    const placed = onAddTopicToAgenda ? await onAddTopicToAgenda(line) : false
    const { error } = await supabase
      .from("agenda_topic_submissions")
      .update({ status: "scheduled", meeting_id: meeting.id })
      .eq("id", topic.id)
    if (error) {
      setNotice(error.message)
      return
    }
    setNotice(
      placed
        ? "Added to the council topics on this agenda."
        : "Marked for this meeting. This agenda has no council topics section, so add it where it belongs."
    )
    await load()
  }

  const declineTopic = async (topic: TopicSubmission) => {
    if (!confirm(`Set aside "${topic.topic}"? It will no longer show as a suggestion.`)) return
    const { error } = await supabase
      .from("agenda_topic_submissions")
      .update({ status: "declined" })
      .eq("id", topic.id)
    if (error) setNotice(error.message)
    await load()
  }

  const submitTopic = async () => {
    const topic = topicText.trim()
    if (!topic || !me?.stakeId || !series || savingTopic) return
    setSavingTopic(true)
    setNotice(null)
    const { error } = await supabase.from("agenda_topic_submissions").insert({
      stake_id: me.stakeId,
      meeting_type: series,
      topic: topic.slice(0, 500),
      desired_outcome: topicOutcome,
      submitted_by_name: me.name || me.email || "A council member",
      submitted_by_user: me.userId,
    })
    setSavingTopic(false)
    if (error) {
      setNotice(error.message)
      return
    }
    setTopicText("")
    setSuggesting(false)
    setNotice("Thank you. The stake presidency will see your suggestion.")
    await load()
  }

  const shareUrl =
    typeof window !== "undefined" && series ? `${window.location.origin}/submit-topic?council=${series}` : ""

  const copyShareUrl = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setNotice(`Copy this link: ${shareUrl}`)
    }
  }

  const summaryBits = [
    upcoming.length > 0 ? `${upcoming.length} coming up` : null,
    openAssignments.length > 0
      ? `${openAssignments.length} open assignment${openAssignments.length === 1 ? "" : "s"}`
      : null,
    reports ? `${reports.reported} of ${reports.total} reports in` : null,
    newTopics.length > 0 ? `${newTopics.length} suggested topic${newTopics.length === 1 ? "" : "s"}` : null,
  ].filter(Boolean)

  return (
    <Card className="border-indigo-200 bg-indigo-50/40">
      <CardHeader className="pb-3">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="flex min-h-[44px] w-full items-start gap-2 text-left"
        >
          {open ? (
            <ChevronDown className="mt-1 h-5 w-5 shrink-0 text-indigo-500" />
          ) : (
            <ChevronRight className="mt-1 h-5 w-5 shrink-0 text-indigo-500" />
          )}
          <span className="min-w-0 flex-1">
            <CardTitle className="flex items-center gap-2 text-base sm:text-lg">
              <BookOpenCheck className="h-5 w-5 shrink-0 text-indigo-600" />
              Before the meeting
            </CardTitle>
            <CardDescription className="mt-1">
              Read this ahead of time so the meeting can be spent counseling together.
              {preReadMinutes > 0 ? ` About ${preReadMinutes} minutes of reports and calendar now live here.` : ""}
              {!open && summaryBits.length > 0 ? ` ${summaryBits.join(" · ")}.` : ""}
            </CardDescription>
          </span>
        </button>
      </CardHeader>

      {open && (
        <CardContent className="space-y-5">
          {notice && (
            <p className="rounded-md border border-indigo-200 bg-white px-3 py-2 text-sm text-indigo-800">{notice}</p>
          )}

          {upcoming.length > 0 && (
            <section>
              <h3 className="mb-1.5 text-sm font-semibold text-gray-900">Coming up in the next 30 days</h3>
              <ul className="divide-y divide-indigo-100 rounded-md border border-indigo-100 bg-white text-sm">
                {upcoming.map((e) => (
                  <li key={e.id}>
                    <Link
                      href={`/modules/meetings/${e.id}`}
                      className="flex min-h-[44px] items-center gap-3 px-3 py-2 hover:bg-indigo-50 sm:min-h-0"
                    >
                      <span className="w-28 shrink-0 tabular-nums text-gray-500">
                        {format(new Date(e.scheduled_date), "EEE, MMM d")}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-gray-900">{e.title}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {openAssignments.length > 0 && (
            <section>
              <h3 className="mb-1.5 text-sm font-semibold text-gray-900">
                Open assignments from {meetingSeriesLabel(series)}
              </h3>
              <ul className="space-y-1 rounded-md border border-indigo-100 bg-white px-3 py-2 text-sm">
                {openAssignments.slice(0, 12).map((a) => (
                  <li key={a.id} className="flex gap-2">
                    <span className="min-w-0 flex-1 text-gray-900">{a.title || "Untitled assignment"}</span>
                    <span className="shrink-0 text-gray-500">{a.assigned_to || "not yet assigned"}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-1 text-xs text-gray-500">
                Update yours on the{" "}
                <Link href="/modules/assignments" className="font-medium text-indigo-600 hover:underline">
                  Assignments
                </Link>{" "}
                page before the meeting so nobody has to report line by line.
              </p>
            </section>
          )}

          {reports && (
            <section>
              <h3 className="mb-1.5 text-sm font-semibold text-gray-900">Return and Report</h3>
              <div className="rounded-md border border-indigo-100 bg-white px-3 py-2 text-sm text-gray-800">
                <p>
                  <span className="font-semibold">
                    {reports.reported} of {reports.total}
                  </span>{" "}
                  high councilors have reported since {format(new Date(reports.since), "MMM d")}.{" "}
                  <Link
                    href="/modules/leadership/hc-communication"
                    className="font-medium text-indigo-600 hover:underline"
                  >
                    Read the reports
                  </Link>
                </p>
                {reports.missing.length > 0 && (
                  <p className="mt-1 text-xs text-gray-500">Still to report: {reports.missing.join(", ")}</p>
                )}
              </div>
            </section>
          )}

          {callingsToSustain != null && callingsToSustain > 0 && (
            <section>
              <h3 className="mb-1.5 text-sm font-semibold text-gray-900">Callings</h3>
              <p className="rounded-md border border-indigo-100 bg-white px-3 py-2 text-sm text-gray-800">
                <span className="font-semibold">{callingsToSustain}</span>{" "}
                {callingsToSustain === 1 ? "name is" : "names are"} ready for the high council to sustain.{" "}
                <Link
                  href={`/modules/leadership?returnTo=${encodeURIComponent(`/modules/meetings/${meeting.id}?tab=agenda`)}`}
                  className="font-medium text-indigo-600 hover:underline"
                >
                  Open the calling tracker
                </Link>
              </p>
            </section>
          )}

          {topicsAvailable && series && (
            <section>
              <h3 className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold text-gray-900">
                <Lightbulb className="h-4 w-4 text-amber-500" /> Suggested topics
              </h3>

              {scheduledHere.length > 0 && (
                <ul className="mb-2 space-y-1 rounded-md border border-indigo-100 bg-white px-3 py-2 text-sm">
                  {scheduledHere.map((t) => (
                    <li key={t.id} className="text-gray-900">
                      <span className="font-medium">On this agenda:</span> {t.topic}{" "}
                      <span className="text-gray-500">
                        — {t.submitted_by_name} ({t.desired_outcome})
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              {newTopics.length > 0 ? (
                <ul className="space-y-2">
                  {newTopics.map((t) => (
                    <li key={t.id} className="rounded-md border border-amber-200 bg-white px-3 py-2 text-sm">
                      <p className="text-gray-900">{t.topic}</p>
                      {t.background && <p className="mt-1 whitespace-pre-wrap text-gray-600">{t.background}</p>}
                      <p className="mt-1 text-xs text-gray-500">
                        {t.submitted_by_name} · hoping for: {t.desired_outcome.toLowerCase()} ·{" "}
                        {format(new Date(t.created_at), "MMM d")}
                      </p>
                      {canManage && (
                        <div className="mt-2 flex flex-wrap gap-2">
                          <Button size="sm" onClick={() => void scheduleTopic(t)} className="min-h-[44px] sm:min-h-0">
                            <Check className="mr-1 h-4 w-4" /> Put on this agenda
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => void declineTopic(t)}
                            className="min-h-[44px] sm:min-h-0"
                          >
                            <X className="mr-1 h-4 w-4" /> Not this time
                          </Button>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                scheduledHere.length === 0 && (
                  <p className="text-sm text-gray-500">No topics have been suggested yet.</p>
                )
              )}

              {suggesting ? (
                <div className="mt-3 space-y-2 rounded-md border border-indigo-100 bg-white p-3">
                  <textarea
                    rows={2}
                    autoFocus
                    value={topicText}
                    onChange={(e) => setTopicText(e.target.value)}
                    placeholder="What should the council counsel about?"
                    className={inputClass}
                  />
                  <p className="text-xs text-gray-500">
                    Keep it general. Please do not include members&apos; names or personal circumstances.
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="What are you hoping for?"
                      value={topicOutcome}
                      onChange={(e) => setTopicOutcome(e.target.value as TopicOutcome)}
                      className={`${inputClass} w-auto`}
                    >
                      {TOPIC_OUTCOMES.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                    <Button
                      onClick={() => void submitTopic()}
                      disabled={!topicText.trim() || savingTopic}
                      className="min-h-[44px] sm:min-h-0"
                    >
                      {savingTopic ? "Sending…" : "Suggest it"}
                    </Button>
                    <Button variant="outline" onClick={() => setSuggesting(false)} className="min-h-[44px] sm:min-h-0">
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button variant="outline" onClick={() => setSuggesting(true)} className="min-h-[44px] sm:min-h-0">
                    <Lightbulb className="mr-1.5 h-4 w-4" /> Suggest a topic
                  </Button>
                  {canManage && shareUrl && (
                    <Button
                      variant="outline"
                      onClick={() => void copyShareUrl()}
                      title="Council members can suggest a topic from this link without signing in"
                      className="min-h-[44px] sm:min-h-0"
                    >
                      <Copy className="mr-1.5 h-4 w-4" /> {copied ? "Link copied" : "Copy the link for council members"}
                    </Button>
                  )}
                </div>
              )}
            </section>
          )}

          {children && (
            <section>
              <h3 className="mb-1.5 text-sm font-semibold text-gray-900">Reports and calendar from this agenda</h3>
              <div className="space-y-2">{children}</div>
            </section>
          )}
        </CardContent>
      )}
    </Card>
  )
}
