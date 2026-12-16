"use client"

import { useState } from "react"
import { User } from "lucide-react"

const NO_OWNER = ""
const SOMEONE_ELSE = "__someone_else__"

/** 44px tall for fingers; a little shorter only on large screens used with a mouse. */
const touchHeight = "min-h-[44px] lg:[@media(pointer:fine)]:min-h-[32px]"

export interface OwnerOption {
  name: string
  role?: string
}

/**
 * Who has the next step on a tracker card. A plain dropdown of stake leaders
 * (reliable on phones and iPads), with "Someone else" for a name that is not
 * in the list.
 */
export function OwnerPicker({
  value,
  defaultOwner,
  people,
  onChange,
  cardLabel,
}: {
  /** The chosen owner, or "" when nobody was picked. */
  value: string
  /** Shown when nobody was picked and this list has a usual owner (the stake clerk for LCR). */
  defaultOwner?: string
  people: OwnerOption[]
  onChange: (name: string | null) => void
  /** Whose card this is, for screen readers. */
  cardLabel: string
}) {
  const [typing, setTyping] = useState(false)
  const [draft, setDraft] = useState("")

  // Match the saved name to the list without regard to capitals, so the dropdown shows it selected.
  const listed = people.find((p) => p.name.toLowerCase() === value.toLowerCase())
  const selected = listed ? listed.name : value

  const saveDraft = () => {
    const name = draft.trim().replace(/\s+/g, " ")
    setTyping(false)
    setDraft("")
    if (name && name !== value) onChange(name)
  }

  if (typing) {
    return (
      <form
        className="flex w-full min-w-0 flex-wrap items-center gap-1.5"
        onSubmit={(e) => {
          e.preventDefault()
          saveDraft()
        }}
      >
        <input
          type="text"
          autoFocus
          value={draft}
          maxLength={60}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Name"
          aria-label={`Owner of the next step for ${cardLabel}`}
          autoComplete="off"
          className={`${touchHeight} min-w-0 flex-1 basis-32 rounded-md border border-gray-300 bg-white px-2 text-base text-gray-900 sm:text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500`}
        />
        <button
          type="submit"
          className={`${touchHeight} shrink-0 rounded-md bg-indigo-600 px-3 text-xs font-medium text-white hover:bg-indigo-700`}
        >
          Save
        </button>
        <button
          type="button"
          onClick={() => {
            setTyping(false)
            setDraft("")
          }}
          className={`${touchHeight} shrink-0 rounded-md px-2 text-xs font-medium text-gray-600 hover:bg-gray-100`}
        >
          Cancel
        </button>
      </form>
    )
  }

  return (
    <label className="inline-flex min-w-0 max-w-full items-center gap-1 text-xs text-gray-500">
      <User className="h-3.5 w-3.5 shrink-0" aria-hidden />
      <span className="sr-only">Owner of the next step for {cardLabel}</span>
      <select
        value={selected}
        onChange={(e) => {
          const next = e.target.value
          if (next === SOMEONE_ELSE) {
            setDraft("")
            setTyping(true)
            return
          }
          onChange(next === NO_OWNER ? null : next)
        }}
        title="Who has the next step"
        className={`${touchHeight} w-full min-w-0 max-w-[13rem] truncate rounded-md border bg-white px-2 text-base sm:text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
          value || defaultOwner ? "border-gray-200 text-gray-800" : "border-dashed border-gray-300 text-gray-500"
        }`}
      >
        <option value={NO_OWNER}>{defaultOwner ? `${defaultOwner} (stake clerk)` : "No owner yet"}</option>
        {value && !listed ? <option value={value}>{value}</option> : null}
        {people.map((p) => (
          <option key={p.name} value={p.name}>
            {p.name}
          </option>
        ))}
        <option value={SOMEONE_ELSE}>Someone else…</option>
      </select>
    </label>
  )
}
