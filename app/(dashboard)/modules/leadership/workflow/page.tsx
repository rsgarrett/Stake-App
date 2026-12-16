"use client"

import { useState, useEffect, useCallback } from "react"
import { createClient } from "@/lib/supabase/client"
import { safeQuery } from "@/lib/utils/safe-query"
import { Button, buttonVariants } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import Link from "next/link"
import {
  CheckCircle2,
  Circle,
  ArrowLeft,
  ArrowRight,
  Filter,
  UserPlus,
  Users,
  ShieldCheck,
  Vote,
  Hand,
  Sparkles,
  ClipboardCheck,
  Clock,
  Edit,
} from "lucide-react"
import { englishMenuTitleCase } from "@/lib/utils/english-menu-title-case"
import { useLiveRows } from "@/lib/live/use-live-rows"
import { TRACKER_OPTIONAL_COLUMNS, writeWithOptionalColumns } from "@/lib/callings/optional-columns"
import {
  STAGE,
  advanceUpdates,
  detectTrackerColumns,
  getStage,
  needsLcrStep,
  revertUpdates,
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
  bishop_approval_date: string | null
  presidency_approval: boolean
  presidency_approval_date: string | null
  high_council_approval: boolean
  high_council_approval_date: string | null
  calling_extended: boolean
  previous_release_verified: boolean
  ward_sustained: boolean
  sustained_date: string | null
  set_apart_date: string | null
  updated_in_lcr: boolean
  assigned_to_extend: string | null
  set_apart_by: string | null
  notes: string | null
  created_at: string
  status: string
  /** Added by migration 089; absent until it has been run. */
  owner_name?: string | null
  /** Added by migration 089; absent until it has been run. */
  stage_entered_at?: string | null
}

/** Steps in the order they are completed. Step n is done once the card has passed list n - 1 on the tracker. */
const WORKFLOW_STEPS = [
  { key: "submitted", label: "Name Submitted", icon: UserPlus },
  { key: "sp_consideration", label: "SP Considered", icon: Users },
  { key: "bishop_approval", label: "Bishop Approved", icon: ShieldCheck },
  { key: "hc_sustained", label: "HC Sustained", icon: Vote },
  { key: "ward_sustained", label: "Ward / Stake Sustained", icon: Hand },
  { key: "set_apart", label: "Set Apart", icon: Sparkles },
  { key: "entered_in_lcr", label: "Entered in LCR", icon: ClipboardCheck },
]

/** Filter value for each tracker list (same order as the tracker board), then "completed". */
const STAGE_FILTERS = [
  "sp_consideration",
  "bishop_approval",
  "hc_sustained",
  "ward_sustained",
  "set_apart",
  "enter_in_lcr",
  "completed",
]

/** Assignments are not recorded in LCR, so they have one step fewer. */
function stepsFor(c: Calling) {
  return needsLcrStep(c.type) ? WORKFLOW_STEPS : WORKFLOW_STEPS.slice(0, WORKFLOW_STEPS.length - 1)
}

/** Number of steps finished (1 = name submitted). Finished steps are green; the next one is yellow. */
function getStepIndex(c: Calling): number {
  const stage = getStage(c)
  return stage === STAGE.DONE ? stepsFor(c).length : stage + 1
}

