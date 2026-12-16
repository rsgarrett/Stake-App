"use client"

import { useState, useEffect, useCallback, useMemo } from "react"
import { useSearchParams } from "next/navigation"
import { createClient } from "@/lib/supabase/client"
import { safeQuery } from "@/lib/utils/safe-query"
import { buttonVariants } from "@/components/ui/button"
import { clearAgendaReturn, getAgendaReturn } from "@/lib/navigation/agenda-return"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import Link from "next/link"
import {
  Plus,
  Edit,
  Check,
  CheckCircle2,
  ChevronRight,
  ChevronLeft,
  Search,
  Trash2,
  ArrowLeft,
  FileText,
  User,
} from "lucide-react"
import { BishopRecommendShareCard } from "@/components/leadership/bishop-recommend-share-card"
import { OwnerPicker } from "@/components/leadership/owner-picker"
import { StageAgeBadge } from "@/components/leadership/stage-age-badge"
import { useLiveRows } from "@/lib/live/use-live-rows"
import { useAgendaPeople } from "@/lib/meetings/use-agenda-people"
import { samePersonName } from "@/lib/settings/calling-office-map"
import { TRACKER_OPTIONAL_COLUMNS, writeWithOptionalColumns } from "@/lib/callings/optional-columns"
import {
  STAGE,
  STAGE_AGE_OVERDUE_DAYS,
  STAGE_AGE_WARN_DAYS,
  TRACKER_STAGES,
  advanceUpdates,
  detectTrackerColumns,
  getStage,
  ownerForStage,
  revertUpdates,
  withStageTracking,
} from "@/lib/callings/tracker-stages"

interface Calling {
  id: string
  type: "Calling" | "Release" | "Assignment" | "MP" | null
  person_name: string
  ward: string | null
  calling_name: string
  organization: string | null
  bishop_approval: boolean
  presidency_approval: boolean
  high_council_approval: boolean
  calling_extended: boolean
  previous_release_verified: boolean
  replaces_person_name: string | null
  sustained_date: string | null
  set_apart_date: string | null
  updated_in_lcr: boolean
  assigned_to_extend?: string | null
  set_apart_by?: string | null
  status: "active" | "released" | "pending"
  created_at: string
  updated_at?: string | null
  /** Added by migration 089; absent until it has been run. */
  owner_name?: string | null
  /** Added by migration 089; absent until it has been run. */
  stage_entered_at?: string | null
}

/** Colors for each list, in the same order as TRACKER_STAGES. */
const STAGE_STYLES = [
  { color: "bg-blue-500", light: "bg-blue-50 border-blue-200", badge: "bg-blue-100 text-blue-700" },
  { color: "bg-purple-500", light: "bg-purple-50 border-purple-200", badge: "bg-purple-100 text-purple-700" },
  { color: "bg-indigo-500", light: "bg-indigo-50 border-indigo-200", badge: "bg-indigo-100 text-indigo-700" },
  { color: "bg-teal-500", light: "bg-teal-50 border-teal-200", badge: "bg-teal-100 text-teal-700" },
  { color: "bg-amber-500", light: "bg-amber-50 border-amber-200", badge: "bg-amber-100 text-amber-700" },
  { color: "bg-slate-500", light: "bg-slate-50 border-slate-200", badge: "bg-slate-200 text-slate-700" },
  { color: "bg-green-500", light: "bg-green-50 border-green-200", badge: "bg-green-100 text-green-700" },
]

const STAGES = TRACKER_STAGES.map((stage, i) => ({ ...stage, ...STAGE_STYLES[i] }))

/** Small tag on cards that are not ordinary callings. */
const TYPE_TAGS: Record<string, string> = {
  Release: "Release",
  Assignment: "Assignment",
  MP: "Ordination",
}

const OWNER_ALL = "all"
const OWNER_MINE = "mine"
const OWNER_NONE = "none"

