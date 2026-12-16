"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { CalendarCheck, CheckCircle2, Clock, MapPin, User } from "lucide-react"
import {
  BOOKING_CONTACT_MAX,
  BOOKING_KINDS,
  BOOKING_NAME_MAX,
  type PublicBookingConfirmation,
  type PublicBookingListResponse,
  type PublicOpenTime,
} from "@/lib/interviews/booking"
import { formatInterviewType } from "@/lib/interviews/interview-types"
import {
  STAKE_TIME_ZONE_LABEL,
  formatDateKeyLong,
  formatStakeDay,
  formatStakeTime,
  stakeDateKey,
} from "@/lib/interviews/stake-time"

const inputClass =
  "w-full min-h-[44px] px-3 py-2 border border-gray-300 rounded-md shadow-sm bg-white text-gray-900 placeholder-gray-500 focus:outline-none focus:ring-indigo-500 focus:border-indigo-500 text-base sm:text-sm"

type DayGroup = {
  dateKey: string
  /** Times on this day, grouped by who they are with and where. */
  sets: { key: string; interviewer: string; location: string; times: PublicOpenTime[] }[]
}

function groupByDay(times: PublicOpenTime[]): DayGroup[] {
  const days = new Map<string, DayGroup>()
  for (const time of times) {
    const dateKey = stakeDateKey(time.starts_at)
    let day = days.get(dateKey)
    if (!day) {
      day = { dateKey, sets: [] }
      days.set(dateKey, day)
    }
    const key = `${time.interviewer_name}|${time.location}`
    let set = day.sets.find((s) => s.key === key)
    if (!set) {
      set = { key, interviewer: time.interviewer_name, location: time.location, times: [] }
      day.sets.push(set)
    }
    set.times.push(time)
  }
  return [...days.values()].sort((a, b) => a.dateKey.localeCompare(b.dateKey))
}

/**
 * Public page (no login) where a person chooses an open time to meet with a
 * member of the stake presidency. Shows open times only, never who has
 * booked the others.
 */
