import { NextRequest, NextResponse } from "next/server"
import { createAdminClient } from "@/lib/supabase/admin"
import { unsubscribeTokenValid } from "@/lib/reminders/config"

export const dynamic = "force-dynamic"

function page(title: string, body: string): NextResponse {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title></head><body style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;background:#f9fafb;margin:0;padding:48px 16px"><div style="max-width:440px;margin:0 auto;background:#fff;border:1px solid #e5e7eb;border-radius:12px;padding:28px"><h1 style="font-size:20px;margin:0 0 12px;color:#111827">${title}</h1>${body}</div></body></html>`
  return new NextResponse(html, { headers: { "Content-Type": "text/html; charset=utf-8" } })
}

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
}

const invalid = () =>
  page(
    "This link is not valid",
    `<p style="color:#374151;font-size:15px;line-height:1.5">Please use the link at the bottom of a recent reminder email, or ask the executive secretary to stop your reminders.</p>`
  )

/**
 * "Stop these emails" link in every reminder. Opening the link only shows a
 * confirmation button (mail scanners open links on their own); pressing the
 * button records the choice.
 */
export async function GET(req: NextRequest) {
  const email = (req.nextUrl.searchParams.get("e") ?? "").trim().toLowerCase()
  const token = req.nextUrl.searchParams.get("t") ?? ""
  if (!unsubscribeTokenValid(email, token)) return invalid()
  return page(
    "Stop reminder emails?",
    `<p style="color:#374151;font-size:15px;line-height:1.5">Reminders from the Stake App will no longer be sent to <strong>${esc(email)}</strong>.</p><form method="post"><input type="hidden" name="e" value="${esc(email)}"><input type="hidden" name="t" value="${esc(token)}"><button type="submit" style="margin-top:8px;background:#4f46e5;color:#fff;border:0;border-radius:8px;padding:12px 18px;font-size:15px;font-weight:600;cursor:pointer">Stop these emails</button></form>`
  )
}

export async function POST(req: NextRequest) {
  const form = await req.formData().catch(() => null)
  const email = String(form?.get("e") ?? "").trim().toLowerCase()
  const token = String(form?.get("t") ?? "")
  if (!unsubscribeTokenValid(email, token)) return invalid()

  const admin = createAdminClient()
  const { data: stake } = await admin.from("stakes").select("id").order("created_at").limit(1).maybeSingle()
  const { error } = stake?.id
    ? await admin.from("reminder_optouts").upsert({ email, stake_id: stake.id })
    : { error: new Error("no stake") }
  if (error) {
    return page(
      "Something went wrong",
      `<p style="color:#374151;font-size:15px;line-height:1.5">Your choice could not be saved. Please try again, or ask the executive secretary to stop your reminders.</p>`
    )
  }
  return page(
    "Reminders stopped",
    `<p style="color:#374151;font-size:15px;line-height:1.5">No more reminder emails will be sent to <strong>${esc(email)}</strong>. If you sign in to the app, you can turn them back on under Settings.</p>`
  )
}
