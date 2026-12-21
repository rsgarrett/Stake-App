import nodemailer from "nodemailer"
import type { SupabaseClient } from "@supabase/supabase-js"
import { reminderConfig, type ReminderConfig } from "@/lib/reminders/config"
import {
  renderReminderHtml,
  renderReminderText,
  type ReminderMessage,
} from "@/lib/reminders/build"

function transport(config: ReminderConfig) {
  return nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.port === 465,
    auth: { user: config.user, pass: config.pass },
    pool: true,
    maxConnections: 3,
  })
}

async function deliver(
  mailer: ReturnType<typeof transport>,
  config: ReminderConfig,
  message: ReminderMessage,
  stakeName: string
) {
  await mailer.sendMail({
    from: { name: config.fromName, address: config.user },
    to: message.email,
    subject: message.subject,
    text: renderReminderText(message, stakeName),
    html: renderReminderHtml(message, stakeName),
    headers: { "List-Unsubscribe": `<${message.unsubscribe}>` },
  })
}

/** Sends one email without recording it (the "send me a test" button). */
export async function sendTestReminder(message: ReminderMessage, stakeName: string): Promise<void> {
  const config = reminderConfig()
  const mailer = transport(config)
  try {
    await deliver(mailer, config, message, stakeName)
  } finally {
    mailer.close()
  }
}

export interface SendSummary {
  sent: number
  failed: number
  skipped: number
  errors: string[]
}

/**
 * Sends the day's reminders. Each one is recorded first; if the record
 * already exists (the job ran twice) the email is skipped, and if sending
 * fails the record is marked failed so the next run tries again.
 */
export async function sendReminders(
  admin: SupabaseClient,
  stakeId: string,
  stakeName: string,
  messages: ReminderMessage[]
): Promise<SendSummary> {
  const config = reminderConfig()
  const mailer = transport(config)
  const summary: SendSummary = { sent: 0, failed: 0, skipped: 0, errors: [] }

  const sendOne = async (message: ReminderMessage) => {
    const { data: claimed, error: claimError } = await admin
      .from("reminder_log")
      .insert(
        message.refs.map((r) => ({
          stake_id: stakeId,
          recipient_email: message.email,
          kind: r.kind,
          ref: r.ref,
          status: "sent",
        }))
      )
      .select("id")
    if (claimError) {
      // Already recorded by another run.
      summary.skipped += 1
      return
    }
    try {
      await deliver(mailer, config, message, stakeName)
      summary.sent += 1
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err)
      summary.failed += 1
      if (summary.errors.length < 5) summary.errors.push(reason)
      const ids = (claimed ?? []).map((r) => r.id as string)
      if (ids.length > 0) {
        await admin.from("reminder_log").update({ status: "failed", error: reason.slice(0, 500) }).in("id", ids)
      }
    }
  }

  try {
    for (let i = 0; i < messages.length; i += 3) {
      await Promise.all(messages.slice(i, i + 3).map(sendOne))
    }
  } finally {
    mailer.close()
  }
  return summary
}
