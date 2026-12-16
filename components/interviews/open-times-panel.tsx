"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { createClient } from "@/lib/supabase/client"
import { useLiveRefresh } from "@/lib/live/use-live-refresh"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Plus, Trash2 } from "lucide-react"
import { BookingShareCard } from "@/components/interviews/booking-share-card"
import {
  SLOTS_TABLE,
  SLOT_LENGTH_CHOICES,
  SLOT_TEXT_MAX,
  cleanSlotText,
  type InterviewSlotRow,
} from "@/lib/interviews/booking"
import { formatInterviewType } from "@/lib/interviews/interview-types"
import { NEEDS_DATABASE_UPDATE_NOTE, isMissingSchemaError } from "@/lib/interviews/schema-ready"
import {
  loadPresidencyMembers,
  loadStakeContext,
  type PresidencyMember,
} from "@/lib/interviews/stake-context"
import {
  STAKE_TIME_ZONE_LABEL,
  addDaysToKey,
  formatDateKeyLong,
  formatDateKeyShortWeekday,
  formatStakeTime,
  isClockTime,
  isDateKey,
  stakeDateKey,
  stakeLocalToInstant,
  stakeToday,
} from "@/lib/interviews/stake-time"

const inputClass =
  "w-full min-h-[44px] sm:min-h-[36px] px-3 py-2 border border-gray-300 rounded-md shadow-sm bg-white text-gray-900 focus:outline-none focus:ring-indigo-500 focus:border-indigo-500 text-base sm:text-sm"
const tap = "min-h-[44px] sm:min-h-0"

const LOCATION_MEMORY_KEY = "interviews:open-times:location"
const OTHER = "__other__"
const MAX_AT_ONCE = 150

type Phase = "loading" | "ready" | "needs_update" | "no_stake" | "error"

type SlotForm = {
  date: string
  start: string
  length: number
  /** Index into the presidency list, or OTHER. */
  conductor: string
  otherName: string
  location: string
  several: boolean
  end: string
  weeks: number
}

function minutesOf(time: string): number {
  const [h, m] = time.split(":").map(Number)
  return h * 60 + m
}

