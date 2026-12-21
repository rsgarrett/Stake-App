/**
 * The Sunday business sheet: which releases and sustainings on the calling
 * tracker are ready to be presented in sacrament meeting, grouped by ward,
 * written out in the wording the General Handbook gives.
 *
 * Read-only: nothing here writes to the tracker.
 *
 * Wording was checked against the General Handbook on
 * ChurchofJesusChrist.org (chapters 30 and 18) when this was written:
 *
 *  30.3 Sustaining Members in Callings
 *    "[Name] has been called as [position]. Those in favor of sustaining
 *    [him or her] may show it by the uplifted hand. [Pause briefly.] Those
 *    opposed, if any, may also show it. [Pause briefly.]"
 *    The person conducting first announces who was released from the
 *    position. The person being presented is invited to stand.
 *
 *  30.6 Releasing Members from Callings
 *    "[Name] has been released as [position]. Those who would like to
 *    express thanks for [his or her] service may show it by the uplifted
 *    hand."  The leader does not ask if anyone opposes.
 *
 *  18.10.3 Presenting a Member to Be Sustained before He Is Ordained
 *    "We propose that [name] receive the Melchizedek Priesthood and be
 *    ordained an elder. Those in favor may show it by the uplifted hand.
 *    [Pause briefly.] Those opposed, if any, may also show it. [Pause
 *    briefly.]"
 */

import { STAGE, getStage, type TrackerStageFields } from "@/lib/callings/tracker-stages"
import { RECOMMEND_WARDS } from "@/lib/callings/recommend-links"

export const HANDBOOK_CALLINGS_URL =
  "https://www.churchofjesuschrist.org/study/manual/general-handbook/30-callings-in-the-church?lang=eng"
export const HANDBOOK_ORDINANCES_URL =
  "https://www.churchofjesuschrist.org/study/manual/general-handbook/18-priesthood-ordinances-and-blessings?lang=eng"

export const STAKE_GROUP = "Stake"

/** "him" / "her", or "either" to keep the Handbook's "him or her". */
export type Pronoun = "him" | "her" | "either"

const OBJECT_PRONOUN: Record<Pronoun, string> = { him: "him", her: "her", either: "him or her" }
const POSSESSIVE_PRONOUN: Record<Pronoun, string> = { him: "his", her: "her", either: "his or her" }

/** General Handbook 30.3. */
export function sustainingWording(name: string, position: string, pronoun: Pronoun): string {
  return (
    `${name} has been called as ${position}. ` +
    `Those in favor of sustaining ${OBJECT_PRONOUN[pronoun]} may show it by the uplifted hand. [Pause briefly.] ` +
    `Those opposed, if any, may also show it. [Pause briefly.]`
  )
}

/** General Handbook 30.6. No opposing vote is asked for on a release. */
export function releaseWording(name: string, position: string, pronoun: Pronoun): string {
  return (
    `${name} has been released as ${position}. ` +
    `Those who would like to express thanks for ${POSSESSIVE_PRONOUN[pronoun]} service may show it by the uplifted hand.`
  )
}

/**
 * General Handbook 18.10.3. The Handbook's example is for an elder; for a
 * high priest the Melchizedek Priesthood has already been conferred, so only
 * the ordination is proposed. Returns `adapted: true` when the office written
 * on the card is neither, so the screen can ask the presenter to check it.
 */
export function ordinationWording(name: string, office: string): { text: string; adapted: boolean } {
  const votes =
    "Those in favor may show it by the uplifted hand. [Pause briefly.] Those opposed, if any, may also show it. [Pause briefly.]"
  const o = office.toLowerCase()
  if (/high priest/.test(o)) {
    return { text: `We propose that ${name} be ordained a high priest. ${votes}`, adapted: false }
  }
  if (!o.trim() || /\belder\b|melchizedek/.test(o)) {
    return {
      text: `We propose that ${name} receive the Melchizedek Priesthood and be ordained an elder. ${votes}`,
      adapted: false,
    }
  }
  return { text: `We propose that ${name} be ordained to the office of ${office}. ${votes}`, adapted: true }
}

/**
 * A starting guess only where the calling itself settles it (priesthood
 * offices, and Relief Society, Young Women and Primary presidencies).
 * Everything else keeps the Handbook's "him or her" until the presenter picks.
 */
export function guessPronoun(callingName: string | null | undefined): Pronoun {
  const c = (callingName || "").toLowerCase()
  if (/high counc|bishop|elders quorum|patriarch|stake presiden|\bhigh priest\b|\belder\b/.test(c)) return "him"
  if (/relief society|young women/.test(c)) return "her"
  if (/primary/.test(c) && /presiden|counselor|secretary/.test(c)) return "her"
  return "either"
}

