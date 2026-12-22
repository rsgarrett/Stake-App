"use client"

import { CODE_LENGTH, digitsOnly } from "@/lib/auth/otp-messages"

type OtpCodeFieldProps = {
  id: string
  value: string
  onChange: (value: string) => void
  disabled?: boolean
}

export function OtpCodeField({ id, value, onChange, disabled }: OtpCodeFieldProps) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-gray-700 mb-1">
        6-digit code
      </label>
      <input
        id={id}
        name={id}
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]*"
        maxLength={CODE_LENGTH}
        required
        disabled={disabled}
        placeholder="123456"
        value={value}
        onChange={(e) => onChange(digitsOnly(e.target.value))}
        className="w-full min-h-[44px] px-3 py-3 border border-gray-300 rounded-md text-gray-900 tracking-[0.3em] text-center"
      />
    </div>
  )
}
