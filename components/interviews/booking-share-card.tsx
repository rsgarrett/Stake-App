"use client"

import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Check, Copy, ExternalLink, Link2 } from "lucide-react"
import { PUBLIC_BOOKING_PATH } from "@/lib/interviews/booking"

/**
 * Shareable link to the public booking page. People who open it choose one
 * of the open times themselves; they do not need a login.
 */
export function BookingShareCard() {
  const [copied, setCopied] = useState(false)
  const [origin, setOrigin] = useState("")

  useEffect(() => {
    setOrigin(window.location.origin)
  }, [])

  const publicUrl = `${origin}${PUBLIC_BOOKING_PATH}`

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(publicUrl)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      window.prompt("Copy this booking link:", publicUrl)
    }
  }

  return (
    <div className="rounded-lg border border-sky-200 bg-sky-50/80 px-4 py-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-sky-950">
            <Link2 className="h-4 w-4 shrink-0" aria-hidden />
            Booking link
          </p>
          <p className="text-xs text-sky-900/80">
            Share this link by text or email. People choose one of your open times themselves and do not
            need to log in. They only see times that are still open, never who booked the others.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="min-h-[44px] sm:min-h-0"
            onClick={() => void copyLink()}
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 mr-1.5" />
                Copied
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5 mr-1.5" />
                Copy link
              </>
            )}
          </Button>
          <a
            href={PUBLIC_BOOKING_PATH}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[44px] items-center rounded-md border border-sky-300 bg-white px-3 py-1.5 text-xs font-medium text-sky-900 hover:bg-sky-50 sm:min-h-0"
          >
            Open page <ExternalLink className="ml-1.5 h-3 w-3" />
          </a>
        </div>
      </div>
      <p className="mt-2 truncate font-mono text-[11px] text-sky-800/70" title={publicUrl}>
        {publicUrl}
      </p>
    </div>
  )
}
