"use client"

import { useEffect, useMemo, useState } from "react"
import type { SupabaseClient } from "@supabase/supabase-js"
import { Button } from "@/components/ui/button"
import { Loader2 } from "lucide-react"
import {
  CADENCE_CHOICES,
  CADENCE_TABLE,
  cadenceLabel,
  personNameKey,
  rosterGroupForCalling,
  type CadenceRow,
  type RosterGroup,
} from "@/lib/interviews/cadence"
import type { PresidencyMember } from "@/lib/interviews/stake-context"

const inputClass =
  "w-full min-h-[44px] sm:min-h-[36px] px-3 py-2 border border-gray-300 rounded-md shadow-sm bg-white text-gray-900 focus:outline-none focus:ring-indigo-500 focus:border-indigo-500 text-base sm:text-sm"

/** "Use each high councilor's assigned presidency member." */
const ASSIGNED = "__assigned__"

interface Proposal {
  key: string
  group: RosterGroup
  person_name: string
  calling_label: string
  /** Presidency member already assigned to this person on the roster, if any. */
  assigned_interviewer: string | null
  alreadyOnList: boolean
}

const GROUPS: { group: RosterGroup; title: string; defaultMonths: number }[] = [
  { group: "bishop", title: "Bishops", defaultMonths: 3 },
  { group: "high_council", title: "High councilors", defaultMonths: 6 },
  { group: "organization_president", title: "Stake organization presidents", defaultMonths: 6 },
]

function wardNumber(ward: string): number {
  const n = parseInt(ward, 10)
  return Number.isFinite(n) ? n : 9999
}

function wardLabel(ward: string | null | undefined): string {
  const w = String(ward ?? "").trim()
  if (!w || w.toLowerCase() === "stake") return ""
  return /ward|branch/i.test(w) ? w : `${w} Ward`
}

/**
 * "Add from the stake roster": proposes bishops, high councilors and stake
 * organization presidents from the roster the app already keeps, with a
 * checkbox for each. People already on the list are skipped.
 */
