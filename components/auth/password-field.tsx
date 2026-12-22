"use client"

import { useState } from "react"

type PasswordFieldProps = {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  autoComplete: string
  placeholder?: string
  required?: boolean
  minLength?: number
  className?: string
  inputClassName?: string
  showLabel?: boolean
}

export function PasswordField({
  id,
  label,
  value,
  onChange,
  autoComplete,
  placeholder,
  required,
  minLength,
  className,
  inputClassName,
  showLabel = false,
}: PasswordFieldProps) {
  const [visible, setVisible] = useState(false)

  return (
    <div className={className}>
      <label htmlFor={id} className={showLabel ? "block text-sm font-medium text-gray-700 mb-1" : "sr-only"}>
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          name={id}
          type={visible ? "text" : "password"}
          autoComplete={autoComplete}
          required={required}
          minLength={minLength}
          placeholder={placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={
            inputClassName ??
            "appearance-none relative block w-full px-3 py-3 pr-20 min-h-[44px] border border-gray-300 placeholder-gray-500 text-gray-900 focus:outline-none focus:ring-indigo-500 focus:border-indigo-500 focus:z-10"
          }
        />
        <button
          type="button"
          className="absolute inset-y-0 right-0 inline-flex min-h-[44px] min-w-[44px] items-center justify-center px-3 text-sm font-medium text-indigo-700 hover:text-indigo-900"
          aria-label={visible ? "Hide password" : "Show password"}
          aria-pressed={visible}
          aria-controls={id}
          onClick={() => setVisible((v) => !v)}
        >
          {visible ? "Hide" : "Show"}
        </button>
      </div>
    </div>
  )
}
