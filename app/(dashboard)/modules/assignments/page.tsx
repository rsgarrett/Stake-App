"use client"

import { useState } from "react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { AssignmentList } from "@/components/assignments/assignment-list"
import { useTableAvailable } from "@/lib/live/use-table-available"
import { useCurrentPerson } from "@/lib/people/use-current-person"
import { NeedsDatabaseUpdate } from "@/components/ui/needs-database-update"

/** Meeting series offered when adding an assignment outside a meeting. */
const SERIES_CHOICES = [
  "stake_presidency",
  "high_council",
  "stake_council",
  "bishops_council",
  "coordinating_council",
]

type View = "mine" | "everyone"

export default function AssignmentsPage() {
  const available = useTableAvailable("assignments")
  const { me } = useCurrentPerson()
  const [view, setView] = useState<View>("mine")
  const [showCompleted, setShowCompleted] = useState(false)

  return (
    <div className="p-4 sm:p-6">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900 sm:text-3xl">Assignments</h1>
        <p className="mt-2 text-sm text-gray-600 sm:text-base">
          Every assignment made in a meeting is kept here until it is done. Open assignments show up on the next
          agenda of the same meeting by themselves.
        </p>
      </div>

      {available === false ? (
        <NeedsDatabaseUpdate feature="The shared assignment list" />
      ) : available === null ? (
        <p className="py-12 text-center text-sm text-gray-500">Loading…</p>
      ) : (
        <Card>
          <CardHeader>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <CardTitle>{view === "mine" ? "My assignments" : "Everyone's assignments"}</CardTitle>
                <CardDescription>
                  {view === "mine"
                    ? me?.name
                      ? `Assignments given to ${me.name}.`
                      : "Assignments given to you."
                    : "Grouped by the person each assignment was given to."}
                </CardDescription>
              </div>
              <div className="flex shrink-0 rounded-lg border border-gray-200 p-0.5">
                {(["mine", "everyone"] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setView(v)}
                    className={`min-h-[44px] rounded-md px-4 text-sm font-medium sm:min-h-0 sm:py-1.5 ${
                      view === v ? "bg-indigo-600 text-white" : "text-gray-600 hover:bg-gray-50"
                    }`}
                  >
                    {v === "mine" ? "Mine" : "Everyone"}
                  </button>
                ))}
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <AssignmentList
              key={`${view}:${showCompleted}`}
              onlyMine={view === "mine"}
              groupByPerson={view === "everyone"}
              showSeries
              includeAllCompleted={showCompleted}
              seriesChoices={SERIES_CHOICES}
            />
            <label className="mt-4 flex min-h-[44px] cursor-pointer items-center gap-2 text-sm text-gray-600 sm:min-h-0">
              <input
                type="checkbox"
                checked={showCompleted}
                onChange={(e) => setShowCompleted(e.target.checked)}
                className="h-4 w-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
              />
              Show everything that has been completed
            </label>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