export default function PublicBookingPage() {
  const [loading, setLoading] = useState(true)
  const [available, setAvailable] = useState(true)
  const [stakeName, setStakeName] = useState<string | null>(null)
  const [times, setTimes] = useState<PublicOpenTime[]>([])

  const [kind, setKind] = useState("")
  const [slotId, setSlotId] = useState("")
  const [name, setName] = useState("")
  const [contact, setContact] = useState("")
  const [website, setWebsite] = useState("")

  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmed, setConfirmed] = useState<PublicBookingConfirmation | null>(null)

  const loadTimes = useCallback(async () => {
    try {
      const res = await fetch("/api/booking", { cache: "no-store" })
      const payload = (await res.json()) as PublicBookingListResponse
      setAvailable(Boolean(payload.available))
      setStakeName(payload.stake_name ?? null)
      setTimes(Array.isArray(payload.times) ? payload.times : [])
    } catch {
      setAvailable(false)
      setTimes([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadTimes()
  }, [loadTimes])

  const days = useMemo(() => groupByDay(times), [times])
  const chosen = useMemo(() => times.find((t) => t.id === slotId) ?? null, [times, slotId])

  // If the chosen time disappears after a refresh (someone else took it), clear the choice.
  useEffect(() => {
    if (slotId && !times.some((t) => t.id === slotId)) setSlotId("")
  }, [times, slotId])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!kind) return setError("Please choose what the appointment is for.")
    if (!chosen) return setError("Please choose a time.")
    if (!name.trim()) return setError("Please enter your name.")
    setSubmitting(true)
    try {
      const res = await fetch("/api/booking", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slot_id: chosen.id,
          kind,
          name,
          contact,
          company_website: website,
        }),
      })
      const payload = (await res.json()) as {
        success?: boolean
        error?: string
        code?: string
        appointment?: PublicBookingConfirmation
      }
      if (!res.ok || !payload.success || !payload.appointment) {
        if (payload.code === "taken") {
          setSlotId("")
          await loadTimes()
        }
        throw new Error(payload.error || "We could not book that time. Please try again.")
      }
      setConfirmed(payload.appointment)
      window.scrollTo({ top: 0 })
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "We could not book that time. Please try again.")
    } finally {
      setSubmitting(false)
    }
  }

  const startOver = () => {
    setConfirmed(null)
    setSlotId("")
    setKind("")
    setError(null)
    setLoading(true)
    void loadTimes()
  }

  const heading = (
    <div>
      <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600">
        {stakeName || "Stake presidency"}
      </p>
      <h1 className="mt-1 text-2xl font-bold text-gray-900 sm:text-3xl">Book an appointment</h1>
    </div>
  )

  if (confirmed) {
    return (
      <div className="min-h-screen bg-slate-50 px-4 py-8 sm:py-12">
        <div className="mx-auto max-w-lg space-y-4">
          {heading}
          <Card className="border-emerald-200 bg-white shadow-sm">
            <CardContent className="space-y-5 py-8">
              <div className="text-center">
                <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" />
                <h2 className="mt-3 text-xl font-semibold text-gray-900">Your appointment is booked</h2>
                <p className="mt-1 text-sm text-gray-600">
                  Please write this down or take a screenshot.
                </p>
              </div>
              <dl className="space-y-3 rounded-lg border border-gray-200 bg-gray-50 p-4 text-sm">
                <div className="flex items-start gap-3">
                  <CalendarCheck className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" aria-hidden />
                  <div>
                    <dt className="text-xs text-gray-500">Date</dt>
                    <dd className="font-medium text-gray-900">{formatStakeDay(confirmed.starts_at)}</dd>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Clock className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" aria-hidden />
                  <div>
                    <dt className="text-xs text-gray-500">Time</dt>
                    <dd className="font-medium text-gray-900">
                      {formatStakeTime(confirmed.starts_at)} {STAKE_TIME_ZONE_LABEL}
                      <span className="font-normal text-gray-600">
                        {" "}
                        (about {confirmed.duration_minutes} minutes)
                      </span>
                    </dd>
                  </div>
                </div>
                {confirmed.location ? (
                  <div className="flex items-start gap-3">
                    <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" aria-hidden />
                    <div>
                      <dt className="text-xs text-gray-500">Place</dt>
                      <dd className="font-medium text-gray-900 break-words">{confirmed.location}</dd>
                    </div>
                  </div>
                ) : null}
                {confirmed.interviewer_name ? (
                  <div className="flex items-start gap-3">
                    <User className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" aria-hidden />
                    <div>
                      <dt className="text-xs text-gray-500">With</dt>
                      <dd className="font-medium text-gray-900 break-words">{confirmed.interviewer_name}</dd>
                    </div>
                  </div>
                ) : null}
                <div className="border-t border-gray-200 pt-3 text-gray-700">
                  {formatInterviewType(confirmed.kind)}
                </div>
              </dl>
              <p className="text-sm text-gray-600">
                If you need to change or cancel, please contact the stake executive secretary.
              </p>
              <Button variant="outline" className="w-full min-h-[44px]" onClick={startOver}>
                Book another appointment
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-8 sm:py-12">
      <div className="mx-auto max-w-xl space-y-4">
        <div>
          {heading}
          <p className="mt-2 text-sm text-gray-600">
            Choose an open time to meet with a member of the stake presidency. You do not need to log in.
          </p>
        </div>

        {loading ? (
          <Card className="border-gray-200 bg-white shadow-sm">
            <CardContent className="py-10 text-center text-sm text-gray-500">Loading open times…</CardContent>
          </Card>
        ) : !available ? (
          <Card className="border-gray-200 bg-white shadow-sm">
            <CardContent className="py-10 text-center space-y-2">
              <h2 className="text-lg font-semibold text-gray-900">Online booking is not available yet</h2>
              <p className="text-sm text-gray-600">
                Please contact the stake executive secretary to arrange a time.
              </p>
            </CardContent>
          </Card>
        ) : times.length === 0 ? (
          <Card className="border-gray-200 bg-white shadow-sm">
            <CardContent className="py-10 text-center space-y-3">
              <h2 className="text-lg font-semibold text-gray-900">There are no open times right now</h2>
              <p className="text-sm text-gray-600">
                Please check back soon, or contact the stake executive secretary to arrange a time.
              </p>
              <Button
                variant="outline"
                className="min-h-[44px]"
                onClick={() => {
                  setLoading(true)
                  void loadTimes()
                }}
              >
                Check again
              </Button>
            </CardContent>
          </Card>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            {/* Honeypot */}
            <input
              type="text"
              name="company_website"
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
              className="hidden"
              tabIndex={-1}
              autoComplete="off"
              aria-hidden
            />

            <Card className="border-gray-200 bg-white shadow-sm">
              <CardHeader className="pb-3">
                <CardTitle className="text-base">1. What is the appointment for?</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-2" role="radiogroup" aria-label="What is the appointment for?">
                  {BOOKING_KINDS.map((k) => {
                    const selected = kind === k.value
                    return (
                      <label
                        key={k.value}
                        className={`flex min-h-[44px] cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 ${
                          selected ? "border-indigo-600 bg-indigo-50" : "border-gray-200 hover:bg-gray-50"
                        }`}
                      >
                        <input
                          type="radio"
                          name="kind"
                          value={k.value}
                          checked={selected}
                          onChange={() => setKind(k.value)}
                          className="mt-1 h-4 w-4 shrink-0 text-indigo-600 focus:ring-indigo-500"
                        />
                        <span className="min-w-0">
                          <span className="block text-sm font-medium text-gray-900">{k.label}</span>
                          <span className="block text-xs text-gray-500">{k.hint}</span>
                        </span>
                      </label>
                    )
                  })}
                </div>
              </CardContent>
            </Card>

            <Card className="border-gray-200 bg-white shadow-sm">
              <CardHeader className="pb-3">
                <CardTitle className="text-base">2. Choose a time</CardTitle>
                <CardDescription>Times are shown in {STAKE_TIME_ZONE_LABEL}.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                {days.map((day) => (
                  <div key={day.dateKey}>
                    <h3 className="text-sm font-semibold text-gray-900">{formatDateKeyLong(day.dateKey)}</h3>
                    <div className="mt-2 space-y-3">
                      {day.sets.map((set) => (
                        <div key={set.key}>
                          {set.interviewer || set.location ? (
                            <p className="mb-1.5 text-xs text-gray-600 break-words">
                              {set.interviewer ? <>With {set.interviewer}</> : null}
                              {set.interviewer && set.location ? " · " : null}
                              {set.location}
                            </p>
                          ) : null}
                          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                            {set.times.map((time) => {
                              const selected = slotId === time.id
                              return (
                                <button
                                  key={time.id}
                                  type="button"
                                  aria-pressed={selected}
                                  onClick={() => setSlotId(selected ? "" : time.id)}
                                  className={`min-h-[44px] rounded-md border px-2 py-2 text-sm font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-1 ${
                                    selected
                                      ? "border-indigo-600 bg-indigo-600 text-white"
                                      : "border-gray-300 bg-white text-gray-900 hover:border-indigo-400 hover:bg-indigo-50"
                                  }`}
                                >
                                  {formatStakeTime(time.starts_at)}
                                </button>
                              )
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card className="border-gray-200 bg-white shadow-sm">
              <CardHeader className="pb-3">
                <CardTitle className="text-base">3. Your details</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <label htmlFor="book-name" className="mb-1 block text-sm font-medium text-gray-700">
                    Your first and last name <span className="text-red-500">*</span>
                  </label>
                  <input
                    id="book-name"
                    required
                    maxLength={BOOKING_NAME_MAX}
                    autoComplete="name"
                    className={inputClass}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>
                <div>
                  <label htmlFor="book-contact" className="mb-1 block text-sm font-medium text-gray-700">
                    Phone number or email (optional)
                  </label>
                  <input
                    id="book-contact"
                    maxLength={BOOKING_CONTACT_MAX}
                    autoComplete="off"
                    className={inputClass}
                    value={contact}
                    onChange={(e) => setContact(e.target.value)}
                  />
                  <p className="mt-1 text-xs text-gray-500">
                    Only used by the executive secretary to reach you if the time needs to change.
                  </p>
                </div>

                {chosen ? (
                  <div className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2.5 text-sm text-indigo-950">
                    <span className="font-medium">
                      {formatStakeDay(chosen.starts_at)} at {formatStakeTime(chosen.starts_at)}
                    </span>
                    {chosen.interviewer_name ? <> with {chosen.interviewer_name}</> : null}
                    {chosen.location ? <>, {chosen.location}</> : null}
                  </div>
                ) : (
                  <p className="text-sm text-gray-500">No time chosen yet.</p>
                )}

                {error ? (
                  <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
                    {error}
                  </p>
                ) : null}

                <Button type="submit" className="w-full min-h-[44px]" disabled={submitting}>
                  {submitting ? "Booking…" : "Book this time"}
                </Button>
              </CardContent>
            </Card>
          </form>
        )}
      </div>
    </div>
  )
}
