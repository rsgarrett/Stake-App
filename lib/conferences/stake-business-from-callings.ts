/**
 * Works out, from the calling tracker (`callings` table), what should be
 * presented in a stake conference (General Handbook 29.3.1):
 *  - stake callings and releases since the previous conference (sustaining or thanks)
 *  - brethren recommended for Melchizedek Priesthood ordination (sustaining)
 *  - brethren already sustained in a ward or ordained (ratifying)
 *
 * Read-only: nothing here writes to the tracker.
 *
 * What the tracker can and cannot tell us:
 *  - `ward` is the person's home ward (a high councilor shows "23rd"), so it
 *    does NOT say whether a calling is a stake or a ward calling. Only the
 *    value "Stake" is a positive sign of a stake calling. The calling name
 *    and organization are used instead, and anything that is not clearly one
 *    or the other is put in a "please check" group rather than guessed.
 *  - `sustained_date` is the "Ward / Stake Sustained" step. It does not say
 *    whether that happened in ward sacrament meetings or in a conference.
 *  - Nothing records that a calling was presented in a stake conference
 *    except the "Ratified in stake conference" box, so rows with that box
 *    checked are left off.
 */

export type TrackerType = "Calling" | "Release" | "Assignment" | "MP" | null

export interface TrackerCallingRow {
  id: string
  type: TrackerType
  person_name: string | null
  calling_name: string | null
  organization: string | null
  ward: string | null
  status: string | null
  presidency_approval: boolean | null
  bishop_approval: boolean | null
  high_council_approval: boolean | null
  sustained_date: string | null
  set_apart_date: string | null
  released_date: string | null
  replaces_person_name: string | null
  previous_release_verified: boolean | null
  ratified_in_stake_conference: boolean | null
  created_at: string
}

/** Columns read from the tracker (planning facts only; no notes). */
export const TRACKER_COLUMNS =
  "id, type, person_name, calling_name, organization, ward, status, presidency_approval, bishop_approval, high_council_approval, sustained_date, set_apart_date, released_date, replaces_person_name, previous_release_verified, ratified_in_stake_conference, created_at"

export interface ConferenceDates {
  id: string
  title: string
  event_type: string
  start_date: string
  end_date: string
}

export interface BusinessWindow {
  /** Entries dated after this day count (the last day of the previous conference). */
  afterIso: string
  /** Entries dated up to and including this day count (the last day of this conference). */
  throughIso: string
  /** First day of this conference. */
  startIso: string
  /** The conference used as "the previous one", when there is one. */
  previous: ConferenceDates | null
  /** False once this conference is in the past: names still in process are then not shown. */
  upcoming: boolean
}

export type CallingScope = "stake" | "ward" | "unclear"

export interface BusinessEntry {
  key: string
  name: string
  /** Calling or office, as written in the tracker. */
  calling: string
  /** Extra fact shown beside the entry (dates, who replaces whom). */
  detail: string | null
}

export type BusinessGroupKey =
  | "sustain"
  | "releases"
  | "mp_sustain"
  | "mp_ratify"
  | "already_sustained"
  | "check_scope"
  | "in_process"

export interface BusinessGroup {
  key: BusinessGroupKey
  title: string
  /** Plain explanation of what is in the group and what the tracker cannot say. */
  note: string
  entries: BusinessEntry[]
  /** Left out of "Copy list" (names that are not ready to be presented). */
  excludeFromCopy?: boolean
}

function dateOnly(value: string | null | undefined): string | null {
  if (!value) return null
  const d = String(value).slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null
}

/** Calendar day (on this device) for a timestamp such as `created_at`. */
function localDateOfTimestamp(value: string | null | undefined): string | null {
  if (!value) return null
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return dateOnly(value)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, "0")
  const day = String(d.getDate()).padStart(2, "0")
  return `${y}-${m}-${day}`
}

function shiftMonths(iso: string, months: number): string {
  const d = new Date(iso + "T12:00:00")
  d.setMonth(d.getMonth() + months)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, "0")
  const day = String(d.getDate()).padStart(2, "0")
  return `${y}-${m}-${day}`
}

