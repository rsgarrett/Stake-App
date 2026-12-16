"use client"

import { useEffect, useRef, useState, type ReactNode } from "react"
import { ChevronDown, ChevronRight } from "lucide-react"
import { Card } from "@/components/ui/card"
import { DoneMark } from "@/components/training/training-ui"
import { cn } from "@/lib/utils/cn"

type Item = { id: string; title: string }

/**
 * A list of cards that open one at a time, each with a done mark.
 * Used for the lessons in a role track and the sections of the app tutorial.
 */
export function CheckOffList<T extends Item>({
  items,
  isDone,
  ready,
  startOpen = true,
  numbered = true,
  meta,
  renderBody,
}: {
  items: T[]
  isDone: (item: T) => boolean
  /** false while progress is still loading, so nothing jumps open and then shut. */
  ready: boolean
  /** Open the first unfinished item when the page loads. */
  startOpen?: boolean
  numbered?: boolean
  /** Small grey line under the title. */
  meta?: (item: T) => string | undefined
  /** `openNext` closes this item and opens the next unfinished one. */
  renderBody: (item: T, helpers: { done: boolean; openNext: () => void }) => ReactNode
}) {
  /** undefined = nothing tapped yet. */
  const [picked, setPicked] = useState<string | null | undefined>(undefined)
  const firstUnfinished = items.find((item) => !isDone(item))
  const openId =
    picked === undefined ? (ready && startOpen ? firstUnfinished?.id ?? null : null) : picked

  const cardRefs = useRef<Record<string, HTMLDivElement | null>>({})
  const scrollTo = useRef<string | null>(null)
  useEffect(() => {
    const id = scrollTo.current
    if (!id || id !== openId) return
    scrollTo.current = null
    cardRefs.current[id]?.scrollIntoView({ block: "nearest", behavior: "smooth" })
  }, [openId])

  function openNextAfter(item: T) {
    const index = items.findIndex((other) => other.id === item.id)
    const rest = [...items.slice(index + 1), ...items.slice(0, index)]
    const next = rest.find((other) => !isDone(other)) ?? null
    scrollTo.current = next?.id ?? null
    setPicked(next?.id ?? null)
  }

  return (
    <ol className="space-y-3">
      {items.map((item, index) => {
        const done = isDone(item)
        const open = openId === item.id
        const panelId = `check-off-${item.id}`
        const metaLine = meta?.(item)
        return (
          <li key={item.id}>
            <Card
              ref={(el) => {
                cardRefs.current[item.id] = el
              }}
              className={cn("scroll-mt-4 overflow-hidden", open && "border-indigo-200")}
            >
              <button
                type="button"
                onClick={() => setPicked(open ? null : item.id)}
                aria-expanded={open}
                aria-controls={open ? panelId : undefined}
                className="flex min-h-[56px] w-full items-center gap-3 px-4 py-3 text-left hover:bg-gray-50 sm:px-5"
              >
                <DoneMark done={done} />
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-base font-semibold text-gray-900">
                    {numbered ? `${index + 1}. ` : ""}
                    {item.title}
                  </span>
                  {metaLine ? <span className="block text-xs text-gray-500">{metaLine}</span> : null}
                </span>
                {open ? (
                  <ChevronDown className="h-5 w-5 shrink-0 text-gray-400" aria-hidden />
                ) : (
                  <ChevronRight className="h-5 w-5 shrink-0 text-gray-400" aria-hidden />
                )}
              </button>
              {open ? (
                <div id={panelId} className="border-t border-gray-100 px-4 pb-4 pt-4 sm:px-5">
                  {renderBody(item, { done, openNext: () => openNextAfter(item) })}
                </div>
              ) : null}
            </Card>
          </li>
        )
      })}
    </ol>
  )
}
