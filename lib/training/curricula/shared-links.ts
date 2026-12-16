import type { ResourceLink } from "@/lib/training/regimen-types"

/**
 * Official Church links used by the training tracks.
 *
 * Every address and chapter title below was checked against the live General
 * Handbook on ChurchofJesusChrist.org on 16 December 2026. The Handbook is
 * updated from time to time. When a link stops working, fix it here once.
 *
 * Links are shown with <ChurchWebLink>, so they open in the browser and not in
 * the Gospel Library app.
 */

const HANDBOOK_BASE = "https://www.churchofjesuschrist.org/study/manual/general-handbook"

/** Chapter number -> current title and web address ending. */
export const HANDBOOK_CHAPTERS = {
  1: { title: "God’s Plan and Your Role in His Work of Salvation and Exaltation", slug: "1-work-of-salvation-and-exaltation" },
  2: { title: "Supporting Individuals and Families in God’s Work of Salvation and Exaltation", slug: "2-supporting-individuals-and-families" },
  3: { title: "Priesthood Principles", slug: "3-priesthood-principles" },
  4: { title: "Leadership and Councils in the Church of Jesus Christ", slug: "4-leadership-in-the-church-of-jesus-christ" },
  6: { title: "Stake Leadership", slug: "6-stake-leadership" },
  7: { title: "The Bishopric", slug: "7" },
  8: { title: "Elders Quorum", slug: "8-elders-quorum" },
  17: { title: "Teaching the Gospel", slug: "17-teaching-the-gospel" },
  20: { title: "Activities", slug: "20-activities" },
  21: { title: "Ministering", slug: "21-ministering" },
  22: { title: "Providing for Temporal Needs and Building Self-Reliance", slug: "22-providing-for-temporal-needs" },
  23: { title: "Sharing the Gospel and Strengthening New and Returning Members", slug: "23" },
  25: { title: "Uniting Families for Eternity through Temple and Family History Work", slug: "25-temple-and-family-history-work" },
  26: { title: "Temple Recommends", slug: "26-temple-recommends" },
  29: { title: "Meetings in the Church", slug: "29-meetings-in-the-church" },
  30: { title: "Callings in the Church", slug: "30-callings-in-the-church" },
  31: { title: "Interviews and Other Meetings with Members", slug: "31" },
  32: { title: "Repentance and Church Membership Councils", slug: "32-repentance-and-membership-councils" },
  33: { title: "Records and Reports", slug: "33-records-and-reports" },
  34: { title: "Finances and Audits", slug: "34-finances-and-audits" },
  38: { title: "Church Policies and Guidelines", slug: "38-church-policies-and-guidelines" },
} as const

export type HandbookChapterNumber = keyof typeof HANDBOOK_CHAPTERS

export function handbookChapterUrl(chapter: HandbookChapterNumber): string {
  return `${HANDBOOK_BASE}/${HANDBOOK_CHAPTERS[chapter].slug}?lang=eng`
}

/** A whole chapter, for example "6. Stake Leadership". */
export function handbookChapter(chapter: HandbookChapterNumber): ResourceLink {
  return {
    label: `${chapter}. ${HANDBOOK_CHAPTERS[chapter].title}`,
    href: handbookChapterUrl(chapter),
  }
}

/**
 * One section, for example handbookSection(6, "6.5.1", "Represent the Stake Presidency").
 * The link opens the chapter. The section number in the label tells the reader where to look.
 */
export function handbookSection(
  chapter: HandbookChapterNumber,
  section: string,
  title: string
): ResourceLink {
  return { label: `${section} ${title}`, href: handbookChapterUrl(chapter) }
}

export const LINKS = {
  handbook: `${HANDBOOK_BASE}?lang=eng`,
  handbookUpdates: `${HANDBOOK_BASE}/summary-of-recent-updates?lang=eng`,
  /** Children and youth protection training (ProtectingChildren.ChurchofJesusChrist.org lands here). */
  protectingChildren:
    "https://www.churchofjesuschrist.org/callings/safety/protecting-children-and-youth?lang=eng",
  /** Abuse section of Life Help (abuse.ChurchofJesusChrist.org lands here). */
  lifeHelpAbuse: "https://www.churchofjesuschrist.org/study/life-help/abuse?lang=eng",
} as const

export const PROTECTING_CHILDREN_TRAINING: ResourceLink = {
  label: "Children and youth protection training",
  href: LINKS.protectingChildren,
}

export const LIFE_HELP_ABUSE: ResourceLink = {
  label: "Life Help: Abuse",
  href: LINKS.lifeHelpAbuse,
}

export const HANDBOOK_UPDATES: ResourceLink = {
  label: "General Handbook: Summary of Recent Updates",
  href: LINKS.handbookUpdates,
}

export const STANDARD_DISCLAIMER =
  "This is a local summary to help new leaders get started. The General Handbook is the authority. Read the linked section before you act, and counsel with the stake president when you are unsure."
