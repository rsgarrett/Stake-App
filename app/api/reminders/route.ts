import { NextRequest, NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { createAdminClient } from "@/lib/supabase/admin"
import { canEditStakePermissionRoster } from "@/lib/settings/stake-office-slugs"
import { isMissingTableError } from "@/lib/supabase/missing-table"
import { appBaseUrl, missingReminderSettings, reminderConfig } from "@/lib/reminders/config"
import { buildReminders } from "@/lib/reminders/build"
import { sendTestReminder } from "@/lib/reminders/send"

export const dynamic = "force-dynamic"

async function currentUser() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return null
  const { data: profile } = await supabase
    .from("users")
    .select("role, stake_id, email")
    .eq("id", user.id)
    .maybeSingle()
  if (!profile?.stake_id) return null
  const email = String(profile.email || user.email || "").trim().toLowerCase()
  return { stakeId: profile.stake_id as string, role: (profile.role as string | null) ?? null, email }
}

/**
 * Reminder settings for the Settings page: each person's own on/off choice,
 * and for stake leaders whether sending is set up and what would go out next.
 */
export async function GET(req: NextRequest) {
  const me = await currentUser()
  if (!me) return NextResponse.json({ error: "Sign in required." }, { status: 401 })

  const admin = createAdminClient()
  const { data: optout, error: optoutError } = await admin
    .from("reminder_optouts")
    .select("email")
    .eq("email", me.email)
    .maybeSingle()
  const tablesReady = !isMissingTableError(optoutError)

  const body: Record<string, unknown> = {
    email: me.email,
    tablesReady,
    receiving: tablesReady ? !optout : true,
    leader: canEditStakePermissionRoster(me.role),
  }

  if (canEditStakePermissionRoster(me.role)) {
    const config = reminderConfig()
    const missing = missingReminderSettings(config)
    body.missing = missing
    body.sendingFrom = config.user || null
    body.weeklyDay = config.weeklyDay
    if (tablesReady) {
      try {
        const { messages } = await buildReminders(admin, me.stakeId, {
          baseUrl: appBaseUrl(req.nextUrl.origin),
          weeklyDay: config.weeklyDay,
        })
        body.nextRun = messages.map((m) => ({ name: m.name, email: m.email, subject: m.subject }))
      } catch (err) {
        body.previewError = err instanceof Error ? err.message : "Could not work out the next reminders."
      }
      const { data: recent } = await admin
        .from("reminder_log")
        .select("recipient_email, kind, status, error, sent_at")
        .eq("stake_id", me.stakeId)
        .order("sent_at", { ascending: false })
        .limit(10)
      body.recent = recent ?? []
    }
  }

  return NextResponse.json(body)
}

export async function POST(req: NextRequest) {
  const me = await currentUser()
  if (!me) return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  if (!me.email) return NextResponse.json({ error: "Your login has no email address." }, { status: 400 })

  const { action } = (await req.json().catch(() => ({}))) as { action?: string }
  const admin = createAdminClient()

  if (action === "stop" || action === "resume") {
    const result =
      action === "stop"
        ? await admin.from("reminder_optouts").upsert({ email: me.email, stake_id: me.stakeId })
        : await admin.from("reminder_optouts").delete().eq("email", me.email)
    if (result.error) {
      const message = isMissingTableError(result.error)
        ? "Reminders need a one-time database update before this can be changed."
        : "Could not save your choice. Please try again."
      return NextResponse.json({ error: message }, { status: 500 })
    }
    return NextResponse.json({ receiving: action === "resume" })
  }

  if (action === "test") {
    if (!canEditStakePermissionRoster(me.role)) {
      return NextResponse.json({ error: "Only stake leaders can send a test." }, { status: 403 })
    }
    const config = reminderConfig()
    const missing = missingReminderSettings(config).filter((m) => m !== "CRON_SECRET")
    if (missing.length > 0) {
      return NextResponse.json({ error: `Email is not set up yet. Missing: ${missing.join(", ")}` }, { status: 400 })
    }
    try {
      const { data: stake } = await admin.from("stakes").select("name").eq("id", me.stakeId).maybeSingle()
      const { ready, messages } = await buildReminders(admin, me.stakeId, {
        baseUrl: appBaseUrl(req.nextUrl.origin),
        weeklyDay: config.weeklyDay,
        onlyEmail: me.email,
        sample: true,
      })
      if (!ready) {
        return NextResponse.json(
          { error: "Reminders need a one-time database update before a test can be sent." },
          { status: 400 }
        )
      }
      const message = messages[0] ?? {
        email: me.email,
        name: "",
        subject: "Stake reminder: test",
        sections: [
          {
            heading: "Email reminders are working",
            lines: [{ text: "You have no meetings or assignments in the coming week, so there was nothing else to show." }],
          },
        ],
        refs: [],
        unsubscribe: `${appBaseUrl(req.nextUrl.origin)}/settings`,
      }
      await sendTestReminder({ ...message, subject: `[Test] ${message.subject}` }, stake?.name || "the stake")
      return NextResponse.json({ sentTo: me.email })
    } catch (err) {
      console.error("reminder test:", err)
      return NextResponse.json(
        { error: `The email could not be sent: ${err instanceof Error ? err.message : "unknown error"}` },
        { status: 502 }
      )
    }
  }

  return NextResponse.json({ error: "Unknown request." }, { status: 400 })
}