export type CallingScope = "stake" | "ward" | "unclear"

/**
 * Stake calling (sustained in stake conference, or in every ward when it
 * cannot wait) or ward calling (sustained in that ward)?
 *
 * The tracker's `ward` is the person's home ward (a high councilor shows
 * "23rd"), so it does not answer this; only the value "Stake" does. The
 * calling name and organization are used instead, with the same rules as the
 * stake conference business list (lib/conferences/stake-business-from-callings.ts)
 * so the two screens agree. Anything not plainly one or the other is "unclear".
 */
export function callingScope(c: {
  calling_name?: string | null
  organization?: string | null
  ward?: string | null
}): CallingScope {
  const calling = (c.calling_name || "").toLowerCase()
  const org = (c.organization || "").toLowerCase().trim()
  const ward = (c.ward || "").toLowerCase().trim()

  if (/\bstake\b|high council|\bpatriarch\b/.test(calling)) return "stake"
  if (
    /\bward\b|\bbranch\b|bishop|elders quorum|quorum advis[eo]r|class advis[eo]r|nursery|primary teacher|sunday school teacher|gospel (doctrine|principles)/.test(
      calling
    )
  ) {
    return "ward"
  }
  if (org === "stake presidency" || org === "high council" || org === "patriarch" || /^stake\b/.test(org)) {
    return "stake"
  }
  if (org === "bishopric" || org === "elders quorum" || /^(ward|branch)\b/.test(org)) return "ward"
  if (ward === "stake") return "stake"
  return "unclear"
}

export type BusinessKind = "release" | "sustaining" | "ordination"

export interface BusinessItem {
  /** Stable key: one card can produce a release and a sustaining. */
  id: string
  callingId: string
  kind: BusinessKind
  personName: string
  position: string
  /** Starting choice; the presenter can change it on the sheet. */
  pronoun: Pronoun
  /** Starting group ("Stake" or a ward such as "12th"); the presenter can move it. */
  group: string
  /** Things the presenter should check before reading this out. */
  notes: string[]
}

export interface BusinessSheetRow extends TrackerStageFields {
  id: string
  person_name: string | null
  calling_name: string | null
  organization?: string | null
  ward?: string | null
  status?: string | null
  replaces_person_name?: string | null
  previous_release_verified?: boolean | null
}

export interface BusinessSheet {
  items: BusinessItem[]
  /** Cards in the same list that are not presented for a vote (assignments). */
  notPresented: { id: string; personName: string; position: string }[]
}

function clean(value: string | null | undefined): string {
  return (value || "").trim().replace(/\s+/g, " ")
}

/** "12th" → "12th"; "" or "Stake" → "Stake". */
function wardGroup(ward: string | null | undefined): string {
  const w = clean(ward)
  return !w || w.toLowerCase() === "stake" ? STAKE_GROUP : w
}

/**
 * Everything on the tracker whose next step is ward / stake sustaining (the
 * "Ward / Stake Sustained" list): each calling as a sustaining, together with
 * the release of the person it replaces; each stand-alone release; each
 * Melchizedek Priesthood ordination. Assignments are not presented for a
 * sustaining vote and are returned separately so they are not silently dropped.
 */
