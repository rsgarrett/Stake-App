import type { SupabaseClient } from "@supabase/supabase-js"
import {
  addDaysToIsoDate,
  defaultStakeConferenceSessionDate,
} from "@/lib/conferences/stake-conference-schedule"
import {
  CONFERENCE_TASKS_TABLE,
  conferenceFirstDayIso,
  conferenceLastDayIso,
  daysBetweenIsoDates,
  isMissingTableError,
} from "@/lib/conferences/conference-tasks"

/** A conference that has sessions and can be used as a starting point. */
export interface CopyableConference {
  id: string
  title: string
  event_type: string
  start_date: string
  end_date: string
  sessionCount: number
  /** Checklist tasks on that conference (0 when there are none or the checklist is not set up yet). */
  taskCount: number
}

export interface CopyableConferenceList {
  conferences: CopyableConference[]
  /** True when the checklist table from migration 088 exists. */
  checklistAvailable: boolean
}

interface EventRow {
  id: string
  title: string
  event_type: string
  start_date: string
  end_date: string
}

/**
 * Conferences that can be copied from: every event that has at least one
 * session, newest first. Read-only.
 */
export async function listCopyableConferences(
  supabase: SupabaseClient,
  excludeEventId?: string | null
): Promise<CopyableConferenceList> {
  const [eventsRes, sessionsRes, tasksRes] = await Promise.all([
    supabase
      .from("special_events")
      .select("id, title, event_type, start_date, end_date")
      .order("start_date", { ascending: false }),
    supabase.from("conference_sessions").select("event_id"),
    supabase.from(CONFERENCE_TASKS_TABLE).select("event_id"),
  ])
  if (eventsRes.error || sessionsRes.error) return { conferences: [], checklistAvailable: false }

  const sessionCounts = new Map<string, number>()
  for (const row of (sessionsRes.data || []) as Array<{ event_id: string }>) {
    sessionCounts.set(row.event_id, (sessionCounts.get(row.event_id) || 0) + 1)
  }
  const checklistAvailable = !tasksRes.error
  const taskCounts = new Map<string, number>()
  if (checklistAvailable) {
    for (const row of (tasksRes.data || []) as Array<{ event_id: string }>) {
      taskCounts.set(row.event_id, (taskCounts.get(row.event_id) || 0) + 1)
    }
  }

  const conferences = ((eventsRes.data || []) as EventRow[])
    .filter((e) => e.id !== excludeEventId && (sessionCounts.get(e.id) || 0) > 0)
    .map((e) => ({
      ...e,
      sessionCount: sessionCounts.get(e.id) || 0,
      taskCount: taskCounts.get(e.id) || 0,
    }))
  return { conferences, checklistAvailable }
}

export type CopyConferenceResult =
  | {
      ok: true
      sessions: number
      items: number
      /** Checklist tasks copied (0 when not asked for or not possible). */
      tasks: number
      /** Set when the checklist was asked for but could not be copied. */
      tasksNote: string | null
    }
  | {
      ok: false
      reason: "target_has_sessions" | "source_empty" | "error"
      message: string
    }

interface SourceSession {
  id: string
  session_type: string
  session_label: string
  session_date: string | null
  start_time: string | null
  end_time: string | null
  display_order: number
}

interface SourceItem {
  session_id: string
  item_type: string
  duration_minutes: number | null
  display_order: number
}

interface SourceTask {
  title: string
  owner_name: string | null
  due_date: string | null
  display_order: number | null
}

/**
 * Copy the shape of one conference into another that has no sessions yet.
 *
 * Copied: sessions (type, label, order, start and end time) with dates moved
 * to the new weekend, and each program item's type, order and length.
 * Left blank: every name, topic, hymn, note and invitation status, and the
 * session details (broadcast link, materials, announcements, welcome script).
 *
 * With `includeTasks`, checklist tasks are copied too: same wording and
 * owner, new due dates, nothing checked off, notes cleared.
 *
 * Never copies into a conference that already has sessions. If two people
 * start a copy at the same moment, the later one undoes its own rows.
 */
