"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { Check, Copy } from "lucide-react"
import { Button } from "@/components/ui/button"
import { createClient } from "@/lib/supabase/client"
import { canAccessCallingTracker } from "@/lib/auth/module-access"
import { useLiveRefresh } from "@/lib/live/use-live-refresh"
import { todayIsoDate } from "@/lib/conferences/conference-tasks"
import {
  TRACKER_COLUMNS,
  buildBusinessWindow,
  buildStakeBusiness,
  describeBusinessWindow,
  stakeBusinessText,
  type BusinessGroup,
  type ConferenceDates,
  type TrackerCallingRow,
} from "@/lib/conferences/stake-business-from-callings"

type LoadState = "loading" | "ready" | "no_access" | "error"

/** Groups that are always shown, with "None recorded" when empty. */
const ALWAYS_SHOWN = new Set(["sustain", "releases", "mp_sustain", "mp_ratify"])

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Fall through to the older way below.
  }
  try {
    const area = document.createElement("textarea")
    area.value = text
    area.setAttribute("readonly", "")
    area.style.position = "fixed"
    area.style.opacity = "0"
    document.body.appendChild(area)
    area.select()
    const ok = document.execCommand("copy")
    area.remove()
    return ok
  } catch {
    return false
  }
}

/**
 * Read-only list, taken from the calling tracker, of what should be presented
 * in this conference. Never writes to the tracker.
 */
