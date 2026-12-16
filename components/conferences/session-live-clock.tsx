"use client"

import { useEffect, useMemo, useState } from "react"
import { X } from "lucide-react"
import { Button } from "@/components/ui/button"
import type { ConferenceSession } from "@/types"
import {
  buildClockPlan,
  formatClockMinutes,
  minutesOfDay,
  plannedStepIndexAt,
  projectSession,
  timeToMinutes,
} from "@/lib/conferences/session-clock"

interface InProgress {
  stepId: string
  startedMs: number
}

const storageKey = (sessionId: string) => `conference-live-clock:${sessionId}`

function startOfDayMs(ms: number): number {
  const d = new Date(ms)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

function isoDateOf(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

function wholeMinutes(ms: number): number {
  return Math.round(Math.abs(ms) / 60_000)
}

function minuteWord(n: number): string {
  return `${n} min`
}

/**
 * Full-screen clock for the person conducting a session: the time now, the
 * planned start of every step, and (once a step is marked as in progress)
 * how far ahead or behind the session is running.
 *
 * Nothing here is saved to the database. The step in progress is remembered
 * on this device only, so a locked phone or a reload does not lose it.
 * Never shown in the printed sheets or the Word export.
 */
export function SessionLiveClock({
  session,
  sessionDateIso,
  onClose,
}: {
  session: ConferenceSession
  /** The day this session is planned for (YYYY-MM-DD), when known. */
  sessionDateIso: string | null
  onClose: () => void
}) {
  const [now, setNow] = useState(() => Date.now())
  const [inProgress, setInProgress] = useState<InProgress | null>(null)
  const [restored, setRestored] = useState(false)

  const plan = useMemo(() => buildClockPlan(session.program_items || []), [session.program_items])

  // Tick once a second; catch up straight away when the screen wakes.
  useEffect(() => {
    const tick = () => setNow(Date.now())
    const timer = window.setInterval(tick, 1000)
    document.addEventListener("visibilitychange", tick)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener("visibilitychange", tick)
    }
  }, [])

  // Remember the step in progress on this device (today only).
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(storageKey(session.id))
      if (raw) {
        const saved = JSON.parse(raw) as Partial<InProgress>
        if (
          typeof saved.stepId === "string" &&
          typeof saved.startedMs === "number" &&
          startOfDayMs(saved.startedMs) === startOfDayMs(Date.now())
        ) {
          setInProgress({ stepId: saved.stepId, startedMs: saved.startedMs })
        }
      }
    } catch {
      // Private browsing or blocked storage: the clock still works, it just will not remember.
    }
    setRestored(true)
  }, [session.id])

  useEffect(() => {
    if (!restored) return
    try {
      if (inProgress) window.localStorage.setItem(storageKey(session.id), JSON.stringify(inProgress))
      else window.localStorage.removeItem(storageKey(session.id))
    } catch {
      // See above.
    }
  }, [inProgress, restored, session.id])

  // Keep the screen awake at the pulpit where the browser allows it.
  useEffect(() => {
    let released = false
    let lock: { release: () => Promise<void> } | null = null
    const request = async () => {
      try {
        const wakeLock = (navigator as Navigator & { wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> } }).wakeLock
        if (!wakeLock || document.visibilityState !== "visible") return
        const next = await wakeLock.request("screen")
        if (released) void next.release()
        else lock = next
      } catch {
        // Not supported or not allowed; nothing else to do.
      }
    }
    void request()
    const onVisible = () => {
      if (document.visibilityState === "visible") void request()
    }
    document.addEventListener("visibilitychange", onVisible)
    return () => {
      released = true
      document.removeEventListener("visibilitychange", onVisible)
      if (lock) void lock.release().catch(() => {})
    }
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose])

  const startMin = timeToMinutes(session.start_time)
  const scheduledEndMin = timeToMinutes(session.end_time)
  const plannedEndMin = startMin != null ? startMin + plan.totalMinutes : null
  const midnightMs = startOfDayMs(now)
  const nowMin = minutesOfDay(now)

  const currentIndex = inProgress ? plan.steps.findIndex((s) => s.id === inProgress.stepId) : -1
  const currentStep = currentIndex >= 0 ? plan.steps[currentIndex] : null
  const nextStep = currentIndex >= 0 ? plan.steps[currentIndex + 1] ?? null : null
  const plannedIndex = startMin != null ? plannedStepIndexAt(plan, nowMin - startMin) : -1
  const plannedStep = plannedIndex >= 0 ? plan.steps[plannedIndex] : null

  const projection =
    currentStep && inProgress && plannedEndMin != null
      ? projectSession(plan, currentIndex, inProgress.startedMs, now, midnightMs + plannedEndMin * 60_000)
      : null
  const stepRemainingMs =
    currentStep && inProgress ? inProgress.startedMs + currentStep.minutes * 60_000 - now : null

  const markInProgress = (stepId: string) => {
    if (inProgress?.stepId === stepId) return
    setInProgress({ stepId, startedMs: Date.now() })
  }

  const behindMinutes = projection ? Math.round(projection.behindMs / 60_000) : 0
  const standing = !projection
    ? null
    : behindMinutes > 0
      ? { text: `${minuteWord(behindMinutes)} behind`, tone: "text-red-700", box: "border-red-300 bg-red-50" }
      : behindMinutes < 0
        ? { text: `${minuteWord(-behindMinutes)} ahead`, tone: "text-green-700", box: "border-green-300 bg-green-50" }
        : { text: "On time", tone: "text-green-700", box: "border-green-300 bg-green-50" }

  const today = isoDateOf(now)
  const otherDay = Boolean(sessionDateIso && sessionDateIso !== today)
  const timeText = new Date(now).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
  const seconds = String(new Date(now).getSeconds()).padStart(2, "0")

  const stepName = (step: { label: string; who: string }) => (step.who ? `${step.label}: ${step.who}` : step.label)

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Live clock for ${session.session_label}`}
      className="conducting-no-print fixed inset-0 z-[90] flex flex-col bg-white text-gray-900 print:hidden"
    >
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-gray-200 bg-indigo-600 px-4 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] text-white">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wide text-indigo-100">Live clock</p>
          <p className="truncate text-base font-semibold sm:text-lg">{session.session_label}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="tap-target inline-flex shrink-0 items-center justify-center gap-1 rounded-md border border-white/40 px-3 text-sm font-medium hover:bg-white/10"
        >
          <X className="h-4 w-4" aria-hidden />
          Close
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto w-full max-w-3xl px-4 py-4">
          <div className="text-center">
            <p className="text-6xl font-bold tabular-nums leading-none tracking-tight sm:text-8xl">
              {timeText.replace(/\s?(AM|PM)$/i, "")}
              <span className="ml-1 text-2xl font-semibold text-gray-500 sm:text-4xl">
                :{seconds} {/PM$/i.test(timeText) ? "pm" : "am"}
              </span>
            </p>
            {startMin != null && plannedEndMin != null ? (
              <p className="mt-2 text-sm text-gray-600 sm:text-base">
                Starts {formatClockMinutes(startMin)}. The program as planned ends {formatClockMinutes(plannedEndMin)}
                {scheduledEndMin != null ? `; the session is scheduled to ${formatClockMinutes(scheduledEndMin)}` : ""}.
              </p>
            ) : (
              <p className="mt-2 text-sm text-amber-800 sm:text-base">
                This session has no start time yet. Set one on the Sessions tab to see planned times and whether the
                session is ahead or behind.
              </p>
            )}
            {otherDay && sessionDateIso ? (
              <p className="mt-1 text-sm text-amber-800">
                This session is planned for{" "}
                {new Date(sessionDateIso + "T12:00:00").toLocaleDateString("en-US", {
                  weekday: "long",
                  month: "long",
                  day: "numeric",
                })}
                , so today the clock is for practice.
              </p>
            ) : null}
          </div>

          {plan.steps.length === 0 ? (
            <p className="mt-6 rounded-lg border border-dashed border-gray-300 px-4 py-8 text-center text-gray-600">
              This session has no program items yet. Add them on the Sessions tab.
            </p>
          ) : (
            <>
              {standing && projection && currentStep ? (
                <div className={`mt-4 rounded-xl border-2 px-4 py-4 text-center ${standing.box}`}>
                  <p className={`text-4xl font-bold leading-tight sm:text-6xl ${standing.tone}`}>{standing.text}</p>
                  <p className="mt-2 text-base text-gray-800 sm:text-lg">
                    Expected to end {formatClockMinutes(minutesOfDay(projection.projectedEndMs))}
                    {plannedEndMin != null ? ` (planned ${formatClockMinutes(plannedEndMin)})` : ""}
                  </p>
                  {scheduledEndMin != null ? (
                    (() => {
                      const overMs = projection.projectedEndMs - (midnightMs + scheduledEndMin * 60_000)
                      const n = wholeMinutes(overMs)
                      return (
                        <p className={`text-sm sm:text-base ${overMs > 30_000 ? "font-semibold text-red-700" : "text-gray-600"}`}>
                          {n === 0
                            ? `Right at the scheduled end, ${formatClockMinutes(scheduledEndMin)}`
                            : overMs > 0
                              ? `${minuteWord(n)} past the scheduled end, ${formatClockMinutes(scheduledEndMin)}`
                              : `${minuteWord(n)} before the scheduled end, ${formatClockMinutes(scheduledEndMin)}`}
                        </p>
                      )
                    })()
                  ) : null}
                </div>
              ) : (
                <div className="mt-4 rounded-xl border-2 border-indigo-200 bg-indigo-50 px-4 py-4 text-center">
                  {startMin == null ? (
                    <p className="text-lg font-semibold text-indigo-900">Tap the item that is happening now.</p>
                  ) : nowMin < startMin ? (
                    <p className="text-2xl font-bold text-indigo-900 sm:text-3xl">
                      Starts in {minuteWord(Math.max(1, Math.ceil(startMin - nowMin)))}
                    </p>
                  ) : plannedStep ? (
                    <>
                      <p className="text-sm font-medium uppercase tracking-wide text-indigo-700">By the plan, now</p>
                      <p className="mt-1 break-words text-2xl font-bold text-indigo-950 sm:text-3xl">
                        {stepName(plannedStep)}
                      </p>
                      <p className="text-base text-indigo-900">
                        until {formatClockMinutes(startMin + plannedStep.offsetMinutes + plannedStep.minutes)}
                      </p>
                    </>
                  ) : (
                    <p className="text-xl font-bold text-indigo-900 sm:text-2xl">
                      The program as planned ended at {plannedEndMin != null ? formatClockMinutes(plannedEndMin) : ""}
                    </p>
                  )}
                  {!currentStep ? (
                    <p className="mt-2 text-sm text-indigo-900">
                      Tap the item that is actually happening to see how far ahead or behind the session is.
                    </p>
                  ) : null}
                </div>
              )}

              {currentStep && stepRemainingMs != null ? (
                <div className="mt-3 rounded-xl border border-gray-200 bg-gray-50 px-4 py-3">
                  <p className="text-xs font-medium uppercase tracking-wide text-gray-500">In progress</p>
                  <p className="break-words text-xl font-semibold text-gray-900 sm:text-2xl">{stepName(currentStep)}</p>
                  <p
                    className={`text-base sm:text-lg ${
                      currentStep.minutes > 0 && stepRemainingMs < 0 ? "font-semibold text-red-700" : "text-gray-700"
                    }`}
                  >
                    {currentStep.minutes <= 0
                      ? "No set length"
                      : stepRemainingMs >= 0
                        ? `${minuteWord(Math.ceil(stepRemainingMs / 60_000))} left of ${currentStep.minutes}`
                        : `${minuteWord(Math.max(1, wholeMinutes(stepRemainingMs)))} over its ${currentStep.minutes}`}
                  </p>
                  <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                    {nextStep ? (
                      <Button
                        type="button"
                        className="h-auto min-h-[56px] flex-1 whitespace-normal break-words px-4 py-2 text-base"
                        onClick={() => markInProgress(nextStep.id)}
                      >
                        Next: {stepName(nextStep)}
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-[56px] bg-white px-4 text-base sm:min-h-0 sm:h-auto"
                      onClick={() => setInProgress(null)}
                    >
                      Clear
                    </Button>
                  </div>
                </div>
              ) : null}

              <ol className="mt-4 space-y-2">
                {plan.steps.map((step, index) => {
                  const isCurrent = index === currentIndex
                  const isPast = currentIndex >= 0 && index < currentIndex
                  const isPlannedNow = index === plannedIndex && !isCurrent
                  return (
                    <li key={step.id}>
                      <button
                        type="button"
                        onClick={() => markInProgress(step.id)}
                        aria-pressed={isCurrent}
                        className={`flex min-h-[56px] w-full items-center gap-3 rounded-lg border px-3 py-2 text-left ${
                          isCurrent
                            ? "border-indigo-600 bg-indigo-600 text-white"
                            : isPlannedNow
                              ? "border-indigo-300 bg-indigo-50 text-gray-900"
                              : isPast
                                ? "border-gray-200 bg-white text-gray-400"
                                : "border-gray-200 bg-white text-gray-900"
                        }`}
                      >
                        <span className="w-[4.75rem] shrink-0 text-base font-semibold tabular-nums sm:w-24 sm:text-lg">
                          {startMin != null
                            ? formatClockMinutes(startMin + step.offsetMinutes)
                            : `+${step.offsetMinutes} min`}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block break-words text-base font-semibold leading-snug sm:text-lg">
                            {step.label}
                          </span>
                          {step.who || step.detail ? (
                            <span className={`block break-words text-sm ${isCurrent ? "text-indigo-100" : isPast ? "text-gray-400" : "text-gray-600"}`}>
                              {[step.who, step.detail].filter(Boolean).join(" · ")}
                            </span>
                          ) : null}
                          {isCurrent ? (
                            <span className="block text-xs font-medium uppercase tracking-wide text-indigo-100">
                              In progress
                            </span>
                          ) : isPlannedNow ? (
                            <span className="block text-xs font-medium uppercase tracking-wide text-indigo-700">
                              By the plan, now
                            </span>
                          ) : null}
                        </span>
                        <span className="shrink-0 text-sm tabular-nums sm:text-base">
                          {step.minutes > 0 ? minuteWord(step.minutes) : ""}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ol>
              <p className="mt-3 text-center text-xs text-gray-500">
                Planned times come from the session start time and each item&apos;s minutes. Nothing on this screen is
                saved or printed.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