export async function copyConferenceStructure(
  supabase: SupabaseClient,
  options: { sourceEventId: string; targetEventId: string; includeTasks?: boolean }
): Promise<CopyConferenceResult> {
  const { sourceEventId, targetEventId, includeTasks = false } = options
  const fail = (reason: "target_has_sessions" | "source_empty" | "error", message: string): CopyConferenceResult => ({
    ok: false,
    reason,
    message,
  })
  if (!sourceEventId || !targetEventId || sourceEventId === targetEventId) {
    return fail("error", "Choose a different conference to copy from.")
  }

  try {
    const { data: eventRows, error: eventsError } = await supabase
      .from("special_events")
      .select("id, title, event_type, start_date, end_date")
      .in("id", [sourceEventId, targetEventId])
    if (eventsError) return fail("error", eventsError.message)
    const source = (eventRows as EventRow[] | null)?.find((e) => e.id === sourceEventId)
    const target = (eventRows as EventRow[] | null)?.find((e) => e.id === targetEventId)
    if (!source || !target) return fail("error", "That conference could not be found.")

    const alreadyThere = "This conference already has sessions, so nothing was copied."

    // 1. Never copy into a conference that already has sessions.
    const { data: existing, error: existingError } = await supabase
      .from("conference_sessions")
      .select("id")
      .eq("event_id", targetEventId)
      .limit(1)
    if (existingError) return fail("error", existingError.message)
    if (existing && existing.length > 0) return fail("target_has_sessions", alreadyThere)

    // 2. Read the conference being copied.
    const { data: sessionRows, error: sessionsError } = await supabase
      .from("conference_sessions")
      .select("id, session_type, session_label, session_date, start_time, end_time, display_order")
      .eq("event_id", sourceEventId)
      .order("display_order", { ascending: true })
    if (sessionsError) return fail("error", sessionsError.message)
    const sourceSessions = (sessionRows || []) as SourceSession[]
    if (sourceSessions.length === 0) {
      return fail("source_empty", "The conference you chose has no sessions to copy.")
    }

    const { data: itemRows, error: itemsError } = await supabase
      .from("conference_program_items")
      .select("session_id, item_type, duration_minutes, display_order")
      .in(
        "session_id",
        sourceSessions.map((s) => s.id)
      )
      .order("display_order", { ascending: true })
    if (itemsError) return fail("error", itemsError.message)
    const sourceItems = (itemRows || []) as SourceItem[]

    // 3. Move the dates to the new weekend.
    const sourceFirst = conferenceFirstDayIso(source)
    const targetFirst = conferenceFirstDayIso(target)
    const targetLast = conferenceLastDayIso(target)
    const shiftDays = sourceFirst && targetFirst ? daysBetweenIsoDates(sourceFirst, targetFirst) : 0
    const newSessionDate = (session: SourceSession): string | null => {
      const moved = session.session_date ? addDaysToIsoDate(session.session_date.slice(0, 10), shiftDays) : null
      if (target.event_type === "stake_conference" && targetFirst) {
        if (moved && moved >= targetFirst && moved <= targetLast) return moved
        return defaultStakeConferenceSessionDate(session.session_type, targetFirst, targetLast)
      }
      return moved
    }

    // 4. Create the sessions. Order numbers are rewritten 1..n so each new
    //    session can be matched to the one it came from.
    const sessionInserts = sourceSessions.map((session, index) => ({
      event_id: targetEventId,
      session_type: session.session_type,
      session_label: session.session_label,
      session_date: newSessionDate(session),
      start_time: session.start_time,
      end_time: session.end_time,
      display_order: index + 1,
    }))
    const { data: createdRows, error: createError } = await supabase
      .from("conference_sessions")
      .insert(sessionInserts)
      .select("id, display_order, created_at")
    if (createError) return fail("error", createError.message)
    const created = (createdRows || []) as Array<{ id: string; display_order: number; created_at: string }>
    if (created.length !== sourceSessions.length) {
      if (created.length > 0) {
        await supabase
          .from("conference_sessions")
          .delete()
          .in(
            "id",
            created.map((c) => c.id)
          )
      }
      return fail("error", "The sessions could not be saved. You may not have permission to edit this conference.")
    }
    const createdIds = created.map((c) => c.id)
    const undo = async () => {
      await supabase.from("conference_sessions").delete().in("id", createdIds)
    }

    // 5. If someone else added sessions at the same moment, the later copy backs out.
    const { data: nowThere, error: recheckError } = await supabase
      .from("conference_sessions")
      .select("id, created_at")
      .eq("event_id", targetEventId)
    if (recheckError) {
      await undo()
      return fail("error", recheckError.message)
    }
    const mine = new Set(createdIds)
    const myFirst = created.reduce((min, c) => (c.created_at < min ? c.created_at : min), created[0].created_at)
    const myLowestId = [...createdIds].sort()[0]
    const someoneWasFirst = ((nowThere || []) as Array<{ id: string; created_at: string }>).some(
      (row) =>
        !mine.has(row.id) && (row.created_at < myFirst || (row.created_at === myFirst && row.id < myLowestId))
    )
    if (someoneWasFirst) {
      await undo()
      return fail("target_has_sessions", "Someone else just added sessions to this conference, so nothing was copied.")
    }

    // 6. Program items: type, order and length only.
    const newIdByOrder = new Map(created.map((c) => [c.display_order, c.id]))
    const newIdBySourceId = new Map<string, string>()
    sourceSessions.forEach((session, index) => {
      const id = newIdByOrder.get(index + 1)
      if (id) newIdBySourceId.set(session.id, id)
    })
    const itemInserts = sourceItems
      .filter((item) => newIdBySourceId.has(item.session_id))
      .map((item) => ({
        session_id: newIdBySourceId.get(item.session_id) as string,
        item_type: item.item_type,
        duration_minutes: item.duration_minutes ?? 0,
        display_order: item.display_order,
        invite_status: "not_invited",
      }))
    if (itemInserts.length > 0) {
      const { error: insertItemsError } = await supabase.from("conference_program_items").insert(itemInserts)
      if (insertItemsError) {
        await undo()
        return fail("error", insertItemsError.message)
      }
    }

    // 7. Checklist (optional, and only when the checklist table exists).
    let tasks = 0
    let tasksNote: string | null = null
    if (includeTasks) {
      const copied = await copyChecklistTasks(supabase, sourceEventId, targetEventId, shiftDays)
      tasks = copied.tasks
      tasksNote = copied.note
    }

    return { ok: true, sessions: created.length, items: itemInserts.length, tasks, tasksNote }
  } catch (err) {
    return fail("error", err instanceof Error ? err.message : String(err))
  }
}

