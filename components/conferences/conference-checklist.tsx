"use client"

import { useMemo, useState } from "react"
import { AlertCircle, Check, Edit2, Plus, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { createClient } from "@/lib/supabase/client"
import { useAgendaPeople } from "@/lib/meetings/use-agenda-people"
import { addDaysToIsoDate } from "@/lib/conferences/stake-conference-schedule"
import {
  CHECKLIST_NEEDS_UPDATE_NOTE,
  CONFERENCE_TASKS_TABLE,
  OFFICERS_SUSTAINED_TASK_TITLE,
  buildStandardChecklist,
  conferenceFirstDayIso,
  conferenceLastDayIso,
  describeDueRelativeToConference,
  formatTaskDate,
  isTaskOverdue,
  officersSustainedDueDate,
  presidingKind,
  sortConferenceTasks,
  todayIsoDate,
  type ChecklistEventInfo,
  type ConferenceTask,
} from "@/lib/conferences/conference-tasks"
import type { ConferenceTasksApi } from "@/lib/conferences/use-conference-tasks"

const fieldClass =
  "w-full min-h-[44px] rounded-md border border-gray-300 bg-white px-3 py-2 text-base text-gray-900 shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-indigo-500 sm:min-h-[38px] sm:text-sm"

const iconButtonClass =
  "tap-target inline-flex shrink-0 items-center justify-center rounded-md hover:bg-gray-100"

const OWNER_LIST_ID = "conference-task-owner-names"

/** Quick choices that fill in the due date when adding a task. */
const WEEK_CHOICES: Array<{ label: string; days: number }> = [
  { label: "12 weeks before", days: -84 },
  { label: "10 weeks before", days: -70 },
  { label: "8 weeks before", days: -56 },
  { label: "6 weeks before", days: -42 },
  { label: "4 weeks before", days: -28 },
  { label: "3 weeks before", days: -21 },
  { label: "2 weeks before", days: -14 },
  { label: "1 week before", days: -7 },
  { label: "1 week after", days: 7 },
]

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

export function ConferenceChecklist({
  eventId,
  event,
  api,
}: {
  eventId: string
  event: ChecklistEventInfo
  api: ConferenceTasksApi
}) {
  const { status, tasks, recheck, addTasks, updateTask, removeTask } = api
  const { people } = useAgendaPeople()

  const [editingId, setEditingId] = useState<string | null>(null)
  const [hideDone, setHideDone] = useState(false)
  const [busy, setBusy] = useState(false)
  const [rechecking, setRechecking] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [form, setForm] = useState({ title: "", owner_name: "", due_date: "" })

  const today = todayIsoDate()
  const firstDay = conferenceFirstDayIso(event)
  const lastDay = conferenceLastDayIso(event)
  const sorted = useMemo(() => sortConferenceTasks(tasks), [tasks])
  const doneCount = tasks.filter((t) => t.done).length
  const overdueCount = tasks.filter((t) => isTaskOverdue(t, today)).length
  const visible = hideDone ? sorted.filter((t) => !t.done) : sorted

  const run = async (work: () => Promise<void>) => {
    setSaveError(null)
    try {
      await work()
    } catch (err) {
      setSaveError(messageOf(err))
    }
  }

  const doRecheck = async () => {
    setRechecking(true)
    try {
      await recheck()
    } finally {
      setRechecking(false)
    }
  }

  const nextOrder = () => tasks.reduce((max, t) => Math.max(max, t.display_order || 0), 0) + 1

  const addOne = async () => {
    const title = form.title.trim()
    if (!title || busy) return
    setBusy(true)
    await run(async () => {
      await addTasks([
        {
          event_id: eventId,
          title,
          owner_name: form.owner_name.trim() || null,
          due_date: form.due_date || null,
          done: false,
          note: null,
          display_order: nextOrder(),
        },
      ])
      setForm({ title: "", owner_name: "", due_date: "" })
    })
    setBusy(false)
  }

  const startStandard = async () => {
    if (busy) return
    setBusy(true)
    await run(async () => {
      // Someone else may have started the list a moment ago; never add the standard plan twice.
      const { data, error } = await createClient()
        .from(CONFERENCE_TASKS_TABLE)
        .select("id")
        .eq("event_id", eventId)
        .limit(1)
      if (error) throw new Error(error.message)
      if (data && data.length > 0) {
        await recheck()
        return
      }
      await addTasks(buildStandardChecklist(eventId, event))
    })
    setBusy(false)
  }

  const addOfficersSustainedTask = async () => {
    if (busy) return
    setBusy(true)
    await run(() =>
      addTasks([
        {
          event_id: eventId,
          title: OFFICERS_SUSTAINED_TASK_TITLE,
          owner_name: null,
          due_date: officersSustainedDueDate(event),
          done: false,
          note: null,
          display_order: nextOrder(),
        },
      ])
    )
    setBusy(false)
  }

  const toggleDone = (task: ConferenceTask) =>
    run(() =>
      updateTask(task.id, {
        done: !task.done,
        done_at: task.done ? null : new Date().toISOString(),
      })
    )

  const deleteTask = (task: ConferenceTask) => {
    if (!window.confirm(`Delete this task?\n\n${task.title}`)) return
    if (editingId === task.id) setEditingId(null)
    void run(() => removeTask(task.id))
  }

  if (status === "checking") {
    return (
      <Card>
        <CardContent className="py-8 text-center text-sm text-gray-500">Opening the checklist.</CardContent>
      </Card>
    )
  }

  if (status === "missing" || status === "error") {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Planning Checklist</CardTitle>
          <CardDescription>What needs doing, who owns it and by when.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            {status === "missing" ? (
              <>
                <p className="font-medium">{CHECKLIST_NEEDS_UPDATE_NOTE}</p>
                <p className="mt-1">
                  Everything else on this page works as usual. After the update has been run, tap Check again.
                </p>
              </>
            ) : (
              <p>The checklist could not be opened just now. Check your connection and try again.</p>
            )}
            <Button
              type="button"
              variant="outline"
              className="mt-3 min-h-[44px] bg-white"
              disabled={rechecking}
              onClick={() => void doRecheck()}
            >
              {rechecking ? "Checking" : status === "missing" ? "Check again" : "Try again"}
            </Button>
          </div>
        </CardContent>
      </Card>
    )
  }

  const presiding = presidingKind(event.presiding_authority)
  const needsOfficersSustainedTask =
    Boolean(event.include_sustaining) &&
    tasks.length > 0 &&
    !tasks.some((t) => /officers sustained/i.test(t.title))

  return (
    <Card>
      <CardHeader>
        <CardTitle>Planning Checklist</CardTitle>
        <CardDescription>
          What needs doing, who owns it and by when. Everyone who has this page open sees changes as they are made.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <datalist id={OWNER_LIST_ID}>
          {people.map((p) => (
            <option key={p.name} value={p.name}>
              {p.role}
            </option>
          ))}
        </datalist>

        {saveError ? (
          <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <p className="min-w-0 break-words">That change was not saved. {saveError}</p>
          </div>
        ) : null}

        {tasks.length > 0 ? (
          <div>
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm">
              <p className="font-medium text-gray-900">
                {doneCount} of {tasks.length} done
                {overdueCount > 0 ? (
                  <span className="ml-2 font-semibold text-red-700">{overdueCount} overdue</span>
                ) : null}
              </p>
              <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-gray-700 sm:min-h-0">
                <input
                  type="checkbox"
                  checked={hideDone}
                  onChange={(e) => setHideDone(e.target.checked)}
                  className="h-4 w-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                />
                Hide finished tasks
              </label>
            </div>
            <div className="mt-1 h-2 overflow-hidden rounded-full bg-gray-200" aria-hidden>
              <div
                className="h-full rounded-full bg-indigo-600 transition-all"
                style={{ width: `${Math.round((doneCount / tasks.length) * 100)}%` }}
              />
            </div>
          </div>
        ) : (
          <div className="rounded-lg border border-indigo-200 bg-indigo-50 p-4">
            <p className="text-sm font-semibold text-indigo-900">No tasks yet</p>
            <p className="mt-1 text-sm text-indigo-800">
              The standard checklist adds the usual tasks for a stake conference, with due dates counted back from{" "}
              {firstDay ? formatTaskDate(firstDay) : "the conference"}. It starts about twelve weeks before and ends the
              week after. You can change or delete any task afterward.
            </p>
            {presiding === "unknown" ? (
              <p className="mt-1 text-sm text-indigo-800">
                This conference does not say whether a visiting authority presides, so those tasks are added and marked
                &ldquo;If a visiting authority presides&rdquo;.
              </p>
            ) : null}
            <Button
              type="button"
              className="mt-3 min-h-[44px] w-full sm:w-auto"
              disabled={busy}
              onClick={() => void startStandard()}
            >
              {busy ? "Adding tasks" : "Start with the standard checklist"}
            </Button>
          </div>
        )}

        {needsOfficersSustainedTask ? (
          <div className="flex flex-col gap-2 rounded-md border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-900 sm:flex-row sm:items-center sm:justify-between">
            <p className="min-w-0">
              This conference includes the sustaining of officers, and the checklist has no task for the Officers
              Sustained form.
            </p>
            <Button
              type="button"
              variant="outline"
              className="min-h-[44px] shrink-0 bg-white"
              disabled={busy}
              onClick={() => void addOfficersSustainedTask()}
            >
              Add that task
            </Button>
          </div>
        ) : null}

        <form
          className="rounded-lg border border-gray-200 bg-gray-50 p-3"
          onSubmit={(e) => {
            e.preventDefault()
            void addOne()
          }}
        >
          <p className="mb-2 text-sm font-medium text-gray-800">Add a task</p>
          <div className="grid grid-cols-1 gap-2 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <input
              type="text"
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              placeholder="What needs doing"
              aria-label="What needs doing"
              maxLength={200}
              className={fieldClass}
            />
            <input
              type="text"
              list={OWNER_LIST_ID}
              value={form.owner_name}
              onChange={(e) => setForm((f) => ({ ...f, owner_name: e.target.value }))}
              placeholder="Who owns it"
              aria-label="Who owns it"
              maxLength={120}
              autoComplete="off"
              className={fieldClass}
            />
          </div>
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
            <select
              value=""
              onChange={(e) => {
                const days = Number(e.target.value)
                if (!firstDay || Number.isNaN(days)) return
                setForm((f) => ({ ...f, due_date: addDaysToIsoDate(firstDay, days) }))
              }}
              aria-label="Set the due date by weeks before the conference"
              disabled={!firstDay}
              className={fieldClass}
            >
              <option value="">Due: choose weeks before</option>
              {WEEK_CHOICES.map((choice) => (
                <option key={choice.days} value={choice.days}>
                  {choice.label}
                </option>
              ))}
            </select>
            <input
              type="date"
              value={form.due_date}
              onChange={(e) => setForm((f) => ({ ...f, due_date: e.target.value }))}
              aria-label="Due date"
              className={fieldClass}
            />
            <Button type="submit" className="min-h-[44px]" disabled={busy || !form.title.trim()}>
              <Plus className="mr-2 h-4 w-4" />
              Add task
            </Button>
          </div>
        </form>

        {tasks.length > 0 && visible.length === 0 ? (
          <p className="py-4 text-center text-sm text-gray-500">Every task is finished.</p>
        ) : null}

        <ul className="space-y-2">
          {visible.map((task) => {
            const overdue = isTaskOverdue(task, today)
            const isEditing = editingId === task.id
            return (
              <li
                key={task.id}
                className={`rounded-lg border p-2 sm:p-3 ${
                  overdue
                    ? "border-red-300 bg-red-50"
                    : task.done
                      ? "border-gray-200 bg-gray-50"
                      : "border-gray-200 bg-white"
                }`}
              >
                <div className="flex items-start gap-1 sm:gap-2">
                  <label className="tap-target flex shrink-0 cursor-pointer items-center justify-center">
                    <input
                      type="checkbox"
                      checked={task.done}
                      onChange={() => void toggleDone(task)}
                      aria-label={task.done ? `Mark not done: ${task.title}` : `Mark done: ${task.title}`}
                      className="h-5 w-5 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                    />
                  </label>

                  {isEditing ? (
                    <div className="min-w-0 flex-1 space-y-2 py-1">
                      <label className="block text-xs font-medium text-gray-600">
                        What needs doing
                        <input
                          type="text"
                          key={`title-${task.id}-${task.title}`}
                          defaultValue={task.title}
                          maxLength={200}
                          onBlur={(e) => {
                            const next = e.target.value.trim()
                            if (next && next !== task.title) void run(() => updateTask(task.id, { title: next }))
                            else if (!next) e.target.value = task.title
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") e.currentTarget.blur()
                          }}
                          className={`${fieldClass} mt-1`}
                        />
                      </label>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <label className="block text-xs font-medium text-gray-600">
                          Who owns it
                          <input
                            type="text"
                            list={OWNER_LIST_ID}
                            key={`owner-${task.id}-${task.owner_name ?? ""}`}
                            defaultValue={task.owner_name ?? ""}
                            maxLength={120}
                            autoComplete="off"
                            placeholder="Name or group"
                            onBlur={(e) => {
                              const next = e.target.value.trim() || null
                              if (next !== (task.owner_name?.trim() || null)) {
                                void run(() => updateTask(task.id, { owner_name: next }))
                              }
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") e.currentTarget.blur()
                            }}
                            className={`${fieldClass} mt-1`}
                          />
                        </label>
                        <label className="block text-xs font-medium text-gray-600">
                          Due date
                          <input
                            type="date"
                            key={`due-${task.id}-${task.due_date ?? ""}`}
                            defaultValue={task.due_date ?? ""}
                            onBlur={(e) => {
                              const next = e.target.value || null
                              if (next !== (task.due_date || null)) {
                                void run(() => updateTask(task.id, { due_date: next }))
                              }
                            }}
                            className={`${fieldClass} mt-1`}
                          />
                        </label>
                      </div>
                      <label className="block text-xs font-medium text-gray-600">
                        Short note (optional)
                        <input
                          type="text"
                          key={`note-${task.id}-${task.note ?? ""}`}
                          defaultValue={task.note ?? ""}
                          maxLength={200}
                          placeholder="Planning details only"
                          onBlur={(e) => {
                            const next = e.target.value.trim() || null
                            if (next !== (task.note?.trim() || null)) {
                              void run(() => updateTask(task.id, { note: next }))
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") e.currentTarget.blur()
                          }}
                          className={`${fieldClass} mt-1`}
                        />
                      </label>
                      <p className="text-xs text-gray-500">Each box saves when you leave it.</p>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setEditingId(task.id)}
                      className="min-w-0 flex-1 rounded-md py-2 text-left hover:bg-black/[0.03]"
                      title="Tap to change this task"
                    >
                      <span
                        className={`block break-words text-sm font-medium leading-snug ${
                          task.done ? "text-gray-500 line-through" : "text-gray-900"
                        }`}
                      >
                        {task.title || "Untitled task"}
                      </span>
                      <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-600">
                        <span className={task.owner_name ? "font-medium text-gray-800" : "italic text-gray-400"}>
                          {task.owner_name || "No owner yet"}
                        </span>
                        {task.due_date ? (
                          <span className={overdue ? "font-semibold text-red-700" : ""}>
                            Due {formatTaskDate(task.due_date)}
                            {firstDay ? (
                              <span className="font-normal text-gray-500">
                                {" "}
                                ({describeDueRelativeToConference(task.due_date, firstDay, lastDay)})
                              </span>
                            ) : null}
                          </span>
                        ) : (
                          <span className="italic text-gray-400">No due date</span>
                        )}
                        {overdue ? (
                          <span className="rounded-full bg-red-600 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-white">
                            Overdue
                          </span>
                        ) : null}
                      </span>
                      {task.note ? (
                        <span className="mt-1 block break-words text-xs text-gray-600">{task.note}</span>
                      ) : null}
                    </button>
                  )}

                  <div className="flex shrink-0 flex-col sm:flex-row">
                    {isEditing ? (
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className={`${iconButtonClass} text-green-700`}
                        aria-label="Finish editing"
                        title="Finish editing"
                      >
                        <Check className="h-5 w-5" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setEditingId(task.id)}
                        className={`${iconButtonClass} text-indigo-600`}
                        aria-label={`Edit: ${task.title}`}
                        title="Edit"
                      >
                        <Edit2 className="h-4 w-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => deleteTask(task)}
                      className={`${iconButtonClass} text-red-500`}
                      aria-label={`Delete: ${task.title}`}
                      title="Delete"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
      </CardContent>
    </Card>
  )
}