export function AddFromRoster(props: {
  supabase: SupabaseClient
  stakeId: string
  existing: CadenceRow[]
  presidency: PresidencyMember[]
  onAdded: (message: string) => void
  onCancel: () => void
}) {
  const { supabase, stakeId, existing, presidency, onAdded, onCancel } = props

  const [loading, setLoading] = useState(true)
  const [proposals, setProposals] = useState<Proposal[]>([])
  const [wardsWithoutBishop, setWardsWithoutBishop] = useState<string[]>([])
  const [bishopNames, setBishopNames] = useState<Record<string, string>>({})
  const [checked, setChecked] = useState<Record<string, boolean>>({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const stakePresident = presidency.find((p) => p.office === "stake_president")?.name ?? ""
  const [months, setMonths] = useState<Record<RosterGroup, number>>({
    bishop: 3,
    high_council: 6,
    organization_president: 6,
  })
  const [meetsWith, setMeetsWith] = useState<Record<RosterGroup, string>>({
    bishop: stakePresident,
    high_council: ASSIGNED,
    organization_president: "",
  })

  const activeKeys = useMemo(
    () => new Set(existing.filter((r) => r.active).map((r) => personNameKey(r.person_name))),
    [existing]
  )

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const [holders, councilors, tracker] = await Promise.all([
        supabase
          .from("stake_calling_holders")
          .select("calling_name, person_name, ward")
          .eq("stake_id", stakeId)
          .eq("status", "active"),
        supabase
          .from("high_council_members")
          .select("member_name, presidency_oversight, display_order")
          .eq("stake_id", stakeId)
          .eq("status", "active")
          .order("display_order"),
        supabase
          .from("callings")
          .select("calling_name, person_name, ward")
          .eq("stake_id", stakeId)
          .eq("status", "active"),
      ])
      if (cancelled) return

      const found = new Map<string, Proposal>()
      const add = (
        group: RosterGroup,
        personName: string | null | undefined,
        callingLabel: string,
        assigned: string | null
      ) => {
        const name = String(personName ?? "").trim().replace(/\s+/g, " ")
        const key = personNameKey(name)
        if (!name || !key || found.has(key)) return
        found.set(key, {
          key,
          group,
          person_name: name.slice(0, 120),
          calling_label: callingLabel.slice(0, 120),
          assigned_interviewer: assigned,
          alreadyOnList: activeKeys.has(key),
        })
      }

      for (const hc of councilors.data ?? []) {
        add(
          "high_council",
          hc.member_name as string,
          "High Councilor",
          String(hc.presidency_oversight ?? "").trim() || null
        )
      }
      const hasCouncilList = (councilors.data ?? []).length > 0

      const wardsSeen = new Set<string>()
      const wardsWithBishop = new Set<string>()
      for (const row of [...(holders.data ?? []), ...(tracker.data ?? [])]) {
        const ward = String(row.ward ?? "").trim()
        if (ward && ward.toLowerCase() !== "stake") wardsSeen.add(ward)
        const group = rosterGroupForCalling(row.calling_name as string)
        if (!group) continue
        // The high council list is the better source when it has names.
        if (group === "high_council" && hasCouncilList) continue
        const calling = String(row.calling_name ?? "").trim()
        if (group === "bishop") {
          if (ward) wardsWithBishop.add(ward)
          add(group, row.person_name as string, wardLabel(ward) ? `Bishop, ${wardLabel(ward)}` : calling, null)
        } else {
          add(group, row.person_name as string, calling, null)
        }
      }

      const list = [...found.values()]
      setProposals(list)
      setChecked(Object.fromEntries(list.map((p) => [p.key, !p.alreadyOnList])))
      setWardsWithoutBishop(
        [...wardsSeen].filter((w) => !wardsWithBishop.has(w)).sort((a, b) => wardNumber(a) - wardNumber(b))
      )
      setLoading(false)
    })().catch((err) => {
      console.error("Add from roster:", err)
      if (!cancelled) {
        setError("Could not read the stake roster. Please try again.")
        setLoading(false)
      }
    })
    return () => {
      cancelled = true
    }
    // Loaded once when opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const interviewerChoices = (group: RosterGroup) => {
    const names = presidency.map((p) => p.name)
    return group === "high_council" ? [ASSIGNED, ...names] : names
  }

  const typedBishops = wardsWithoutBishop
    .map((ward) => ({ ward, name: (bishopNames[ward] ?? "").trim().replace(/\s+/g, " ") }))
    .filter((b) => b.name.length > 0)

  const selected = proposals.filter((p) => checked[p.key] && !p.alreadyOnList)
  const totalToAdd = selected.length + typedBishops.length

  const submit = async () => {
    setError(null)
    setSaving(true)
    try {
      type NewRow = {
        person_name: string
        calling_label: string
        cadence_months: number
        interviewer_name: string | null
      }
      const wanted: NewRow[] = []
      const seen = new Set<string>()
      const skipped: string[] = []

      for (const p of selected) {
        const choice = meetsWith[p.group]
        const interviewer = choice === ASSIGNED ? p.assigned_interviewer : choice || null
        seen.add(p.key)
        wanted.push({
          person_name: p.person_name,
          calling_label: p.calling_label,
          cadence_months: months[p.group],
          interviewer_name: interviewer ? interviewer.slice(0, 120) : null,
        })
      }
      for (const b of typedBishops) {
        const key = personNameKey(b.name)
        if (!key) continue
        if (activeKeys.has(key) || seen.has(key)) {
          skipped.push(b.name)
          continue
        }
        seen.add(key)
        wanted.push({
          person_name: b.name.slice(0, 120),
          calling_label: `Bishop, ${wardLabel(b.ward)}`,
          cadence_months: months.bishop,
          interviewer_name: meetsWith.bishop || null,
        })
      }

      // Someone removed earlier comes back with their last-met date, instead of being added twice.
      const removedByKey = new Map(
        existing.filter((r) => !r.active).map((r) => [personNameKey(r.person_name), r])
      )
      const inserts: (NewRow & { stake_id: string })[] = []
      let added = 0
      for (const row of wanted) {
        const removed = removedByKey.get(personNameKey(row.person_name))
        if (removed) {
          const { error: updateError } = await supabase
            .from(CADENCE_TABLE)
            .update({ ...row, active: true })
            .eq("id", removed.id)
          if (updateError) throw updateError
          added += 1
        } else {
          inserts.push({ ...row, stake_id: stakeId })
        }
      }
      if (inserts.length > 0) {
        const { error: insertError } = await supabase.from(CADENCE_TABLE).insert(inserts)
        if (insertError) throw insertError
        added += inserts.length
      }

      const parts = [`Added ${added} ${added === 1 ? "person" : "people"} to the list.`]
      if (skipped.length > 0) parts.push(`Already on the list, so skipped: ${skipped.join(", ")}.`)
      onAdded(parts.join(" "))
    } catch (err) {
      console.error("Add from roster:", err)
      setError("Could not add these people. Please try again.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="rounded-lg border border-indigo-200 bg-indigo-50/60 p-4 space-y-4">
      <div>
        <h3 className="text-base font-semibold text-gray-900">Add from the stake roster</h3>
        <p className="mt-1 text-sm text-gray-600">
          Check the leaders the presidency meets with regularly. Anyone already on the list is skipped.
        </p>
      </div>

      {loading ? (
        <p className="flex items-center gap-2 py-4 text-sm text-gray-600">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Reading the stake roster…
        </p>
      ) : (
        <>
          {GROUPS.map(({ group, title }) => {
            const people = proposals.filter((p) => p.group === group)
            const selectable = people.filter((p) => !p.alreadyOnList)
            const allChecked = selectable.length > 0 && selectable.every((p) => checked[p.key])
            const showWardInputs = group === "bishop" && wardsWithoutBishop.length > 0
            return (
              <section key={group} className="rounded-lg border border-gray-200 bg-white p-3 sm:p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold text-gray-900">
                    {title}
                    {people.length > 0 ? (
                      <span className="ml-1.5 font-normal text-gray-500">({people.length})</span>
                    ) : null}
                  </h4>
                  {selectable.length > 1 ? (
                    <button
                      type="button"
                      className="min-h-[44px] px-2 text-sm font-medium text-indigo-600 hover:text-indigo-800 sm:min-h-0"
                      onClick={() =>
                        setChecked((prev) => ({
                          ...prev,
                          ...Object.fromEntries(selectable.map((p) => [p.key, !allChecked])),
                        }))
                      }
                    >
                      {allChecked ? "Uncheck all" : "Check all"}
                    </button>
                  ) : null}
                </div>

                <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block text-xs font-medium text-gray-600">
                    How often
                    <select
                      className={`${inputClass} mt-1`}
                      value={months[group]}
                      onChange={(e) => setMonths((prev) => ({ ...prev, [group]: Number(e.target.value) }))}
                    >
                      {CADENCE_CHOICES.map((m) => (
                        <option key={m} value={m}>
                          {cadenceLabel(m)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block text-xs font-medium text-gray-600">
                    Meets with
                    <select
                      className={`${inputClass} mt-1`}
                      value={meetsWith[group]}
                      onChange={(e) => setMeetsWith((prev) => ({ ...prev, [group]: e.target.value }))}
                    >
                      <option value="">Not set</option>
                      {interviewerChoices(group).map((choice) => (
                        <option key={choice} value={choice}>
                          {choice === ASSIGNED ? "Their assigned presidency member" : choice}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                {people.length === 0 && !showWardInputs ? (
                  <p className="mt-3 text-sm text-gray-500">Nobody with this calling is on the stake roster.</p>
                ) : null}

                {people.length > 0 ? (
                  <ul className="mt-3 divide-y divide-gray-100">
                    {people.map((p) => (
                      <li key={p.key}>
                        <label
                          className={`flex min-h-[44px] items-center gap-3 py-2 ${
                            p.alreadyOnList ? "opacity-60" : "cursor-pointer"
                          }`}
                        >
                          <input
                            type="checkbox"
                            className="h-5 w-5 shrink-0 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                            checked={p.alreadyOnList ? false : Boolean(checked[p.key])}
                            disabled={p.alreadyOnList}
                            onChange={(e) => setChecked((prev) => ({ ...prev, [p.key]: e.target.checked }))}
                          />
                          <span className="min-w-0">
                            <span className="block text-sm font-medium text-gray-900 break-words">
                              {p.person_name}
                            </span>
                            <span className="block text-xs text-gray-500 break-words">
                              {p.alreadyOnList
                                ? "Already on the list"
                                : group === "high_council" && p.assigned_interviewer
                                  ? `${p.calling_label} · ${p.assigned_interviewer}`
                                  : p.calling_label}
                            </span>
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                ) : null}

                {showWardInputs ? (
                  <div className="mt-3">
                    <p className="text-sm text-gray-600">
                      {people.length === 0
                        ? "The stake roster does not list bishops. Type each bishop's name to add him; leave a ward empty to skip it."
                        : "No bishop is listed for these wards. Type a name to add him; leave a ward empty to skip it."}
                    </p>
                    <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {wardsWithoutBishop.map((ward) => (
                        <label key={ward} className="block text-xs font-medium text-gray-600">
                          {wardLabel(ward)}
                          <input
                            type="text"
                            maxLength={120}
                            autoComplete="off"
                            placeholder="Bishop's full name"
                            className={`${inputClass} mt-1`}
                            value={bishopNames[ward] ?? ""}
                            onChange={(e) => setBishopNames((prev) => ({ ...prev, [ward]: e.target.value }))}
                          />
                        </label>
                      ))}
                    </div>
                  </div>
                ) : null}
              </section>
            )
          })}
        </>
      )}

      {error ? (
        <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {error}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          className="min-h-[44px] sm:min-h-0"
          disabled={loading || saving || totalToAdd === 0}
          onClick={() => void submit()}
        >
          {saving ? "Adding…" : totalToAdd === 0 ? "Add to the list" : `Add ${totalToAdd} to the list`}
        </Button>
        <Button
          type="button"
          variant="outline"
          className="min-h-[44px] sm:min-h-0"
          disabled={saving}
          onClick={onCancel}
        >
          Cancel
        </Button>
      </div>
    </div>
  )
}