export function buildBusinessSheet(rows: readonly BusinessSheetRow[]): BusinessSheet {
  const items: BusinessItem[] = []
  const notPresented: BusinessSheet["notPresented"] = []

  const sorted = [...rows].sort((a, b) => clean(a.person_name).localeCompare(clean(b.person_name)))

  for (const c of sorted) {
    if (c.status === "released") continue
    if (getStage(c) !== STAGE.WARD) continue
    const name = clean(c.person_name)
    const position = clean(c.calling_name)
    if (!name) continue

    if (c.type === "Assignment") {
      notPresented.push({ id: c.id, personName: name, position })
      continue
    }

    if (c.type === "MP") {
      // A brother who cannot wait for stake conference is presented in his own ward (18.10.3).
      items.push({
        id: `${c.id}:ordination`,
        callingId: c.id,
        kind: "ordination",
        personName: name,
        position,
        pronoun: "him",
        group: wardGroup(c.ward),
        notes: ordinationWording(name, position).adapted
          ? ["The office on this card is not elder or high priest. Check the wording before reading it."]
          : [],
      })
      continue
    }

    const scope = callingScope(c)
    const group = scope === "stake" ? STAKE_GROUP : wardGroup(c.ward)
    const scopeNote: string[] = []
    if (scope === "unclear" && group !== STAKE_GROUP) {
      scopeNote.push(
        `Listed here because the card says ${groupTitle(group)}. If this is a stake calling, change \u201cPresent in\u201d to Stake.`
      )
    } else if (scope === "ward" && group === STAKE_GROUP) {
      scopeNote.push("This looks like a ward calling but the card does not name a ward. Choose the ward under \u201cPresent in\u201d.")
    }

    if (c.type === "Release") {
      items.push({
        id: `${c.id}:release`,
        callingId: c.id,
        kind: "release",
        personName: name,
        position,
        pronoun: guessPronoun(position),
        group,
        notes: scopeNote,
      })
      continue
    }

    // A calling (or an older card with no type): the release of the person being replaced comes first.
    const replaced = clean(c.replaces_person_name)
    if (replaced) {
      items.push({
        id: `${c.id}:release`,
        callingId: c.id,
        kind: "release",
        personName: replaced,
        position,
        pronoun: guessPronoun(position),
        group,
        notes: [
          ...(c.previous_release_verified
            ? []
            : ["The tracker does not show this release as recorded yet. Make sure the person has been told before it is announced."]),
          ...scopeNote,
        ],
      })
    }
    items.push({
      id: `${c.id}:sustaining`,
      callingId: c.id,
      kind: "sustaining",
      personName: name,
      position,
      pronoun: guessPronoun(position),
      group,
      notes: scopeNote,
    })
  }

  return { items, notPresented }
}

/** The words to read for one item. */
export function wordingFor(item: BusinessItem, pronoun: Pronoun = item.pronoun): string {
  if (item.kind === "release") return releaseWording(item.personName, item.position, pronoun)
  if (item.kind === "ordination") return ordinationWording(item.personName, item.position).text
  return sustainingWording(item.personName, item.position, pronoun)
}

/** "12th" → "12th Ward"; "Stake" → "Stake". */
export function groupTitle(group: string): string {
  if (group === STAKE_GROUP) return "Stake"
  return /ward|branch/i.test(group) ? group : `${group} Ward`
}

/** The stake's wards in their usual order, then any other ward named on a card. */
export function wardGroups(items: readonly BusinessItem[], chosen: readonly string[] = []): string[] {
  const groups: string[] = [...RECOMMEND_WARDS]
  for (const g of [...items.map((i) => i.group), ...chosen]) {
    if (g !== STAKE_GROUP && !groups.includes(g)) groups.push(g)
  }
  return groups
}

/** The next few Sundays, starting with today when today is a Sunday. Local dates, YYYY-MM-DD. */
export function upcomingSundays(count: number, now: Date = new Date()): string[] {
  const first = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12)
  first.setDate(first.getDate() + ((7 - first.getDay()) % 7))
  const out: string[] = []
  for (let i = 0; i < count; i++) {
    const d = new Date(first)
    d.setDate(first.getDate() + i * 7)
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`)
  }
  return out
}

export function formatSunday(iso: string): string {
  return new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  })
}

export interface SheetLine {
  item: BusinessItem
  text: string
}

export interface GroupSheet {
  group: string
  title: string
  releases: SheetLine[]
  /** Sustainings and ordinations, in that order. */
  sustainings: SheetLine[]
}

export const SHEET_FOOTNOTE =
  "Wording from the General Handbook: 30.3 (sustaining), 30.6 (releasing), 18.10.3 (ordination). " +
  "Announce releases first. Invite each person being sustained to stand. Do not ask for opposing votes on a release."

/** Plain text for copying or emailing one group's sheet. */
export function groupSheetText(sheet: GroupSheet, sundayIso: string, stakeName?: string | null): string {
  const lines: string[] = []
  lines.push(`${sheet.title} business for sacrament meeting`)
  lines.push(formatSunday(sundayIso))
  if (stakeName) lines.push(stakeName)
  if (sheet.releases.length === 0 && sheet.sustainings.length === 0) {
    lines.push("")
    lines.push("Nothing to present.")
    return lines.join("\n")
  }
  if (sheet.releases.length > 0) {
    lines.push("")
    lines.push("RELEASES")
    sheet.releases.forEach((line, i) => lines.push(`${i + 1}. ${line.text}`))
  }
  if (sheet.sustainings.length > 0) {
    lines.push("")
    lines.push("SUSTAININGS")
    sheet.sustainings.forEach((line, i) => lines.push(`${i + 1}. ${line.text}`))
  }
  lines.push("")
  lines.push(SHEET_FOOTNOTE)
  return lines.join("\n")
}
