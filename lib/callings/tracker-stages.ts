/**
 * The calling tracker's lists ("stages"), in one place, so the board, the
 * workflow page, the edit page, the completed page and the Sunday business
 * sheet all agree on where a card is.
 *
 * A card's stage is worked out from flags on the `callings` row; nothing
 * stores the stage itself. Each list is named for the step the card is
 * waiting on:
 *
 *   0 SP Consideration                  nothing recorded yet
 *   1 Bishop/Stake Presidency Approval  presidency_approval
 *   2 HC Sustained                      bishop_approval
 *   3 Ward / Stake Sustained            high_council_approval
 *   4 Set Apart                         sustained_date
 *   5 Enter in LCR                      set_apart_date, not yet updated_in_lcr
 *   6 Completed                         set_apart_date and updated_in_lcr
 *
 * Being set apart is still what makes the person the holder of the calling
 * (status "active", roster and seat sync). "Enter in LCR" is only the clerk's
 * remaining record keeping.
 *
 * No Tailwind class names live here: `lib/` is not scanned by Tailwind.
 */

export const STAGE = {
  SP: 0,
  BISHOP: 1,
  HC: 2,
  WARD: 3,
  SET_APART: 4,
  LCR: 5,
  DONE: 6,
} as const

export const TRACKER_STAGES = [
  { key: "sp", label: "SP Consideration" },
  { key: "bishop", label: "Bishop/Stake Presidency Approval" },
  { key: "hc", label: "HC Sustained" },
  { key: "ward", label: "Ward / Stake Sustained" },
  { key: "setapart", label: "Set Apart" },
  { key: "lcr", label: "Enter in LCR" },
  { key: "done", label: "Completed" },
] as const

/** The row fields that decide a card's stage. Empty strings count as "not set" (form values). */
export interface TrackerStageFields {
  type?: string | null
  presidency_approval?: boolean | null
  bishop_approval?: boolean | null
  high_council_approval?: boolean | null
  sustained_date?: string | null
  set_apart_date?: string | null
  updated_in_lcr?: boolean | null
}

/**
 * Callings, releases and Melchizedek Priesthood ordinations are all recorded
 * in LCR by the clerk. Assignments are not LCR records, so they skip the
 * "Enter in LCR" list and are complete once marked done.
 */
export function needsLcrStep(type: string | null | undefined): boolean {
  return type !== "Assignment"
}

export function getStage(c: TrackerStageFields): number {
  if (c.set_apart_date) {
    return needsLcrStep(c.type) && !c.updated_in_lcr ? STAGE.LCR : STAGE.DONE
  }
  if (c.sustained_date) return STAGE.SET_APART
  if (c.high_council_approval) return STAGE.WARD
  if (c.bishop_approval) return STAGE.HC
  if (c.presidency_approval) return STAGE.BISHOP
  return STAGE.SP
}

export function stageLabel(stage: number): string {
  return TRACKER_STAGES[stage]?.label ?? "Unknown"
}

/** Cards on the board: everything not yet completed, except rows marked released. */
export function isOnTrackerBoard(c: TrackerStageFields & { status?: string | null }): boolean {
  return c.status !== "released" && getStage(c) < STAGE.DONE
}

/** Today's date on this device (YYYY-MM-DD). An evening meeting must not record tomorrow's date. */
export function localToday(now: Date = new Date()): string {
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, "0")
  const d = String(now.getDate()).padStart(2, "0")
  return `${y}-${m}-${d}`
}

/** What "Advance" records for a card in its current list, or null when there is no next step. */
export function advanceUpdates(c: TrackerStageFields, today: string = localToday()): Record<string, unknown> | null {
  switch (getStage(c)) {
    case STAGE.SP:
      return { presidency_approval: true }
    case STAGE.BISHOP:
      return { bishop_approval: true }
    case STAGE.HC:
      return { high_council_approval: true }
    case STAGE.WARD:
      return { sustained_date: today }
    case STAGE.SET_APART:
      return { set_apart_date: today, status: "active" }
    case STAGE.LCR:
      return { updated_in_lcr: true }
    default:
      return null
  }
}

/** What "Move back" undoes for a card in its current list, or null for the first list. */
export function revertUpdates(c: TrackerStageFields): Record<string, unknown> | null {
  switch (getStage(c)) {
    case STAGE.BISHOP:
      return { presidency_approval: false }
    case STAGE.HC:
      return { bishop_approval: false }
    case STAGE.WARD:
      return { high_council_approval: false }
    case STAGE.SET_APART:
      return { sustained_date: null }
    case STAGE.LCR:
      return { set_apart_date: null, status: "pending" }
    case STAGE.DONE:
      // Completed after the clerk's entry: undo the entry. Otherwise undo the setting apart.
      return needsLcrStep(c.type) ? { updated_in_lcr: false } : { set_apart_date: null, status: "pending" }
    default:
      return null
  }
}

// ---------------------------------------------------------------------------
// How long a card has waited in its current list
// ---------------------------------------------------------------------------

