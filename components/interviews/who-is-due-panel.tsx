"use client"

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { createClient } from "@/lib/supabase/client"
import { useLiveRows } from "@/lib/live/use-live-rows"
import { Button, buttonVariants } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { CalendarPlus, Check, Pencil, Plus, Users } from "lucide-react"
import {
  CADENCE_CHOICES,
  CADENCE_TABLE,
  cadenceLabel,
  dueStatus,
  interviewTypeForCalling,
  personNameKey,
  sortByMostOverdue,
  type CadenceRow,
  type DueState,
} from "@/lib/interviews/cadence"
import { NEEDS_DATABASE_UPDATE_NOTE, isMissingSchemaError } from "@/lib/interviews/schema-ready"
import {
  loadPresidencyMembers,
  loadStakeContext,
  type PresidencyMember,
} from "@/lib/interviews/stake-context"
import { formatDateKey, isDateKey, stakeToday } from "@/lib/interviews/stake-time"
import { AddFromRoster } from "@/components/interviews/add-from-roster"

const inputClass =
  "w-full min-h-[44px] sm:min-h-[36px] px-3 py-2 border border-gray-300 rounded-md shadow-sm bg-white text-gray-900 focus:outline-none focus:ring-indigo-500 focus:border-indigo-500 text-base sm:text-sm"
const tap = "min-h-[44px] sm:min-h-0"

const PILL: Record<DueState, string> = {
  overdue: "bg-red-100 text-red-800",
  never: "bg-gray-100 text-gray-700",
  due_soon: "bg-amber-100 text-amber-800",
  current: "bg-green-100 text-green-800",
}

type Phase = "loading" | "ready" | "needs_update" | "no_stake" | "error"

type PersonForm = {
  person_name: string
  calling_label: string
  cadence_months: number
  interviewer_name: string
  last_met: string
}

const emptyForm: PersonForm = {
  person_name: "",
  calling_label: "",
  cadence_months: 3,
  interviewer_name: "",
  last_met: "",
}

function tidy(value: string, max = 120): string {
  return value.trim().replace(/\s+/g, " ").slice(0, max)
}

