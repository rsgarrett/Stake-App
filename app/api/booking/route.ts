import { NextRequest, NextResponse } from "next/server"
import { createAdminClient } from "@/lib/supabase/admin"
import {
  SLOTS_TABLE,
  cleanBookingContact,
  cleanBookingName,
  isBookingKind,
  type PublicBookingConfirmation,
  type PublicBookingListResponse,
  type PublicBookingRequest,
  type PublicOpenTime,
} from "@/lib/interviews/booking"
import { isMissingSchemaError } from "@/lib/interviews/schema-ready"

export const dynamic = "force-dynamic"

const NO_STORE = { "Cache-Control": "no-store" }
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const NOT_AVAILABLE =
  "Online booking is not available right now. Please contact the stake executive secretary."

type Admin = ReturnType<typeof createAdminClient>

async function loadStake(admin: Admin): Promise<{ id: string; name: string | null } | null> {
  const { data } = await admin.from("stakes").select("id, name").order("created_at").limit(1).maybeSingle()
  return data?.id ? { id: data.id as string, name: (data.name as string | null) ?? null } : null
}

/**
 * Public list of open times (no login). Returns only future times that
 * nobody has booked, and only the fields a visitor needs to choose one.
 * Never returns who booked anything.
 */
export async function GET() {
  const unavailable: PublicBookingListResponse = { available: false, stake_name: null, times: [] }
  try {
    const admin = createAdminClient()
    const stake = await loadStake(admin)
    if (!stake) return NextResponse.json(unavailable, { headers: NO_STORE })

    const { data, error } = await admin
      .from(SLOTS_TABLE)
      .select("id, starts_at, duration_minutes, interviewer_name, location")
      .eq("stake_id", stake.id)
      .is("booked_at", null)
      .gt("starts_at", new Date().toISOString())
      .order("starts_at", { ascending: true })
      .limit(300)

    if (error) {
      if (!isMissingSchemaError(error)) console.error("booking list:", error)
      return NextResponse.json({ ...unavailable, stake_name: stake.name }, { headers: NO_STORE })
    }

    const times: PublicOpenTime[] = (data ?? []).map((row) => ({
      id: row.id as string,
      starts_at: row.starts_at as string,
      duration_minutes: row.duration_minutes as number,
      interviewer_name: (row.interviewer_name as string | null) ?? "",
      location: (row.location as string | null) ?? "",
    }))
    const body: PublicBookingListResponse = { available: true, stake_name: stake.name, times }
    return NextResponse.json(body, { headers: NO_STORE })
  } catch (err) {
    console.error("booking list:", err)
    return NextResponse.json(unavailable, { headers: NO_STORE })
  }
}

/**
 * Book one open time (no login). Uses the service role because the people
 * booking have no app seat. The time is claimed with a single conditional
 * update, so two people can never both get it.
 */
export async function POST(req: NextRequest) {
  try {
    let body: PublicBookingRequest
    try {
      body = (await req.json()) as PublicBookingRequest
    } catch {
      return NextResponse.json({ error: "Please try again." }, { status: 400 })
    }
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Please try again." }, { status: 400 })
    }

    // Honeypot for bots: pretend it worked, book nothing.
    if (String(body.company_website ?? "").trim()) {
      return NextResponse.json({ success: true })
    }

    const slotId = String(body.slot_id ?? "").trim()
    const kind = String(body.kind ?? "").trim().slice(0, 60)
    const name = cleanBookingName(body.name)
    const contact = cleanBookingContact(body.contact)

    if (!UUID_RE.test(slotId)) {
      return NextResponse.json({ error: "Please choose a time." }, { status: 400 })
    }
    if (!isBookingKind(kind)) {
      return NextResponse.json({ error: "Please choose what the appointment is for." }, { status: 400 })
    }
    if (!name) {
      return NextResponse.json(
        { error: "Please enter just your first and last name, using letters only." },
        { status: 400 }
      )
    }
    if (contact === null) {
      return NextResponse.json(
        { error: "Please enter a phone number or an email address, or leave that box empty." },
        { status: 400 }
      )
    }

    const admin = createAdminClient()
    const stake = await loadStake(admin)
    if (!stake) return NextResponse.json({ error: NOT_AVAILABLE }, { status: 503 })

    // Claim the time. This only succeeds while it is still open and in the
    // future; if someone else was first, no row comes back.
    const nowIso = new Date().toISOString()
    const { data: claimed, error: claimError } = await admin
      .from(SLOTS_TABLE)
      .update({
        booked_name: name,
        booked_contact: contact || null,
        booked_type: kind,
        booked_at: nowIso,
      })
      .eq("id", slotId)
      .eq("stake_id", stake.id)
      .is("booked_at", null)
      .gt("starts_at", nowIso)
      .select("id, starts_at, duration_minutes, interviewer_user_id, interviewer_name, location")

    if (claimError) {
      if (!isMissingSchemaError(claimError)) console.error("booking claim:", claimError)
      return NextResponse.json({ error: NOT_AVAILABLE }, { status: 503 })
    }
    const slot = claimed?.[0]
    if (!slot) {
      return NextResponse.json(
        { error: "Sorry, that time was just taken. Please choose another time.", code: "taken" },
        { status: 409 }
      )
    }

    // Put it on the calendar, in the same shape the schedule form writes.
    const { data: interview, error: interviewError } = await admin
      .from("interviews")
      .insert({
        interviewee_name: name,
        interview_type: kind,
        scheduled_date: slot.starts_at,
        interviewer_id: slot.interviewer_user_id ?? null,
        status: "scheduled",
        stake_id: stake.id,
      })
      .select("id")
      .single()

    if (interviewError || !interview?.id) {
      console.error("booking interview insert:", interviewError)
      // Give the time back so it is not left booked without a calendar entry.
      await admin
        .from(SLOTS_TABLE)
        .update({ booked_name: null, booked_contact: null, booked_type: null, booked_at: null })
        .eq("id", slot.id)
        .eq("booked_at", nowIso)
      return NextResponse.json(
        { error: "We could not book that time. Please try again in a moment." },
        { status: 500 }
      )
    }

    const { error: linkError } = await admin
      .from(SLOTS_TABLE)
      .update({ interview_id: interview.id })
      .eq("id", slot.id)
    if (linkError) console.error("booking link:", linkError)

    // Same place the schedule form keeps the location; skipped quietly if unavailable.
    const location = String(slot.location ?? "").trim()
    if (location) {
      const { error: placeError } = await admin
        .from("interview_schedules")
        .insert({ interview_id: interview.id, time_slot: slot.starts_at, location })
      if (placeError) console.warn("booking location:", placeError.message)
    }

    const appointment: PublicBookingConfirmation = {
      starts_at: slot.starts_at as string,
      duration_minutes: slot.duration_minutes as number,
      interviewer_name: (slot.interviewer_name as string | null) ?? "",
      location,
      kind,
    }
    return NextResponse.json({ success: true, appointment })
  } catch (err) {
    console.error("booking:", err)
    return NextResponse.json({ error: NOT_AVAILABLE }, { status: 500 })
  }
}
