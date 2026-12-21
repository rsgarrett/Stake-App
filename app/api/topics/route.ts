import { NextRequest, NextResponse } from "next/server"
import { createAdminClient } from "@/lib/supabase/admin"
import { isTopicCouncil, TOPIC_OUTCOMES } from "@/lib/meetings/topic-submissions"
import { isMissingTableError } from "@/lib/supabase/missing-table"

function clean(s: unknown, max: number): string {
  return String(s ?? "")
    .trim()
    .slice(0, max)
}

/** The form is open to anyone with the link, so cap how much can pile up in a day. */
const MAX_NEW_PER_DAY = 40

/**
 * Public "suggest a council topic" form. Council members (bishops, quorum and
 * organization presidents) often have no login, so this uses the service role
 * and only ever inserts a new suggestion for the stake presidency to review.
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as Record<string, unknown>

    // Honeypot for bots: real people never see or fill this field.
    if (clean(body.company_website, 200)) {
      return NextResponse.json({ success: true })
    }

    const council = clean(body.council, 60)
    const topic = clean(body.topic, 500)
    const name = clean(body.name, 120)
    const background = clean(body.background, 2000) || null
    const outcome = clean(body.outcome, 20)

    if (!topic || !name) {
      return NextResponse.json({ error: "Please enter the topic and your name." }, { status: 400 })
    }
    if (!isTopicCouncil(council)) {
      return NextResponse.json({ error: "Please choose which council this is for." }, { status: 400 })
    }
    if (!TOPIC_OUTCOMES.some((o) => o.value === outcome)) {
      return NextResponse.json({ error: "Please choose what you are hoping for." }, { status: 400 })
    }

    const admin = createAdminClient()
    const { data: stake } = await admin.from("stakes").select("id").order("created_at").limit(1).maybeSingle()
    if (!stake?.id) {
      return NextResponse.json({ error: "Stake is not configured." }, { status: 500 })
    }

    const dayAgo = new Date(Date.now() - 86_400_000).toISOString()
    const { count, error: countError } = await admin
      .from("agenda_topic_submissions")
      .select("id", { count: "exact", head: true })
      .eq("stake_id", stake.id)
      .gte("created_at", dayAgo)
    if (countError && isMissingTableError(countError)) {
      return NextResponse.json(
        { error: "Topic suggestions are not turned on yet. Please send your topic to the executive secretary." },
        { status: 503 }
      )
    }
    if ((count ?? 0) >= MAX_NEW_PER_DAY) {
      return NextResponse.json(
        { error: "Many suggestions have come in today. Please try again tomorrow or contact the executive secretary." },
        { status: 429 }
      )
    }

    const { error } = await admin.from("agenda_topic_submissions").insert({
      stake_id: stake.id,
      meeting_type: council,
      topic,
      desired_outcome: outcome,
      background,
      submitted_by_name: name,
    })
    if (error) {
      console.error("topic submission insert:", error)
      if (isMissingTableError(error)) {
        return NextResponse.json(
          { error: "Topic suggestions are not turned on yet. Please send your topic to the executive secretary." },
          { status: 503 }
        )
      }
      return NextResponse.json({ error: "Could not save your suggestion. Please try again." }, { status: 500 })
    }

    return NextResponse.json({
      success: true,
      message: "Thank you. The stake presidency will see your suggestion when they plan the agenda.",
    })
  } catch (err: unknown) {
    console.error("topic submission:", err)
    return NextResponse.json({ error: "Could not save your suggestion. Please try again." }, { status: 500 })
  }
}
