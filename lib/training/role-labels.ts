/** Plain-English names for `users.role`, for the training pages. */
const ROLE_LABELS: Record<string, string> = {
  stake_president: "Stake president",
  counselor: "Counselor in the stake presidency",
  clerk: "Stake clerk",
  assistant_clerk: "Assistant stake clerk",
  executive_secretary: "Stake executive secretary",
  assistant_executive_secretary: "Assistant stake executive secretary",
  high_council: "High councilor",
  bishop: "Bishop",
  auxiliary_leader: "Organization leader",
  viewer: "Viewer",
}

export function trainingRoleLabel(role: string | null | undefined): string {
  if (!role) return "No role set"
  return ROLE_LABELS[role] ?? role.replace(/_/g, " ")
}