/** Name, calling, how often, who meets with them, and last-met date. No notes. */
function PersonFields(props: {
  form: PersonForm
  onChange: (next: PersonForm) => void
  interviewerChoices: string[]
  today: string
  idPrefix: string
}) {
  const { form, onChange, interviewerChoices, today, idPrefix } = props
  const cadenceChoices = (CADENCE_CHOICES as readonly number[]).includes(form.cadence_months)
    ? [...CADENCE_CHOICES]
    : [...CADENCE_CHOICES, form.cadence_months].sort((a, b) => a - b)
  const withChoices =
    form.interviewer_name && !interviewerChoices.includes(form.interviewer_name)
      ? [...interviewerChoices, form.interviewer_name]
      : interviewerChoices
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <label className="block text-xs font-medium text-gray-600" htmlFor={`${idPrefix}-name`}>
        Name
        <input
          id={`${idPrefix}-name`}
          type="text"
          maxLength={120}
          autoComplete="off"
          className={`${inputClass} mt-1`}
          value={form.person_name}
          onChange={(e) => onChange({ ...form, person_name: e.target.value })}
        />
      </label>
      <label className="block text-xs font-medium text-gray-600" htmlFor={`${idPrefix}-calling`}>
        Calling
        <input
          id={`${idPrefix}-calling`}
          type="text"
          maxLength={120}
          autoComplete="off"
          placeholder="e.g. Bishop, 8th Ward"
          className={`${inputClass} mt-1`}
          value={form.calling_label}
          onChange={(e) => onChange({ ...form, calling_label: e.target.value })}
        />
      </label>
      <label className="block text-xs font-medium text-gray-600" htmlFor={`${idPrefix}-often`}>
        How often
        <select
          id={`${idPrefix}-often`}
          className={`${inputClass} mt-1`}
          value={form.cadence_months}
          onChange={(e) => onChange({ ...form, cadence_months: Number(e.target.value) })}
        >
          {cadenceChoices.map((m) => (
            <option key={m} value={m}>
              {cadenceLabel(m)}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-xs font-medium text-gray-600" htmlFor={`${idPrefix}-with`}>
        Meets with
        <select
          id={`${idPrefix}-with`}
          className={`${inputClass} mt-1`}
          value={form.interviewer_name}
          onChange={(e) => onChange({ ...form, interviewer_name: e.target.value })}
        >
          <option value="">Not set</option>
          {withChoices.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-xs font-medium text-gray-600" htmlFor={`${idPrefix}-last`}>
        Last met
        <input
          id={`${idPrefix}-last`}
          type="date"
          max={today}
          className={`${inputClass} mt-1`}
          value={form.last_met}
          onChange={(e) => onChange({ ...form, last_met: e.target.value })}
        />
      </label>
    </div>
  )
}

/**
 * "Who is due": everyone the presidency meets with regularly, when each was
 * last met, and who is overdue. Shared live with everyone who has it open.
 */
export function WhoIsDuePanel(props: { onOverdueCount?: (count: number | null) => void }) {
  const { onOverdueCount } = props
  const supabase = useMemo(() => createClient(), [])

  const [phase, setPhase] = useState<Phase>("loading")
  const [stakeId, setStakeId] = useState<string | null>(null)
  const [rows, setRows] = useState<CadenceRow[]>([])
  const [presidency, setPresidency] = useState<PresidencyMember[]>([])

  const [withFilter, setWithFilter] = useState("all")
  const [showAdd, setShowAdd] = useState(false)
  const [showRoster, setShowRoster] = useState(false)
  const [addForm, setAddForm] = useState<PersonForm>(emptyForm)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editForm, setEditForm] = useState<PersonForm>(emptyForm)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  /** Lets a mistaken "Met today" tap be taken back. */
  const [undo, setUndo] = useState<{ id: string; previous: string | null } | null>(null)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const ctx = await loadStakeContext(supabase)
      if (cancelled) return
      if (!ctx) {
        setPhase("no_stake")
        return
      }
      setStakeId(ctx.stakeId)
      const { data, error: loadError } = await supabase.from(CADENCE_TABLE).select("*").order("person_name")
      if (cancelled) return
      if (loadError) {
        if (!isMissingSchemaError(loadError)) console.error("Who is due:", loadError)
        setPhase(isMissingSchemaError(loadError) ? "needs_update" : "error")
        return
      }
      setRows((data as CadenceRow[]) ?? [])
      setPhase("ready")
      const members = await loadPresidencyMembers(supabase, ctx.stakeId)
      if (!cancelled) setPresidency(members)
    })().catch((err) => {
      console.error("Who is due:", err)
      if (!cancelled) setPhase("error")
    })
    return () => {
      cancelled = true
    }
  }, [supabase])

  useLiveRows<CadenceRow>({
    table: CADENCE_TABLE,
    enabled: phase === "ready",
    setRows,
    order: { column: "person_name", ascending: true },
    pollMs: 5000,
  })

  const today = stakeToday()
  const activeRows = useMemo(() => rows.filter((r) => r.active), [rows])
  const overdueTotal = useMemo(
    () => activeRows.filter((r) => dueStatus(r, today).state === "overdue").length,
    [activeRows, today]
  )

  useEffect(() => {
    onOverdueCount?.(phase === "ready" ? overdueTotal : null)
  }, [onOverdueCount, phase, overdueTotal])

  const interviewerChoices = useMemo(() => presidency.map((p) => p.name), [presidency])
  const filterChoices = useMemo(() => {
    const names = new Set(interviewerChoices)
    for (const r of activeRows) if (r.interviewer_name) names.add(r.interviewer_name)
    return [...names]
  }, [interviewerChoices, activeRows])

  const shown = useMemo(() => {
    const filtered =
      withFilter === "all"
        ? activeRows
        : withFilter === "none"
          ? activeRows.filter((r) => !r.interviewer_name)
          : activeRows.filter((r) => r.interviewer_name === withFilter)
    return sortByMostOverdue(filtered, today)
  }, [activeRows, withFilter, today])

  const counts = useMemo(() => {
    const out: Record<DueState, number> = { overdue: 0, never: 0, due_soon: 0, current: 0 }
    for (const r of shown) out[dueStatus(r, today).state] += 1
    return out
  }, [shown, today])

  const mergeRow = (row: CadenceRow) =>
    setRows((prev) => (prev.some((r) => r.id === row.id) ? prev.map((r) => (r.id === row.id ? row : r)) : [...prev, row]))

  const updateRow = async (id: string, changes: Partial<CadenceRow>): Promise<boolean> => {
    setError(null)
    const { data, error: updateError } = await supabase
      .from(CADENCE_TABLE)
      .update(changes)
      .eq("id", id)
      .select("*")
    if (updateError || !data || data.length === 0) {
      console.error("Who is due update:", updateError)
      setError("That change could not be saved. Please try again.")
      return false
    }
    mergeRow(data[0] as CadenceRow)
    return true
  }

  const markMetToday = async (row: CadenceRow) => {
    setBusyId(row.id)
    setNotice(null)
    const ok = await updateRow(row.id, { last_met: today })
    if (ok) setUndo({ id: row.id, previous: row.last_met })
    setBusyId(null)
  }

  const undoMetToday = async () => {
    if (!undo) return
    setBusyId(undo.id)
    const ok = await updateRow(undo.id, { last_met: undo.previous })
    if (ok) setUndo(null)
    setBusyId(null)
  }

  const startEdit = (row: CadenceRow) => {
    setError(null)
    setEditingId(row.id)
    setEditForm({
      person_name: row.person_name,
      calling_label: row.calling_label ?? "",
      cadence_months: row.cadence_months,
      interviewer_name: row.interviewer_name ?? "",
      last_met: row.last_met ?? "",
    })
  }

  const validate = (form: PersonForm, ignoreId: string | null): string | null => {
    const name = tidy(form.person_name)
    if (!name) return "Please enter a name."
    if (form.last_met && !isDateKey(form.last_met)) return "Please enter a valid last-met date."
    if (form.last_met && form.last_met > today) return "The last-met date cannot be in the future."
    const key = personNameKey(name)
    const duplicate = activeRows.find((r) => r.id !== ignoreId && personNameKey(r.person_name) === key)
    if (duplicate) return `${duplicate.person_name} is already on the list.`
    return null
  }

  const saveEdit = async () => {
    if (!editingId) return
    const problem = validate(editForm, editingId)
    if (problem) return setError(problem)
    setSaving(true)
    const ok = await updateRow(editingId, {
      person_name: tidy(editForm.person_name),
      calling_label: tidy(editForm.calling_label) || null,
      cadence_months: editForm.cadence_months,
      interviewer_name: tidy(editForm.interviewer_name) || null,
      last_met: editForm.last_met || null,
    })
    setSaving(false)
    if (ok) {
      setEditingId(null)
      if (undo?.id === editingId) setUndo(null)
    }
  }

  const removePerson = async (row: CadenceRow) => {
    if (!window.confirm(`Remove ${row.person_name} from the Who is due list?`)) return
    setSaving(true)
    const ok = await updateRow(row.id, { active: false })
    setSaving(false)
    if (ok) {
      setEditingId(null)
      setNotice(`${row.person_name} was removed from the list.`)
    }
  }

  const addPerson = async () => {
    if (!stakeId) return
    const problem = validate(addForm, null)
    if (problem) return setError(problem)
    setError(null)
    setSaving(true)
    try {
      const values = {
        person_name: tidy(addForm.person_name),
        calling_label: tidy(addForm.calling_label) || null,
        cadence_months: addForm.cadence_months,
        interviewer_name: tidy(addForm.interviewer_name) || null,
        last_met: addForm.last_met || null,
        active: true,
      }
      // Someone removed earlier comes back instead of being added twice.
      const removed = rows.find((r) => !r.active && personNameKey(r.person_name) === personNameKey(values.person_name))
      const query = removed
        ? supabase
            .from(CADENCE_TABLE)
            .update({ ...values, last_met: values.last_met ?? removed.last_met })
            .eq("id", removed.id)
            .select("*")
        : supabase.from(CADENCE_TABLE).insert({ ...values, stake_id: stakeId }).select("*")
      const { data, error: saveError } = await query
      if (saveError || !data || data.length === 0) throw saveError ?? new Error("Not saved")
      mergeRow(data[0] as CadenceRow)
      setNotice(`${values.person_name} was added to the list.`)
      setAddForm({ ...emptyForm, cadence_months: addForm.cadence_months, interviewer_name: addForm.interviewer_name })
      setShowAdd(false)
    } catch (err) {
      console.error("Who is due add:", err)
      setError("Could not add this person. Please try again.")
    } finally {
      setSaving(false)
    }
  }

  const refreshNow = async () => {
    const { data } = await supabase.from(CADENCE_TABLE).select("*").order("person_name")
    if (data) setRows(data as CadenceRow[])
  }

  if (phase === "loading") {
    return <p className="py-10 text-center text-sm text-gray-500">Loading…</p>
  }
  if (phase !== "ready") {
    return (
      <Card>
        <CardContent className="pt-6">
          <p className="text-sm text-gray-700">
            {phase === "needs_update"
              ? NEEDS_DATABASE_UPDATE_NOTE
              : phase === "no_stake"
                ? "Your account is not linked to a stake yet, so this list cannot be shown."
                : "This list could not be loaded. Please refresh the page."}
          </p>
        </CardContent>
      </Card>
    )
  }

  const summary: { state: DueState; title: string; tone: string }[] = [
    { state: "overdue", title: "Overdue", tone: counts.overdue > 0 ? "text-red-700" : "text-gray-700" },
    { state: "due_soon", title: "Due soon", tone: counts.due_soon > 0 ? "text-amber-700" : "text-gray-700" },
    { state: "current", title: "Current", tone: "text-green-700" },
    { state: "never", title: "No date yet", tone: "text-gray-700" },
  ]

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {summary.map((s) => (
          <Card key={s.state} className={s.state === "overdue" && counts.overdue > 0 ? "border-red-200 bg-red-50/40" : ""}>
            <CardHeader className="p-4 pb-1">
              <CardTitle className="text-sm font-medium text-gray-500">{s.title}</CardTitle>
            </CardHeader>
            <CardContent className="p-4 pt-0">
              <div className={`text-3xl font-bold ${s.tone}`}>{counts[s.state]}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            className={tap}
            onClick={() => {
              setError(null)
              setShowAdd((v) => !v)
              setShowRoster(false)
            }}
          >
            <Plus className="h-4 w-4 mr-2" />
            Add a person
          </Button>
          <Button
            type="button"
            variant="outline"
            className={tap}
            onClick={() => {
              setError(null)
              setShowRoster((v) => !v)
              setShowAdd(false)
            }}
          >
            <Users className="h-4 w-4 mr-2" />
            Add from the stake roster
          </Button>
        </div>
        {filterChoices.length > 0 ? (
          <label className="flex items-center gap-2 text-sm text-gray-600">
            <span className="shrink-0">Meets with</span>
            <select
              className={`${inputClass} sm:w-56`}
              value={withFilter}
              onChange={(e) => setWithFilter(e.target.value)}
            >
              <option value="all">Everyone</option>
              {filterChoices.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
              <option value="none">Not set</option>
            </select>
          </label>
        ) : null}
      </div>

      {notice ? (
        <p className="rounded-md border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-900">{notice}</p>
      ) : null}
      {error && !editingId ? (
        <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {error}
        </p>
      ) : null}

      {showAdd ? (
        <div className="rounded-lg border border-indigo-200 bg-indigo-50/60 p-4 space-y-3">
          <h3 className="text-base font-semibold text-gray-900">Add a person</h3>
          <PersonFields
            form={addForm}
            onChange={setAddForm}
            interviewerChoices={interviewerChoices}
            today={today}
            idPrefix="due-add"
          />
          <div className="flex flex-wrap gap-2">
            <Button type="button" className={tap} disabled={saving} onClick={() => void addPerson()}>
              {saving ? "Adding…" : "Add to the list"}
            </Button>
            <Button type="button" variant="outline" className={tap} disabled={saving} onClick={() => setShowAdd(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : null}

      {showRoster && stakeId ? (
        <AddFromRoster
          supabase={supabase}
          stakeId={stakeId}
          existing={rows}
          presidency={presidency}
          onCancel={() => setShowRoster(false)}
          onAdded={(message) => {
            setShowRoster(false)
            setNotice(message)
            void refreshNow()
          }}
        />
      ) : null}

      <Card>
        <CardContent className="p-3 sm:p-6">
          {activeRows.length === 0 ? (
            <div className="py-8 text-center">
              <p className="text-gray-700">Nobody is on this list yet.</p>
              <p className="mt-1 text-sm text-gray-500">
                Add the bishops and other leaders the presidency meets with regularly, and this page will
                show who is due.
              </p>
            </div>
          ) : shown.length === 0 ? (
            <p className="py-8 text-center text-gray-500">Nobody on the list matches this choice.</p>
          ) : (
            <ul className="space-y-2">
              {shown.map((row) => {
                const status = dueStatus(row, today)
                const editing = editingId === row.id
                const busy = busyId === row.id
                const metToday = row.last_met === today
                const scheduleHref = `/modules/interviews/schedule?interviewee=${encodeURIComponent(
                  row.person_name
                )}&type=${interviewTypeForCalling(row.calling_label)}`
                return (
                  <li key={row.id} className="rounded-lg border border-gray-200 bg-white p-3">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="font-medium text-gray-900 break-words">{row.person_name}</span>
                          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${PILL[status.state]}`}>
                            {status.label}
                          </span>
                        </div>
                        {row.calling_label ? (
                          <div className="text-sm text-gray-500 break-words">{row.calling_label}</div>
                        ) : null}
                        <div className="mt-1 text-sm text-gray-600">
                          Last met: {row.last_met ? formatDateKey(row.last_met) : "not recorded"}
                          <span className="text-gray-400"> · </span>
                          {cadenceLabel(row.cadence_months)}
                          {row.interviewer_name ? (
                            <>
                              <span className="text-gray-400"> · </span>
                              With {row.interviewer_name}
                            </>
                          ) : null}
                        </div>
                        {status.dueOn && status.state !== "overdue" ? (
                          <div className="text-xs text-gray-500">Next due {formatDateKey(status.dueOn)}</div>
                        ) : null}
                        {undo?.id === row.id ? (
                          <div className="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-green-800">
                            <span>Marked as met today.</span>
                            <button
                              type="button"
                              className="min-h-[44px] px-1 font-medium text-indigo-600 underline hover:text-indigo-800 sm:min-h-0"
                              disabled={busy}
                              onClick={() => void undoMetToday()}
                            >
                              Undo
                            </button>
                          </div>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap gap-2 sm:shrink-0 sm:justify-end">
                        <Button
                          type="button"
                          size="sm"
                          className={tap}
                          disabled={busy || metToday}
                          onClick={() => void markMetToday(row)}
                        >
                          <Check className="h-4 w-4 mr-1.5" />
                          {metToday ? "Met today" : busy ? "Saving…" : "Met today"}
                        </Button>
                        <Link
                          href={scheduleHref}
                          className={buttonVariants({ variant: "outline", size: "sm", className: tap })}
                        >
                          <CalendarPlus className="h-4 w-4 mr-1.5" />
                          Schedule
                        </Link>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className={tap}
                          aria-expanded={editing}
                          onClick={() => (editing ? setEditingId(null) : startEdit(row))}
                        >
                          <Pencil className="h-4 w-4 mr-1.5" />
                          Edit
                        </Button>
                      </div>
                    </div>

                    {editing ? (
                      <div className="mt-3 space-y-3 border-t border-gray-200 pt-3">
                        <PersonFields
                          form={editForm}
                          onChange={setEditForm}
                          interviewerChoices={interviewerChoices}
                          today={today}
                          idPrefix={`due-edit-${row.id}`}
                        />
                        {error ? (
                          <p
                            role="alert"
                            className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800"
                          >
                            {error}
                          </p>
                        ) : null}
                        <div className="flex flex-wrap items-center gap-2">
                          <Button type="button" className={tap} disabled={saving} onClick={() => void saveEdit()}>
                            {saving ? "Saving…" : "Save"}
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            className={tap}
                            disabled={saving}
                            onClick={() => setEditingId(null)}
                          >
                            Cancel
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            className={`${tap} text-red-700 hover:bg-red-50 hover:text-red-800 sm:ml-auto`}
                            disabled={saving}
                            onClick={() => void removePerson(row)}
                          >
                            Remove from list
                          </Button>
                        </div>
                      </div>
                    ) : null}
                  </li>
                )
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
