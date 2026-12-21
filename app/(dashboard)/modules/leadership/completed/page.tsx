"use client"

import { useState, useEffect, useCallback } from "react"
import { createClient } from "@/lib/supabase/client"
import { safeQuery } from "@/lib/utils/safe-query"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import Link from "next/link"
import { ArrowLeft, Search, Edit, Trash2, CheckCircle2, Undo2 } from "lucide-react"
import { useLiveRows } from "@/lib/live/use-live-rows"
import { TRACKER_OPTIONAL_COLUMNS, writeWithOptionalColumns } from "@/lib/callings/optional-columns"
import {
  detectTrackerColumns,
  isOnTrackerBoard,
  needsLcrStep,
  withStageTracking,
} from "@/lib/callings/tracker-stages"

interface Calling {
  id: string
  type: string | null
  person_name: string
  ward: string | null
  calling_name: string
  organization: string | null
  bishop_approval: boolean
  presidency_approval: boolean
  high_council_approval: boolean
  set_apart_date: string | null
  sustained_date: string | null
  updated_in_lcr: boolean
  status: string
  created_at: string
  /** Added by migration 089; absent until it has been run. */
  owner_name?: string | null
  /** Added by migration 089; absent until it has been run. */
  stage_entered_at?: string | null
}

export default function CompletedCallingsPage() {
  // Everyone who has been set apart. Those still waiting for the clerk to enter
  // them in LCR are on the tracker board, not in the list below.
  const [setApart, setSetApart] = useState<Calling[]>([])
  const [loading, setLoading] = useState(true)
  const [searchTerm, setSearchTerm] = useState("")
  const supabase = createClient()

  const live = useLiveRows<Calling>({
    table: "callings",
    enabled: !loading,
    order: { column: "set_apart_date", ascending: false },
    matches: (row) => Boolean(row.set_apart_date),
    setRows: setSetApart,
  })

  const callings = setApart.filter((c) => !isOnTrackerBoard(c))
  const waitingForLcr = setApart.length - callings.length

  const load = useCallback(async () => {
    const { data } = await safeQuery(
      supabase
        .from("callings")
        .select("*")
        .not("set_apart_date", "is", null)
        .order("set_apart_date", { ascending: false })
    )
    setSetApart(data || [])
    setLoading(false)
  }, [supabase])

  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const deleteCalling = async (c: Calling) => {
    if (!confirm(`Remove ${c.person_name} — ${c.calling_name}?`)) return
    const { data, error } = await supabase.from("callings").delete().eq("id", c.id).select()
    if (error) {
      alert("Error: " + error.message)
      return
    }
    if (!data || data.length === 0) {
      alert("Delete blocked — you may not have permission.")
      return
    }
    await load()
  }

  /** Undo a mistaken "Entered in LCR": the card goes back to that list on the tracker. */
  const moveBackToLcr = async (c: Calling) => {
    if (!confirm(`Move ${c.person_name} back to "Enter in LCR" on the tracker?\n\nUse this if the calling has not been recorded in LCR yet.`)) return
    try {
      const updates = withStageTracking(c, { updated_in_lcr: false }, detectTrackerColumns(setApart))
      await writeWithOptionalColumns(updates, TRACKER_OPTIONAL_COLUMNS, (values) => live.patch(c.id, values))
    } catch (err) {
      alert("Error: " + (err instanceof Error ? err.message : String(err)))
    }
  }

  const filtered = callings.filter((c) => {
    if (!searchTerm) return true
    const t = searchTerm.toLowerCase()
    return (
      c.person_name.toLowerCase().includes(t) ||
      c.calling_name.toLowerCase().includes(t) ||
      (c.ward || "").toLowerCase().includes(t) ||
      (c.organization || "").toLowerCase().includes(t)
    )
  })

  if (loading) return <div className="p-6 text-center py-12 text-gray-500">Loading...</div>

  return (
    <div className="p-4 sm:p-6">
      <div className="mb-6">
        <Link href="/modules/leadership" className="inline-flex items-center text-sm text-indigo-600 hover:underline mb-3">
          <ArrowLeft className="h-4 w-4 mr-1" />Back to Calling Tracker
        </Link>
        <h1 className="text-3xl font-bold text-gray-900">Completed Callings</h1>
        <p className="mt-1 text-gray-600">{callings.length} callings have been fully processed</p>
      </div>

      {waitingForLcr > 0 ? (
        <div className="mb-5 flex flex-col gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-slate-800">
            {waitingForLcr === 1
              ? "1 more has been set apart and is waiting to be entered in LCR."
              : `${waitingForLcr} more have been set apart and are waiting to be entered in LCR.`}{" "}
            They move here once the clerk marks them entered.
          </p>
          <Link
            href="/modules/leadership"
            className="tap-target inline-flex shrink-0 items-center self-start text-sm font-medium text-indigo-600 hover:underline sm:self-auto"
          >
            Open the tracker
          </Link>
        </div>
      ) : null}

      <div className="mb-5 relative max-w-sm">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
        <input
          type="text"
          placeholder="Search by name, calling, ward..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-semibold flex items-center justify-between">
            <span className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4 text-green-500" />Completed</span>
            <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-green-100 text-green-700">{filtered.length}</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-0">
          {filtered.length === 0 ? (
            <p className="text-sm text-gray-400 text-center py-8">No completed callings found</p>
          ) : (
            <div className="divide-y divide-gray-200">
              {filtered.map((c) => (
                <div key={c.id} className="py-3 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <CheckCircle2 className="h-4 w-4 text-green-500 shrink-0" />
                  <div className="flex-1 min-w-0 basis-40">
                    <p className="text-sm font-medium text-gray-900">{c.person_name}</p>
                    <p className="text-xs text-gray-500">{c.calling_name}{c.ward ? ` · ${c.ward}` : ""}{c.organization ? ` · ${c.organization}` : ""}</p>
                  </div>
                  {c.set_apart_date && (
                    <span className="text-xs text-gray-400 shrink-0">
                      Set apart {c.set_apart_date}
                      {needsLcrStep(c.type) && c.updated_in_lcr ? " · In LCR" : ""}
                    </span>
                  )}
                  <div className="ml-auto flex shrink-0 items-center">
                    {needsLcrStep(c.type) && c.updated_in_lcr && c.status !== "released" ? (
                      <button
                        type="button"
                        onClick={() => moveBackToLcr(c)}
                        className="tap-target inline-flex items-center justify-center text-gray-400 hover:text-indigo-600"
                        title="Not in LCR yet: move back to the tracker"
                        aria-label={`Move ${c.person_name} back to Enter in LCR`}
                      >
                        <Undo2 className="h-4 w-4" />
                      </button>
                    ) : null}
                    <Link
                      href={`/modules/leadership/edit/${c.id}`}
                      className="tap-target inline-flex items-center justify-center text-gray-400 hover:text-indigo-600"
                      aria-label={`Edit ${c.person_name}`}
                    >
                      <Edit className="h-4 w-4" />
                    </Link>
                    <button
                      type="button"
                      onClick={() => deleteCalling(c)}
                      className="tap-target inline-flex items-center justify-center text-gray-400 hover:text-red-500"
                      title="Delete"
                      aria-label={`Delete ${c.person_name}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
