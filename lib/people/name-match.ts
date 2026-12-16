/**
 * Decide whether a name typed on an agenda ("President Chandler", "Doug",
 * "D. Chandler") refers to a known person ("Doug Chandler").
 *
 * Stricter than a shared-word test so two leaders who share a first name are
 * not confused once a surname is present.
 */

const TITLE_WORDS = new Set([
  "president",
  "pres",
  "elder",
  "brother",
  "bro",
  "sister",
  "sis",
  "bishop",
])

export function nameTokens(name: string | null | undefined): string[] {
  return String(name ?? "")
    .toLowerCase()
    .replace(/[^a-z\s'-]/g, " ")
    .split(/\s+/)
    .map((t) => t.replace(/^['-]+|['-]+$/g, ""))
    .filter((t) => t.length > 0 && !TITLE_WORDS.has(t))
}

function firstNamesAgree(a: string, b: string): boolean {
  if (a === b) return true
  // Initials and short forms: "d" / "doug", "chris" / "christopher".
  const [short, long] = a.length <= b.length ? [a, b] : [b, a]
  return long.startsWith(short)
}

/** True when `written` (free text from an agenda) means `person` (a roster name). */
export function nameRefersTo(written: string | null | undefined, person: string | null | undefined): boolean {
  const w = nameTokens(written)
  const p = nameTokens(person)
  if (w.length === 0 || p.length === 0) return false

  const pLast = p[p.length - 1]!
  const pFirst = p[0]!

  if (w.length === 1) {
    // A single word is either the surname ("Chandler", "President Chandler") or the first name ("Doug").
    return w[0] === pLast || w[0] === pFirst
  }

  const wLast = w[w.length - 1]!
  const wFirst = w[0]!
  if (wLast !== pLast) return false
  // Roster entries that are only a surname ("Garrett") match any first name.
  if (p.length === 1) return true
  return firstNamesAgree(wFirst, pFirst)
}

/** First entry in `people` that `written` refers to, if any. */
export function findPersonByName<T extends { name: string }>(
  written: string | null | undefined,
  people: T[]
): T | undefined {
  if (!String(written ?? "").trim()) return undefined
  const exact = people.find(
    (p) => p.name.trim().toLowerCase() === String(written).trim().toLowerCase()
  )
  if (exact) return exact
  const matches = people.filter((p) => nameRefersTo(written, p.name))
  // Ambiguous short names (two people called "Ryan") are left unmatched.
  return matches.length === 1 ? matches[0] : undefined
}
