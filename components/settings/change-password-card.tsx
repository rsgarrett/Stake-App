"use client"

import { useState } from "react"
import { createClient } from "@/lib/supabase/client"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { PasswordField } from "@/components/auth/password-field"

export function ChangePasswordCard() {
  const [currentPassword, setCurrentPassword] = useState("")
  const [password, setPassword] = useState("")
  const [confirm, setConfirm] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setNote(null)

    if (password.length < 8) {
      setError("Use at least 8 characters.")
      return
    }
    if (password !== confirm) {
      setError("Those passwords do not match.")
      return
    }

    setSaving(true)
    try {
      const supabase = createClient()
      const {
        data: { user },
      } = await supabase.auth.getUser()
      if (!user?.email) {
        setError("You need to be signed in to change your password.")
        return
      }

      const { error: reauthError } = await supabase.auth.signInWithPassword({
        email: user.email,
        password: currentPassword,
      })
      if (reauthError) {
        setError("Current password is incorrect.")
        return
      }

      const { error: updateError } = await supabase.auth.updateUser({ password })
      if (updateError) {
        setError(updateError.message)
        return
      }

      setCurrentPassword("")
      setPassword("")
      setConfirm("")
      setNote("Password updated. Use the new password the next time you sign in.")
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not update password.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Change my password</CardTitle>
        <CardDescription>
          Update the password for this account. This is available to every signed-in user.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form className="space-y-3 max-w-md" onSubmit={(e) => void save(e)}>
          {error ? (
            <div className="rounded-md bg-red-50 p-3 text-sm text-red-800" role="alert">
              {error}
            </div>
          ) : null}
          {note ? (
            <div className="rounded-md bg-emerald-50 p-3 text-sm text-emerald-900">{note}</div>
          ) : null}
          <PasswordField
            id="current-password"
            label="Current password"
            value={currentPassword}
            onChange={setCurrentPassword}
            autoComplete="current-password"
            required
            placeholder="Current password"
            showLabel
            inputClassName="w-full min-h-[44px] px-3 py-3 pr-20 border border-gray-300 rounded-md text-gray-900"
          />
          <PasswordField
            id="new-password"
            label="New password"
            value={password}
            onChange={setPassword}
            autoComplete="new-password"
            required
            minLength={8}
            placeholder="At least 8 characters"
            showLabel
            inputClassName="w-full min-h-[44px] px-3 py-3 pr-20 border border-gray-300 rounded-md text-gray-900"
          />
          <PasswordField
            id="confirm-password"
            label="Confirm new password"
            value={confirm}
            onChange={setConfirm}
            autoComplete="new-password"
            required
            minLength={8}
            placeholder="Confirm new password"
            showLabel
            inputClassName="w-full min-h-[44px] px-3 py-3 pr-20 border border-gray-300 rounded-md text-gray-900"
          />
          <Button type="submit" disabled={saving} className="w-full sm:w-auto">
            {saving ? "Saving…" : "Save new password"}
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}