/** Shows a date-only value (YYYY-MM-DD) as that calendar day, whatever the time zone. */
function formatDay(value: string): string {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T12:00:00` : value
  return new Date(day).toLocaleDateString()
}

/** The most recent step finished for a card in the given tracker list. */
function getStepLabel(stage: number): string {
  if (stage >= STAGE.DONE) return "Completed"
  return WORKFLOW_STEPS[stage]?.label || "Unknown"
}

export default function CallingWorkflowPage() {
  const [callings, setCallings] = useState<Calling[]>([])
  const [loading, setLoading] = useState(true)
  const liveCallings = useLiveRows<Calling>({
    table: "callings",
    enabled: !loading,
    setRows: setCallings,
    order: { column: "created_at", ascending: false },
  })
  const [filter, setFilter] = useState<string>("all")
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const supabase = createClient()

  const loadData = useCallback(async () => {
    const { data } = await safeQuery(
      supabase.from("callings").select("*").order("created_at", { ascending: false })
    )
    setCallings(data || [])
    setLoading(false)
  }, [supabase])

  useEffect(() => { loadData() }, [])

  /** Saves a step change; a card that moves to another list gets a fresh "entered this list" time. */
  const saveStepChange = async (calling: Calling, updates: Record<string, unknown>) => {
    const tracked = withStageTracking(calling, updates, detectTrackerColumns(callings))
    await writeWithOptionalColumns(tracked, TRACKER_OPTIONAL_COLUMNS, (values) =>
      liveCallings.patch(calling.id, values)
    )
  }

  const advanceStep = async (calling: Calling) => {
    const stage = getStage(calling)

    if (stage === STAGE.WARD && !calling.previous_release_verified) {
      alert("Cannot advance to Ward / Stake Sustained — the previous release has not been verified.\n\nCheck \"Release Verified\" in the calling details first.")
      return
    }

    const updates = advanceUpdates(calling)
    if (!updates) return

    try {
      await saveStepChange(calling, updates)

      await supabase.from("calling_workflow_log").insert({
        calling_id: calling.id,
        action: `step_${stage + 1}_completed`,
        new_status: getStepLabel(getStage({ ...calling, ...updates })),
      }).then(({ error: logErr }) => {
        if (logErr) console.warn("Log error (non-critical):", logErr)
      })

    } catch (err: any) {
      console.error("Advance error:", err)
      alert("Failed to advance: " + (err.message || "Unknown error"))
    }
  }

  const revertStep = async (calling: Calling) => {
    const updates = revertUpdates(calling)
    if (!updates) return

    try {
      await saveStepChange(calling, updates)
    } catch (err: any) {
      alert("Failed to revert: " + (err.message || "Unknown error"))
    }
  }

  const getFilteredCallings = () => {
    let list = callings.filter((c) => c.status !== "released")
    if (filter === "active") return list.filter((c) => getStage(c) < STAGE.DONE)
    const stage = STAGE_FILTERS.indexOf(filter)
    if (stage >= 0) return list.filter((c) => getStage(c) === stage)
    return list
  }

  const filtered = getFilteredCallings()

  if (loading) {
    return <div className="p-6 text-center py-12 text-gray-500">Loading workflow...</div>
  }

  return (
    <div className="p-4 sm:p-6">
      <div className="mb-6 flex items-center justify-between">
        <div>
          <Link href="/modules/leadership" className="inline-flex items-center text-sm text-indigo-600 hover:underline mb-2">
            <ArrowLeft className="h-4 w-4 mr-1" />Back to Callings
          </Link>
          <h1 className="text-3xl font-bold text-gray-900">Calling Workflow</h1>
          <p className="mt-1 text-gray-600">Step-by-step progression for each calling</p>
        </div>
      </div>

      {/* Stage Summary */}
      {/* One tile per tracker list, labeled with the last step finished; tap a tile to show those cards. */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 mb-6">
        {WORKFLOW_STEPS.map((step, stage) => {
          const count = callings.filter((c) => getStage(c) === stage).length
          const stageFilter = STAGE_FILTERS[stage]
          return (
            <button
              key={step.key}
              onClick={() => setFilter(filter === stageFilter ? "all" : stageFilter)}
              className={`p-3 rounded-lg border text-center transition-all ${
                filter === stageFilter ? "border-indigo-500 bg-indigo-50 ring-2 ring-indigo-200" : "border-gray-200 hover:border-gray-300"
              }`}
            >
              <step.icon className="h-5 w-5 mx-auto mb-1 text-gray-600" />
              <div className="text-lg font-bold">{count}</div>
              <div className="text-[10px] text-gray-500 leading-tight">{getStepLabel(stage)}</div>
            </button>
          )
        })}
      </div>

      {/* Filter */}
      <div className="mb-4 flex items-center space-x-3">
        <Filter className="h-4 w-4 text-gray-400" />
        <select
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          className="px-3 py-1.5 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
        >
          <option value="all">
            {englishMenuTitleCase("All callings")} ({callings.length})
          </option>
          <option value="active">
            {englishMenuTitleCase("In progress")} ({callings.filter((c) => getStage(c) < STAGE.DONE).length})
          </option>
          <option value="completed">
            {englishMenuTitleCase("Completed")} ({callings.filter((c) => getStage(c) === STAGE.DONE).length})
          </option>
          <option value="sp_consideration">{englishMenuTitleCase("SP consideration")}</option>
          <option value="bishop_approval">{englishMenuTitleCase("Bishop approval")}</option>
          <option value="hc_sustained">{englishMenuTitleCase("HC sustained")}</option>
          <option value="ward_sustained">{englishMenuTitleCase("Ward sustained")}</option>
          <option value="set_apart">{englishMenuTitleCase("Set apart")}</option>
          <option value="enter_in_lcr">{englishMenuTitleCase("Enter in LCR")}</option>
        </select>
      </div>

      {/* Callings List with Step Progress */}
      <div className="space-y-3">
        {filtered.length === 0 ? (
          <Card><CardContent className="py-8 text-center text-gray-500">No callings match this filter</CardContent></Card>
        ) : (
          filtered.map((calling) => {
            const currentStep = getStepIndex(calling)
            const stage = getStage(calling)
            const steps = stepsFor(calling)
            const completed = stage === STAGE.DONE
            const isExpanded = expandedId === calling.id
            return (
              <Card key={calling.id} className="overflow-hidden">
                <div
                  className="flex items-center justify-between p-4 cursor-pointer hover:bg-gray-50"
                  onClick={() => setExpandedId(isExpanded ? null : calling.id)}
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center space-x-3">
                      <span className="font-semibold text-gray-900">{calling.person_name}</span>
                      {calling.type && (
                        <span className="px-2 py-0.5 text-xs font-medium rounded-full bg-gray-100 text-gray-700">{calling.type}</span>
                      )}
                    </div>
                    <div className="text-sm text-gray-600">{calling.calling_name}</div>
                    <div className="text-xs text-gray-400">
                      {calling.ward && <span>{calling.ward}</span>}
                      {calling.ward && calling.organization && <span> &middot; </span>}
                      {calling.organization && <span>{calling.organization}</span>}
                    </div>
                  </div>

                  {/* Mini progress dots */}
                  <div className="flex items-center space-x-1 mr-4">
                    {steps.map((_, i) => (
                      <div
                        key={i}
                        className={`h-2.5 w-2.5 rounded-full ${
                          i + 1 <= currentStep ? "bg-green-500" :
                          i + 1 === currentStep + 1 ? "bg-yellow-400" : "bg-gray-200"
                        }`}
                      />
                    ))}
                  </div>

                  <div className="text-right">
                    <span className={`inline-block px-2 py-1 text-xs font-medium rounded-full ${
                      completed ? "bg-green-100 text-green-800" : "bg-yellow-100 text-yellow-800"
                    }`}>
                      {getStepLabel(stage)}
                    </span>
                  </div>
                </div>

                {isExpanded && (
                  <div className="border-t px-4 py-4 bg-gray-50">
                    {/* Full stepper */}
                    <div className="flex items-center justify-between mb-6">
                      {steps.map((step, i) => {
                        const done = i + 1 <= currentStep
                        const active = i + 1 === currentStep + 1
                        return (
                          <div key={step.key} className="flex flex-col items-center flex-1">
                            <div className={`flex items-center justify-center h-8 w-8 sm:h-10 sm:w-10 rounded-full border-2 mb-1 ${
                              done ? "border-green-500 bg-green-500 text-white" :
                              active ? "border-yellow-400 bg-yellow-50 text-yellow-600" :
                              "border-gray-200 bg-white text-gray-300"
                            }`}>
                              {done ? <CheckCircle2 className="h-5 w-5" /> : <step.icon className="h-5 w-5" />}
                            </div>
                            <span className={`text-[10px] text-center leading-tight ${done ? "text-green-700 font-medium" : active ? "text-yellow-700 font-medium" : "text-gray-400"}`}>
                              {step.label}
                            </span>
                          </div>
                        )
                      })}
                    </div>

                    {/* Action buttons */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap gap-2">
                        {stage > STAGE.SP && (
                          <Button size="sm" variant="outline" onClick={() => revertStep(calling)}>
                            <ArrowLeft className="h-3 w-3 mr-1" />Revert Step
                          </Button>
                        )}
                        {!completed && (
                          <Button size="sm" onClick={() => advanceStep(calling)}>
                            <ArrowRight className="h-3 w-3 mr-1" />
                            {stage === STAGE.SET_APART
                              ? "Mark Set Apart"
                              : stage === STAGE.LCR
                                ? "Mark Entered in LCR"
                                : "Advance to Next Step"}
                          </Button>
                        )}
                      </div>
                      <div className="flex space-x-2">
                        <Link href={`/modules/leadership/edit/${calling.id}`} className={buttonVariants({ size: "sm", variant: "outline" })}>
                          <Edit className="h-3 w-3 mr-1" />Edit Details
                        </Link>
                      </div>
                    </div>

                    {/* Dates & details */}
                    {(calling.presidency_approval_date || calling.bishop_approval_date || calling.high_council_approval_date || calling.sustained_date || calling.set_apart_date || calling.assigned_to_extend || calling.notes) && (
                      <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 text-xs">
                        {calling.presidency_approval_date && (
                          <div className="bg-white rounded p-2 border">
                            <span className="text-gray-500">SP Considered:</span>{" "}
                            <span className="font-medium">{new Date(calling.presidency_approval_date).toLocaleDateString()}</span>
                          </div>
                        )}
                        {calling.bishop_approval_date && (
                          <div className="bg-white rounded p-2 border">
                            <span className="text-gray-500">Bishop Approved:</span>{" "}
                            <span className="font-medium">{new Date(calling.bishop_approval_date).toLocaleDateString()}</span>
                          </div>
                        )}
                        {calling.high_council_approval_date && (
                          <div className="bg-white rounded p-2 border">
                            <span className="text-gray-500">HC Sustained:</span>{" "}
                            <span className="font-medium">{new Date(calling.high_council_approval_date).toLocaleDateString()}</span>
                          </div>
                        )}
                        {calling.sustained_date && (
                          <div className="bg-white rounded p-2 border">
                            <span className="text-gray-500">Ward / Stake Sustained:</span>{" "}
                            <span className="font-medium">{formatDay(calling.sustained_date)}</span>
                          </div>
                        )}
                        {calling.set_apart_date && (
                          <div className="bg-white rounded p-2 border">
                            <span className="text-gray-500">Set Apart:</span>{" "}
                            <span className="font-medium">{formatDay(calling.set_apart_date)}</span>
                          </div>
                        )}
                        {calling.assigned_to_extend && (
                          <div className="bg-white rounded p-2 border">
                            <span className="text-gray-500">Extend By:</span>{" "}
                            <span className="font-medium">{calling.assigned_to_extend}</span>
                          </div>
                        )}
                        {calling.notes && (
                          <div className="bg-white rounded p-2 border col-span-full">
                            <span className="text-gray-500">Notes:</span>{" "}
                            <span className="font-medium">{calling.notes}</span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </Card>
            )
          })
        )}
      </div>
    </div>
  )
}