function clockOf(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`
}

function contactHref(contact: string): string | null {
  if (contact.includes("@")) return `mailto:${contact}`
  const digits = contact.replace(/[^\d+]/g, "")
  return digits.length >= 7 ? `tel:${digits}` : null
}

/**
 * "Open times": the presidency posts times people can book for themselves
 * through the public link, sees who has booked each one, and can remove a
 * time or release a booking. Shared live with everyone who has it open.
 */
export function OpenTimesPanel(props: {
  /** Status of each scheduled interview by id, to flag bookings that were cancelled elsewhere. */
  interviewStatusById: Map<string, string>
  interviewsLoaded: boolean
}) {
  const { interviewStatusById, interviewsLoaded } = props
  const supabase = useMemo(() => createClient(), [])

  const [phase, setPhase] = useState<Phase>("loading")
  const [stakeId, setStakeId] = useState<string | null>(null)
  const [slots, setSlots] = useState<InterviewSlotRow[]>([])
  const [presidency, setPresidency] = useState<PresidencyMember[]>([])

  const [form, setForm] = useState<SlotForm>({
    date: "",
    start: "",
    length: 20,
    conductor: "",
    otherName: "",
    location: "Stake offices",
    several: false,
    end: "",
    weeks: 1,
  })
  const [adding, setAdding] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [releasingId, setReleasingId] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [listError, setListError] = useState<string | null>(null)

  const load = useCallback(async (): Promise<Phase> => {
    // From the start of today (stake time), so today's earlier bookings stay visible.
    const cutoff = stakeLocalToInstant(stakeToday(), "00:00").toISOString()
    const { data, error } = await supabase
      .from(SLOTS_TABLE)
      .select("*")
      .gte("starts_at", cutoff)
      .order("starts_at", { ascending: true })
    if (error) {
      if (isMissingSchemaError(error)) return "needs_update"
      console.error("Open times:", error)
      return "error"
    }
    setSlots((data as InterviewSlotRow[]) ?? [])
    return "ready"
  }, [supabase])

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
      const result = await load()
      if (cancelled) return
      setPhase(result)
      if (result !== "ready") return
      const members = await loadPresidencyMembers(supabase, ctx.stakeId)
      if (cancelled) return
      setPresidency(members)
      const mine = members.findIndex((m) => m.userId === ctx.userId)
      setForm((prev) => ({
        ...prev,
        conductor: prev.conductor || (members.length === 0 ? OTHER : String(mine >= 0 ? mine : 0)),
      }))
    })().catch((err) => {
      console.error("Open times:", err)
      if (!cancelled) setPhase("error")
    })
    try {
      const remembered = window.localStorage.getItem(LOCATION_MEMORY_KEY)
      if (remembered) setForm((prev) => ({ ...prev, location: remembered }))
    } catch {
      /* private browsing: keep the default */
    }
    return () => {
      cancelled = true
    }
  }, [supabase, load])

  useLiveRefresh({
    tables: [SLOTS_TABLE],
    enabled: phase === "ready",
    refresh: async () => {
      // A failed background refresh keeps the last good list on screen.
      await load()
    },
    pollMs: 5000,
  })

  const conductor = useMemo(() => {
    if (form.conductor === OTHER) {
      return { userId: null as string | null, name: cleanSlotText(form.otherName) }
    }
    const member = presidency[Number(form.conductor)]
    return member ? { userId: member.userId, name: member.name } : { userId: null, name: "" }
  }, [form.conductor, form.otherName, presidency])

  /** The start times the form would add, and why it cannot yet (if so). */
  const plan = useMemo(() => {
    const none = { starts: [] as Date[], skippedPast: 0, skippedExisting: 0 }
    if (!form.date && !form.start) return { ...none, problem: null as string | null }
    if (!isDateKey(form.date)) return { ...none, problem: "Please choose a date." }
    if (!isClockTime(form.start)) return { ...none, problem: "Please choose a start time." }
    if (!conductor.name) return { ...none, problem: "Please choose who is conducting." }

    const clocks: string[] = []
    if (form.several) {
      if (!isClockTime(form.end)) return { ...none, problem: "Please choose an end time." }
      const first = minutesOf(form.start)
      const last = minutesOf(form.end)
      if (last <= first) return { ...none, problem: "The end time must be after the start time." }
      for (let m = first; m + form.length <= last; m += form.length) clocks.push(clockOf(m))
      if (clocks.length === 0) {
        return { ...none, problem: "There is not enough time between the start and end for one appointment." }
      }
    } else {
      clocks.push(form.start)
    }

    const weeks = form.several ? Math.min(12, Math.max(1, form.weeks)) : 1
    if (clocks.length * weeks > MAX_AT_ONCE) {
      return { ...none, problem: `That would add more than ${MAX_AT_ONCE} times at once. Please use a shorter range.` }
    }

    const existing = new Set(
      slots.filter((s) => s.interviewer_name === conductor.name).map((s) => new Date(s.starts_at).getTime())
    )
    const now = Date.now()
    const starts: Date[] = []
    let skippedPast = 0
    let skippedExisting = 0
    for (let w = 0; w < weeks; w++) {
      const day = addDaysToKey(form.date, 7 * w)
      for (const clock of clocks) {
        const instant = stakeLocalToInstant(day, clock)
        if (instant.getTime() <= now) skippedPast += 1
        else if (existing.has(instant.getTime())) skippedExisting += 1
        else starts.push(instant)
      }
    }
    let problem: string | null = null
    if (starts.length === 0) {
      problem =
        skippedExisting > 0
          ? "Those times are already on the list."
          : "That time has already passed. Please choose a later time."
    }
    return { starts, skippedPast, skippedExisting, problem }
  }, [form, conductor.name, slots])

  const planByDay = useMemo(() => {
    const days = new Map<string, Date[]>()
    for (const start of plan.starts) {
      const key = stakeDateKey(start)
      days.set(key, [...(days.get(key) ?? []), start])
    }
    return [...days.entries()]
  }, [plan.starts])

  const addTimes = async () => {
    setNotice(null)
    setFormError(null)
    if (!stakeId) return
    if (plan.problem || plan.starts.length === 0) {
      setFormError(plan.problem ?? "Please choose a date and a start time.")
      return
    }
    setAdding(true)
    try {
      const location = cleanSlotText(form.location)
      const rows = plan.starts.map((start) => ({
        stake_id: stakeId,
        starts_at: start.toISOString(),
        duration_minutes: form.length,
        interviewer_user_id: conductor.userId,
        interviewer_name: conductor.name,
        location: location || null,
      }))
      const { error } = await supabase.from(SLOTS_TABLE).insert(rows)
      if (error) {
        if (error.code === "23505") {
          await load()
          setFormError("Some of those times were just added by someone else. Please check the list and try again.")
          return
        }
        throw error
      }
      try {
        if (location) window.localStorage.setItem(LOCATION_MEMORY_KEY, location)
      } catch {
        /* ignore */
      }
      await load()
      setNotice(
        rows.length === 1
          ? `Added 1 open time with ${conductor.name}.`
          : `Added ${rows.length} open times with ${conductor.name}.`
      )
      setForm((prev) => ({ ...prev, start: "", end: "" }))
    } catch (err) {
      console.error("Open times add:", err)
      setFormError("Could not add those times. Please try again.")
    } finally {
      setAdding(false)
    }
  }

  const removeOpenTime = async (slot: InterviewSlotRow) => {
    setListError(null)
    setNotice(null)
    setBusyId(slot.id)
    try {
      // Only removes it while it is still open, in case someone books it at the same moment.
      const { data, error } = await supabase
        .from(SLOTS_TABLE)
        .delete()
        .eq("id", slot.id)
        .is("booked_at", null)
        .select("id")
      if (error) throw error
      await load()
      if (!data || data.length === 0) {
        setListError("That time was just booked, so it was not removed.")
      }
    } catch (err) {
      console.error("Open times remove:", err)
      setListError("Could not remove that time. Please try again.")
    } finally {
      setBusyId(null)
    }
  }

  const removeOpenTimesOnDay = async (dateKey: string, ids: string[]) => {
    if (ids.length === 0) return
    if (
      !window.confirm(
        `Remove the ${ids.length} open ${ids.length === 1 ? "time" : "times"} on ${formatDateKeyLong(dateKey)}? Booked times are kept.`
      )
    ) {
      return
    }
    setListError(null)
    setNotice(null)
    setBusyId(`day:${dateKey}`)
    try {
      const { error } = await supabase.from(SLOTS_TABLE).delete().in("id", ids).is("booked_at", null)
      if (error) throw error
      await load()
    } catch (err) {
      console.error("Open times remove day:", err)
      setListError("Could not remove those times. Please try again.")
    } finally {
      setBusyId(null)
    }
  }

  /** Cancel the appointment on the calendar, then either reopen the time or remove it. */
  const releaseBooking = async (slot: InterviewSlotRow, then: "reopen" | "remove") => {
    setListError(null)
    setNotice(null)
    setBusyId(slot.id)
    try {
      if (slot.interview_id) {
        const { error: cancelError } = await supabase
          .from("interviews")
          .update({ status: "cancelled" })
          .eq("id", slot.interview_id)
          .eq("status", "scheduled")
        if (cancelError) throw cancelError
      }
      if (then === "remove") {
        const { error } = await supabase.from(SLOTS_TABLE).delete().eq("id", slot.id)
        if (error) throw error
      } else {
        const { data, error } = await supabase
          .from(SLOTS_TABLE)
          .update({
            booked_name: null,
            booked_contact: null,
            booked_type: null,
            booked_at: null,
            interview_id: null,
          })
          .eq("id", slot.id)
          .select("id")
        if (error) throw error
        if (!data || data.length === 0) throw new Error("Not released")
      }
      setReleasingId(null)
      await load()
      const who = slot.booked_name || "The"
      setNotice(
        then === "remove"
          ? `${who}${slot.booked_name ? "'s" : ""} appointment was cancelled and the time was removed.`
          : `${who}${slot.booked_name ? "'s" : ""} appointment was cancelled and the time is open again.`
      )
    } catch (err) {
      console.error("Open times release:", err)
      setListError("Could not release that booking. Please try again.")
    } finally {
      setBusyId(null)
    }
  }

  const days = useMemo(() => {
    const byDay = new Map<string, InterviewSlotRow[]>()
    for (const slot of slots) {
      const key = stakeDateKey(slot.starts_at)
      byDay.set(key, [...(byDay.get(key) ?? []), slot])
    }
    return [...byDay.entries()]
  }, [slots])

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
                ? "Your account is not linked to a stake yet, so open times cannot be shown."
                : "Open times could not be loaded. Please refresh the page."}
          </p>
        </CardContent>
      </Card>
    )
  }

  const nowMs = Date.now()
  const upcoming = slots.filter((s) => new Date(s.starts_at).getTime() > nowMs)
  const openCount = upcoming.filter((s) => !s.booked_at).length
  const bookedCount = upcoming.filter((s) => s.booked_at).length

  return (
    <div className="space-y-4">
      <BookingShareCard />

      <Card>
        <CardHeader className="p-4 sm:p-6">
          <CardTitle className="text-lg">Add open times</CardTitle>
          <CardDescription>
            People who open the booking link can choose any time you add here. Times are in{" "}
            {STAKE_TIME_ZONE_LABEL}.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 p-4 pt-0 sm:p-6 sm:pt-0">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label className="block text-xs font-medium text-gray-600" htmlFor="open-date">
              Date
              <input
                id="open-date"
                type="date"
                min={stakeToday()}
                className={`${inputClass} mt-1`}
                value={form.date}
                onChange={(e) => setForm({ ...form, date: e.target.value })}
              />
            </label>
            <label className="block text-xs font-medium text-gray-600" htmlFor="open-start">
              {form.several ? "First appointment starts" : "Start time"}
              <input
                id="open-start"
                type="time"
                step={300}
                className={`${inputClass} mt-1`}
                value={form.start}
                onChange={(e) => setForm({ ...form, start: e.target.value })}
              />
            </label>
            <label className="block text-xs font-medium text-gray-600" htmlFor="open-length">
              Length of each appointment
              <select
                id="open-length"
                className={`${inputClass} mt-1`}
                value={form.length}
                onChange={(e) => setForm({ ...form, length: Number(e.target.value) })}
              >
                {SLOT_LENGTH_CHOICES.map((m) => (
                  <option key={m} value={m}>
                    {m} minutes
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-medium text-gray-600" htmlFor="open-with">
              Who is conducting
              <select
                id="open-with"
                className={`${inputClass} mt-1`}
                value={form.conductor}
                onChange={(e) => setForm({ ...form, conductor: e.target.value })}
              >
                {presidency.map((member, index) => (
                  <option key={`${member.office}-${index}`} value={String(index)}>
                    {member.name}
                  </option>
                ))}
                <option value={OTHER}>Someone else</option>
              </select>
            </label>
            {form.conductor === OTHER ? (
              <label className="block text-xs font-medium text-gray-600" htmlFor="open-other">
                Name of who is conducting
                <input
                  id="open-other"
                  type="text"
                  maxLength={SLOT_TEXT_MAX}
                  autoComplete="off"
                  className={`${inputClass} mt-1`}
                  value={form.otherName}
                  onChange={(e) => setForm({ ...form, otherName: e.target.value })}
                />
              </label>
            ) : null}
            <label className="block text-xs font-medium text-gray-600" htmlFor="open-location">
              Location
              <input
                id="open-location"
                type="text"
                maxLength={SLOT_TEXT_MAX}
                autoComplete="off"
                placeholder="e.g. Stake offices"
                className={`${inputClass} mt-1`}
                value={form.location}
                onChange={(e) => setForm({ ...form, location: e.target.value })}
              />
            </label>
          </div>

          <label className="flex min-h-[44px] cursor-pointer items-center gap-3 text-sm text-gray-800">
            <input
              type="checkbox"
              className="h-5 w-5 shrink-0 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
              checked={form.several}
              onChange={(e) => setForm({ ...form, several: e.target.checked })}
            />
            Add several times in a row
          </label>

          {form.several ? (
            <div className="grid grid-cols-1 gap-3 rounded-lg border border-gray-200 bg-gray-50 p-3 sm:grid-cols-2">
              <label className="block text-xs font-medium text-gray-600" htmlFor="open-end">
                Last appointment ends by
                <input
                  id="open-end"
                  type="time"
                  step={300}
                  className={`${inputClass} mt-1`}
                  value={form.end}
                  onChange={(e) => setForm({ ...form, end: e.target.value })}
                />
              </label>
              <label className="block text-xs font-medium text-gray-600" htmlFor="open-weeks">
                Repeat every week
                <select
                  id="open-weeks"
                  className={`${inputClass} mt-1`}
                  value={form.weeks}
                  onChange={(e) => setForm({ ...form, weeks: Number(e.target.value) })}
                >
                  <option value={1}>This date only</option>
                  {[2, 3, 4, 5, 6, 8, 10, 12].map((n) => (
                    <option key={n} value={n}>
                      For {n} weeks
                    </option>
                  ))}
                </select>
              </label>
              <p className="text-xs text-gray-500 sm:col-span-2">
                One appointment after another, each {form.length} minutes long, from the first start time
                until the end time.
              </p>
            </div>
          ) : null}

          {plan.starts.length > 0 ? (
            <div className="rounded-lg border border-indigo-200 bg-indigo-50/60 px-3 py-2.5 text-sm text-indigo-950">
              <p className="font-medium">
                This will add {plan.starts.length} open {plan.starts.length === 1 ? "time" : "times"}
                {conductor.name ? ` with ${conductor.name}` : ""}:
              </p>
              <ul className="mt-1 space-y-0.5">
                {planByDay.map(([day, starts]) => (
                  <li key={day} className="break-words">
                    <span className="font-medium">{formatDateKeyShortWeekday(day)}:</span>{" "}
                    {starts.length <= 8
                      ? starts.map((s) => formatStakeTime(s)).join(", ")
                      : `${starts.length} times, ${formatStakeTime(starts[0])} to ${formatStakeTime(starts[starts.length - 1])}`}
                  </li>
                ))}
              </ul>
              {plan.skippedExisting > 0 || plan.skippedPast > 0 ? (
                <p className="mt-1 text-xs text-indigo-900/80">
                  {[
                    plan.skippedExisting > 0 ? `${plan.skippedExisting} already on the list` : "",
                    plan.skippedPast > 0 ? `${plan.skippedPast} already past` : "",
                  ]
                    .filter(Boolean)
                    .join(" and ")}{" "}
                  will be skipped.
                </p>
              ) : null}
            </div>
          ) : null}

          {formError ? (
            <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
              {formError}
            </p>
          ) : null}

          <Button type="button" className={tap} disabled={adding} onClick={() => void addTimes()}>
            <Plus className="h-4 w-4 mr-2" />
            {adding
              ? "Adding…"
              : plan.starts.length > 1
                ? `Add ${plan.starts.length} open times`
                : "Add open time"}
          </Button>
        </CardContent>
      </Card>

      {notice ? (
        <p className="rounded-md border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-900">{notice}</p>
      ) : null}
      {listError ? (
        <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {listError}
        </p>
      ) : null}

      <Card>
        <CardHeader className="p-4 sm:p-6">
          <CardTitle className="text-lg">Upcoming times</CardTitle>
          <CardDescription>
            {slots.length === 0
              ? "No open times have been added yet."
              : `${openCount} open, ${bookedCount} booked. Booked appointments also appear on the calendar.`}
          </CardDescription>
        </CardHeader>
        {slots.length > 0 ? (
          <CardContent className="space-y-6 p-4 pt-0 sm:p-6 sm:pt-0">
            {days.map(([dateKey, daySlots]) => {
              const openIds = daySlots.filter((s) => !s.booked_at).map((s) => s.id)
              return (
                <section key={dateKey}>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 pb-1">
                    <h3 className="text-sm font-semibold text-gray-900">{formatDateKeyLong(dateKey)}</h3>
                    {openIds.length > 1 ? (
                      <button
                        type="button"
                        className="min-h-[44px] px-1 text-sm font-medium text-gray-600 hover:text-red-700 disabled:opacity-50 sm:min-h-0"
                        disabled={busyId === `day:${dateKey}`}
                        onClick={() => void removeOpenTimesOnDay(dateKey, openIds)}
                      >
                        Remove the {openIds.length} open times
                      </button>
                    ) : null}
                  </div>
                  <ul className="divide-y divide-gray-100">
                    {daySlots.map((slot) => {
                      const booked = Boolean(slot.booked_at)
                      const past = new Date(slot.starts_at).getTime() <= nowMs
                      const busy = busyId === slot.id
                      const linkedStatus = slot.interview_id ? interviewStatusById.get(slot.interview_id) : undefined
                      // Give a brand-new booking a moment to reach the calendar list before flagging it.
                      const settled = booked && nowMs - new Date(slot.booked_at as string).getTime() > 20000
                      const offCalendar =
                        settled && interviewsLoaded && (!slot.interview_id || linkedStatus === undefined)
                      const cancelled = booked && linkedStatus === "cancelled"
                      const completed = booked && linkedStatus === "completed"
                      const href = slot.booked_contact ? contactHref(slot.booked_contact) : null
                      return (
                        <li key={slot.id} className="py-3">
                          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                <span className="font-medium text-gray-900">{formatStakeTime(slot.starts_at)}</span>
                                <span className="text-sm text-gray-500">{slot.duration_minutes} min</span>
                                <span
                                  className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                                    booked
                                      ? completed
                                        ? "bg-green-100 text-green-800"
                                        : "bg-indigo-100 text-indigo-800"
                                      : past
                                        ? "bg-gray-100 text-gray-600"
                                        : "bg-emerald-100 text-emerald-800"
                                  }`}
                                >
                                  {booked
                                    ? completed
                                      ? "Completed"
                                      : "Booked"
                                    : past
                                      ? "Not booked"
                                      : "Open"}
                                </span>
                              </div>
                              <div className="text-sm text-gray-600 break-words">
                                {slot.interviewer_name ? `With ${slot.interviewer_name}` : null}
                                {slot.interviewer_name && slot.location ? " · " : null}
                                {slot.location}
                              </div>
                              {booked ? (
                                <div className="mt-1 text-sm text-gray-900 break-words">
                                  <span className="font-medium">{slot.booked_name}</span>
                                  {slot.booked_type ? (
                                    <span className="text-gray-600"> · {formatInterviewType(slot.booked_type)}</span>
                                  ) : null}
                                  {slot.booked_contact ? (
                                    <>
                                      <span className="text-gray-400"> · </span>
                                      {href ? (
                                        <a href={href} className="text-indigo-600 underline hover:text-indigo-800">
                                          {slot.booked_contact}
                                        </a>
                                      ) : (
                                        <span className="text-gray-600">{slot.booked_contact}</span>
                                      )}
                                    </>
                                  ) : null}
                                </div>
                              ) : null}
                              {cancelled || offCalendar ? (
                                <p className="mt-1 text-xs font-medium text-amber-700">
                                  {cancelled
                                    ? "This appointment was cancelled. Release the booking to open the time again, or remove the time."
                                    : "This appointment is no longer on the calendar. Release the booking to open the time again, or remove the time."}
                                </p>
                              ) : null}
                            </div>
                            <div className="flex flex-wrap gap-2 sm:shrink-0">
                              {booked ? (
                                <>
                                  {slot.interview_id && linkedStatus !== undefined ? (
                                    <Link
                                      href={`/modules/interviews/${slot.interview_id}`}
                                      className={`inline-flex items-center rounded-md border border-gray-300 bg-white px-3 text-sm font-medium text-gray-700 hover:bg-gray-50 h-9 ${tap}`}
                                    >
                                      View
                                    </Link>
                                  ) : null}
                                  {completed ? null : (
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      className={tap}
                                      disabled={busy}
                                      aria-expanded={releasingId === slot.id}
                                      onClick={() => setReleasingId(releasingId === slot.id ? null : slot.id)}
                                    >
                                      Release booking
                                    </Button>
                                  )}
                                </>
                              ) : (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  className={tap}
                                  disabled={busy}
                                  onClick={() => void removeOpenTime(slot)}
                                >
                                  <Trash2 className="h-4 w-4 mr-1.5" />
                                  {busy ? "Removing…" : "Remove"}
                                </Button>
                              )}
                            </div>
                          </div>

                          {booked && releasingId === slot.id ? (
                            <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3">
                              <p className="text-sm text-amber-950">
                                {cancelled || offCalendar
                                  ? `What should happen to this time?`
                                  : `${slot.booked_name || "This person"}'s appointment will be cancelled. Please let them know. What should happen to the time?`}
                              </p>
                              <div className="mt-2 flex flex-wrap gap-2">
                                <Button
                                  type="button"
                                  size="sm"
                                  className={tap}
                                  disabled={busy}
                                  onClick={() => void releaseBooking(slot, "reopen")}
                                >
                                  Open it for someone else
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  className={tap}
                                  disabled={busy}
                                  onClick={() => void releaseBooking(slot, "remove")}
                                >
                                  Remove the time
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  className={tap}
                                  disabled={busy}
                                  onClick={() => setReleasingId(null)}
                                >
                                  Keep the booking
                                </Button>
                              </div>
                            </div>
                          ) : null}
                        </li>
                      )
                    })}
                  </ul>
                </section>
              )
            })}
          </CardContent>
        ) : null}
      </Card>
    </div>
  )
}
