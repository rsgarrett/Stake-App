/** Topics council members suggest ahead of a council meeting. */

export type TopicOutcome = "Counsel" | "Decision" | "Information"

export const TOPIC_OUTCOMES: { value: TopicOutcome; label: string }[] = [
  { value: "Counsel", label: "Counsel together" },
  { value: "Decision", label: "A decision" },
  { value: "Information", label: "For information" },
]

export interface TopicSubmission {
  id: string
  stake_id: string
  meeting_type: string
  topic: string
  desired_outcome: TopicOutcome
  background: string | null
  submitted_by_name: string
  submitted_by_user: string | null
  status: "new" | "scheduled" | "declined"
  meeting_id: string | null
  created_at: string
}

/** Councils that accept suggestions from the public link, keyed by meeting series. */
export const TOPIC_COUNCILS: { value: string; label: string }[] = [
  { value: "stake_council", label: "Stake Council" },
  { value: "high_council", label: "High Council" },
  { value: "bishops_council", label: "Bishops' Council" },
  { value: "coordinating_council", label: "Coordinating Council" },
  { value: "elders_quorum_presidents_council", label: "Elders Quorum Presidents' Council" },
  { value: "relief_society_presidents_council", label: "Relief Society Presidents' Council" },
]

export function isTopicCouncil(value: string): boolean {
  return TOPIC_COUNCILS.some((c) => c.value === value)
}
