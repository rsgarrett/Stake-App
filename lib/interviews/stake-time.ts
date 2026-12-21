/**
 * Date and time helpers for the stake's local time zone.
 *
 * Open times and "last met" dates are always shown and entered in the
 * stake's own time (Mountain Time), no matter where the device is. Day-only
 * values ("2026-03-08") are handled as plain calendar days and never passed
 * through `new Date("YYYY-MM-DD")`, which would shift them by the UTC offset.
 */

export const STAKE_TIME_ZONE = "America/Denver"
export const STAKE_TIME_ZONE_LABEL = "Mountain Time"

const DAY_MS = 24 * 60 * 60 * 1000

type Parts = { year: number; month: number; day: number; hour: number; minute: number }

const partsFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: STAKE_TIME_ZONE,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
})

function stakeParts(date: Date): Parts {
  const out: Record<string, number> = {}
  for (const part of partsFormatter.formatToParts(date)) {
    if (part.type !== "literal") out[part.type] = Number(part.value)
  }
  return {
    year: out.year,
    month: out.month,
    day: out.day,
    // Some engines report midnight as 24 even with h23.
    hour: out.hour === 24 ? 0 : out.hour,
    minute: out.minute,
  }
}

const pad = (n: number) => String(n).padStart(2, "0")

/** True for a real calendar day written as YYYY-MM-DD. */
export function isDateKey(value: string | null | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [y, m, d] = value.split("-").map(Number)
  const probe = new Date(Date.UTC(y, m - 1, d))
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === m - 1 && probe.getUTCDate() === d
}

/** True for a 24-hour clock time written as HH:MM. */
export function isClockTime(value: string | null | undefined): value is string {
  return Boolean(value && /^([01]\d|2[0-3]):[0-5]\d$/.test(value))
}

/** The stake-local calendar day (YYYY-MM-DD) of an instant. */
export function stakeDateKey(instant: Date | string): string {
  const p = stakeParts(typeof instant === "string" ? new Date(instant) : instant)
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`
}

/** Today's date in the stake's time zone, as YYYY-MM-DD. */
export function stakeToday(now: Date = new Date()): string {
  return stakeDateKey(now)
}

/**
 * The instant for a wall-clock day and time in the stake's time zone
 * ("2026-03-08", "13:20"). Handles daylight saving changes.
 */
export function stakeLocalToInstant(dateKey: string, time: string): Date {
  const [y, m, d] = dateKey.split("-").map(Number)
  const [hh, mm] = time.split(":").map(Number)
  const wanted = Date.UTC(y, m - 1, d, hh, mm)
  let guess = wanted
  // Two passes settle the offset on either side of a daylight saving change.
  for (let i = 0; i < 2; i++) {
    const p = stakeParts(new Date(guess))
    const shown = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute)
    guess += wanted - shown
  }
  return new Date(guess)
}

function keyToUtc(dateKey: string): number {
  const [y, m, d] = dateKey.split("-").map(Number)
  return Date.UTC(y, m - 1, d)
}

function utcToKey(ms: number): string {
  const date = new Date(ms)
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`
}

export function addDaysToKey(dateKey: string, days: number): string {
  return utcToKey(keyToUtc(dateKey) + days * DAY_MS)
}

/** Same day of the month N months later; the 31st falls back to the last day of a shorter month. */
export function addMonthsToKey(dateKey: string, months: number): string {
  const [y, m, d] = dateKey.split("-").map(Number)
  const first = new Date(Date.UTC(y, m - 1 + months, 1))
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
  return `${first.getUTCFullYear()}-${pad(first.getUTCMonth() + 1)}-${pad(Math.min(d, lastDay))}`
}

/** Whole days from `from` to `to` (positive when `to` is later). */
export function daysBetweenKeys(from: string, to: string): number {
  return Math.round((keyToUtc(to) - keyToUtc(from)) / DAY_MS)
}

const dayOnlyLong = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  weekday: "long",
  month: "long",
  day: "numeric",
})
const dayOnlyShort = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  month: "short",
  day: "numeric",
  year: "numeric",
})
const dayOnlyWeekdayShort = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  weekday: "short",
  month: "short",
  day: "numeric",
})
const timeOnly = new Intl.DateTimeFormat("en-US", {
  timeZone: STAKE_TIME_ZONE,
  hour: "numeric",
  minute: "2-digit",
})

/** "Sunday, March 8" for a YYYY-MM-DD day. */
export function formatDateKeyLong(dateKey: string): string {
  return dayOnlyLong.format(new Date(keyToUtc(dateKey)))
}

/** "Mar 8, 2026" for a YYYY-MM-DD day. */
export function formatDateKey(dateKey: string): string {
  return dayOnlyShort.format(new Date(keyToUtc(dateKey)))
}

/** "Sun, Mar 8" for a YYYY-MM-DD day. */
export function formatDateKeyShortWeekday(dateKey: string): string {
  return dayOnlyWeekdayShort.format(new Date(keyToUtc(dateKey)))
}

/** "1:20 PM" in the stake's time zone. */
export function formatStakeTime(instant: Date | string): string {
  return timeOnly.format(typeof instant === "string" ? new Date(instant) : instant)
}

/** "Sunday, March 8" in the stake's time zone. */
export function formatStakeDay(instant: Date | string): string {
  return formatDateKeyLong(stakeDateKey(instant))
}
