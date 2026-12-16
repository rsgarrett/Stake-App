import { canAccessCallingTracker, canAccessInterviews } from "@/lib/auth/module-access"
import { canEditStakePermissionRoster } from "@/lib/settings/stake-office-slugs"
import { APP_TUTORIAL, type TutorialAudience, type TutorialSection } from "@/lib/training/app-tutorial"

/**
 * Tutorial check-offs are saved in `role_training_progress`, the same table
 * the role tracks use. That table only accepts the three track keys in
 * `curriculum_key`, so tutorial rows borrow this one. They are told apart from
 * real lessons by the `app-tutorial:` prefix on `lesson_id`.
 */
export const TUTORIAL_STORAGE_KEY = "stake_presidency" as const
export const TUTORIAL_LESSON_PREFIX = "app-tutorial:"

/** The id a tutorial section is saved under. */
export function tutorialLessonId(sectionId: string): string {
  return `${TUTORIAL_LESSON_PREFIX}${sectionId}`
}

/** Does this audience include a person with this `users.role`? */
export function audienceIncludesRole(
  audience: TutorialAudience,
  role: string | null | undefined
): boolean {
  switch (audience) {
    case "everyone":
      return true
    case "callings":
      return canAccessCallingTracker(role)
    case "interviews":
      return canAccessInterviews(role)
    case "login_managers":
      return canEditStakePermissionRoster(role)
  }
}

/**
 * Can a person with this role open this screen? Used to hide "Open it"
 * buttons that would only lead to a "no access" page.
 */
export function canOpenAppLink(role: string | null | undefined, href: string): boolean {
  if (href.startsWith("/modules/leadership/hc-communication")) return true
  if (href.startsWith("/modules/leadership")) return canAccessCallingTracker(role)
  if (href.startsWith("/modules/interviews")) return canAccessInterviews(role)
  return true
}

export type TutorialSplit = {
  /** Sections for this person's role, in file order. */
  mine: TutorialSection[]
  /** The rest, shown under "Everything else". */
  others: TutorialSection[]
}

export function splitTutorialForRole(role: string | null | undefined): TutorialSplit {
  const mine: TutorialSection[] = []
  const others: TutorialSection[] = []
  for (const section of APP_TUTORIAL.sections) {
    if (audienceIncludesRole(section.audience, role)) mine.push(section)
    else others.push(section)
  }
  return { mine, others }
}

/** Saved ids of the sections that count toward this person's tutorial progress. */
export function tutorialLessonIdsForRole(role: string | null | undefined): string[] {
  return splitTutorialForRole(role).mine.map((s) => tutorialLessonId(s.id))
}
