"use client"

import { useState, useEffect, useMemo, useCallback, useRef } from "react"
import type { Dispatch, SetStateAction } from "react"
import { useRouter, useParams, useSearchParams } from "next/navigation"
import { createClient } from "@/lib/supabase/client"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import Link from "next/link"
import { ArrowLeft, CheckCircle2, UserPlus, Users, ShieldCheck, Vote, Hand, Sparkles, ClipboardCheck } from "lucide-react"
import { englishMenuTitleCase } from "@/lib/utils/english-menu-title-case"
import { clearAgendaReturn, getAgendaReturn } from "@/lib/navigation/agenda-return"
import { useLiveForm } from "@/lib/live/use-live-form"
import { TRACKER_OPTIONAL_COLUMNS, writeWithOptionalColumns } from "@/lib/callings/optional-columns"
import {
  STAGE,
  getStage,
  localToday,
  needsLcrStep,
  stageAge,
  stageAgeLabel,
  stageLabel,
  stageTimestamp,
} from "@/lib/callings/tracker-stages"

const ORGANIZATIONS = [
  "Stake Presidency", "High Council", "Bishopric", "Relief Society", "Elders Quorum",
  "Young Men", "Young Women", "Primary", "Sunday School", "Music", "Seminary & Institute",
  "Stake Communication", "Stake Temple & Family History", "Stake Missionary",
  "Stake Welfare & Self-Reliance", "Stake Auditing", "Stake Technology",
  "Stake Facilities", "Stake Emergency Preparedness", "Stake Activities",
  "Stake Single Adults / Young Single Adults", "Facilities", "Other",
]

const WARDS = ["8th", "12th", "17th", "18th", "19th", "22nd", "23rd", "Stake"]

const WORKFLOW_STEPS = [
  { key: "submitted", label: "Submitted", icon: UserPlus },
  { key: "sp_consideration", label: "SP Considered", icon: Users },
  { key: "bishop_approval", label: "Bishop Approved", icon: ShieldCheck },
  { key: "hc_sustained", label: "HC Sustained", icon: Vote },
  { key: "ward_sustained", label: "Ward / Stake Sustained", icon: Hand },
  { key: "set_apart", label: "Set Apart", icon: Sparkles },
  { key: "entered_in_lcr", label: "Entered in LCR", icon: ClipboardCheck },
]

/**
 * Columns this form uses that are not in every copy of the database:
 *  - owner_name, stage_entered_at arrive with migration 089;
 *  - ward_sustained, extend_authority, set_apart_authority have never been
 *    added to the live database (no migration creates them).
 * A save that names a missing column is rejected whole, so missing ones are
 * left out of both the live field saves and "Save Changes".
 */
const OPTIONAL_COLUMNS = [
  ...TRACKER_OPTIONAL_COLUMNS,
  "ward_sustained",
  "extend_authority",
  "set_apart_authority",
] as const

/**
 * Fields that sync as shared-typing text. The two person fields
 * (assigned_to_extend, set_apart_by) are deliberately not here: they are also
 * set from the tracker board as the card's owner, so they sync as whole values
 * and the board and this page always show the same name.
 */
const TEXT_FIELDS = [
  "person_name",
  "calling_name",
  "ward",
  "organization",
  "extend_authority",
  "set_apart_authority",
  "notes",
]

const INITIAL_FORM = {
  type: "Calling",
  person_name: "",
  calling_name: "",
  ward: "",
  organization: "",
  status: "pending",
  extend_authority: "",
  assigned_to_extend: "",
  set_apart_authority: "",
  set_apart_by: "",
  sustained_date: "",
  set_apart_date: "",
  extended_date: "",
  released_date: "",
  presidency_approval: false,
  presidency_approval_date: "",
  bishop_approval: false,
  bishop_approval_date: "",
  high_council_approval: false,
  high_council_approval_date: "",
  calling_extended: false,
  ward_sustained: false,
  previous_release_verified: false,
  updated_in_lcr: false,
  ratified_in_stake_conference: false,
  protecting_children_training_complete: false,
  stake_training_complete: false,
  notes: "",
  // Tracker bookkeeping (no fields on this page): who has the next step in
  // lists without a dedicated person field, and when the card entered its list.
  owner_name: "",
  stage_entered_at: "",
}

