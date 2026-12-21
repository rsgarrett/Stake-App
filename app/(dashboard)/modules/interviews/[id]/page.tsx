"use client"

import { useState, useEffect } from "react"
import { useParams } from "next/navigation"
import { createClient } from "@/lib/supabase/client"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import Link from "next/link"
import { ArrowLeft, CheckCircle2, XCircle } from "lucide-react"
import { formatInterviewType } from "@/lib/interviews/interview-types"
import { useLiveRows } from "@/lib/live/use-live-rows"
import { CADENCE_TABLE, matchCadenceByName, type CadenceRow } from "@/lib/interviews/cadence"
import { SLOTS_TABLE } from "@/lib/interviews/booking"
import { formatDateKey, stakeDateKey, stakeToday } from "@/lib/interviews/stake-time"

interface Interview {
  id: string
  interviewee_name: string
  interview_type: string
  scheduled_date: string
  conducted_date?: string | null
  interviewer_id: string
  status: "scheduled" | "completed" | "cancelled"
  created_at: string
}

/** Where and with whom, when the appointment was booked through an open time or has a saved location. */
interface AppointmentPlace {
  location: string | null
  interviewerName: string | null
  contact: string | null
  bookedOnline: boolean
}

/**
 * What happened on the "Who is due" list when this interview was marked
 * complete. Shown so the leader can see exactly which person was chosen.
 */
type DueListResult =
  | { kind: "updated"; row: CadenceRow; previous: string | null; metOn: string }
  | { kind: "already"; row: CadenceRow }
  | { kind: "confirm"; row: CadenceRow; metOn: string }
  | { kind: "choose"; rows: CadenceRow[]; metOn: string }
  | { kind: "undone"; row: CadenceRow }

const tap = "min-h-[44px] sm:min-h-0"

/** Interview types that are the regular visit itself, so the last-met date can be set without asking. */
const REGULAR_VISIT_TYPES = new Set(["bishop_1_on_1", "leader_1_on_1"])

function contactHref(contact: string): string | null {
  if (contact.includes("@")) return `mailto:${contact}`
  const digits = contact.replace(/[^\d+]/g, "")
  return digits.length >= 7 ? `tel:${digits}` : null
}

