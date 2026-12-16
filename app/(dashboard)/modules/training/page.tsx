"use client"

import Link from "next/link"
import { ArrowRight, BookOpen, ChevronRight, ClipboardCheck, Smartphone } from "lucide-react"
import { Card, CardContent } from "@/components/ui/card"
import { buttonVariants } from "@/components/ui/button"
import { ChurchWebLink } from "@/components/church-web-link"
import { ProgressBar, TrainingNotice } from "@/components/training/training-ui"
import { APP_TUTORIAL } from "@/lib/training/app-tutorial"
import { tutorialLessonIdsForRole } from "@/lib/training/app-tutorial-audience"
import { ALL_CURRICULA, trackForRole } from "@/lib/training/curricula"
import { LINKS, handbookChapterUrl } from "@/lib/training/curricula/shared-links"
import {
  countProgress,
  curriculumHref,
  curriculumMinutes,
  curriculumProgress,
  type RoleCurriculum,
} from "@/lib/training/regimen-types"
import { useTrainingProgress } from "@/lib/training/use-role-training-progress"
import { canEditStakePermissionRoster } from "@/lib/settings/stake-office-slugs"

const TUTORIAL_PATH = "/modules/training/getting-started"

const rowLinkClass =
  "flex min-h-[56px] items-center gap-3 px-4 py-3 hover:bg-gray-50 sm:px-5"

function TrackCard({
  curriculum,
  completedIds,
  showProgress,
}: {
  curriculum: RoleCurriculum
  completedIds: ReadonlySet<string>
  /** Always show the bar (the person's own track). Other tracks show it once started. */
  showProgress: boolean
}) {
  const progress = curriculumProgress(curriculum, completedIds)
  return (
    <Card className="overflow-hidden">
      <Link href={curriculumHref(curriculum)} className="block p-4 hover:bg-gray-50 sm:p-5">
        <span className="flex items-start gap-3">
          <span className="min-w-0 flex-1">
            <span className="block text-base font-semibold text-gray-900">{curriculum.title}</span>
            <span className="block text-sm text-gray-600">{curriculum.audience}</span>
            <span className="mt-1 block text-sm text-gray-500">
              {curriculum.lessons.length} short lessons. About {curriculumMinutes(curriculum)} minutes.
            </span>
          </span>
          <ChevronRight className="mt-1 h-5 w-5 shrink-0 text-gray-400" aria-hidden />
        </span>
        {showProgress || progress.done > 0 ? (
          <ProgressBar progress={progress} noun="Lessons" className="mt-3" />
        ) : null}
      </Link>
    </Card>
  )
}

export default function TrainingPage() {
  const { loading, error, role, completedIds, canSave } = useTrainingProgress()

  const tutorialProgress = countProgress(tutorialLessonIdsForRole(role), completedIds)
  const tutorialButton = tutorialProgress.complete
    ? "Review the guide"
    : tutorialProgress.done > 0
      ? "Continue the guide"
      : "Start the guide"

  const mine = trackForRole(role)
  const otherTracks = ALL_CURRICULA.filter((c) => c.key !== mine?.curriculum.key)
  const seesWhoFinished = canEditStakePermissionRoster(role)

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-4 sm:p-6">
      <header>
        <h1 className="text-2xl font-bold text-gray-900 sm:text-3xl">Training</h1>
        <p className="mt-2 text-gray-600">
          Start with the app guide. Then take the track for your calling.
        </p>
      </header>

      <TrainingNotice message={error} />

      <Card className="border-indigo-200 bg-indigo-50/50">
        <CardContent className="space-y-4 p-4 sm:p-6">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-white">
              <Smartphone className="h-5 w-5" aria-hidden />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wide text-indigo-700">New to the app? Start here</p>
              <h2 className="text-lg font-semibold text-gray-900 sm:text-xl">{APP_TUTORIAL.title}</h2>
              <p className="mt-1 text-sm text-gray-700">{APP_TUTORIAL.summary}</p>
            </div>
          </div>
          {!loading && canSave ? <ProgressBar progress={tutorialProgress} noun="Parts of the guide" /> : null}
          <Link
            href={TUTORIAL_PATH}
            className={buttonVariants({ className: "min-h-[44px] w-full gap-1.5 sm:w-auto" })}
          >
            {loading ? "Open the guide" : tutorialButton} <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        </CardContent>
      </Card>

      {loading ? (
        <p className="text-sm text-gray-500">Loading your training…</p>
      ) : (
        <>
          {mine ? (
            <section className="space-y-3">
              <h2 className="text-lg font-semibold text-gray-900">
                {mine.exact ? "Your track" : "Closest track for your calling"}
              </h2>
              {mine.exact ? null : (
                <div className="text-sm leading-relaxed text-gray-600">
                  <p>
                    There is no separate track for clerks and executive secretaries yet. You serve with the
                    stake presidency, so their track is the closest. Your own duties are in the Handbook.
                  </p>
                  <ChurchWebLink
                    href={handbookChapterUrl(6)}
                    className="inline-flex min-h-[44px] items-center gap-2 font-medium text-indigo-700 hover:underline"
                  >
                    <BookOpen className="h-4 w-4 shrink-0" aria-hidden />
                    Read section 6.4 in chapter 6, Stake Leadership
                  </ChurchWebLink>
                </div>
              )}
              <TrackCard curriculum={mine.curriculum} completedIds={completedIds} showProgress={canSave} />
            </section>
          ) : null}

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-gray-900">{mine ? "Other tracks" : "Tracks by calling"}</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {otherTracks.map((curriculum) => (
                <TrackCard
                  key={curriculum.key}
                  curriculum={curriculum}
                  completedIds={completedIds}
                  showProgress={false}
                />
              ))}
            </div>
          </section>
        </>
      )}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-gray-900">General Handbook</h2>
        <Card className="divide-y divide-gray-100 overflow-hidden">
          <ChurchWebLink href={LINKS.handbook} className={rowLinkClass}>
            <BookOpen className="h-5 w-5 shrink-0 text-indigo-600" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium text-gray-900">Open the General Handbook</span>
              <span className="block text-xs text-gray-500">The full Handbook on ChurchofJesusChrist.org</span>
            </span>
            <ChevronRight className="h-5 w-5 shrink-0 text-gray-400" aria-hidden />
          </ChurchWebLink>
          <Link href="/modules/training/handbook" className={rowLinkClass}>
            <BookOpen className="h-5 w-5 shrink-0 text-indigo-600" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium text-gray-900">Chapters we use most</span>
              <span className="block text-xs text-gray-500">Quick links to the chapters these tracks point to</span>
            </span>
            <ChevronRight className="h-5 w-5 shrink-0 text-gray-400" aria-hidden />
          </Link>
        </Card>
      </section>

      {seesWhoFinished ? (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-gray-900">Across the stake</h2>
          <Card className="overflow-hidden">
            <Link href="/modules/training/compliance" className={rowLinkClass}>
              <ClipboardCheck className="h-5 w-5 shrink-0 text-indigo-600" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-gray-900">Who has finished</span>
                <span className="block text-xs text-gray-500">
                  See how far each person is in the app guide and their track
                </span>
              </span>
              <ChevronRight className="h-5 w-5 shrink-0 text-gray-400" aria-hidden />
            </Link>
          </Card>
        </section>
      ) : null}
    </div>
  )
}
