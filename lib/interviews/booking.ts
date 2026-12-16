/**
 * Self-booking: the presidency posts open times, and people choose one on
 * the public page at /book (no login).
 *
 * Scheduling facts only: who, when, where, what kind of appointment, and who
 * it is with. There is deliberately no notes or "reason" field.
 */

import { formatInterviewType } from "@/lib/interviews/interview-types"

export const SLOTS_TABLE = "interview_slots"

/** Public page (no login) where people choose an open time. */
export const PUBLIC_BOOKING_PATH = "/book"

export interface InterviewSlotRow {
  id: string
  stake_id: string
  starts_at: string
  duration_minutes: number
  interviewer_user_id: string | null
  interviewer_name: string
  location: string | null
  booked_name: string | null
  booked_contact: string | null
  booked_type: string | null
  booked_at: string | null
  interview_id: string | null
  created_at: string
  updated_at: string
}

/** What the public page is allowed to know about an open time. */
export interface PublicOpenTime {
  id: string
  starts_at: string
  duration_minutes: number
  interviewer_name: string
  location: string
}

export interface PublicBookingListResponse {
  /** False when online booking cannot be used yet (for example before the database update). */
  available: boolean
  stake_name: string | null
  times: PublicOpenTime[]
}

export interface PublicBookingRequest {
  slot_id: string
  name: string
  contact?: string
  kind: string
  /** Honeypot: must be empty. */
  company_website?: string
}

export interface PublicBookingConfirmation {
  starts_at: string
  duration_minutes: number
  interviewer_name: string
  location: string
  kind: string
}

/** Kinds of appointment a person can book for themselves. Values match `interviews.interview_type`. */
const BOOKING_KIND_VALUES = [
  { value: "temple_recommend_renewal", hint: "Your recommend is expiring or has expired." },
  { value: "living_ordinance_recommend", hint: "For your own endowment or sealing." },
  { value: "mission_interview", hint: "For a missionary candidate." },
  { value: "ecclesiastical_endorsement", hint: "For Church schools." },
  { value: "bishop_1_on_1", hint: "For bishops meeting with the stake president." },
  { value: "other", hint: "Anything else. The executive secretary may contact you." },
] as const

export const BOOKING_KINDS: ReadonlyArray<{ value: string; label: string; hint: string }> =
  BOOKING_KIND_VALUES.map((k) => ({ ...k, label: formatInterviewType(k.value) }))

export function isBookingKind(value: string): boolean {
  return BOOKING_KINDS.some((k) => k.value === value)
}

export const BOOKING_NAME_MAX = 80
/** Long enough for any real name; short enough that the box cannot hold a message. */
const BOOKING_NAME_MAX_WORDS = 6
export const BOOKING_CONTACT_MAX = 100
export const SLOT_TEXT_MAX = 80

export const SLOT_LENGTH_CHOICES = [10, 15, 20, 30, 45, 60] as const

function squash(value: unknown, max: number): string {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
}

/**
 * A person's name as typed on the booking page. Letters, spaces and common
 * name punctuation only, so the field cannot be used for a message.
 * Returns null when it does not look like a name.
 */
export function cleanBookingName(value: unknown): string | null {
  const name = squash(value, BOOKING_NAME_MAX)
  if (name.length < 2) return null
  if (!/^[\p{L}\p{M}][\p{L}\p{M} .,'’\-]*$/u.test(name)) return null
  if ((name.match(/[\p{L}]/gu) ?? []).length < 2) return null
  if (name.split(" ").length > BOOKING_NAME_MAX_WORDS) return null
  return name
}

/**
 * Optional phone number or email. Returns "" when left blank and null when
 * something was typed that is neither.
 */
export function cleanBookingContact(value: unknown): string | null {
  const contact = squash(value, BOOKING_CONTACT_MAX)
  if (!contact) return ""
  if (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(contact)) return contact
  const digits = contact.replace(/\D/g, "")
  if (/^[\d\s().+\-x]+$/i.test(contact) && digits.length >= 7 && digits.length <= 15) return contact
  return null
}

/** Short text such as a location or the name of who is conducting. */
export function cleanSlotText(value: unknown): string {
  return squash(value, SLOT_TEXT_MAX)
}