export function StakeBusinessFromTracker({
  event,
}: {
  event: ConferenceDates & { stake_id?: string | null }
}) {
  const [state, setState] = useState<LoadState>("loading")
  const [rows, setRows] = useState<TrackerCallingRow[]>([])
  const [events, setEvents] = useState<ConferenceDates[]>([])
  const [copied, setCopied] = useState<"idle" | "done" | "failed">("idle")
  const roleRef = useRef<string | null | undefined>(undefined)
  const loadedOnceRef = useRef(false)
  const stakeId = event.stake_id ?? null

  const load = useCallback(async () => {
    const supabase = createClient()
    try {
      if (roleRef.current === undefined) {
        const {
          data: { user },
        } = await supabase.auth.getUser()
        if (user) {
          const { data } = await supabase.from("users").select("role").eq("id", user.id).maybeSingle()
          roleRef.current = (data?.role as string | undefined) ?? null
        } else {
          roleRef.current = null
        }
      }
      if (!canAccessCallingTracker(roleRef.current)) {
        setState("no_access")
        return
      }

      let callingsQuery = supabase.from("callings").select(TRACKER_COLUMNS)
      if (stakeId) callingsQuery = callingsQuery.eq("stake_id", stakeId)
      const [callingsRes, eventsRes] = await Promise.all([
        callingsQuery,
        supabase.from("special_events").select("id, title, event_type, start_date, end_date"),
      ])
      if (callingsRes.error || eventsRes.error) {
        if (!loadedOnceRef.current) setState("error")
        return
      }
      setRows((callingsRes.data || []) as unknown as TrackerCallingRow[])
      setEvents((eventsRes.data || []) as ConferenceDates[])
      loadedOnceRef.current = true
      setState("ready")
    } catch {
      if (!loadedOnceRef.current) setState("error")
    }
  }, [stakeId])

  useEffect(() => {
    void load()
  }, [load])

  useLiveRefresh({
    tables: ["callings", "special_events"],
    enabled: state === "ready",
    refresh: load,
    pollMs: 5000,
  })

  const today = todayIsoDate()
  const businessWindow = useMemo(
    () => buildBusinessWindow(event, events, today),
    [event.id, event.start_date, event.end_date, event.event_type, events, today] // eslint-disable-line react-hooks/exhaustive-deps
  )
  const groups: BusinessGroup[] = useMemo(
    () => (state === "ready" ? buildStakeBusiness(rows, businessWindow, events) : []),
    [state, rows, businessWindow, events]
  )
  const shown = groups.filter((g) => ALWAYS_SHOWN.has(g.key) || g.entries.length > 0)
  const copyCount = groups.filter((g) => !g.excludeFromCopy).reduce((sum, g) => sum + g.entries.length, 0)

  const onCopy = async () => {
    const ok = await copyText(stakeBusinessText(event.title, businessWindow, groups))
    setCopied(ok ? "done" : "failed")
    window.setTimeout(() => setCopied("idle"), 3000)
  }

  return (
    <div className="rounded-lg border border-gray-200 bg-white p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-gray-800">From the Calling Tracker</h3>
          <p className="mt-1 text-xs text-gray-500">
            What the calling tracker shows should be presented at this conference
            {state === "ready" ? `, ${describeBusinessWindow(businessWindow)}` : ""}. This list cannot be changed here;
            make changes in the calling tracker.
          </p>
        </div>
        {state === "ready" ? (
          <Button
            type="button"
            variant="outline"
            className="min-h-[44px] w-full shrink-0 sm:w-auto"
            onClick={() => void onCopy()}
          >
            {copied === "done" ? <Check className="mr-2 h-4 w-4" /> : <Copy className="mr-2 h-4 w-4" />}
            {copied === "done" ? "Copied" : "Copy list"}
          </Button>
        ) : null}
      </div>

      {copied === "failed" ? (
        <p className="mt-2 text-xs text-red-700">The list could not be copied. Select the names below and copy them by hand.</p>
      ) : null}

      {state === "loading" ? <p className="mt-3 text-sm text-gray-500">Reading the calling tracker.</p> : null}

      {state === "no_access" ? (
        <p className="mt-3 rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-700">
          The calling tracker is open only to the stake presidency, clerks and executive secretaries, so this list is
          not shown for your sign-in.
        </p>
      ) : null}

      {state === "error" ? (
        <div className="mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <p>The calling tracker could not be read just now.</p>
          <Button
            type="button"
            variant="outline"
            className="mt-2 min-h-[44px] bg-white"
            onClick={() => {
              setState("loading")
              void load()
            }}
          >
            Try again
          </Button>
        </div>
      ) : null}

      {state === "ready" ? (
        <>
          {!businessWindow.upcoming ? (
            <p className="mt-3 rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-700">
              This conference is in the past, so only entries dated in its period are listed. Names still waiting to be
              sustained will show on the next conference.
            </p>
          ) : null}

          <div className="mt-3 space-y-4">
            {shown.map((group) => (
              <section key={group.key}>
                <h4 className="text-sm font-semibold text-gray-900">
                  {group.title}
                  <span className="ml-2 font-normal text-gray-500">({group.entries.length})</span>
                </h4>
                <p className="mt-0.5 text-xs text-gray-500">{group.note}</p>
                {group.entries.length === 0 ? (
                  <p className="mt-1 text-sm italic text-gray-400">None recorded.</p>
                ) : (
                  <ul className="mt-1.5 divide-y divide-gray-100 rounded-md border border-gray-200">
                    {group.entries.map((entry) => (
                      <li key={entry.key} className="px-3 py-2 text-sm">
                        <span className="font-medium text-gray-900">{entry.name}</span>
                        {entry.calling ? <span className="text-gray-700">, {entry.calling}</span> : null}
                        {entry.detail ? (
                          <span className="block break-words text-xs text-gray-500">{entry.detail}</span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </div>

          <p className="mt-4 text-xs text-gray-500">
            Left off this list: ward callings (they are sustained in their own wards), assignments, and anything marked
            &ldquo;Ratified in stake conference&rdquo; in the tracker.
            {copyCount > 0 ? " Copy list leaves out the names that are still in process." : ""}{" "}
            <Link href="/modules/leadership" className="font-medium text-indigo-600 underline underline-offset-2 hover:text-indigo-800">
              Open the calling tracker
            </Link>
          </p>
        </>
      ) : null}
    </div>
  )
}