export default function InterviewDetailPage() {
  const params = useParams()
  const id = params.id as string
  const supabase = createClient()

  const [interview, setInterview] = useState<Interview | null>(null)
  const [place, setPlace] = useState<AppointmentPlace | null>(null)
  const [loading, setLoading] = useState(true)
  const [updatingStatus, setUpdatingStatus] = useState(false)
  const [dueList, setDueList] = useState<DueListResult | null>(null)
  const [dueListBusy, setDueListBusy] = useState(false)

  useLiveRows<Interview>({
    table: "interviews",
    eq: { id },
    enabled: !loading && Boolean(id),
    setRows: (updater) => {
      setInterview((prev) => {
        if (!prev) return prev
        const next = typeof updater === "function" ? updater([prev]) : updater
        return next[0] ?? prev
      })
    },
  })

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      setLoading(true)
      try {
        const { data } = await supabase.from("interviews").select("*").eq("id", id).single()
        if (cancelled) return
        if (data) setInterview(data)

        // Scheduling details only. Either lookup may be unavailable; the page works without them.
        const [slotResult, scheduleResult] = await Promise.all([
          supabase
            .from(SLOTS_TABLE)
            .select("location, interviewer_name, booked_contact")
            .eq("interview_id", id)
            .limit(1),
          supabase.from("interview_schedules").select("location").eq("interview_id", id).limit(1),
        ])
        if (cancelled) return
        const slot = slotResult.error ? null : slotResult.data?.[0]
        const schedule = scheduleResult.error ? null : scheduleResult.data?.[0]
        const location = String(slot?.location ?? schedule?.location ?? "").trim() || null
        if (slot || location) {
          setPlace({
            location,
            interviewerName: String(slot?.interviewer_name ?? "").trim() || null,
            contact: String(slot?.booked_contact ?? "").trim() || null,
            bookedOnline: Boolean(slot),
          })
        }
      } catch (err: any) {
        console.error("Error loading interview:", err)
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  /**
   * After an interview is completed, bring the "Who is due" list up to date.
   * The date is set automatically only when the name matches exactly one
   * person on the list AND the interview was a one-on-one visit. Any other
   * kind of interview, or a less certain name match, is offered as a question.
   * Quietly does nothing if that list is not available.
   */
  const recordOnDueList = async (done: Interview) => {
    try {
      const { data, error } = await supabase.from(CADENCE_TABLE).select("*").eq("active", true)
      if (error || !data || data.length === 0) return
      const rows = data as CadenceRow[]
      const today = stakeToday()
      const scheduledDay = stakeDateKey(done.scheduled_date)
      // The day they met: the scheduled day, unless it was completed early.
      const metOn = scheduledDay <= today ? scheduledDay : today
      const match = matchCadenceByName(done.interviewee_name, rows)
      if (match.exact && REGULAR_VISIT_TYPES.has(done.interview_type)) {
        await applyLastMet(match.exact, metOn)
      } else if (match.exact) {
        if (match.exact.last_met && match.exact.last_met >= metOn) return
        setDueList({ kind: "confirm", row: match.exact, metOn })
      } else if (match.possible.length > 0) {
        setDueList({ kind: "choose", rows: match.possible, metOn })
      }
    } catch (err) {
      console.warn("Who is due update skipped:", err)
    }
  }

  const applyLastMet = async (row: CadenceRow, metOn: string) => {
    if (row.last_met && row.last_met >= metOn) {
      setDueList({ kind: "already", row })
      return
    }
    setDueListBusy(true)
    try {
      const { data, error } = await supabase
        .from(CADENCE_TABLE)
        .update({ last_met: metOn })
        .eq("id", row.id)
        .select("id")
      if (error || !data || data.length === 0) throw error ?? new Error("Not saved")
      setDueList({ kind: "updated", row, previous: row.last_met, metOn })
    } catch (err) {
      console.warn("Who is due update failed:", err)
      setDueList(null)
      alert("The Who is due list could not be updated. You can set the date there yourself.")
    } finally {
      setDueListBusy(false)
    }
  }

  const undoLastMet = async () => {
    if (dueList?.kind !== "updated") return
    setDueListBusy(true)
    try {
      const { error } = await supabase
        .from(CADENCE_TABLE)
        .update({ last_met: dueList.previous })
        .eq("id", dueList.row.id)
      if (error) throw error
      setDueList({ kind: "undone", row: dueList.row })
    } catch (err) {
      console.warn("Who is due undo failed:", err)
      alert("Could not undo that. You can change the date on the Who is due list.")
    } finally {
      setDueListBusy(false)
    }
  }

  const updateStatus = async (newStatus: "completed" | "cancelled") => {
    if (!interview) return
    setUpdatingStatus(true)
    try {
      const updateData: any = { status: newStatus }
      if (newStatus === "completed") updateData.conducted_date = new Date().toISOString()

      const { error } = await supabase.from("interviews").update(updateData).eq("id", id)
      if (error) throw error
      const updated: Interview = { ...interview, ...updateData }
      setInterview(updated)
      if (newStatus === "completed") await recordOnDueList(updated)
    } catch (err: any) {
      alert("Error: " + err.message)
    } finally {
      setUpdatingStatus(false)
    }
  }

  if (loading) return <div className="p-4 sm:p-6"><div className="text-center py-12">Loading...</div></div>
  if (!interview) return <div className="p-4 sm:p-6"><div className="text-center py-12 text-gray-500">Interview not found</div></div>

  const personLine = (row: CadenceRow) => (row.calling_label ? `${row.person_name} (${row.calling_label})` : row.person_name)
  const contactLink = place?.contact ? contactHref(place.contact) : null

  return (
    <div className="p-4 sm:p-6">
      <Link
        href="/modules/interviews"
        className="mb-4 inline-flex min-h-[44px] items-center text-sm text-indigo-600 hover:text-indigo-800 sm:min-h-0"
      >
        <ArrowLeft className="h-4 w-4 mr-1" /> Back to Interviews
      </Link>

      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 break-words">{interview.interviewee_name}</h1>
          <p className="mt-1 text-gray-600">{formatInterviewType(interview.interview_type)} Interview</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
          {interview.status === "scheduled" && (
            <>
              <Button
                onClick={() => updateStatus("completed")}
                disabled={updatingStatus}
                className={`bg-green-600 hover:bg-green-700 ${tap}`}
              >
                <CheckCircle2 className="h-4 w-4 mr-2" /> Mark Complete
              </Button>
              <Button
                variant="outline"
                onClick={() => updateStatus("cancelled")}
                disabled={updatingStatus}
                className={tap}
              >
                <XCircle className="h-4 w-4 mr-2" /> Cancel
              </Button>
            </>
          )}
          {interview.status === "completed" && (
            <span className="flex items-center px-3 py-1 text-sm bg-green-100 text-green-800 rounded-full">
              <CheckCircle2 className="h-4 w-4 mr-1" /> Completed
            </span>
          )}
          {interview.status === "cancelled" && (
            <span className="flex items-center px-3 py-1 text-sm bg-gray-100 text-gray-600 rounded-full">
              <XCircle className="h-4 w-4 mr-1" /> Cancelled
            </span>
          )}
        </div>
      </div>

      {dueList ? (
        <div
          role="status"
          className="mb-6 max-w-2xl rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-950"
        >
          {dueList.kind === "updated" ? (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <p>
                <span className="font-medium">Who is due was updated.</span> {personLine(dueList.row)} is now
                marked as last met on {formatDateKey(dueList.metOn)}
                {dueList.previous ? ` (it was ${formatDateKey(dueList.previous)})` : ""}.
              </p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className={`shrink-0 self-start ${tap}`}
                disabled={dueListBusy}
                onClick={() => void undoLastMet()}
              >
                Undo
              </Button>
            </div>
          ) : dueList.kind === "already" ? (
            <p>
              {personLine(dueList.row)} is on the Who is due list. Their last-met date
              {dueList.row.last_met ? ` (${formatDateKey(dueList.row.last_met)})` : ""} was already up to date,
              so it was not changed.
            </p>
          ) : dueList.kind === "undone" ? (
            <p>The last-met date for {dueList.row.person_name} was put back the way it was.</p>
          ) : dueList.kind === "confirm" ? (
            <div>
              <p>
                <span className="font-medium">{personLine(dueList.row)} is on the Who is due list.</span> Did
                this count as the regular visit? Nothing has been changed yet.
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  className={`h-auto whitespace-normal py-2 text-left ${tap}`}
                  disabled={dueListBusy}
                  onClick={() => void applyLastMet(dueList.row, dueList.metOn)}
                >
                  Yes, mark as last met on {formatDateKey(dueList.metOn)}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className={tap}
                  disabled={dueListBusy}
                  onClick={() => setDueList(null)}
                >
                  No
                </Button>
              </div>
            </div>
          ) : (
            <div>
              <p>
                <span className="font-medium">Is this someone on the Who is due list?</span> The name could
                not be matched for certain, so nothing has been changed. Choose the person to mark them as
                last met on {formatDateKey(dueList.metOn)}.
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {dueList.rows.map((row) => (
                  <Button
                    key={row.id}
                    type="button"
                    size="sm"
                    className={`h-auto whitespace-normal py-2 text-left ${tap}`}
                    disabled={dueListBusy}
                    onClick={() => void applyLastMet(row, dueList.metOn)}
                  >
                    {personLine(row)}
                  </Button>
                ))}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className={tap}
                  disabled={dueListBusy}
                  onClick={() => setDueList(null)}
                >
                  No, someone else
                </Button>
              </div>
            </div>
          )}
        </div>
      ) : null}

      <Card className="max-w-2xl">
        <CardHeader><CardTitle className="text-base">Details</CardTitle></CardHeader>
        <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <span className="text-xs text-gray-500">Type</span>
            <p className="text-sm font-medium">{formatInterviewType(interview.interview_type)}</p>
          </div>
          <div>
            <span className="text-xs text-gray-500">Status</span>
            <p className="text-sm font-medium capitalize">{interview.status}</p>
          </div>
          <div>
            <span className="text-xs text-gray-500">Scheduled</span>
            <p className="text-sm font-medium">{new Date(interview.scheduled_date).toLocaleString()}</p>
          </div>
          {interview.conducted_date && (
            <div>
              <span className="text-xs text-gray-500">Conducted</span>
              <p className="text-sm font-medium">{new Date(interview.conducted_date).toLocaleString()}</p>
            </div>
          )}
          {place?.interviewerName && (
            <div>
              <span className="text-xs text-gray-500">With</span>
              <p className="text-sm font-medium break-words">{place.interviewerName}</p>
            </div>
          )}
          {place?.location && (
            <div>
              <span className="text-xs text-gray-500">Location</span>
              <p className="text-sm font-medium break-words">{place.location}</p>
            </div>
          )}
          {place?.contact && (
            <div>
              <span className="text-xs text-gray-500">Phone or email</span>
              <p className="text-sm font-medium break-words">
                {contactLink ? (
                  <a href={contactLink} className="text-indigo-600 underline hover:text-indigo-800">
                    {place.contact}
                  </a>
                ) : (
                  place.contact
                )}
              </p>
            </div>
          )}
          {place?.bookedOnline && (
            <p className="text-xs text-gray-500 sm:col-span-2">
              Booked through the booking link. To give the time to someone else, release it on the Open times
              tab.
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
