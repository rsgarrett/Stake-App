"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { createClient } from "@/lib/supabase/client"
import { useLiveRows } from "@/lib/live/use-live-rows"
import {
  CONFERENCE_TASKS_TABLE,
  isMissingTableError,
  type ConferenceTask,
  type NewConferenceTask,
} from "@/lib/conferences/conference-tasks"

/**
 * - checking: first look has not come back yet
 * - ready:    the table exists and the list is live
 * - missing:  migration 088 has not been applied (show the one-time-update note)
 * - error:    could not reach the database just now
 */
export type ChecklistStatus = "checking" | "ready" | "missing" | "error"

export interface ConferenceTasksApi {
  status: ChecklistStatus
  tasks: ConferenceTask[]
  /** Look again (after the database update has been applied, or after a connection problem). */
  recheck: () => Promise<void>
  addTasks: (rows: NewConferenceTask[]) => Promise<void>
  updateTask: (id: string, changes: Partial<Omit<ConferenceTask, "id" | "event_id">>) => Promise<void>
  removeTask: (id: string) => Promise<void>
}

/**
 * The planning checklist for one conference, kept in sync for everyone who
 * has the page open. Until migration 088 is applied this reports "missing"
 * and never polls, so the rest of the page is unaffected.
 */
export function useConferenceTasks(eventId: string, enabled: boolean): ConferenceTasksApi {
  const [status, setStatus] = useState<ChecklistStatus>("checking")
  const [tasks, setTasks] = useState<ConferenceTask[]>([])
  const supabaseRef = useRef(createClient())
  const requestRef = useRef(0)

  const recheck = useCallback(async () => {
    if (!eventId) return
    const request = ++requestRef.current
    try {
      // A plain select (not a HEAD request) so a "table not found" answer comes back readable.
      const { data, error } = await supabaseRef.current
        .from(CONFERENCE_TASKS_TABLE)
        .select("*")
        .eq("event_id", eventId)
      if (request !== requestRef.current) return
      if (error) {
        setStatus(isMissingTableError(error) ? "missing" : "error")
        return
      }
      setTasks((data || []) as ConferenceTask[])
      setStatus("ready")
    } catch {
      if (request === requestRef.current) setStatus("error")
    }
  }, [eventId])

  useEffect(() => {
    if (!enabled) return
    void recheck()
  }, [enabled, recheck])

  const { patch: patchRow, remove: removeRow } = useLiveRows<ConferenceTask>({
    table: CONFERENCE_TASKS_TABLE,
    eq: { event_id: eventId },
    enabled: enabled && status === "ready" && Boolean(eventId),
    setRows: setTasks,
    pollMs: 3000,
  })

  const addTasks = useCallback(
    async (rows: NewConferenceTask[]) => {
      if (rows.length === 0) return
      const { data, error } = await supabaseRef.current.from(CONFERENCE_TASKS_TABLE).insert(rows).select("*")
      if (error) throw new Error(error.message)
      if (!data || data.length === 0) {
        throw new Error("Save blocked. You may not have permission to edit this checklist.")
      }
      const added = data as ConferenceTask[]
      setTasks((prev) => {
        const have = new Set(prev.map((t) => t.id))
        return [...prev, ...added.filter((t) => !have.has(t.id))]
      })
    },
    []
  )

  const updateTask = useCallback(
    async (id: string, changes: Partial<Omit<ConferenceTask, "id" | "event_id">>) => {
      await patchRow(id, changes as Record<string, unknown>)
    },
    [patchRow]
  )

  const removeTask = useCallback(
    async (id: string) => {
      await removeRow(id)
    },
    [removeRow]
  )

  return { status, tasks, recheck, addTasks, updateTask, removeTask }
}