function lastDay(c: Pick<ConferenceDates, "start_date" | "end_date">): string {
  const start = dateOnly(c.start_date) || ""
  const end = dateOnly(c.end_date) || start
  return end >= start ? end : start
}

/**
 * "Previous conference" = the most recent stake conference that starts before
 * this one. When there is none, the last six months are used.
 */
export function buildBusinessWindow(
  current: ConferenceDates,
  allEvents: ConferenceDates[],
  todayIso: string
): BusinessWindow {
  const start = dateOnly(current.start_date) || todayIso
  const through = lastDay(current) || start
  const earlier = allEvents
    .filter(
      (e) =>
        e.id !== current.id &&
        e.event_type === "stake_conference" &&
        (dateOnly(e.start_date) || "") < start
    )
    .sort((a, b) => (a.start_date < b.start_date ? 1 : -1))
  const previous = earlier[0] ?? null
  return {
    afterIso: previous ? lastDay(previous) : shiftMonths(start, -6),
    throughIso: through,
    startIso: start,
    previous,
    upcoming: through >= todayIso,
  }
}

/** Same steps as the calling tracker's `getStage`. */
export function trackerStage(c: TrackerCallingRow): number {
  if (c.set_apart_date) return 5
  if (c.sustained_date) return 4
  if (c.high_council_approval) return 3
  if (c.bishop_approval) return 2
  if (c.presidency_approval) return 1
  return 0
}

const STAGE_LABELS = [
  "being considered by the stake presidency",
  "approved by the stake presidency",
  "approved by the bishop and stake presidency",
  "sustained by the high council",
  "sustained",
  "set apart",
]

/**
 * Is this a stake calling (presented in stake conference) or a ward calling
 * (sustained in the ward)? Returns "unclear" unless the words in the tracker
 * make it plain.
 */