type CallingForm = typeof INITIAL_FORM

function withoutColumns(values: CallingForm, columns: readonly string[]): CallingForm {
  if (columns.length === 0) return values
  const copy: Record<string, unknown> = { ...values }
  for (const column of columns) delete copy[column]
  return copy as CallingForm
}

// General Handbook 30.8 — Authority to extend and set apart
// General Handbook 30.8 — Stake-level authority to extend and set apart
const AUTHORITY_LEVELS = [
  "Stake President",
  "Stake Presidency",
  "Stake Presidency or High Councilor",
] as const

type AuthLevel = typeof AUTHORITY_LEVELS[number]
interface HandbookAuth { extend: AuthLevel; setApart: AuthLevel }

const CALLING_AUTH: Record<string, HandbookAuth> = {
  "Stake Patriarch":                        { extend: "Stake President",  setApart: "Stake President" },
  "Bishop":                                 { extend: "Stake President",  setApart: "Stake President" },
  "High Councilor":                         { extend: "Stake President",  setApart: "Stake President" },
  "Elders Quorum President":                { extend: "Stake President",  setApart: "Stake President" },
  "First Counselor in the Bishopric":       { extend: "Stake Presidency", setApart: "Stake Presidency" },
  "Second Counselor in the Bishopric":      { extend: "Stake Presidency", setApart: "Stake Presidency" },
  "Stake Clerk":                            { extend: "Stake Presidency", setApart: "Stake Presidency" },
  "Assistant Stake Clerk":                  { extend: "Stake Presidency", setApart: "Stake Presidency" },
  "Stake Executive Secretary":              { extend: "Stake Presidency", setApart: "Stake Presidency" },
}

const ORG_AUTH: Record<string, HandbookAuth> = {
  "High Council":              { extend: "Stake President",  setApart: "Stake President" },
  "Stake Clerks":              { extend: "Stake Presidency", setApart: "Stake Presidency" },
  "Stake Executive Secretary": { extend: "Stake Presidency", setApart: "Stake Presidency" },
  "Bishopric":                 { extend: "Stake Presidency", setApart: "Stake Presidency" },
  "Stake Auditing":            { extend: "Stake Presidency", setApart: "Stake Presidency" },
}

const DEFAULT_AUTH: HandbookAuth = { extend: "Stake Presidency", setApart: "Stake Presidency or High Councilor" }

function getAuthority(callingName: string, org: string): HandbookAuth {
  if (CALLING_AUTH[callingName]) return CALLING_AUTH[callingName]
  for (const [key, auth] of Object.entries(CALLING_AUTH)) {
    if (callingName.toLowerCase().includes(key.toLowerCase())) return auth
  }
  if (ORG_AUTH[org]) return ORG_AUTH[org]
  return DEFAULT_AUTH
}

const inputClass =
  "w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm bg-white text-gray-900 focus:outline-none focus:ring-indigo-500 focus:border-indigo-500"

