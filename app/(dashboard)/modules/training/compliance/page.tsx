"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { RefreshCw } from "lucide-react"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { BackToTraining, TrainingNotice } from "@/components/training/training-ui"
import { createClient } from "@/lib/supabase/client"
import { APP_TUTORIAL } from "@/lib/training/app-tutorial"
import { tutorialLessonIdsForRole } from "@/lib/training/app-tutorial-audience"
import { trackForRole } from "@/lib/training/curricula"
import { countProgress, curriculumProgress, type ProgressCount } from "@/lib/training/regimen-types"
import { trainingRoleLabel } from "@/lib/training/role-labels"
import { canEditStakePermissionRoster } from "@/lib/settings/stake-office-slugs"
import { cn } from "@/lib/utils/cn"

type PersonRow = {
  id: string
  name: string
  role: string | null
  tutorial: ProgressCount
  track: { title: string; exact: boolean; progress: ProgressCount } | null
}

type LoadState =
  | { status: "loading" }
  | { status: "not_allowed" }
  | { status: "error" }
  | { status: "ready"; people: PersonRow[] }

function ProgressLine({ label, progress }: { label: string; progress: ProgressCount }) {
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="min-w-0 break-words text-gray-700">{label}</span>
        <span
          className={cn(
            "shrink-0 font-medium",
            progress.complete ? "text-green-700" : progress.done > 0 ? "text-gray-900" : "text-gray-500"
          )}
        >
          {progress.complete ? "Finished" : progress.done === 0 ? "Not started" : `${progress.done} of ${progress.total}`}
        </span>
      </div>
      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-gray-200" aria-hidden>
        <div
          className={cn("h-full rounded-full", progress.complete ? "bg-green-600" : "bg-indigo-600")}
          style={{ width: `${progress.percent}%` }}
        />
      </div>
    </div>
  )
}

/** Who has finished the app guide and their role track. For the people who manage logins. */
export default function WhoHasFinishedPage() {
  const supabase = useMemo(() => createClient(), [])
  const [state, setState] = useState<LoadState>({ status: "loading" })

  const load = useCallback(async () => {
    setState({ status: "loading" })
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser()
      if (!user) {
        setState({ status: "not_allowed" })
        return
      }
      const { data: me } = await supabase
        .from("users")
        .select("role, stake_id")
        .eq("id", user.id)
        .maybeSingle()
      if (!canEditStakePermissionRoster(me?.role)) {
        setState({ status: "not_allowed" })
        return
      }

      let usersQuery = supabase.from("users").select("id, email, full_name, role")
      if (me?.stake_id) usersQuery = usersQuery.eq("stake_id", me.stake_id)
      const [usersRes, progressRes] = await Promise.all([
        usersQuery,
        supabase.from("role_training_progress").select("user_id, lesson_id, status"),
      ])
      if (usersRes.error) throw usersRes.error
      if (progressRes.error) throw progressRes.error

      const doneByUser = new Map<string, Set<string>>()
      for (const row of progressRes.data ?? []) {
        if (row.status !== "completed") continue
        const userId = row.user_id as string
        if (!doneByUser.has(userId)) doneByUser.set(userId, new Set())
        doneByUser.get(userId)!.add(row.lesson_id as string)
      }

      const none = new Set<string>()
      const people: PersonRow[] = (usersRes.data ?? []).map((u) => {
        const role = (u.role as string | null) ?? null
        const done = doneByUser.get(u.id as string) ?? none
        const track = trackForRole(role)
        return {
          id: u.id as string,
          name: ((u.full_name as string | null) || (u.email as string | null) || "No name").trim(),
          role,
          tutorial: countProgress(tutorialLessonIdsForRole(role), done),
          track: track
            ? {
                title: track.curriculum.title,
                exact: track.exact,
                progress: curriculumProgress(track.curriculum, done),
              }
            : null,
        }
      })
      people.sort((a, b) => a.name.localeCompare(b.name))
      setState({ status: "ready", people })
    } catch (err) {
      console.error("[training-who-has-finished]", err)
      setState({ status: "error" })
    }
  }, [supabase])

  useEffect(() => {
    void load()
  }, [load])

  const people = state.status === "ready" ? state.people : []
  const finishedGuide = people.filter((p) => p.tutorial.complete).length

  return (
    <div className="mx-auto max-w-3xl space-y-5 p-4 sm:p-6">
      <BackToTraining />

      <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-gray-900 sm:text-3xl">Who has finished</h1>
          <p className="mt-2 text-gray-600">
            Each person checks off their own training. This page shows how far everyone with a login has come.
          </p>
        </div>
        {state.status === "ready" || state.status === "error" ? (
          <Button
            type="button"
            variant="outline"
            onClick={() => void load()}
            className="min-h-[44px] w-full shrink-0 gap-1.5 sm:w-auto"
          >
            <RefreshCw className="h-4 w-4" aria-hidden /> Refresh
          </Button>
        ) : null}
      </header>

      {state.status === "loading" ? <p className="text-sm text-gray-500">Loading…</p> : null}

      {state.status === "not_allowed" ? (
        <Card>
          <CardContent className="p-4 text-sm text-gray-700 sm:p-5">
            This page is for the stake presidency, clerks and executive secretaries. Your own progress is on
            the Training page.
          </CardContent>
        </Card>
      ) : null}

      {state.status === "error" ? (
        <TrainingNotice message="The list could not be loaded. Tap Refresh to try again." />
      ) : null}

      {state.status === "ready" ? (
        people.length === 0 ? (
          <Card>
            <CardContent className="p-4 text-sm text-gray-700 sm:p-5">No one has a login yet.</CardContent>
          </Card>
        ) : (
          <>
            <p className="text-sm text-gray-700">
              {finishedGuide} of {people.length} {people.length === 1 ? "person has" : "people have"} finished
              the app guide.
            </p>
            <ul className="space-y-3">
              {people.map((person) => (
                <li key={person.id}>
                  <Card>
                    <CardContent className="space-y-3 p-4 sm:p-5">
                      <div className="min-w-0">
                        <p className="break-words text-base font-semibold text-gray-900">{person.name}</p>
                        <p className="text-sm text-gray-500">{trainingRoleLabel(person.role)}</p>
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2 sm:gap-6">
                        <ProgressLine label={APP_TUTORIAL.title} progress={person.tutorial} />
                        {person.track ? (
                          <ProgressLine
                            label={
                              person.track.exact
                                ? `${person.track.title} track`
                                : `${person.track.title} track (closest)`
                            }
                            progress={person.track.progress}
                          />
                        ) : (
                          <p className="text-sm text-gray-500">No track for this calling.</p>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                </li>
              ))}
            </ul>
          </>
        )
      ) : null}
    </div>
  )
}
