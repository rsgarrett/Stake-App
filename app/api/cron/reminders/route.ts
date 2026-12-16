import { NextRequest, NextResponse } from "next/server"
import { createAdminClient } from "@/lib/supabase/admin"
import { appBaseUrl, missingReminderSettings, reminderConfig } from "@/lib/reminders/config"
import { buildReminders } from "@/lib/reminders/build"
import { sendReminders } from "@/lib/reminders/send"

export const dynamic = "force-dynamic"
export const maxDuration = 60

/**
 * Daily job (see vercel.json) that emails reminders. The hosting service
 * calls it with the CRON_SECRET; nobody else can trigger it. Until the email
 * settings are filled in it does nothing.
 */
export async function GET(req: NextRequest) {
  const config = reminderConfig()
  if (!config.cronSecret) {
    return NextResponse.json({ ok: false, reason: "CRON_SECRET is not set." }, { status: 503 })
  }
  if (req.headers.get("authorization") !== `Bearer ${config.cronSecret}`) {
    return NextResponse.json({ ok: false, reason: "Not allowed." }, { status: 401 })
  }
  const missing = missingReminderSettings(config)
  if (missing.length > 0) {
    return NextResponse.json({ ok: true, sent: 0, reason: `Reminders are off. Missing: ${missing.join(", ")}` })
  }

  try {
    const admin = createAdminClient()
    const { data: stake } = await admin.from("stakes").select("id, name").order("created_at").limit(1).maybeSingle()
    if (!stake?.id) return NextResponse.json({ ok: false, reason: "Stake is not configured." }, { status: 500 })

    const { ready, messages } = await buildReminders(admin, stake.id, {
      baseUrl: appBaseUrl(req.nextUrl.origin),
      weeklyDay: config.weeklyDay,
    })
    if (!ready) {
      return NextResponse.json({ ok: true, sent: 0, reason: "The reminder tables have not been created yet." })
    }
    const summary = await sendReminders(admin, stake.id, stake.name || "the stake", messages)
    return NextResponse.json({ ok: true, ...summary })
  } catch (err) {
    console.error("reminder job:", err)
    return NextResponse.json(
      { ok: false, reason: err instanceof Error ? err.message : "Reminder job failed." },
      { status: 500 }
    )
  }
}
