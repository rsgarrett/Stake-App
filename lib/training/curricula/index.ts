import type { CurriculumKey, RoleCurriculum } from "@/lib/training/regimen-types"
import { STAKE_PRESIDENCY_CURRICULUM } from "@/lib/training/curricula/stake-presidency"
import { HIGH_COUNCIL_CURRICULUM } from "@/lib/training/curricula/high-council"
import { BISHOPRIC_CURRICULUM } from "@/lib/training/curricula/bishopric"

export { STAKE_PRESIDENCY_CURRICULUM, HIGH_COUNCIL_CURRICULUM, BISHOPRIC_CURRICULUM }

export const ALL_CURRICULA: RoleCurriculum[] = [
  STAKE_PRESIDENCY_CURRICULUM,
  HIGH_COUNCIL_CURRICULUM,
  BISHOPRIC_CURRICULUM,
]

export function getCurriculum(key: CurriculumKey): RoleCurriculum {
  const found = ALL_CURRICULA.find((c) => c.key === key)
  if (!found) throw new Error(`Unknown curriculum: ${key}`)
  return found
}

export type RoleTrack = {
  curriculum: RoleCurriculum
  /**
   * true  = the track was written for this calling.
   * false = there is no track for this calling yet; this is the closest one.
   */
  exact: boolean
}

/**
 * Which track belongs to a signed-in person, from `users.role`.
 * Clerks and executive secretaries have no track of their own. They sit in
 * stake presidency meeting, so that track is shown to them as the closest one.
 * Returns null for roles with no related track (auxiliary leader, viewer).
 */
export function trackForRole(role: string | null | undefined): RoleTrack | null {
  switch (role) {
    case "stake_president":
    case "counselor":
      return { curriculum: STAKE_PRESIDENCY_CURRICULUM, exact: true }
    case "clerk":
    case "assistant_clerk":
    case "executive_secretary":
    case "assistant_executive_secretary":
      return { curriculum: STAKE_PRESIDENCY_CURRICULUM, exact: false }
    case "high_council":
      return { curriculum: HIGH_COUNCIL_CURRICULUM, exact: true }
    case "bishop":
      return { curriculum: BISHOPRIC_CURRICULUM, exact: true }
    default:
      return null
  }
}
