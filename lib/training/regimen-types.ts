/**
 * Shapes for the role training tracks (stake presidency, high council, bishopric).
 *
 * A track is a short list of lessons. Every lesson answers three questions:
 *   1. Why does this matter?
 *   2. What do I do?
 *   3. Where is it in the General Handbook?
 *
 * Lessons point to the Handbook instead of restating it. What the Handbook
 * cannot tell a new leader (how this stake does things) goes in `ourStake`.
 */

/** Matches the values allowed in `role_training_progress.curriculum_key`. */
export type CurriculumKey = "stake_presidency" | "high_council" | "bishopric"

/** A link to ChurchofJesusChrist.org (opened through ChurchWebLink). */
export type ResourceLink = {
  label: string
  href: string
}

/** A link to a screen inside this app. */
export type AppLink = {
  label: string
  href: string
}

export type TrainingLesson = {
  /** Never change an id after people have started checking lessons off. */
  id: string
  title: string
  /** Rough reading time. */
  minutes: number
  /** Why it matters. One or two sentences. */
  why: string
  /** What to do. Short actions. */
  steps: string[]
  /** How this stake does it. Local practice, not Handbook policy. */
  ourStake?: string[]
  /** Where it is in the Handbook (or another official Church page). */
  sources: ResourceLink[]
  /** The screen in this app where the work is done. */
  appLink?: AppLink
}

export type RoleCurriculum = {
  key: CurriculumKey
  /** Page address: /modules/training/<slug> */
  slug: string
  title: string
  shortTitle: string
  audience: string
  intro: string
  lessons: TrainingLesson[]
}

export function curriculumHref(curriculum: RoleCurriculum): string {
  return `/modules/training/${curriculum.slug}`
}

export function curriculumMinutes(curriculum: RoleCurriculum): number {
  return curriculum.lessons.reduce((sum, lesson) => sum + lesson.minutes, 0)
}

export type ProgressCount = {
  total: number
  done: number
  percent: number
  complete: boolean
}

export function countProgress(ids: string[], completedIds: ReadonlySet<string>): ProgressCount {
  const total = ids.length
  const done = ids.filter((id) => completedIds.has(id)).length
  return {
    total,
    done,
    percent: total ? Math.round((done / total) * 100) : 0,
    complete: total > 0 && done === total,
  }
}

export function curriculumProgress(
  curriculum: RoleCurriculum,
  completedIds: ReadonlySet<string>
): ProgressCount {
  return countProgress(
    curriculum.lessons.map((lesson) => lesson.id),
    completedIds
  )
}
