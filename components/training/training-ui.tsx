import Link from "next/link"
import { AlertCircle, ArrowLeft, CheckCircle2, Circle } from "lucide-react"
import { cn } from "@/lib/utils/cn"
import type { ProgressCount } from "@/lib/training/regimen-types"

/** "3 of 9 done" with a bar. `noun` is what is being counted, for screen readers. */
export function ProgressBar({
  progress,
  noun,
  className,
}: {
  progress: ProgressCount
  noun: string
  className?: string
}) {
  return (
    <div className={className}>
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="font-medium text-gray-900">
          {progress.done} of {progress.total} done
        </span>
        {progress.complete ? (
          <span className="inline-flex items-center gap-1 font-medium text-green-700">
            <CheckCircle2 className="h-4 w-4" aria-hidden /> Finished
          </span>
        ) : null}
      </div>
      <div
        className="mt-2 h-2 w-full overflow-hidden rounded-full bg-gray-200"
        role="progressbar"
        aria-label={`${noun} finished`}
        aria-valuemin={0}
        aria-valuemax={progress.total}
        aria-valuenow={progress.done}
      >
        <div
          className={cn(
            "h-full rounded-full transition-all",
            progress.complete ? "bg-green-600" : "bg-indigo-600"
          )}
          style={{ width: `${progress.percent}%` }}
        />
      </div>
    </div>
  )
}

/** The round mark at the left of a lesson or tutorial section. */
export function DoneMark({ done, className }: { done: boolean; className?: string }) {
  return done ? (
    <CheckCircle2 className={cn("h-6 w-6 shrink-0 text-green-600", className)} aria-label="Done" />
  ) : (
    <Circle className={cn("h-6 w-6 shrink-0 text-gray-300", className)} aria-label="Not done yet" />
  )
}

export function TrainingNotice({ message }: { message: string | null }) {
  if (!message) return null
  return (
    <div
      role="alert"
      className="sticky top-2 z-10 flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 shadow-sm"
    >
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <span>{message}</span>
    </div>
  )
}

export function BackToTraining() {
  return (
    <Link
      href="/modules/training"
      className="-ml-2 inline-flex min-h-[44px] items-center gap-1.5 rounded-md px-2 text-sm font-medium text-indigo-700 hover:bg-indigo-50"
    >
      <ArrowLeft className="h-4 w-4" aria-hidden /> Training
    </Link>
  )
}

/** Shared look for the small "open this" links inside lessons and tutorial sections. */
export const openLinkClass =
  "inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-md border border-indigo-200 bg-white px-4 text-sm font-medium text-indigo-700 hover:bg-indigo-50 sm:w-auto"