/** A card waiting this many days in one list is shown in amber. */
export const STAGE_AGE_WARN_DAYS = 14
/** A card waiting this many days in one list is shown in red. */
export const STAGE_AGE_OVERDUE_DAYS = 30

export type StageAgeLevel = "ok" | "warn" | "overdue"

export interface StageAge {
  days: number
  level: StageAgeLevel
  /** True when counted from the day the card entered this list; false when only the last change is known. */
  exact: boolean
  since: Date
}

function startOfLocalDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

/**
 * Days in the current list. Uses `stage_entered_at` when the row has it;
 * until that database update is applied (or for a row without a value) it
 * falls back to the last time the row changed.
 */
export function stageAge(
  c: { stage_entered_at?: string | null; updated_at?: string | null; created_at?: string | null },
  now: Date = new Date()
): StageAge | null {
  const exact = Boolean(c.stage_entered_at)
  const raw = c.stage_entered_at || c.updated_at || c.created_at
  if (!raw) return null
  const since = new Date(raw)
  if (Number.isNaN(since.getTime())) return null
  const days = Math.max(0, Math.round((startOfLocalDay(now) - startOfLocalDay(since)) / 86_400_000))
  const level: StageAgeLevel =
    days >= STAGE_AGE_OVERDUE_DAYS ? "overdue" : days >= STAGE_AGE_WARN_DAYS ? "warn" : "ok"
  return { days, level, exact, since }
}

export function stageAgeLabel(age: StageAge): string {
  const n = age.days
  if (age.exact) {
    if (n === 0) return "Moved here today"
    return n === 1 ? "1 day here" : `${n} days here`
  }
  if (n === 0) return "Changed today"
  return n === 1 ? "No change in 1 day" : `No change in ${n} days`
}

// ---------------------------------------------------------------------------
// Who has the next step ("owner")
// ---------------------------------------------------------------------------

export type OwnerField = "assigned_to_extend" | "set_apart_by" | "owner_name"

/**
 * One owner per card, never two competing names:
 *  - waiting for ward / stake sustaining: the owner IS "Person Assigned to
 *    Extend" (the leader who extends the calling oversees presenting it for
 *    sustaining, General Handbook 30.3);
 *  - waiting to be set apart: the owner IS "Person Who Set Apart";
 *  - every other list: the owner is `owner_name`, which is cleared when the
 *    card moves because the next step usually belongs to someone else.
 */
export function ownerFieldForStage(stage: number): OwnerField {
  if (stage === STAGE.WARD) return "assigned_to_extend"
  if (stage === STAGE.SET_APART) return "set_apart_by"
  return "owner_name"
}

export interface OwnerFields {
  owner_name?: string | null
  assigned_to_extend?: string | null
  set_apart_by?: string | null
}

export interface CardOwner {
  name: string
  field: OwnerField
  /** True when nobody was chosen and the name comes from the list's usual owner (the stake clerk for LCR). */
  isDefault: boolean
}

export function ownerForStage(c: OwnerFields, stage: number, defaults?: { lcrOwner?: string | null }): CardOwner {
  const field = ownerFieldForStage(stage)
  const chosen = (c[field] ?? "").trim()
  if (chosen) return { name: chosen, field, isDefault: false }
  const fallback = stage === STAGE.LCR ? (defaults?.lcrOwner ?? "").trim() : ""
  return { name: fallback, field, isDefault: Boolean(fallback) }
}

// ---------------------------------------------------------------------------
// Keeping `stage_entered_at` / `owner_name` right when a card moves
// ---------------------------------------------------------------------------

/** Which of the newer `callings` columns this database has (migration 089). */
export interface TrackerColumns {
  stageEnteredAt: boolean
  ownerName: boolean
}

/** Rows read with `select("*")` carry a key for every column that exists, even when the value is null. */
export function detectTrackerColumns(rows: readonly object[]): TrackerColumns {
  return {
    stageEnteredAt: rows.some((r) => "stage_entered_at" in r),
    ownerName: rows.some((r) => "owner_name" in r),
  }
}

/**
 * Timestamp in the exact text form the database sends back (whole seconds,
 * "+00:00"), so live sync recognizes the saved value as its own.
 */
export function stageTimestamp(now: Date = new Date()): string {
  return `${now.toISOString().slice(0, 19)}+00:00`
}

/**
 * Adds "entered this list now" (and clears the picked owner) to an update
 * that moves a card forward or back. Updates that leave the card in the same
 * list are returned unchanged, as are all updates before migration 089.
 */
export function withStageTracking(
  row: TrackerStageFields,
  updates: Record<string, unknown>,
  columns: TrackerColumns
): Record<string, unknown> {
  if (!columns.stageEnteredAt && !columns.ownerName) return updates
  const before = getStage(row)
  const after = getStage({ ...row, ...(updates as TrackerStageFields) })
  if (before === after) return updates
  const tracked: Record<string, unknown> = { ...updates }
  if (columns.stageEnteredAt && !("stage_entered_at" in updates)) tracked.stage_entered_at = stageTimestamp()
  if (columns.ownerName && !("owner_name" in updates)) tracked.owner_name = null
  return tracked
}