export default function LeadershipPage() {
  const searchParams = useSearchParams()
  const returnFromQuery = searchParams.get("returnTo")
  const [storedReturn, setStoredReturn] = useState<string | null>(null)
  const returnTo = returnFromQuery || storedReturn
  const returnQuery = returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : ""
  const [callings, setCallings] = useState<Calling[]>([])
  const [loading, setLoading] = useState(true)
  const liveCallings = useLiveRows<Calling>({
    table: "callings",
    enabled: !loading,
    setRows: setCallings,
    order: { column: "created_at", ascending: false },
  })
  const [searchTerm, setSearchTerm] = useState("")
  const [ownerFilter, setOwnerFilter] = useState<string>(OWNER_ALL)
  const [myNames, setMyNames] = useState<string[]>([])
  const { people } = useAgendaPeople()
  const supabase = createClient()

  const load = useCallback(async () => {
    const { data } = await safeQuery(
      supabase.from("callings").select("*").order("created_at", { ascending: false })
    )
    setCallings(data || [])
    setLoading(false)
  }, [supabase])

  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (returnFromQuery) {
      setStoredReturn(returnFromQuery)
      return
    }
    setStoredReturn(getAgendaReturn())
  }, [returnFromQuery])

  // Names the signed-in person may appear under as a card owner ("My cards").
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser()
        if (!user) return
        const names: string[] = []
        const { data: profile } = await supabase.from("users").select("full_name").eq("id", user.id).maybeSingle()
        if (profile?.full_name) names.push(profile.full_name)
        const { data: seats } = await supabase
          .from("stake_permission_roster")
          .select("person_name")
          .eq("assigned_user_id", user.id)
        for (const seat of seats ?? []) {
          if (seat.person_name) names.push(seat.person_name)
        }
        if (!cancelled) setMyNames(names)
      } catch {
        // "My cards" is simply not offered when the name cannot be read.
      }
    })()
    return () => {
      cancelled = true
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Owner and days-in-list columns arrive with migration 089. Until then the
  // board works as before: no owner control, and nothing new is written.
  const columns = useMemo(() => detectTrackerColumns(callings), [callings])

  const ownerOptions = useMemo(() => people.map((p) => ({ name: p.name, role: p.role })), [people])
  /** The clerk is the usual owner of "Enter in LCR" unless someone else is picked. */
  const lcrOwner = useMemo(() => people.find((p) => /^stake clerk$/i.test(p.role))?.name ?? "", [people])

  const ownerOf = useCallback(
    (c: Calling) => ownerForStage(c, getStage(c), { lcrOwner }),
    [lcrOwner]
  )

  const updateCalling = async (id: string, updates: Record<string, unknown>) => {
    try {
      const row = callings.find((c) => c.id === id)
      // A card that moves to another list gets a fresh "entered this list" time.
      const tracked = row ? withStageTracking(row, updates, columns) : updates
      await writeWithOptionalColumns(tracked, TRACKER_OPTIONAL_COLUMNS, (values) => liveCallings.patch(id, values))
      return true
    } catch (err) {
      alert("Error: " + (err instanceof Error ? err.message : String(err)))
      return false
    }
  }

  /** Record that the person being replaced has been released from the calling. */
  const markReleaseVerified = async (c: Calling) => {
    if (!c.replaces_person_name) return
    if (!confirm(`Confirm ${c.replaces_person_name} has been released from ${c.calling_name}?`)) return
    await updateCalling(c.id, { previous_release_verified: true })
  }

  const advance = async (c: Calling) => {
    const s = getStage(c)
    const updates = advanceUpdates(c)
    if (!updates) return

    // Release-before-calling guard: when this calling replaces someone, their
    // release must be recorded before leaving HC Sustained (before Ward / Stake
    // Sustained), so two people never hold the same calling or permission seat.
    if (s >= STAGE.HC && s <= STAGE.SET_APART && c.replaces_person_name && !c.previous_release_verified) {
      const nextStep =
        s === STAGE.HC ? "ward / stake sustained" : s === STAGE.WARD ? "set apart" : "recorded as set apart"
      const ok = confirm(
        `${c.replaces_person_name} has not been recorded as released yet.\n\n` +
          `The release should happen before ${c.person_name} is ${nextStep}, ` +
          `so two people never hold the same calling or seat.\n\n` +
          `OK — the release has happened; record it and continue.\n` +
          `Cancel — hold this calling until the release is completed.`
      )
      if (!ok) return
      updates.previous_release_verified = true
    }

    const success = await updateCalling(c.id, updates)

    // Being set apart is what makes the person the holder of the calling: the
    // roster, seat and sign-in sync runs here, not when the clerk enters it in LCR.
    if (success && s === STAGE.SET_APART) {
      try {
        const res = await fetch("/api/callings/sync-role", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ callingId: c.id }),
        })
        const result = await res.json()
        if (result.claimUrl && typeof result.claimUrl === "string") {
          try {
            await navigator.clipboard.writeText(result.claimUrl)
          } catch {
            // Clipboard may be blocked; still show the link in the alert.
          }
          alert(
            "Permissions updated — first-time claim link ready (also copied to clipboard if allowed):\n\n" +
              result.claimUrl +
              "\n\nSend this link to " +
              c.person_name +
              ". They choose their own email and password. It works once and expires in 14 days.\n\n" +
              (result.results?.length ? result.results.join("\n") : "")
          )
        } else if (result.results && result.results.length > 0) {
          alert("Permissions updated:\n\n" + result.results.join("\n"))
        }
      } catch {
        // Permission sync is best-effort; don't block the advance
      }
    }
  }

  const revert = async (c: Calling) => {
    const updates = revertUpdates(c)
    if (!updates) return
    if (getStage(c) === STAGE.LCR) {
      const ok = confirm(
        `Move ${c.person_name} back to Set Apart?\n\n` +
          `This clears the set-apart date. It does not undo the roster and sign-in changes ` +
          `that were made when the setting apart was recorded.`
      )
      if (!ok) return
    }
    await updateCalling(c.id, updates)
  }

  const setOwner = async (c: Calling, name: string | null) => {
    await updateCalling(c.id, { [ownerOf(c).field]: name })
  }

  const deleteCalling = async (c: Calling) => {
    if (!confirm(`Remove ${c.person_name} — ${c.calling_name}?`)) return
    try {
      await liveCallings.remove(c.id)
    } catch (err) {
      alert("Error: " + (err instanceof Error ? err.message : String(err)))
    }
  }

  const active = callings.filter((c) => {
    if (c.status === "released") return false
    if (!searchTerm) return true
    const t = searchTerm.toLowerCase()
    return c.person_name.toLowerCase().includes(t) || c.calling_name.toLowerCase().includes(t) || (c.ward || "").toLowerCase().includes(t)
  })

  // Owners shown in the filter: everyone who currently has a card on the board.
  const boardOwners = useMemo(() => {
    const names = new Map<string, string>()
    for (const c of callings) {
      if (c.status === "released" || getStage(c) >= STAGE.DONE) continue
      const name = ownerOf(c).name
      if (name && !names.has(name.toLowerCase())) names.set(name.toLowerCase(), name)
    }
    return [...names.values()].sort((a, b) => a.localeCompare(b))
  }, [callings, ownerOf])

  // A chosen owner who no longer has any card (their last card moved on) falls back to everyone,
  // so the board never looks empty while the dropdown reads "Everyone's cards".
  const activeOwnerFilter =
    ownerFilter === OWNER_ALL ||
    ownerFilter === OWNER_NONE ||
    (ownerFilter === OWNER_MINE && myNames.length > 0) ||
    boardOwners.includes(ownerFilter)
      ? ownerFilter
      : OWNER_ALL
  const filteringByOwner = columns.ownerName && activeOwnerFilter !== OWNER_ALL
  const onBoard = active.filter((c) => {
    if (!filteringByOwner) return true
    const name = ownerOf(c).name
    if (activeOwnerFilter === OWNER_NONE) return !name
    if (activeOwnerFilter === OWNER_MINE) return myNames.some((mine) => samePersonName(mine, name))
    return name.toLowerCase() === activeOwnerFilter.toLowerCase()
  })

  if (loading) return <div className="p-6 text-center py-12 text-gray-500">Loading...</div>

  return (
    <div className="p-4 sm:p-6">
      {returnTo ? (
        <div className="mb-4 flex flex-col gap-3 rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-indigo-900">
            Opened from a meeting agenda — return when you&apos;re done reviewing callings.
          </p>
          <Link
            href={returnTo}
            onClick={() => clearAgendaReturn()}
            className={`${buttonVariants({ size: "sm" })} shrink-0 self-start sm:self-auto`}
          >
            <ArrowLeft className="h-4 w-4 mr-2" />
            Back to agenda
          </Link>
        </div>
      ) : null}
      <div className="mb-4 sm:mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900">Calling Tracker</h1>
          <p className="mt-1 text-sm sm:text-base text-gray-600">Manage callings through each stage of the process</p>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0 self-start sm:self-auto">
          <Link
            href="/modules/leadership/business-sheet"
            className={buttonVariants({ variant: "outline", className: "h-11 sm:h-10" })}
          >
            <FileText className="h-4 w-4 mr-2" />Sunday business sheet
          </Link>
          <Link
            href="/modules/leadership/calling-roster"
            className={buttonVariants({ variant: "outline", className: "h-11 sm:h-10" })}
          >
            Calling roster
          </Link>
          <Link href={`/modules/leadership/recommend${returnQuery}`} className={buttonVariants({ className: "h-11 sm:h-10" })}>
            <Plus className="h-4 w-4 mr-2" />Submit Name
          </Link>
        </div>
      </div>

      <div className="mb-5">
        <BishopRecommendShareCard />
      </div>

      <div className="mb-2 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <div className="relative w-full sm:max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
          <input
            type="text"
            placeholder="Search..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>
        {columns.ownerName ? (
          <div className="flex min-w-0 items-center gap-2">
            <label className="flex min-w-0 flex-1 items-center gap-2 text-sm text-gray-600 sm:flex-none">
              <User className="h-4 w-4 shrink-0 text-gray-400" aria-hidden />
              <span className="sr-only">Show cards owned by</span>
              <select
                value={activeOwnerFilter}
                onChange={(e) => setOwnerFilter(e.target.value)}
                className="min-h-[44px] w-full min-w-0 rounded-md border border-gray-300 bg-white px-3 text-base text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 sm:w-auto sm:max-w-[16rem] sm:text-sm"
              >
                <option value={OWNER_ALL}>Everyone&apos;s cards</option>
                {myNames.length > 0 ? <option value={OWNER_MINE}>My cards</option> : null}
                {boardOwners.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
                <option value={OWNER_NONE}>No owner yet</option>
              </select>
            </label>
            {filteringByOwner ? (
              <button
                type="button"
                onClick={() => setOwnerFilter(OWNER_ALL)}
                className="tap-target shrink-0 rounded-md px-2 text-sm font-medium text-indigo-600 hover:bg-indigo-50 hover:text-indigo-800"
              >
                Show all
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
      <p className="mb-5 text-xs text-gray-500">
        Each card shows how long it has waited in its list: amber after {STAGE_AGE_WARN_DAYS} days, red after{" "}
        {STAGE_AGE_OVERDUE_DAYS}.
        {columns.ownerName
          ? " Pick an owner on a card to show who has the next step."
          : callings.length > 0
            ? " Card owners and exact waiting times will appear once the one-time database update for the tracker has been run in Supabase."
            : ""}
      </p>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {STAGES.filter((_, si) => si < STAGE.DONE).map((stage, si) => {
          const items = onBoard.filter((c) => getStage(c) === si)
          return (
            <Card key={stage.key} className={`border ${stage.light}`}>
              <div className={`${stage.color} h-1.5 rounded-t-lg`} />
              <CardHeader className="pb-2 pt-3">
                <CardTitle className="text-sm font-semibold flex items-center justify-between">
                  {stage.label}
                  <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${stage.badge}`}>{items.length}</span>
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-0">
                {items.length === 0 ? (
                  si === STAGE.SP && !filteringByOwner ? (
                    <Link
                      href={`/modules/leadership/recommend${returnQuery}`}
                      className="flex items-center justify-center gap-1 py-4 text-xs font-medium text-blue-700 hover:text-blue-900"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add name
                    </Link>
                  ) : (
                    <p className="text-xs text-gray-400 text-center py-4">None</p>
                  )
                ) : (
                  // Each card is laid out by the width of its own list, not of the screen:
                  // stacked (name, then waiting time and owner, then buttons) in a narrow
                  // list, and name beside buttons only where the list is wide enough.
                  <div className="divide-y divide-gray-200 [container-type:inline-size]">
                    {items.map((c) => {
                      const owner = ownerOf(c)
                      const typeTag = c.type ? TYPE_TAGS[c.type] : undefined
                      return (
                        <div
                          key={c.id}
                          className="grid grid-cols-1 gap-x-2 gap-y-2 py-3 [@container_(min-width:26rem)]:grid-cols-[minmax(0,1fr)_auto] [@container_(min-width:26rem)]:items-center [@container_(min-width:26rem)]:gap-y-1 [@container_(min-width:26rem)]:py-2"
                        >
                          <div className="flex min-w-0 items-start gap-1 [@container_(min-width:26rem)]:col-start-1 [@container_(min-width:26rem)]:row-start-1">
                            {si > 0 ? (
                              <button
                                type="button"
                                onClick={() => revert(c)}
                                className="tap-target text-gray-400 hover:text-gray-600 shrink-0 inline-flex items-center justify-center"
                                title={si === STAGE.LCR ? "Move back to Set Apart" : "Move back"}
                                aria-label={si === STAGE.LCR ? "Move back to Set Apart" : "Move back"}
                              >
                                <ChevronLeft className="h-5 w-5" />
                              </button>
                            ) : null}

                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-medium text-gray-900 truncate">{c.person_name}</p>
                              <p className="text-xs text-gray-500 truncate">{c.calling_name}{c.ward ? ` · ${c.ward}` : ""}</p>
                              {c.replaces_person_name && (
                                c.previous_release_verified ? (
                                  <p className="text-xs text-green-600 truncate flex items-center gap-1">
                                    <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden />
                                    Released: {c.replaces_person_name}
                                  </p>
                                ) : (
                                  <p className="flex min-w-0 flex-wrap items-center gap-1 text-xs text-amber-600">
                                    <span className="truncate">Release pending: {c.replaces_person_name}</span>
                                    <button
                                      type="button"
                                      onClick={() => markReleaseVerified(c)}
                                      className="tap-target shrink-0 font-medium underline underline-offset-2 hover:text-amber-800 px-1"
                                      title="Record that this person has been released"
                                    >
                                      Mark released
                                    </button>
                                  </p>
                                )
                              )}
                            </div>
                          </div>

                          {/* How long it has waited here, and who has the next step. */}
                          <div
                            className={`flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 [@container_(min-width:26rem)]:col-span-2 [@container_(min-width:26rem)]:row-start-2 ${
                              si > 0 ? "pl-12" : ""
                            }`}
                          >
                            {typeTag ? (
                              <span className="shrink-0 rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-700">
                                {typeTag}
                              </span>
                            ) : null}
                            <StageAgeBadge calling={c} />
                            {columns.ownerName ? (
                              <OwnerPicker
                                value={owner.isDefault ? "" : owner.name}
                                defaultOwner={owner.isDefault ? owner.name : undefined}
                                people={ownerOptions}
                                onChange={(name) => setOwner(c, name)}
                                cardLabel={`${c.person_name}, ${c.calling_name}`}
                              />
                            ) : null}
                          </div>

                          <div className="flex items-center gap-1 [@container_(min-width:26rem)]:col-start-2 [@container_(min-width:26rem)]:row-start-1">
                            <Link href={`/modules/leadership/edit/${c.id}${returnQuery}`} className="tap-target text-gray-400 hover:text-indigo-600 shrink-0 inline-flex items-center justify-center" aria-label="Edit calling">
                              <Edit className="h-4 w-4" />
                            </Link>

                            <button type="button" onClick={() => deleteCalling(c)} className="tap-target text-gray-400 hover:text-red-500 shrink-0 inline-flex items-center justify-center" title="Delete" aria-label="Delete calling">
                              <Trash2 className="h-4 w-4" />
                            </button>

                            <button
                              type="button"
                              onClick={() => advance(c)}
                              title={si === STAGE.LCR ? "Record that the clerk has entered this in LCR" : undefined}
                              className="tap-target flex-1 [@container_(min-width:26rem)]:flex-none text-sm font-medium text-indigo-600 hover:text-indigo-800 inline-flex items-center justify-center gap-0.5 shrink-0 hover:bg-indigo-50 px-3 rounded-md transition-colors"
                            >
                              {si === STAGE.LCR ? (
                                <>
                                  <Check className="h-4 w-4" />
                                  Entered
                                </>
                              ) : (
                                <>
                                  Advance<ChevronRight className="h-4 w-4" />
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
                {si === STAGE.SP && items.length > 0 ? (
                  <Link
                    href={`/modules/leadership/recommend${returnQuery}`}
                    className="mt-2 flex items-center justify-center gap-1 rounded-md border border-dashed border-blue-300 bg-white/60 px-2 py-2 text-xs font-medium text-blue-700 hover:border-blue-400 hover:bg-blue-50 hover:text-blue-800"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add name
                  </Link>
                ) : null}
                {si === STAGE.WARD ? (
                  <Link
                    href="/modules/leadership/business-sheet"
                    className="tap-target mt-2 flex items-center justify-center gap-1.5 rounded-md border border-dashed border-teal-300 bg-white/60 px-2 py-2 text-xs font-medium text-teal-800 hover:border-teal-400 hover:bg-teal-50"
                  >
                    <FileText className="h-3.5 w-3.5" />
                    Sunday business sheet for these names
                  </Link>
                ) : null}
                {si === STAGE.LCR && items.length > 0 ? (
                  <p className="mt-2 text-xs text-slate-600">
                    Set apart and serving. Tap Entered once the clerk has recorded it in LCR.
                  </p>
                ) : null}
              </CardContent>
            </Card>
          )
        })}

        {(() => {
          // Completed cards have no owner, so the owner filter does not apply to this count.
          const completedCount = active.filter((c) => getStage(c) === STAGE.DONE).length
          const doneStage = STAGES[STAGE.DONE]
          return (
            <Link href="/modules/leadership/completed">
              <Card className={`border ${doneStage.light} hover:shadow-md transition-shadow cursor-pointer`}>
                <div className={`${doneStage.color} h-1.5 rounded-t-lg`} />
                <CardHeader className="pb-2 pt-3">
                  <CardTitle className="text-sm font-semibold flex items-center justify-between">
                    {doneStage.label}
                    <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${doneStage.badge}`}>{completedCount}</span>
                  </CardTitle>
                </CardHeader>
                <CardContent className="pt-0">
                  <div className="flex items-center justify-center py-4 text-sm text-green-600 gap-1">
                    <CheckCircle2 className="h-4 w-4" />
                    <span>{completedCount} completed</span>
                    <ChevronRight className="h-4 w-4 ml-1" />
                  </div>
                </CardContent>
              </Card>
            </Link>
          )
        })()}
      </div>
    </div>
  )
}