export default function EditCallingPage() {
  const router = useRouter()
  const params = useParams()
  const searchParams = useSearchParams()
  const returnFromQuery = searchParams.get("returnTo")
  const [storedReturn, setStoredReturn] = useState<string | null>(null)
  const returnTo = returnFromQuery || storedReturn
  const id = params.id as string
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [formData, setFormData] = useState<CallingForm>(INITIAL_FORM)
  /** Optional columns this database does not have (see OPTIONAL_COLUMNS). */
  const [missingColumns, setMissingColumns] = useState<string[]>([])
  const missingColumnsRef = useRef(missingColumns)
  missingColumnsRef.current = missingColumns

  // Live sync only sees checkbox, date and choice fields the database really
  // has. Each change re-sends every such field edited so far, so one missing
  // column would make all later field saves fail. Shared-typing text fields
  // stay: they live in the shared document even when their column is missing.
  const hiddenFromLive = useMemo(
    () => missingColumns.filter((column) => !TEXT_FIELDS.includes(column)),
    [missingColumns]
  )
  const hiddenFromLiveRef = useRef(hiddenFromLive)
  hiddenFromLiveRef.current = hiddenFromLive
  const liveValues = useMemo(() => withoutColumns(formData, hiddenFromLive), [formData, hiddenFromLive])
  const setLiveValues: Dispatch<SetStateAction<CallingForm>> = useCallback((update) => {
    setFormData((prev) => {
      if (typeof update !== "function") return { ...prev, ...update }
      const visible = withoutColumns(prev, hiddenFromLiveRef.current)
      const next = update(visible)
      return next === visible ? prev : { ...prev, ...next }
    })
  }, [])

  useLiveForm({
    table: "callings",
    id,
    enabled: !loading && Boolean(id),
    values: liveValues,
    setValues: setLiveValues,
    textFields: TEXT_FIELDS,
  })

  /**
   * Apply an edit made on this page. When the edit moves the card to another
   * tracker list, the time it entered that list is reset and the picked owner
   * is cleared, exactly as when the card is moved on the board.
   */
  const patchForm = (patch: Partial<CallingForm>) => {
    setFormData((prev) => {
      const next = { ...prev, ...patch }
      if (getStage(next) !== getStage(prev)) {
        const missing = missingColumnsRef.current
        if (!missing.includes("stage_entered_at")) next.stage_entered_at = stageTimestamp()
        if (!missing.includes("owner_name")) next.owner_name = ""
      }
      return next
    })
  }

  useEffect(() => { loadCalling() }, [id])

  useEffect(() => {
    if (returnFromQuery) {
      setStoredReturn(returnFromQuery)
      return
    }
    setStoredReturn(getAgendaReturn())
  }, [returnFromQuery])

  const loadCalling = async () => {
    try {
      const supabase = createClient()
      const { data, error } = await supabase.from("callings").select("*").eq("id", id).single()
      if (error) throw error
      if (data) {
        const d = (v: string | null) => v ? v.split("T")[0] : ""
        setMissingColumns(OPTIONAL_COLUMNS.filter((column) => !(column in data)))
        setFormData({
          type: data.type || "Calling",
          person_name: data.person_name || "",
          calling_name: data.calling_name || "",
          ward: data.ward || "",
          organization: data.organization || "",
          status: data.status || "pending",
          extend_authority: data.extend_authority || "",
          assigned_to_extend: data.assigned_to_extend || "",
          set_apart_authority: data.set_apart_authority || "",
          set_apart_by: data.set_apart_by || "",
          sustained_date: d(data.sustained_date),
          set_apart_date: d(data.set_apart_date),
          extended_date: d(data.extended_date),
          released_date: d(data.released_date),
          presidency_approval: data.presidency_approval || false,
          presidency_approval_date: d(data.presidency_approval_date),
          bishop_approval: data.bishop_approval || false,
          bishop_approval_date: d(data.bishop_approval_date),
          high_council_approval: data.high_council_approval || false,
          high_council_approval_date: d(data.high_council_approval_date),
          calling_extended: data.calling_extended || false,
          // The tracker goes by the sustained date, so the checkbox follows it.
          ward_sustained: Boolean(data.ward_sustained || data.sustained_date),
          previous_release_verified: data.previous_release_verified || false,
          updated_in_lcr: data.updated_in_lcr || false,
          ratified_in_stake_conference: data.ratified_in_stake_conference || false,
          protecting_children_training_complete: data.protecting_children_training_complete || false,
          stake_training_complete: data.stake_training_complete || false,
          notes: data.notes || "",
          owner_name: data.owner_name || "",
          stage_entered_at: data.stage_entered_at || "",
        })
      }
    } catch (err: any) {
      setError("Failed to load: " + err.message)
    } finally {
      setLoading(false)
    }
  }

  // Same lists as the tracker board. Assignments are not recorded in LCR, so they have one step fewer.
  const stage = getStage(formData)
  const steps = needsLcrStep(formData.type) ? WORKFLOW_STEPS : WORKFLOW_STEPS.slice(0, WORKFLOW_STEPS.length - 1)
  const currentStep = stage === STAGE.DONE ? steps.length : stage + 1

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    setError(null)
    try {
      const supabase = createClient()
      const payload: Record<string, unknown> = {
        type: formData.type || null,
        person_name: formData.person_name,
        calling_name: formData.calling_name,
        ward: formData.ward || null,
        organization: formData.organization || null,
        status: formData.status,
        extend_authority: formData.extend_authority || null,
        assigned_to_extend: formData.assigned_to_extend || null,
        set_apart_authority: formData.set_apart_authority || null,
        set_apart_by: formData.set_apart_by || null,
        sustained_date: formData.sustained_date || null,
        set_apart_date: formData.set_apart_date || null,
        extended_date: formData.extended_date || null,
        released_date: formData.released_date || null,
        presidency_approval: formData.presidency_approval,
        presidency_approval_date: formData.presidency_approval_date || null,
        bishop_approval: formData.bishop_approval,
        bishop_approval_date: formData.bishop_approval_date || null,
        high_council_approval: formData.high_council_approval,
        high_council_approval_date: formData.high_council_approval_date || null,
        calling_extended: formData.calling_extended,
        ward_sustained: Boolean(formData.sustained_date),
        previous_release_verified: formData.previous_release_verified,
        updated_in_lcr: formData.updated_in_lcr,
        ratified_in_stake_conference: formData.ratified_in_stake_conference,
        protecting_children_training_complete: formData.protecting_children_training_complete,
        stake_training_complete: formData.stake_training_complete,
        notes: formData.notes || null,
        owner_name: formData.owner_name || null,
        stage_entered_at: formData.stage_entered_at || null,
      }
      // Leave out columns this database does not have; if one turns out to be
      // missing anyway, the save is retried without it instead of failing.
      for (const column of missingColumns) delete payload[column]
      // Never blank out the time a card entered its list.
      if (!payload.stage_entered_at) delete payload.stage_entered_at
      await writeWithOptionalColumns(payload, OPTIONAL_COLUMNS, async (values) => {
        const { error: updateError } = await supabase.from("callings").update(values).eq("id", id)
        if (updateError) throw updateError
      })
      router.push(returnTo || "/modules/leadership")
    } catch (err: any) {
      setError(err.message || "Failed to update")
      setSaving(false)
    }
  }

  if (loading) {
    return <div className="p-6 text-center py-12 text-gray-500">Loading...</div>
  }

  const waiting = stage < STAGE.DONE && formData.stage_entered_at
    ? stageAge({ stage_entered_at: formData.stage_entered_at })
    : null

  return (
    <div className="p-4 sm:p-6">
      <div className="mb-6">
        <Link
          href={returnTo || "/modules/leadership"}
          onClick={() => { if (returnTo) clearAgendaReturn() }}
          className="inline-flex items-center text-sm text-indigo-600 hover:underline mb-3"
        >
          <ArrowLeft className="h-4 w-4 mr-1" />
          {returnTo ? "Back to meeting agenda" : "Back to Callings"}
        </Link>
        <h1 className="text-3xl font-bold text-gray-900">Edit Calling</h1>
        <p className="mt-1 text-gray-600">Update details, workflow stage, and compliance</p>
      </div>

      {/* Workflow Stepper */}
      <Card className="mb-6">
        <CardContent className="pt-6">
          <div className="flex items-center justify-between">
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
                  <span className={`text-[10px] text-center leading-tight ${
                    done ? "text-green-700 font-medium" : active ? "text-yellow-700 font-medium" : "text-gray-400"
                  }`}>
                    {step.label}
                  </span>
                </div>
              )
            })}
          </div>
          <p className="mt-4 text-center text-xs text-gray-500">
            {stage === STAGE.DONE
              ? "Completed."
              : `On the tracker this card is in the \u201c${stageLabel(stage)}\u201d list.`}
            {waiting ? ` ${stageAgeLabel(waiting)}.` : ""}
          </p>
        </CardContent>
      </Card>

      <Card className="max-w-4xl">
        <CardHeader>
          <CardTitle>{formData.person_name || "Calling"}</CardTitle>
          <CardDescription>{formData.calling_name}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-6">
            {error && (
              <div className="p-4 bg-red-50 border border-red-200 rounded-md">
                <p className="text-sm text-red-800">{error}</p>
              </div>
            )}

            {/* Basic Info */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Type</label>
                <select value={formData.type} onChange={(e) => patchForm({ type: e.target.value })} className={inputClass}>
                  <option value="Calling">{englishMenuTitleCase("Calling")}</option>
                  <option value="Release">{englishMenuTitleCase("Release")}</option>
                  <option value="Assignment">{englishMenuTitleCase("Assignment")}</option>
                  <option value="MP">{englishMenuTitleCase("Melchizedek priesthood")}</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Status</label>
                <select value={formData.status} onChange={(e) => patchForm({ status: e.target.value })} className={inputClass}>
                  <option value="pending">{englishMenuTitleCase("Pending")}</option>
                  <option value="active">{englishMenuTitleCase("Active")}</option>
                  <option value="released">{englishMenuTitleCase("Released")}</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Ward</label>
                <select value={formData.ward} onChange={(e) => patchForm({ ward: e.target.value })} className={inputClass}>
                  <option value="">{englishMenuTitleCase("Select ward...")}</option>
                  {WARDS.map((w) => (
                    <option key={w} value={w}>
                      {englishMenuTitleCase(w)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Person Name <span className="text-red-500">*</span></label>
                <input type="text" required value={formData.person_name} onChange={(e) => patchForm({ person_name: e.target.value })} className={inputClass} />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Calling / Office <span className="text-red-500">*</span></label>
                <input type="text" required value={formData.calling_name} onChange={(e) => patchForm({ calling_name: e.target.value })} className={inputClass} />
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Organization</label>
              <select value={formData.organization} onChange={(e) => patchForm({ organization: e.target.value })} className={inputClass}>
                <option value="">{englishMenuTitleCase("Select...")}</option>
                {ORGANIZATIONS.map((org) => (
                  <option key={org} value={org}>
                    {englishMenuTitleCase(org)}
                  </option>
                ))}
              </select>
            </div>

            {/* Workflow Steps */}
            <div className="border-t pt-4">
              <h3 className="text-sm font-semibold text-gray-900 mb-3">Calling Workflow ({steps.length} Steps)</h3>
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
                  <label className="flex items-center space-x-2">
                    <input type="checkbox" checked={formData.presidency_approval} onChange={(e) => patchForm({ presidency_approval: e.target.checked, presidency_approval_date: e.target.checked && !formData.presidency_approval_date ? localToday() : formData.presidency_approval_date })} className="h-4 w-4 text-indigo-600 border-gray-300 rounded" />
                    <span className="text-sm text-gray-700">1. SP Considered</span>
                  </label>
                  <div>
                    <label className="block text-xs text-gray-500 mb-1">Date</label>
                    <input type="date" value={formData.presidency_approval_date} onChange={(e) => patchForm({ presidency_approval_date: e.target.value })} className={inputClass} />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
                  <label className="flex items-center space-x-2">
                    <input type="checkbox" checked={formData.bishop_approval} onChange={(e) => patchForm({ bishop_approval: e.target.checked, bishop_approval_date: e.target.checked && !formData.bishop_approval_date ? localToday() : formData.bishop_approval_date })} className="h-4 w-4 text-indigo-600 border-gray-300 rounded" />
                    <span className="text-sm text-gray-700">2. Bishop Approved</span>
                  </label>
                  <div>
                    <label className="block text-xs text-gray-500 mb-1">Date</label>
                    <input type="date" value={formData.bishop_approval_date} onChange={(e) => patchForm({ bishop_approval_date: e.target.value })} className={inputClass} />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
                  <label className="flex items-center space-x-2">
                    <input type="checkbox" checked={formData.high_council_approval} onChange={(e) => patchForm({ high_council_approval: e.target.checked, high_council_approval_date: e.target.checked && !formData.high_council_approval_date ? localToday() : formData.high_council_approval_date })} className="h-4 w-4 text-indigo-600 border-gray-300 rounded" />
                    <span className="text-sm text-gray-700">3. HC Sustained</span>
                  </label>
                  <div>
                    <label className="block text-xs text-gray-500 mb-1">Date</label>
                    <input type="date" value={formData.high_council_approval_date} onChange={(e) => patchForm({ high_council_approval_date: e.target.value })} className={inputClass} />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
                  <label className="flex items-center space-x-2">
                    {/* The tracker goes by the sustained date, so the box and the date always agree. */}
                    <input type="checkbox" checked={Boolean(formData.sustained_date)} onChange={(e) => patchForm(e.target.checked ? { ward_sustained: true, sustained_date: formData.sustained_date || localToday() } : { ward_sustained: false, sustained_date: "" })} className="h-4 w-4 text-indigo-600 border-gray-300 rounded" />
                    <span className="text-sm text-gray-700">4. Ward / Stake Sustained</span>
                  </label>
                  <div>
                    <label className="block text-xs text-gray-500 mb-1">Sustained Date</label>
                    <input type="date" value={formData.sustained_date} onChange={(e) => patchForm({ sustained_date: e.target.value, ward_sustained: Boolean(e.target.value) })} className={inputClass} />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
                  <label className="flex items-center space-x-2">
                    <input type="checkbox" checked={formData.calling_extended} onChange={(e) => patchForm({ calling_extended: e.target.checked, extended_date: e.target.checked && !formData.extended_date ? localToday() : formData.extended_date })} className="h-4 w-4 text-indigo-600 border-gray-300 rounded" />
                    <span className="text-sm text-gray-700">5. Calling Extended</span>
                  </label>
                  <div>
                    <label className="block text-xs text-gray-500 mb-1">Extended Date</label>
                    <input type="date" value={formData.extended_date} onChange={(e) => patchForm({ extended_date: e.target.value })} className={inputClass} />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
                  <div>
                    <label className="block text-xs text-gray-500 mb-1">6. Set Apart Date</label>
                    <input type="date" value={formData.set_apart_date} onChange={(e) => patchForm({ set_apart_date: e.target.value })} className={inputClass} />
                  </div>
                  <div>
                    <label className="block text-xs text-gray-500 mb-1">Released Date</label>
                    <input type="date" value={formData.released_date} onChange={(e) => patchForm({ released_date: e.target.value })} className={inputClass} />
                  </div>
                </div>
                {needsLcrStep(formData.type) ? (
                  <div>
                    <label className="flex min-h-[44px] items-center space-x-2 sm:min-h-0">
                      <input type="checkbox" checked={formData.updated_in_lcr} onChange={(e) => patchForm({ updated_in_lcr: e.target.checked })} className="h-4 w-4 text-indigo-600 border-gray-300 rounded" />
                      <span className="text-sm text-gray-700">7. Entered in LCR by the clerk</span>
                    </label>
                    <p className="text-xs text-gray-500">
                      After the setting apart, the card waits in the &ldquo;Enter in LCR&rdquo; list until this is checked. Then it is completed.
                    </p>
                  </div>
                ) : (
                  <p className="text-xs text-gray-500">
                    Assignments are not recorded in LCR, so there is no LCR step. This one is completed once it has a set apart date.
                  </p>
                )}
              </div>
            </div>

            {/* Handbook Authority — Extend & Set Apart */}
            {(() => {
              const auth = getAuthority(formData.calling_name, formData.organization)
              return (
                <div className="border-t pt-4">
                  <h3 className="text-sm font-semibold text-gray-900 mb-1">Authority to Extend & Set Apart</h3>
                  <p className="text-xs text-gray-500 mb-4">Per General Handbook 30.8. Authority level is auto-selected based on the calling.</p>

                  <div className="space-y-4">
                    {/* Extend */}
                    <div className="p-4 bg-blue-50 border border-blue-200 rounded-lg">
                      <h4 className="text-sm font-medium text-blue-900 mb-3">Who Extends the Calling</h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-medium text-blue-800 mb-1">Authority Level (Handbook)</label>
                          <select
                            value={formData.extend_authority || auth.extend}
                            onChange={(e) => patchForm({ extend_authority: e.target.value })}
                            className={inputClass}
                          >
                            <option value={auth.extend}>
                              {englishMenuTitleCase(auth.extend)} ({englishMenuTitleCase("recommended")})
                            </option>
                            {AUTHORITY_LEVELS.filter((a) => a !== auth.extend).map((a) => (
                              <option key={a} value={a}>
                                {englishMenuTitleCase(a)}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-blue-800 mb-1">Person Assigned to Extend</label>
                          <input
                            type="text"
                            value={formData.assigned_to_extend}
                            onChange={(e) => patchForm({ assigned_to_extend: e.target.value })}
                            className={inputClass}
                            placeholder="Enter name"
                          />
                          <p className="mt-1 text-xs text-blue-800/80">
                            Shown as this card&apos;s owner on the tracker while it waits for ward or stake sustaining.
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Set Apart */}
                    <div className="p-4 bg-green-50 border border-green-200 rounded-lg">
                      <h4 className="text-sm font-medium text-green-900 mb-3">Who Sets Apart</h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-medium text-green-800 mb-1">Authority Level (Handbook)</label>
                          <select
                            value={formData.set_apart_authority || auth.setApart}
                            onChange={(e) => patchForm({ set_apart_authority: e.target.value })}
                            className={inputClass}
                          >
                            <option value={auth.setApart}>
                              {englishMenuTitleCase(auth.setApart)} ({englishMenuTitleCase("recommended")})
                            </option>
                            {AUTHORITY_LEVELS.filter((a) => a !== auth.setApart).map((a) => (
                              <option key={a} value={a}>
                                {englishMenuTitleCase(a)}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-green-800 mb-1">Person Who Set Apart</label>
                          <input
                            type="text"
                            value={formData.set_apart_by}
                            onChange={(e) => patchForm({ set_apart_by: e.target.value })}
                            className={inputClass}
                            placeholder="Enter name"
                          />
                          <p className="mt-1 text-xs text-green-800/80">
                            Shown as this card&apos;s owner on the tracker while it waits to be set apart.
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )
            })()}

            {/* Compliance */}
            <div className="border-t pt-4">
              <h3 className="text-sm font-semibold text-gray-900 mb-3">Compliance & Records</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[
                  { key: "previous_release_verified", label: "Previous release verified" },
                  { key: "ratified_in_stake_conference", label: "Ratified in stake conference" },
                  { key: "protecting_children_training_complete", label: "Protecting Children training" },
                  { key: "stake_training_complete", label: "Stake training complete" },
                ].map(({ key, label }) => (
                  <label key={key} className="flex items-center space-x-2">
                    <input type="checkbox" checked={(formData as any)[key]} onChange={(e) => patchForm({ [key]: e.target.checked })} className="h-4 w-4 text-indigo-600 border-gray-300 rounded" />
                    <span className="text-sm text-gray-700">{label}</span>
                  </label>
                ))}
              </div>
            </div>

            {/* Notes */}
            <div className="border-t pt-4">
              <label className="block text-sm font-medium text-gray-700 mb-1">Notes</label>
              <textarea rows={3} value={formData.notes} onChange={(e) => patchForm({ notes: e.target.value })} className={inputClass} />
            </div>

            <div className="flex space-x-4 pt-4">
              <Button type="submit" disabled={saving}>{saving ? "Saving..." : "Save Changes"}</Button>
              <Button type="button" variant="outline" onClick={() => router.push(returnTo || "/modules/leadership")} disabled={saving}>Cancel</Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
