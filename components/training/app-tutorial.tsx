"use client"

import Link from "next/link"
import { ArrowRight } from "lucide-react"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { CheckOffList } from "@/components/training/check-off-list"
import {
  BackToTraining,
  ProgressBar,
  TrainingNotice,
  openLinkClass,
} from "@/components/training/training-ui"
import { APP_TUTORIAL, type TutorialSection } from "@/lib/training/app-tutorial"
import {
  TUTORIAL_STORAGE_KEY,
  canOpenAppLink,
  splitTutorialForRole,
  tutorialLessonId,
} from "@/lib/training/app-tutorial-audience"
import { countProgress } from "@/lib/training/regimen-types"
import { useTrainingProgress } from "@/lib/training/use-role-training-progress"

function SectionBody({
  section,
  role,
  done,
  saving,
  canSave,
  onToggle,
}: {
  section: TutorialSection
  role: string | null
  done: boolean
  saving: boolean
  canSave: boolean
  onToggle: () => void
}) {
  const links = [section.link, ...(section.moreLinks ?? [])].filter(
    (link): link is NonNullable<typeof link> => Boolean(link) && canOpenAppLink(role, link!.href)
  )
  return (
    <div className="space-y-4">
      <ol className="list-decimal space-y-2 pl-5 text-base leading-relaxed text-gray-800">
        {section.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      {links.length > 0 || canSave ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end">
          {links.map((link) => (
            <Link key={link.href} href={link.href} className={openLinkClass}>
              {link.label} <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
          ))}
          {canSave ? (
            <Button
              type="button"
              variant={done ? "outline" : "default"}
              onClick={onToggle}
              disabled={saving}
              className="min-h-[44px] w-full sm:w-auto"
            >
              {done ? "Not yet" : "Got it"}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

/** The "Using the Stake App" guide. All of its wording comes from lib/training/app-tutorial.ts. */
export function AppTutorial() {
  const { loading, error, role, completedIds, savingIds, canSave, toggle } = useTrainingProgress()
  const { mine, others } = splitTutorialForRole(role)
  const progress = countProgress(
    mine.map((section) => tutorialLessonId(section.id)),
    completedIds
  )

  const isDone = (section: TutorialSection) => completedIds.has(tutorialLessonId(section.id))
  const renderBody = (
    section: TutorialSection,
    { done, openNext }: { done: boolean; openNext: () => void }
  ) => (
    <SectionBody
      section={section}
      role={role}
      done={done}
      saving={savingIds.has(tutorialLessonId(section.id))}
      canSave={canSave && !loading}
      onToggle={() => {
        if (!done) openNext()
        void toggle(TUTORIAL_STORAGE_KEY, tutorialLessonId(section.id))
      }}
    />
  )

  return (
    <div className="mx-auto max-w-3xl space-y-5 p-4 sm:p-6">
      <BackToTraining />

      <header className="space-y-2">
        <h1 className="text-2xl font-bold text-gray-900 sm:text-3xl">{APP_TUTORIAL.title}</h1>
        <p className="text-sm leading-relaxed text-gray-700 sm:text-base">{APP_TUTORIAL.summary}</p>
        <p className="text-sm leading-relaxed text-gray-600">{APP_TUTORIAL.intro}</p>
      </header>

      {loading ? (
        <p className="text-sm text-gray-500">Loading your progress…</p>
      ) : (
        <>
          {canSave ? (
            <Card>
              <CardContent className="space-y-2 p-4 sm:p-5">
                <ProgressBar progress={progress} noun="Parts of the guide" />
                {progress.complete ? (
                  <p className="text-sm text-gray-700">{APP_TUTORIAL.finished}</p>
                ) : null}
              </CardContent>
            </Card>
          ) : null}

          <TrainingNotice message={error} />

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-gray-900">For you</h2>
            <CheckOffList
              items={mine}
              isDone={isDone}
              ready
              meta={(section) => `For: ${section.forWho}`}
              renderBody={renderBody}
            />
          </section>

          {others.length > 0 ? (
            <section className="space-y-3">
              <div>
                <h2 className="text-lg font-semibold text-gray-900">Everything else</h2>
                <p className="text-sm text-gray-600">
                  Other leaders use these parts of the app. They do not count toward your progress.
                </p>
              </div>
              <CheckOffList
                items={others}
                isDone={isDone}
                ready
                startOpen={false}
                numbered={false}
                meta={(section) => `For: ${section.forWho}`}
                renderBody={renderBody}
              />
            </section>
          ) : null}
        </>
      )}
    </div>
  )
}