async function copyChecklistTasks(
  supabase: SupabaseClient,
  sourceEventId: string,
  targetEventId: string,
  shiftDays: number
): Promise<{ tasks: number; note: string | null }> {
  const { data: sourceRows, error: sourceError } = await supabase
    .from(CONFERENCE_TASKS_TABLE)
    .select("title, owner_name, due_date, display_order")
    .eq("event_id", sourceEventId)
  if (sourceError) {
    return {
      tasks: 0,
      note: isMissingTableError(sourceError)
        ? "The checklist was not copied because it needs a one-time database update first."
        : "The checklist could not be copied.",
    }
  }
  const sourceTasks = (sourceRows || []) as SourceTask[]
  if (sourceTasks.length === 0) return { tasks: 0, note: "The conference you chose has no checklist to copy." }

  const { data: existing, error: existingError } = await supabase
    .from(CONFERENCE_TASKS_TABLE)
    .select("id")
    .eq("event_id", targetEventId)
    .limit(1)
  if (existingError) return { tasks: 0, note: "The checklist could not be copied." }
  if (existing && existing.length > 0) {
    return { tasks: 0, note: "This conference already has checklist tasks, so the checklist was not copied." }
  }

  const inserts = sourceTasks.map((task, index) => ({
    event_id: targetEventId,
    title: task.title,
    owner_name: task.owner_name,
    due_date: task.due_date ? addDaysToIsoDate(task.due_date.slice(0, 10), shiftDays) : null,
    done: false,
    done_at: null,
    note: null,
    display_order: task.display_order ?? index + 1,
  }))
  const { data: createdTasks, error: insertError } = await supabase
    .from(CONFERENCE_TASKS_TABLE)
    .insert(inserts)
    .select("id")
  if (insertError) return { tasks: 0, note: "The checklist could not be copied." }
  return { tasks: createdTasks?.length ?? 0, note: null }
}
