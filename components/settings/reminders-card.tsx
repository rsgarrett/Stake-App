"use client"

import { useCallback, useEffect, useState } from "react"
import { format } from "date-fns"
import { Mail } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { NeedsDatabaseUpdate } from "@/components/ui/needs-database-update"

interface ReminderStatus {
  email: string
  tablesReady: boolean
  receiving: boolean
  leader: boolean
  missing?: string[]
  sendingFrom?: string | null
  weeklyDay?: number
  nextRun?: { name: string; email: string; subject: string }[]
  previewError?: string
  recent?: { recipient_email: string; kind: string; status: string; error: string | null; sent_at: string }[]
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]

const SETTING_HELP: Record<string, string> = {
  REMINDER_EMAIL_USER: "the Gmail address reminders are sent from",
  REMINDER_EMAIL_APP_PASSWORD: "a Google app password for that address",
  CRON_SECRET: "any long random text, so only the daily job can send",
}

/**
 * Email reminders: each person's own on/off switch, and for stake leaders
 * whether sending is set up, who would be emailed next, and a test button.
 */
export function RemindersCard() {
  const [status, setStatus] = useState<ReminderStatus | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/reminders", { cache: "no-store" })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || "Could not load reminder settings.")
      setStatus(json as ReminderStatus)
      setLoadError(null)
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not load reminder settings.")
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const act = async (action: "stop" | "resume" | "test") => {
    setBusy(true)
    setNotice(null)
    try {
      const res = await fetch("/api/reminders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || "That did not work. Please try again.")
      if (action === "test") setNotice({ ok: true, text: `Test email sent to ${json.sentTo}. Check your inbox.` })
      await load()
    } catch (err) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : "That did not work. Please try again." })
    } finally {
      setBusy(false)
    }
  }

  const missing = status?.missing ?? []
  const sendingOn = status?.leader && status.tablesReady && missing.length === 0

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Mail className="h-5 w-5 text-indigo-600" /> Email reminders
        </CardTitle>
        <CardDescription>
          A short email a day or two before your council and presidency meetings, and one a week with your open
          assignments. Nothing is sent when there is nothing to say.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {loadError && <p className="text-sm text-red-700">{loadError}</p>}
        {!status && !loadError && <p className="text-sm text-gray-500">Loading…</p>}

        {status && !status.tablesReady && <NeedsDatabaseUpdate feature="Email reminders" />}

        {status && status.tablesReady && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-gray-200 px-3 py-2">
            <p className="min-w-0 text-sm text-gray-800">
              {status.receiving ? "Reminders are sent to " : "Reminders are turned off for "}
              <span className="font-medium">{status.email || "your login"}</span>.
            </p>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => void act(status.receiving ? "stop" : "resume")}
              className="min-h-[44px] sm:min-h-0"
            >
              {status.receiving ? "Stop my reminders" : "Turn my reminders back on"}
            </Button>
          </div>
        )}

        {status?.leader && (
          <div className="space-y-3 border-t border-gray-100 pt-4">
            <h3 className="text-sm font-semibold text-gray-900">For stake leaders</h3>

            {missing.length > 0 ? (
              <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                <p className="font-medium">Sending is off. These settings still need a value in Vercel:</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-5">
                  {missing.map((m) => (
                    <li key={m}>
                      <code className="rounded bg-amber-100 px-1 text-xs">{m}</code> — {SETTING_HELP[m] ?? ""}
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="text-sm text-gray-700">
                {sendingOn ? "Sending is on. " : ""}
                Reminders go out each morning from <span className="font-medium">{status.sendingFrom}</span>; the
                weekly summary goes out on {WEEKDAYS[status.weeklyDay ?? 6]}.
              </p>
            )}

            {status.tablesReady && (
              <div>
                <p className="mb-1 text-sm font-medium text-gray-800">
                  {missing.length > 0 ? "If sending were on, the next run would email:" : "The next run will email:"}
                </p>
                {status.previewError ? (
                  <p className="text-sm text-red-700">{status.previewError}</p>
                ) : (status.nextRun ?? []).length === 0 ? (
                  <p className="text-sm text-gray-500">Nobody — nothing is due in the next two days.</p>
                ) : (
                  <ul className="max-h-56 divide-y divide-gray-100 overflow-y-auto rounded-md border border-gray-200 text-sm">
                    {(status.nextRun ?? []).map((m) => (
                      <li key={m.email} className="px-3 py-1.5">
                        <span className="font-medium text-gray-900">{m.name || m.email}</span>
                        <span className="block truncate text-xs text-gray-500">{m.subject}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {(status.recent ?? []).length > 0 && (
              <div>
                <p className="mb-1 text-sm font-medium text-gray-800">Recently sent</p>
                <ul className="divide-y divide-gray-100 rounded-md border border-gray-200 text-xs text-gray-600">
                  {(status.recent ?? []).map((r, i) => (
                    <li key={i} className="flex flex-wrap gap-x-3 px-3 py-1.5">
                      <span className="tabular-nums">{format(new Date(r.sent_at), "MMM d, h:mm a")}</span>
                      <span className="min-w-0 flex-1 truncate">{r.recipient_email}</span>
                      <span className={r.status === "failed" ? "font-medium text-red-700" : ""}>
                        {r.status === "failed" ? `Not delivered${r.error ? `: ${r.error}` : ""}` : r.kind}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <Button
              variant="outline"
              disabled={busy || !status.tablesReady}
              onClick={() => void act("test")}
              className="min-h-[44px] sm:min-h-0"
            >
              {busy ? "Working…" : "Send me a test email"}
            </Button>
          </div>
        )}

        {notice && (
          <p
            role="status"
            className={`rounded-md border px-3 py-2 text-sm ${
              notice.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-red-200 bg-red-50 text-red-700"
            }`}
          >
            {notice.text}
          </p>
        )}
      </CardContent>
    </Card>
  )
}
