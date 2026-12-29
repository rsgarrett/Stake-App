"use client"

import { Suspense, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { createClient } from "@/lib/supabase/client"
import { PasswordField } from "@/components/auth/password-field"
import { OtpCodeField } from "@/components/auth/otp-code-field"
import {
  ADMIN_LINK_HELP,
  CODE_LENGTH,
  CODE_REQUEST_NOTE,
  RESEND_COOLDOWN_SECONDS,
  friendlyCodeRequestError,
  friendlyCodeVerifyError,
  normalizeEmail,
} from "@/lib/auth/otp-messages"

function ResetPasswordForm() {
  const searchParams = useSearchParams()
  const initialEmail = useMemo(() => searchParams.get("email")?.trim() ?? "", [searchParams])

  const [ready, setReady] = useState(false)
  const [checking, setChecking] = useState(true)
  const [linkFailed, setLinkFailed] = useState(false)
  const [email, setEmail] = useState(initialEmail)
  const [code, setCode] = useState("")
  const [codeSent, setCodeSent] = useState(false)
  const [password, setPassword] = useState("")
  const [confirm, setConfirm] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [sending, setSending] = useState(false)
  const [cooldown, setCooldown] = useState(0)

  useEffect(() => {
    setEmail(initialEmail)
  }, [initialEmail])

  useEffect(() => {
    if (cooldown <= 0) return
    const timer = window.setTimeout(() => setCooldown((s) => s - 1), 1000)
    return () => window.clearTimeout(timer)
  }, [cooldown])

  useEffect(() => {
    const supabase = createClient()
    let settled = false
    const markReady = () => {
      settled = true
      setReady(true)
      setChecking(false)
    }

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if ((event === "PASSWORD_RECOVERY" || event === "SIGNED_IN") && session) markReady()
    })

    const finishCheck = () => {
      if (!settled) {
        setChecking(false)
        const params = new URLSearchParams(window.location.search)
        const hash = window.location.hash
        if (params.get("code") || hash.includes("access_token") || hash.includes("type=recovery")) {
          setLinkFailed(true)
        }
      }
    }

    void (async () => {
      const codeParam = new URLSearchParams(window.location.search).get("code")
      if (codeParam) {
        const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(codeParam)
        if (!exchangeError) {
          markReady()
          return
        }
      }
      const { data } = await supabase.auth.getSession()
      if (data.session) {
        markReady()
        return
      }
      window.setTimeout(finishCheck, 2500)
    })()

    return () => {
      sub.subscription.unsubscribe()
    }
  }, [])

  const requestResetCode = async () => {
    setError(null)
    setNote(null)
    const trimmedEmail = normalizeEmail(email)
    if (!trimmedEmail) {
      setError("Enter the email for your seat first.")
      return
    }
    setEmail(trimmedEmail)
    setSending(true)
    try {
      const supabase = createClient()
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(trimmedEmail)
      if (resetError) {
        const friendly = friendlyCodeRequestError(resetError.message, resetError.status)
        if (friendly) {
          setError(friendly)
          return
        }
      }
      setCodeSent(true)
      setCooldown(RESEND_COOLDOWN_SECONDS)
      setNote(CODE_REQUEST_NOTE)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not request a reset code.")
    } finally {
      setSending(false)
    }
  }

  const savePassword = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (password.length < 8) {
      setError("Use at least 8 characters.")
      return
    }
    if (password !== confirm) {
      setError("Those passwords do not match.")
      return
    }
    setSaving(true)
    const supabase = createClient()
    const { error: updateError } = await supabase.auth.updateUser({ password })
    if (updateError) {
      setError(updateError.message)
      setSaving(false)
      return
    }
    window.location.href = "/dashboard"
  }

  const verifyCodeAndSave = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (password.length < 8) {
      setError("Use at least 8 characters.")
      return
    }
    if (password !== confirm) {
      setError("Those passwords do not match.")
      return
    }
    if (code.length !== CODE_LENGTH) {
      setError("Enter the 6-digit code from your email.")
      return
    }
    setSaving(true)
    try {
      const supabase = createClient()
      const { error: verifyError } = await supabase.auth.verifyOtp({
        email: normalizeEmail(email),
        token: code,
        type: "recovery",
      })
      if (verifyError) {
        setError(friendlyCodeVerifyError(verifyError.message, verifyError.status))
        setSaving(false)
        return
      }
      const { error: updateError } = await supabase.auth.updateUser({ password })
      if (updateError) {
        setError(updateError.message)
        setSaving(false)
        return
      }
      window.location.href = "/dashboard"
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not reset password.")
      setSaving(false)
    }
  }

  return (
    <div className="min-h-[100dvh] flex items-center justify-center bg-gray-50 px-4 py-10">
      <div className="max-w-md w-full space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Choose a new password</h1>
          <p className="mt-2 text-sm text-gray-600">
            Enter the 6-digit code from your email, then set a new password. This also works if you
            opened the email on another device. After you save, you are signed in.
          </p>
        </div>

        {checking ? (
          <p className="text-sm text-gray-500">Checking your sign-in link…</p>
        ) : ready ? (
          <form className="space-y-4" onSubmit={(e) => void savePassword(e)}>
            {error ? (
              <div className="rounded-md bg-red-50 p-3 text-sm text-red-800" role="alert">
                {error}
              </div>
            ) : null}
            <PasswordField
              id="reset-password"
              label="New password"
              value={password}
              onChange={setPassword}
              autoComplete="new-password"
              required
              minLength={8}
              placeholder="New password"
              showLabel
              inputClassName="w-full min-h-[44px] px-3 py-3 pr-20 border border-gray-300 rounded-md text-gray-900"
            />
            <PasswordField
              id="reset-confirm"
              label="Confirm password"
              value={confirm}
              onChange={setConfirm}
              autoComplete="new-password"
              required
              minLength={8}
              placeholder="Confirm password"
              showLabel
              inputClassName="w-full min-h-[44px] px-3 py-3 pr-20 border border-gray-300 rounded-md text-gray-900"
            />
            <button
              type="submit"
              disabled={saving}
              className="w-full min-h-[44px] rounded-md bg-indigo-600 text-white text-sm font-medium disabled:opacity-50"
            >
              {saving ? "Saving…" : "Save password and sign in"}
            </button>
          </form>
        ) : (
          <form className="space-y-4" onSubmit={(e) => void verifyCodeAndSave(e)}>
            {linkFailed ? (
              <div className="rounded-md bg-amber-50 border border-amber-200 p-4 text-sm text-amber-950">
                This sign-in link is invalid or already used. Request a 6-digit code below, or ask a
                stake administrator for a new sign-in link.
              </div>
            ) : null}
            {error ? (
              <div className="rounded-md bg-red-50 p-3 text-sm text-red-800" role="alert">
                {error}
              </div>
            ) : null}
            {note ? (
              <div className="rounded-md bg-emerald-50 p-3 text-sm text-emerald-900">{note}</div>
            ) : (
              <p className="text-sm text-gray-600">{ADMIN_LINK_HELP}</p>
            )}
            <div>
              <label htmlFor="reset-email" className="block text-sm font-medium text-gray-700 mb-1">
                Email
              </label>
              <input
                id="reset-email"
                type="email"
                inputMode="email"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onBlur={() => setEmail((v) => v.trim())}
                className="w-full min-h-[44px] px-3 py-3 border border-gray-300 rounded-md text-gray-900"
                placeholder="Email address"
              />
            </div>
            {!codeSent ? (
              <button
                type="button"
                disabled={sending}
                onClick={() => void requestResetCode()}
                className="w-full min-h-[44px] rounded-md bg-indigo-600 text-white text-sm font-medium disabled:opacity-50"
              >
                {sending ? "Requesting…" : "Send reset code"}
              </button>
            ) : (
              <>
                <OtpCodeField id="reset-code" value={code} onChange={setCode} />
                <PasswordField
                  id="otp-new-password"
                  label="New password"
                  value={password}
                  onChange={setPassword}
                  autoComplete="new-password"
                  required
                  minLength={8}
                  placeholder="New password"
                  showLabel
                  inputClassName="w-full min-h-[44px] px-3 py-3 pr-20 border border-gray-300 rounded-md text-gray-900"
                />
                <PasswordField
                  id="otp-confirm-password"
                  label="Confirm password"
                  value={confirm}
                  onChange={setConfirm}
                  autoComplete="new-password"
                  required
                  minLength={8}
                  placeholder="Confirm password"
                  showLabel
                  inputClassName="w-full min-h-[44px] px-3 py-3 pr-20 border border-gray-300 rounded-md text-gray-900"
                />
                <button
                  type="submit"
                  disabled={saving}
                  className="w-full min-h-[44px] rounded-md bg-indigo-600 text-white text-sm font-medium disabled:opacity-50"
                >
                  {saving ? "Saving…" : "Save password and sign in"}
                </button>
                <button
                  type="button"
                  disabled={sending || cooldown > 0}
                  onClick={() => void requestResetCode()}
                  className="w-full min-h-[44px] rounded-md border border-gray-300 text-sm font-medium text-gray-800 disabled:opacity-50"
                >
                  {cooldown > 0 ? `Resend code in ${cooldown}s` : sending ? "Requesting…" : "Resend code"}
                </button>
              </>
            )}
          </form>
        )}

        <p className="text-center text-sm">
          <Link href="/login" className="inline-flex min-h-[44px] items-center text-indigo-600 hover:underline">
            Back to sign in
          </Link>
        </p>
      </div>
    </div>
  )
}

export default function ResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-[100dvh] flex items-center justify-center bg-gray-50 text-sm text-gray-500">
          Loading…
        </div>
      }
    >
      <ResetPasswordForm />
    </Suspense>
  )
}
