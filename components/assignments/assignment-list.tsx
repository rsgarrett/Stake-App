"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Plus, Trash2 } from "lucide-react"
import { createClient } from "@/lib/supabase/client"
import { Button } from "@/components/ui/button"
import { useLiveRows } from "@/lib/live/use-live-rows"
import { useAgendaPeople } from "@/lib/meetings/use-agenda-people"
import { useCurrentPerson } from "@/lib/people/use-current-person"
import { findPersonByName, nameRefersTo } from "@/lib/people/name-match"
import {
  ASSIGNMENT_STATUSES,
  assignmentAgeDays,
  isOverdue,
  meetingSeriesKey,
  meetingSeriesLabel,
  type Assignment,
  type AssignmentStatus,
} from "@/lib/assignments/assignments"

const inputClass =
  "block w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 min-h-[44px] sm:min-h-0 sm:py-1.5"

/** Completed assignments stay visible this long so people see what was finished. */
const RECENTLY_DONE_DAYS = 14

export interface AssignmentListProps {
  /** Limit to one meeting series (e.g. the agenda being viewed). Omit for every series. */
  meetingType?: string | null
  /** Meeting the list is shown on; new rows remember it. */
  sourceMeetingId?: string | null
  /** When that meeting takes place (ISO). Past meetings show the list as it stood then. */
  meetingDate?: string | null
  /**
   * Which rows an agenda section shows: everything, only what was carried in
   * from earlier meetings, or only what was assigned at this meeting.
   */
  show?: "all" | "carried" | "new"
  /** Only assignments for the signed-in person. */
  onlyMine?: boolean
  /** Include finished assignments regardless of age. */
  includeAllCompleted?: boolean
  /** Show which meeting each assignment came from (lists spanning several series). */
  showSeries?: boolean
  /** Group rows under each person's name. */
  groupByPerson?: boolean
  /** Offer a meeting-series choice when adding (lists spanning several series). */
  seriesChoices?: string[]
  canEdit?: boolean
  emptyText?: string
}

function ageLabel(days: number): string {
  if (days <= 0) return "today"
  if (days === 1) return "1 day"
  if (days < 14) return `${days} days`
  if (days < 60) return `${Math.floor(days / 7)} weeks`
  return `${Math.floor(days / 30)} months`
}

