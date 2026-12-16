"use client"

import { useEffect, useState } from "react"
import { Copy } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { createClient } from "@/lib/supabase/client"
import {
  copyConferenceStructure,
  listCopyableConferences,
  type CopyableConference,
} from "@/lib/conferences/copy-from-conference"

const fieldClass =
  "w-full min-h-[44px] rounded-md border border-gray-300 bg-white px-3 py-2 text-base text-gray-900 shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-indigo-500 sm:min-h-[38px] sm:text-sm"

export function conferenceChoiceLabel(c: Pick<CopyableConference, "title" | "start_date">): string {
  const when = new Date(c.start_date.slice(0, 10) + "T12:00:00").toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  })
  return c.title.includes(when) ? c.title : `${c.title} (${when})`
}

/** What a copy carries over and what it leaves blank, in one sentence each. */
export const COPY_FROM_PREVIOUS_EXPLANATION =
  "Copies the sessions and the order and length of each program item, moved to the new dates. Names, topics, hymns, notes and invitation statuses start blank."

/**
 * Offered on a conference that has no sessions yet: pick an earlier
 * conference and copy its shape. Renders nothing when there is no earlier
 * conference to copy from.
 */
export function StartFromPreviousConference({
  eventId,
  onCopied,
}: {
  eventId: string
  /** Called after a successful copy so the page can show the new sessions. */
  onCopied: () => void | Promise<void>
}) {
  const [choices, setChoices] = useState<CopyableConference[] | null>(null)
  const [checklistAvailable, setChecklistAvailable] = useState(false)
  const [sourceId, setSourceId] = useState("")
  const [includeTasks, setIncludeTasks] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const list = await listCopyableConferences(createClient(), eventId)
      if (cancelled) return
      setChoices(list.conferences)
      setChecklistAvailable(list.checklistAvailable)
      setSourceId((current) => current || list.conferences[0]?.id || "")
    })()
    return () => {
      cancelled = true
    }
  }, [eventId])

  if (!choices || choices.length === 0) return null

  const source = choices.find((c) => c.id === sourceId) ?? null
  const canCopyTasks = checklistAvailable && Boolean(source && source.taskCount > 0)

  const copy = async () => {
    if (!source || busy) return
    setBusy(true)
    setError(null)
    const result = await copyConferenceStructure(createClient(), {
      sourceEventId: source.id,
      targetEventId: eventId,
      includeTasks: canCopyTasks && includeTasks,
    })
    if (!result.ok) {
      setError(result.message)
      setBusy(false)
      // If sessions are there after all, let the page show them.
      if (result.reason === "target_has_sessions") await onCopied()
      return
    }
    if (result.tasksNote) window.alert(result.tasksNote)
    await onCopied()
    setBusy(false)
  }

  return (
    <Card className="border-indigo-200">
      <CardContent className="p-4 sm:p-6">
        <h3 className="text-base font-semibold text-gray-900">Start from a previous conference</h3>
        <p className="mt-1 text-sm text-gray-600">{COPY_FROM_PREVIOUS_EXPLANATION}</p>
        <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end">
          <label className="block min-w-0 flex-1 text-sm font-medium text-gray-700">
            Copy from
            <select
              value={sourceId}
              onChange={(e) => setSourceId(e.target.value)}
              disabled={busy}
              className={`${fieldClass} mt-1`}
            >
              {choices.map((c) => (
                <option key={c.id} value={c.id}>
                  {conferenceChoiceLabel(c)}: {c.sessionCount} session{c.sessionCount === 1 ? "" : "s"}
                </option>
              ))}
            </select>
          </label>
          <Button type="button" className="min-h-[44px] shrink-0" disabled={busy || !source} onClick={() => void copy()}>
            <Copy className="mr-2 h-4 w-4" />
            {busy ? "Copying" : "Copy sessions"}
          </Button>
        </div>
        {canCopyTasks ? (
          <label className="mt-2 flex min-h-[44px] cursor-pointer items-center gap-2 text-sm text-gray-700">
            <input
              type="checkbox"
              checked={includeTasks}
              onChange={(e) => setIncludeTasks(e.target.checked)}
              disabled={busy}
              className="h-5 w-5 shrink-0 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
            />
            <span>
              Also copy its planning checklist ({source?.taskCount} task{source?.taskCount === 1 ? "" : "s"}, with new
              due dates and nothing checked off)
            </span>
          </label>
        ) : null}
        {error ? <p className="mt-2 text-sm text-red-700">{error}</p> : null}
      </CardContent>
    </Card>
  )
}
