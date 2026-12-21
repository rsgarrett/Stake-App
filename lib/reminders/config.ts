import { createHmac, timingSafeEqual } from "crypto"

/**
 * Email reminders are off until these are set in the hosting environment:
 *
 *   REMINDER_EMAIL_USER          the Gmail address reminders are sent from
 *   REMINDER_EMAIL_APP_PASSWORD  a Google "app password" for that address
 *   CRON_SECRET                  any long random text; lets only the daily job run the sender
 *
 * Optional: REMINDER_EMAIL_FROM_NAME, REMINDER_SMTP_HOST, REMINDER_SMTP_PORT,
 * REMINDER_WEEKLY_DAY (0 = Sunday … 6 = Saturday; default Saturday).
 */
export interface ReminderConfig {
  user: string
  pass: string
  fromName: string
  host: string
  port: number
  cronSecret: string
  weeklyDay: number
}

export function reminderConfig(): ReminderConfig {
  const weeklyDay = Number(process.env.REMINDER_WEEKLY_DAY)
  return {
    user: process.env.REMINDER_EMAIL_USER?.trim() ?? "",
    // Google shows app passwords in groups of four; the spaces are not part of it.
    pass: (process.env.REMINDER_EMAIL_APP_PASSWORD ?? "").replace(/\s+/g, ""),
    fromName: process.env.REMINDER_EMAIL_FROM_NAME?.trim() || "Stake App",
    host: process.env.REMINDER_SMTP_HOST?.trim() || "smtp.gmail.com",
    port: Number(process.env.REMINDER_SMTP_PORT) || 465,
    cronSecret: process.env.CRON_SECRET?.trim() ?? "",
    weeklyDay: Number.isInteger(weeklyDay) && weeklyDay >= 0 && weeklyDay <= 6 ? weeklyDay : 6,
  }
}

/** Names of the settings that still need a value before anything can be sent. */
export function missingReminderSettings(config: ReminderConfig = reminderConfig()): string[] {
  const missing: string[] = []
  if (!config.user) missing.push("REMINDER_EMAIL_USER")
  if (!config.pass) missing.push("REMINDER_EMAIL_APP_PASSWORD")
  if (!config.cronSecret) missing.push("CRON_SECRET")
  return missing
}

/** Address of the deployed app, for links inside emails. */
export function appBaseUrl(requestOrigin?: string): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim()
  if (configured && !/localhost|127\.0\.0\.1/.test(configured)) return configured.replace(/\/+$/, "")
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim()
  if (vercel) return `https://${vercel}`
  return (requestOrigin || configured || "").replace(/\/+$/, "")
}

function signingKey(): string {
  return process.env.CRON_SECRET?.trim() || process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || ""
}

/** Proof that a "stop these emails" link was really sent to this address. */
export function unsubscribeToken(email: string): string {
  return createHmac("sha256", signingKey()).update(email.trim().toLowerCase()).digest("hex").slice(0, 40)
}

export function unsubscribeTokenValid(email: string, token: string): boolean {
  if (!signingKey() || !email || !token) return false
  const expected = Buffer.from(unsubscribeToken(email))
  const given = Buffer.from(token)
  return expected.length === given.length && timingSafeEqual(expected, given)
}

export function unsubscribeUrl(baseUrl: string, email: string): string {
  const e = encodeURIComponent(email.trim().toLowerCase())
  return `${baseUrl}/api/reminders/unsubscribe?e=${e}&t=${unsubscribeToken(email)}`
}
