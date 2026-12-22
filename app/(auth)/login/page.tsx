"use client"

import { Suspense, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { createClient } from "@/lib/supabase/client"
import { PasswordField } from "@/components/auth/password-field"
import { OtpCodeField } from "@/components/auth/otp-code-field"
import { safeInternalPath } from "@/lib/auth/safe-redirect"
import {
  CODE_LENGTH,
  CODE_REQUEST_NOTE,
  RESEND_COOLDOWN_SECONDS,
  friendlyCodeRequestError,
  friendlyCodeVerifyError,
  normalizeEmail,
} from "@/lib/auth/otp-messages"

type Mode = "password" | "code"

function LoginForm() {
  const searchParams = useSearchParams()
  const nextPath = useMemo(
    () => safeInternalPath(searchParams.get("next"), "/dashboard"),
    [searchParams]
  )
  const callbackError = searchParams.get("error") === "auth_callback_error"
  const claimed = searchParams.get("claimed") === "1"

  const [mode, setMode] = useState<Mode>("password")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [code, setCode] = useState("")
  const [codeSent, setCodeSent] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [sendingCode, setSendingCode] = useState(false)
  const [cooldown, setCooldown] = useState(0)

  useEffect(() => {
    if (cooldown <= 0) return
    const timer = window.setTimeout(() => setCooldown((s) => s - 1), 1000)
    return () => window.clearTimeout(timer)
  }, [cooldown])

  const goAfterSignIn = async () => {
    await new Promise((r) => setTimeout(r, 100))
    window.location.href = nextPath
  }

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setNote(null)
    setLoading(true)

    try {
      const supabase = createClient()
      const trimmedEmail = normalizeEmail(email)
      setEmail(trimmedEmail)
      const { data, error: signInError } = await supabase.auth.signInWithPassword({
        email: trimmedEmail,
        password,
      })

      if (signInError) {
        setError(signInError.message)
        setLoading(false)
        return
      }

      if (!data.session) {
        setError("Sign-in failed. Please try again.")
        setLoading(false)
        return
      }

      await goAfterSignIn()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "An error occurred during sign-in")
      setLoading(false)
    }
  }

  const requestSignInCode = async () => {
    setError(null)
    setNote(null)
    const trimmedEmail = normalizeEmail(email)
    if (!trimmedEmail) {
      setError("Enter your email first.")
      return
    }
    setEmail(trimmedEmail)
    setSendingCode(true)
    try {
      const supabase = createClient()
      const { error: otpError } = await supabase.auth.signInWithOtp({
        email: trimmedEmail,
        options: { shouldCreateUser: false },
      })
      if (otpError) {
        const friendly = friendlyCodeRequestError(otpError.message, otpError.status)
        if (friendly) {
          setError(friendly)
          return
        }
      }
      setCodeSent(true)
      setCooldown(RESEND_COOLDOWN_SECONDS)
      setNote(CODE_REQUEST_NOTE)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not request a code.")
    } finally {
      setSendingCode(false)
    }
  }

  const handleCodeLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (code.length !== CODE_LENGTH) {
      setError("Enter the 6-digit code from your email.")
      return
    }
    setLoading(true)
    try {
      const supabase = createClient()
      const { data, error: verifyError } = await supabase.auth.verifyOtp({
        email: normalizeEmail(email),
        token: code,
        type: "email",
      })
      if (verifyError) {
        setError(friendlyCodeVerifyError(verifyError.message, verifyError.status))
        setLoading(false)
        return
      }
      if (!data.session) {
        setError("Sign-in failed. Please try again.")
        setLoading(false)
        return
      }
      await goAfterSignIn()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not verify that code.")
      setLoading(false)
    }
  }

  return (
    <div className="min-h-[100dvh] flex items-center justify-center bg-gray-50 px-[max(1rem,env(safe-area-inset-left))] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      <div className="max-w-md w-full space-y-8 p-6 sm:p-8">
        <div>
          <h2 className="mt-6 text-center text-3xl font-extrabold text-gray-900">
            Sign in to your account
          </h2>
          <p className="mt-2 text-center text-sm text-gray-600">
            Stake President Management App
          </p>
        </div>

        {callbackError ? (
          <div className="rounded-md bg-amber-50 border border-amber-200 p-4 text-sm text-amber-950" role="alert">
            That sign-in link did not work. It may have expired, already been used, or been opened
            in a different browser. Sign in with your password or an email code, or ask a stake
            administrator for a new sign-in link.
          </div>
        ) : null}
        {claimed ? (
          <div className="rounded-md bg-emerald-50 p-4 text-sm text-emerald-900">
            Your seat is claimed. Sign in with the email and password you just chose.
          </div>
        ) : null}

        <div className="flex rounded-md border border-gray-200 bg-white p-1">
          <button
            type="button"
            className={`flex-1 min-h-[44px] rounded-md text-sm font-medium ${
              mode === "password" ? "bg-indigo-600 text-white" : "text-gray-700"
            }`}
            onClick={() => {
              setMode("password")
              setError(null)
            }}
          >
            Email and password
          </button>
          <button
            type="button"
            className={`flex-1 min-h-[44px] rounded-md text-sm font-medium ${
              mode === "code" ? "bg-indigo-600 text-white" : "text-gray-700"
            }`}
            onClick={() => {
              setMode("code")
              setError(null)
            }}
          >
            Email code
          </button>
        </div>

        {mode === "password" ? (
          <form className="mt-2 space-y-6" onSubmit={(e) => void handlePasswordLogin(e)}>
            {error ? <ErrorBox error={error} /> : null}
            <div className="rounded-md shadow-sm -space-y-px">
              <div>
                <label htmlFor="email" className="sr-only">
                  Email address
                </label>
                <input
                  id="email"
                  name="email"
                  type="email"
                  inputMode="email"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  autoComplete="email"
                  required
                  className="appearance-none rounded-none relative block w-full px-3 py-3 min-h-[44px] border border-gray-300 placeholder-gray-500 text-gray-900 rounded-t-md focus:outline-none focus:ring-indigo-500 focus:border-indigo-500 focus:z-10"
                  placeholder="Email address"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  onBlur={() => setEmail((v) => v.trim())}
                />
              </div>
              <PasswordField
                id="password"
                label="Password"
                value={password}
                onChange={setPassword}
                autoComplete="current-password"
                required
                placeholder="Password"
                inputClassName="appearance-none rounded-none relative block w-full px-3 py-3 pr-20 min-h-[44px] border border-gray-300 placeholder-gray-500 text-gray-900 rounded-b-md focus:outline-none focus:ring-indigo-500 focus:border-indigo-500 focus:z-10"
              />
            </div>

            <div className="flex justify-end">
              <Link
                href={`/auth/reset-password${email.trim() ? `?email=${encodeURIComponent(email.trim())}` : ""}`}
                className="inline-flex items-center text-sm text-indigo-600 hover:text-indigo-800 min-h-[44px]"
              >
                Forgot password?
              </Link>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="group relative w-full flex justify-center py-3 px-4 min-h-[44px] border border-transparent text-sm font-medium rounded-md text-white bg-indigo-600 hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading ? "Signing in..." : "Sign in"}
            </button>
          </form>
        ) : (
          <form className="mt-2 space-y-4" onSubmit={(e) => void handleCodeLogin(e)}>
            {error ? <ErrorBox error={error} /> : null}
            {note ? (
              <div className="rounded-md bg-emerald-50 p-3 text-sm text-emerald-900">{note}</div>
            ) : null}
            <div>
              <label htmlFor="code-email" className="sr-only">
                Email address
              </label>
              <input
                id="code-email"
                name="email"
                type="email"
                inputMode="email"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                autoComplete="email"
                required
                className="w-full min-h-[44px] px-3 py-3 border border-gray-300 rounded-md text-gray-900"
                placeholder="Email address"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onBlur={() => setEmail((v) => v.trim())}
              />
            </div>
            {codeSent ? <OtpCodeField id="signin-code" value={code} onChange={setCode} /> : null}
            {!codeSent ? (
              <button
                type="button"
                disabled={sendingCode}
                onClick={() => void requestSignInCode()}
                className="w-full min-h-[44px] rounded-md bg-indigo-600 text-white text-sm font-medium disabled:opacity-50"
              >
                {sendingCode ? "Requesting…" : "Send sign-in code"}
              </button>
            ) : (
              <>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full min-h-[44px] rounded-md bg-indigo-600 text-white text-sm font-medium disabled:opacity-50"
                >
                  {loading ? "Checking…" : "Sign in with code"}
                </button>
                <button
                  type="button"
                  disabled={sendingCode || cooldown > 0}
                  onClick={() => void requestSignInCode()}
                  className="w-full min-h-[44px] rounded-md border border-gray-300 text-sm font-medium text-gray-800 disabled:opacity-50"
                >
                  {cooldown > 0 ? `Resend code in ${cooldown}s` : sendingCode ? "Requesting…" : "Resend code"}
                </button>
              </>
            )}
          </form>
        )}

        <div className="text-center">
          <p className="text-sm text-gray-500">
            Accounts are created by stake leadership. Need access? Contact your stake clerk or
            executive secretary.
          </p>
        </div>
      </div>
    </div>
  )
}

function ErrorBox({ error }: { error: string }) {
  return (
    <div className="rounded-md bg-red-50 p-4" role="alert">
      <div className="text-sm text-red-800">{error}</div>
      {error.includes("not confirmed") ? (
        <div className="mt-2 text-xs text-red-600">
          <p>Your email needs to be confirmed. Ask a stake administrator to confirm the account or send a new sign-in link.</p>
        </div>
      ) : null}
      {error.includes("Invalid login") ? (
        <div className="mt-2 text-xs text-red-600">
          <p>Check that your email and password are correct. Use Forgot password, or ask a stake administrator to set a new password in Settings.</p>
        </div>
      ) : null}
    </div>
  )
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-[100dvh] flex items-center justify-center bg-gray-50 text-sm text-gray-500">
          Loading…
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  )
}