export function AssignmentList({
  meetingType,
  sourceMeetingId,
  meetingDate,
  show = "all",
  onlyMine = false,
  includeAllCompleted = false,
  showSeries = false,
  groupByPerson = false,
  seriesChoices,
  canEdit = true,
  emptyText,
}: AssignmentListProps) {
  const supabase = useMemo(() => createClient(), [])
  const { me, logins } = useCurrentPerson()
  const { people } = useAgendaPeople()
  const series = meetingSeriesKey(meetingType)

  const [rows, setRows] = useState<Assignment[]>([])
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [newTitle, setNewTitle] = useState("")
  const [newAssignee, setNewAssignee] = useState("")
  const [newSeries, setNewSeries] = useState<string>(series ?? "")
  const [adding, setAdding] = useState(false)
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>())
  const listId = useRef(`assignment-people-${Math.random().toString(36).slice(2, 8)}`).current

  const eq = useMemo(() => (series ? { meeting_type: series } : undefined), [series])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      let query = supabase.from("assignments").select("*").order("created_at", { ascending: true })
      if (series) query = query.eq("meeting_type", series)
      const { data, error: loadError } = await query
      if (cancelled) return
      if (loadError) setError(loadError.message)
      setRows((data as Assignment[] | null) ?? [])
      setLoaded(true)
    })()
    return () => {
      cancelled = true
    }
  }, [supabase, series])

  const live = useLiveRows<Assignment>({
    table: "assignments",
    enabled: loaded,
    setRows,
    eq,
    order: { column: "created_at", ascending: true },
    pollMs: 4000,
  })

  useEffect(() => {
    const pending = timers.current
    return () => {
      for (const t of pending.values()) clearTimeout(t)
    }
  }, [])

  const save = useCallback(
    async (id: string, partial: Record<string, unknown>) => {
      try {
        setError(null)
        await live.patch(id, partial)
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not save. Please try again.")
      }
    },
    [live]
  )

  const userIdForName = useCallback(
    (name: string): string | null => findPersonByName(name, logins)?.userId ?? null,
    [logins]
  )

  /** Text fields save shortly after typing stops, so every keystroke is not a request. */
  const editText = (row: Assignment, field: "title" | "assigned_to", value: string) => {
    const key = `${row.id}:${field}`
    setDrafts((prev) => ({ ...prev, [key]: value }))
    const existing = timers.current.get(key)
    if (existing) clearTimeout(existing)
    timers.current.set(
      key,
      setTimeout(() => {
        timers.current.delete(key)
        const partial: Record<string, unknown> = { [field]: value }
        if (field === "assigned_to") partial.assigned_user_id = userIdForName(value)
        void save(row.id, partial).finally(() => {
          setDrafts((prev) => {
            if (prev[key] !== value) return prev
            const next = { ...prev }
            delete next[key]
            return next
          })
        })
      }, 600)
    )
  }

  const textValue = (row: Assignment, field: "title" | "assigned_to") =>
    drafts[`${row.id}:${field}`] ?? row[field] ?? ""

  const setStatus = (row: Assignment, status: AssignmentStatus) => {
    void save(row.id, {
      status,
      completed_at: status === "Completed" ? new Date().toISOString() : null,
    })
  }

  const add = async () => {
    const title = newTitle.trim()
    if (!title || !me?.stakeId || adding) return
    setAdding(true)
    setError(null)
    // On a personal list, something added without a name is for the person adding it.
    const assignee = newAssignee.trim() || (onlyMine ? (me.name ?? "") : "")
    const rowSeries = series ?? (meetingSeriesKey(newSeries) || null)
    const { data, error: insertError } = await supabase
      .from("assignments")
      .insert({
        stake_id: me.stakeId,
        title,
        assigned_to: assignee,
        assigned_user_id: assignee ? userIdForName(assignee) : null,
        status: "Assigned",
        meeting_type: rowSeries,
        source_meeting_id: sourceMeetingId ?? null,
        created_by: me.userId,
      })
      .select("*")
      .single()
    setAdding(false)
    if (insertError || !data) {
      setError(insertError?.message || "Could not add the assignment.")
      return
    }
    setRows((prev) => (prev.some((r) => r.id === data.id) ? prev : [...prev, data as Assignment]))
    setNewTitle("")
    setNewAssignee("")
  }

  const remove = async (row: Assignment) => {
    if (!confirm(`Remove "${row.title || "this assignment"}" from the list?`)) return
    try {
      setError(null)
      await live.remove(row.id)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove it.")
    }
  }

  const now = new Date()
  const meetingTime = meetingDate ? new Date(meetingDate).getTime() : NaN
  // A meeting more than a day old shows its assignments as they stood at that meeting.
  const isPastMeeting = !Number.isNaN(meetingTime) && meetingTime < now.getTime() - 86_400_000

  const visible = rows.filter((row) => {
    if (onlyMine) {
      // A row linked to a login belongs to that login; otherwise go by the written name.
      const mine = row.assigned_user_id
        ? row.assigned_user_id === me?.userId
        : me?.name
          ? nameRefersTo(row.assigned_to, me.name)
          : false
      if (!mine) return false
    }
    if (show === "new" && row.source_meeting_id !== sourceMeetingId) return false
    if (show === "carried" && sourceMeetingId && row.source_meeting_id === sourceMeetingId) return false

    if (isPastMeeting) {
      const created = new Date(row.created_at).getTime()
      if (created > meetingTime + 86_400_000 && row.source_meeting_id !== sourceMeetingId) return false
      if (row.completed_at && new Date(row.completed_at).getTime() < meetingTime) return false
      return true
    }

    if (row.status !== "Completed") return true
    if (includeAllCompleted) return true
    if (!row.completed_at) return true
    const doneDays = (now.getTime() - new Date(row.completed_at).getTime()) / 86_400_000
    return doneDays <= RECENTLY_DONE_DAYS
  })

  const groups: { label: string | null; rows: Assignment[] }[] = useMemo(() => {
    if (!groupByPerson) return [{ label: null, rows: visible }]
    const byPerson = new Map<string, Assignment[]>()
    for (const row of visible) {
      const key = row.assigned_to.trim() || "Not yet assigned"
      const list = byPerson.get(key) ?? []
      list.push(row)
      byPerson.set(key, list)
    }
    return [...byPerson.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([label, list]) => ({ label, rows: list }))
    // `visible` is rebuilt every render; the row list and filters are what matter.
  }, [groupByPerson, visible]) // eslint-disable-line react-hooks/exhaustive-deps

  const renderRow = (row: Assignment) => {
    const done = row.status === "Completed"
    const overdue = isOverdue(row, now)
    const age = assignmentAgeDays(row, now)
    return (
      <div
        key={row.id}
        className={`group grid grid-cols-2 items-center gap-2 sm:grid-cols-12 ${done ? "opacity-60" : ""}`}
      >
        <div className="col-span-2 min-w-0 sm:col-span-5">
          <input
            type="text"
            aria-label="Assignment"
            placeholder="Assignment"
            value={textValue(row, "title")}
            disabled={!canEdit}
            onChange={(e) => editText(row, "title", e.target.value)}
            className={`${inputClass} ${done ? "line-through" : ""}`}
          />
          <p className="mt-0.5 flex flex-wrap gap-x-2 text-[11px] text-gray-500">
            {showSeries && <span className="font-medium text-indigo-600">{meetingSeriesLabel(row.meeting_type)}</span>}
            {!done && <span>open {ageLabel(age)}</span>}
            {done && <span>done</span>}
            {overdue && <span className="font-semibold text-red-600">past due</span>}
          </p>
        </div>
        <input
          type="text"
          list={listId}
          aria-label="Assigned to"
          placeholder="Assigned to"
          value={textValue(row, "assigned_to")}
          disabled={!canEdit}
          onChange={(e) => editText(row, "assigned_to", e.target.value)}
          className={`${inputClass} col-span-2 self-start sm:col-span-3`}
        />
        <input
          type="date"
          aria-label="Due date"
          title="Due date (optional)"
          value={row.due_date ?? ""}
          disabled={!canEdit}
          onChange={(e) => void save(row.id, { due_date: e.target.value || null })}
          className={`${inputClass} col-span-1 self-start sm:col-span-2 ${overdue ? "border-red-300 text-red-700" : ""}`}
        />
        <div className="col-span-1 flex items-start gap-1 self-start sm:col-span-2">
          <select
            aria-label="Status"
            value={row.status}
            disabled={!canEdit}
            onChange={(e) => setStatus(row, e.target.value as AssignmentStatus)}
            className={`${inputClass} min-w-0 flex-1`}
          >
            {ASSIGNMENT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          {canEdit && (
            <button
              type="button"
              onClick={() => void remove(row)}
              aria-label="Remove assignment"
              className="flex min-h-[44px] w-9 shrink-0 items-center justify-center text-red-300 hover:text-red-500 sm:min-h-0 sm:py-2"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    )
  }

  const showAddForm = canEdit && show !== "carried" && !isPastMeeting

  return (
    <div className="space-y-2">
      <datalist id={listId}>
        {people.map((p) => (
          <option key={p.name} value={p.name}>
            {p.role}
          </option>
        ))}
      </datalist>

      {error && (
        <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
      )}

      {!loaded ? (
        <p className="py-2 text-sm text-gray-500">Loading assignments…</p>
      ) : visible.length === 0 ? (
        <p className="py-1 text-sm text-gray-500">
          {emptyText ??
            (show === "carried"
              ? "Nothing open from earlier meetings."
              : onlyMine
                ? "Nothing is assigned to you right now."
                : "No open assignments.")}
        </p>
      ) : (
        groups.map((group) => (
          <div key={group.label ?? "all"} className="space-y-2">
            {group.label && (
              <h3 className="pt-2 text-sm font-semibold text-gray-900">
                {group.label}{" "}
                <span className="font-normal text-gray-500">
                  ({group.rows.filter((r) => r.status !== "Completed").length} open)
                </span>
              </h3>
            )}
            {group.rows.map(renderRow)}
          </div>
        ))
      )}

      {showAddForm && (
        <div className="grid grid-cols-2 items-center gap-2 border-t border-dashed border-gray-200 pt-3 sm:grid-cols-12">
          <input
            type="text"
            placeholder="New assignment"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault()
                void add()
              }
            }}
            className={`${inputClass} col-span-2 border-dashed ${seriesChoices ? "sm:col-span-4" : "sm:col-span-6"}`}
          />
          <input
            type="text"
            list={listId}
            placeholder="Assigned to"
            value={newAssignee}
            onChange={(e) => setNewAssignee(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault()
                void add()
              }
            }}
            className={`${inputClass} border-dashed ${seriesChoices ? "col-span-1" : "col-span-2"} sm:col-span-3`}
          />
          {seriesChoices && (
            <select
              aria-label="Which meeting is this from?"
              value={newSeries}
              onChange={(e) => setNewSeries(e.target.value)}
              className={`${inputClass} col-span-1 sm:col-span-3`}
            >
              <option value="">General (no meeting)</option>
              {seriesChoices.map((s) => (
                <option key={s} value={s}>
                  {meetingSeriesLabel(s)}
                </option>
              ))}
            </select>
          )}
          <Button
            type="button"
            variant="outline"
            onClick={() => void add()}
            disabled={!newTitle.trim() || adding}
            className={`col-span-2 min-h-[44px] sm:min-h-0 ${seriesChoices ? "sm:col-span-2" : "sm:col-span-3"}`}
          >
            <Plus className="mr-1 h-4 w-4" /> {adding ? "Adding…" : "Add"}
          </Button>
        </div>
      )}
    </div>
  )
}
