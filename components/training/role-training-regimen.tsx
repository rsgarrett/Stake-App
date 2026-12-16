"use client"

import Link from "next/link"
import { ArrowRight, BookOpen, Clock } from "lucide-react"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { ChurchWebLink } from "@/components/church-web-link"
import { CheckOffList } from "@/components/training/check-off-list"
import {
  BackToTraining,
  ProgressBar,
  TrainingNotice,
  openLinkClass,
} from "@/components/training/training-ui"
import {
  curriculumMinutes,
  curriculumProgress,
  type RoleCurriculum,
  type TrainingLesson,
} from "@/lib/training/regimen-types"
import { STANDARD_DISCLAIMER } from "@/lib/training/curricula/shared-links"
import { canOpenAppLink } from "@/lib/training/app-tutorial-audience"
import { useTrainingProgress } from "@/lib/training/use-role-training-progress"
import { STAKE_VISION_TEXT } from "@/lib/conferences/conducting-sheet-header-quotes"

const headingClass = "text-xs font-semibold uppercase tracking-wide text-gray-500"
const listClass = "mt-1 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-gray-800"

function LessonBody({
  lesson,
  role,
  done,
  saving,
  canSave,
  onToggle,
}: {
  lesson: TrainingLesson
  role: string | null
  done: boolean
  saving: boolean
  canSave: boolean
  onToggle: () => void
}) {
  const appLink = lesson.appLink && canOpenAppLink(role, lesson.appLink.href) ? lesson.appLink : null
  return (
    <div className="space-y-4">
      <section>
        <h3 className={headingClass}>Why it matters</h3>
        <p className="mt-1 text-sm leading-relaxed text-gray-800">{lesson.why}</p>
      </section>

      <section>
        <h3 className={headingClass}>What to do</h3>
        <ul className={listClass}>
          {lesson.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ul>
      </section>

      {lesson.ourStake && lesson.ourStake.length > 0 ? (
        <section className="rounded-md border border-indigo-100 bg-indigo-50/60 p-3">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-indigo-800">In our stake</h3>
          <ul className={listClass}>
            {lesson.ourStake.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </section>
      ) : null}

      <section>
        <h3 className={headingClass}>Read it in the Handbook</h3>
        <ul className="mt-1 divide-y divide-gray-100">
          {lesson.sources.map((source) => (
            <li key={source.label}>
              <ChurchWebLink
                href={source.href}
                className="flex min-h-[44px] items-center gap-2 py-2 text-sm font-medium text-indigo-700 hover:underline"
              >
                <BookOpen className="h-4 w-4 shrink-0" aria-hidden />
                <span className="min-w-0 break-words">{source.label}</span>
              </ChurchWebLink>
            </li>
          ))}
        </ul>
      </section>

      {appLink || canSave ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-end">
          {appLink ? (
            <Link href={appLink.href} className={openLinkClass}>
              {appLink.label} <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
          ) : null}
          {canSave ? (
            <Button
              type="button"
              variant={done ? "outline" : "default"}
              onClick={onToggle}
              disabled={saving}
              className="min-h-[44px] w-full sm:w-auto"
            >
              {done ? "Mark not done" : "Mark done"}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

/** One role track: a short list of lessons that open one at a time. */
export function RoleTrainingRegimen({ curriculum }: { curriculum: RoleCurriculum }) {
  const { loading, error, role, completedIds, savingIds, canSave, toggle } = useTrainingProgress()
  const lessons = curriculum.lessons
  const progress = curriculumProgress(curriculum, completedIds)

  return (
    <div className="mx-auto max-w-3xl space-y-5 p-4 sm:p-6">
      <BackToTraining />

      <header className="space-y-2">
        <p className="text-sm font-medium text-indigo-700">{curriculum.audience}</p>
        <h1 className="text-2xl font-bold text-gray-900 sm:text-3xl">{curriculum.title}</h1>
        <p className="text-sm leading-relaxed text-gray-700 sm:text-base">{curriculum.intro}</p>
        <p className="flex items-center gap-1.5 text-sm text-gray-500">
          <Clock className="h-4 w-4 shrink-0" aria-hidden />
          {lessons.length} short lessons. About {curriculumMinutes(curriculum)} minutes of reading.
        </p>
      </header>

      <Card>
        <CardContent className="space-y-3 p-4 sm:p-5">
          <p className="text-sm leading-relaxed text-gray-700">
            <span className="font-semibold text-gray-900">Our stake vision. </span>
            {STAKE_VISION_TEXT}
          </p>
          {loading ? (
            <p className="text-sm text-gray-500">Loading your progress…</p>
          ) : canSave ? (
            <ProgressBar progress={progress} noun="Lessons" />
          ) : null}
        </CardContent>
      </Card>

      <TrainingNotice message={error} />

      <CheckOffList
        items={lessons}
        isDone={(lesson) => completedIds.has(lesson.id)}
        ready={!loading}
        meta={(lesson) => `${lesson.minutes} min`}
        renderBody={(lesson, { done, openNext }) => (
          <LessonBody
            lesson={lesson}
            role={role}
            done={done}
            saving={savingIds.has(lesson.id)}
            canSave={canSave && !loading}
            onToggle={() => {
              if (!done) openNext()
              void toggle(curriculum.key, lesson.id)
            }}
          />
        )}
      />

      <p className="text-xs leading-relaxed text-gray-500">{STANDARD_DISCLAIMER}</p>
    </div>
  )
}