export function callingScope(c: Pick<TrackerCallingRow, "calling_name" | "organization" | "ward">): CallingScope {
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

function shortDate(iso: string): string {
  return new Date(iso + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
}

function clean(value: string | null | undefined): string {
  return (value || "").trim()
}

function wardSuffix(ward: string | null | undefined): string {
  const w = clean(ward)
  if (!w || w.toLowerCase() === "stake") return ""
  return /ward|branch/i.test(w) ? w : `${w} Ward`
}

function fallsOnAConference(iso: string, conferences: ConferenceDates[]): boolean {
  return conferences.some((c) => {
    if (c.event_type !== "stake_conference") return false
    const start = dateOnly(c.start_date)
    if (!start) return false
    return iso >= start && iso <= lastDay(c)
  })
}

/**
 * Sort the tracker rows into the groups shown on the Stake Business tab.
 * Groups with nothing in them are returned too (with empty `entries`) so the
 * screen can say "none" for the main ones.
 */
export function buildStakeBusiness(
  rows: TrackerCallingRow[],
  window: BusinessWindow,
  allEvents: ConferenceDates[]
): BusinessGroup[] {
  const sustain: BusinessEntry[] = []
  const alreadySustained: BusinessEntry[] = []
  const releases: BusinessEntry[] = []
  const mpSustain: BusinessEntry[] = []
  const mpRatify: BusinessEntry[] = []
  const checkScope: BusinessEntry[] = []
  const inProcess: BusinessEntry[] = []

  const inWindow = (iso: string | null) => Boolean(iso && iso > window.afterIso && iso <= window.throughIso)
  /** Still-open rows belong to the next conference, so they only show while this one is ahead. */
  const openForThisConference = (c: TrackerCallingRow) => {
    if (!window.upcoming) return false
    const created = localDateOfTimestamp(c.created_at)
    return !created || created <= window.throughIso
  }

  // The same release can be in the tracker twice: as its own row and as the
  // "replaces" name on the new calling. List the person once.
  const releaseByKey = new Map<string, BusinessEntry>()
  const addRelease = (entry: BusinessEntry) => {
    const dedupe = `${entry.name.toLowerCase()}|${entry.calling.toLowerCase()}`
    const already = releaseByKey.get(dedupe)
    if (already) {
      if (!already.detail && entry.detail) already.detail = entry.detail
      return
    }
    releaseByKey.set(dedupe, entry)
    releases.push(entry)
  }

  const sortedRows = [...rows].sort((a, b) => clean(a.person_name).localeCompare(clean(b.person_name)))

  for (const c of sortedRows) {
    const name = clean(c.person_name)
    const calling = clean(c.calling_name)
    if (!name) continue
    const stage = trackerStage(c)
    const doneDate = dateOnly(c.sustained_date) || dateOnly(c.set_apart_date)

    // ---- Melchizedek Priesthood ordinations ----
    if (c.type === "MP") {
      if (c.status === "released" || c.ratified_in_stake_conference) continue
      const office = [calling, wardSuffix(c.ward)].filter(Boolean).join(", ")
      if (doneDate) {
        if (doneDate > window.throughIso) continue
        // Sustained on a stake conference weekend: that was the stake sustaining, nothing to ratify.
        const sustained = dateOnly(c.sustained_date)
        if (sustained && fallsOnAConference(sustained, allEvents)) continue
        const what = sustained ? `sustained ${shortDate(sustained)}` : `ordained ${shortDate(doneDate)}`
        const ordained =
          sustained && dateOnly(c.set_apart_date) ? `, ordained ${shortDate(dateOnly(c.set_apart_date) as string)}` : ""
        const older = doneDate <= window.afterIso ? "; before the last conference and still not marked ratified" : ""
        mpRatify.push({ key: c.id, name, calling: office, detail: `${what}${ordained}${older}` })
        continue
      }
      if (!openForThisConference(c)) continue
      if (stage >= 3) mpSustain.push({ key: c.id, name, calling: office, detail: null })
      else inProcess.push({ key: c.id, name, calling: office || "Melchizedek Priesthood", detail: STAGE_LABELS[stage] })
      continue
    }

    // Assignments are not presented for sustaining.
    if (c.type === "Assignment") continue

    const scope = callingScope(c)
    // Ward callings are sustained in the ward, not in stake conference.
    if (scope === "ward") continue
    const scopeNote = scope === "unclear" ? "not clear whether this is a stake calling" : null

    // ---- Releases entered as their own row ----
    if (c.type === "Release") {
      if (c.ratified_in_stake_conference) continue
      const releasedOn = dateOnly(c.released_date) || doneDate
      if (releasedOn) {
        if (!inWindow(releasedOn)) continue
        addRelease({
          key: c.id,
          name,
          calling,
          detail: [`release recorded ${shortDate(releasedOn)}`, scopeNote].filter(Boolean).join("; "),
        })
      } else if (openForThisConference(c)) {
        if (stage >= 1) {
          addRelease({ key: c.id, name, calling, detail: scopeNote })
        } else {
          inProcess.push({ key: c.id, name, calling: `Release: ${calling}`, detail: STAGE_LABELS[0] })
        }
      }
      continue
    }

    // ---- Callings (type "Calling", or older rows with no type) ----
    // Someone later released from a calling entered here: thank them if the release is in this period.
    if (c.status === "released") {
      const releasedOn = dateOnly(c.released_date)
      if (releasedOn && inWindow(releasedOn)) {
        addRelease({
          key: `${c.id}-released`,
          name,
          calling,
          detail: [`release recorded ${shortDate(releasedOn)}`, scopeNote].filter(Boolean).join("; "),
        })
      }
      continue
    }
    if (c.ratified_in_stake_conference) continue

    let listed = false
    if (doneDate) {
      if (inWindow(doneDate)) {
        const entry: BusinessEntry = {
          key: c.id,
          name,
          calling,
          detail:
            doneDate >= window.startIso
              ? `marked sustained ${shortDate(doneDate)}, during this conference`
              : `marked sustained ${shortDate(doneDate)}`,
        }
        if (scope === "stake") alreadySustained.push(entry)
        else checkScope.push(entry)
        listed = true
      }
    } else if (openForThisConference(c)) {
      if (stage >= 3) {
        const entry: BusinessEntry = { key: c.id, name, calling, detail: null }
        if (scope === "stake") sustain.push(entry)
        else checkScope.push({ ...entry, detail: "sustained by the high council, not yet sustained by members" })
        listed = true
      } else {
        inProcess.push({
          key: c.id,
          name,
          calling,
          detail: [STAGE_LABELS[stage], scopeNote].filter(Boolean).join("; "),
        })
      }
    }

    // The person this calling replaces is being released from it.
    const replaced = clean(c.replaces_person_name)
    if (listed && replaced) {
      addRelease({
        key: `${c.id}-replaced`,
        name: replaced,
        calling,
        detail: [
          `replaced by ${name}`,
          c.previous_release_verified ? null : "release not yet recorded in the tracker",
          scopeNote,
        ]
          .filter(Boolean)
          .join("; "),
      })
    }
  }

  return [
    {
      key: "sustain",
      title: "Stake callings to present for sustaining",
      note: "Sustained by the high council and not yet marked sustained by members. Confirm each calling has been extended and accepted before presenting it.",
      entries: sustain,
    },
    {
      key: "releases",
      title: "Releases, for an expression of thanks",
      note: "People released from stake callings in this period, including those replaced by the callings listed here.",
      entries: releases,
    },
    {
      key: "mp_sustain",
      title: "Brethren to sustain for Melchizedek Priesthood ordination",
      note: "Recommendations sustained by the high council and not yet presented to members.",
      entries: mpSustain,
    },
    {
      key: "mp_ratify",
      title: "Melchizedek Priesthood: names to present for ratifying",
      note: "Already sustained in a ward or ordained between conferences, and not marked \u201cRatified in stake conference\u201d in the tracker.",
      entries: mpRatify,
    },
    {
      key: "already_sustained",
      title: "Stake callings already marked sustained since the last conference",
      note: "The tracker has a sustained date for these but does not say where it happened. Present them here only if they were not sustained in every ward.",
      entries: alreadySustained,
    },
    {
      key: "check_scope",
      title: "Please check: stake calling or ward calling?",
      note: "The tracker does not make clear whether these are stake callings. Ward callings are sustained in the ward and are not presented in stake conference.",
      entries: checkScope,
    },
    {
      key: "in_process",
      title: "Still in process, not ready to present",
      note: "Not yet sustained by the high council. These are shown for planning only and are left out of the copied list.",
      entries: inProcess,
      excludeFromCopy: true,
    },
  ]
}

function entryLine(entry: BusinessEntry, withDetail: boolean): string {
  const base = entry.calling ? `${entry.name}, ${entry.calling}` : entry.name
  return withDetail && entry.detail ? `${base} (${entry.detail})` : base
}

export function describeBusinessWindow(window: BusinessWindow): string {
  if (window.previous) {
    return `since the previous conference (${window.previous.title}, ${shortDate(lastDay(window.previous))})`
  }
  return `from the last six months (since ${shortDate(window.afterIso)}); no earlier conference is in the app`
}

/** Clean text for pasting into a conducting script, an email or a document. */
export function stakeBusinessText(eventTitle: string, window: BusinessWindow, groups: BusinessGroup[]): string {
  const lines: string[] = []
  lines.push(`Stake business: ${eventTitle}`)
  lines.push(`From the calling tracker, ${describeBusinessWindow(window)}.`)
  const included = groups.filter((g) => !g.excludeFromCopy && g.entries.length > 0)
  if (included.length === 0) {
    lines.push("")
    lines.push("Nothing to present is recorded in the calling tracker.")
    return lines.join("\n")
  }
  for (const group of included) {
    lines.push("")
    lines.push(group.title.toUpperCase())
    if (group.key === "already_sustained" || group.key === "check_scope") lines.push(`(${group.note})`)
    for (const entry of group.entries) {
      // The first groups are read out as they are, so they stay as plain "Name, Calling".
      const withDetail = group.key !== "sustain" && group.key !== "mp_sustain"
      lines.push(`- ${entryLine(entry, withDetail)}`)
    }
  }
  return lines.join("\n")
}
