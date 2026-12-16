"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { createClient } from "@/lib/supabase/client"
import type { CurriculumKey } from "@/lib/training/regimen-types"

const TABLE = "role_training_progress"

function isMissingTable(message: string): boolean {
  return /role_training_progress|schema cache|does not exist/i.test(message)
}

/**
 * The signed-in person's training check-offs (role tracks and the app tutorial).
 *
 * Everything is stored in `role_training_progress`, one row per finished item.
 * Lesson ids are unique across tracks, so one set of finished ids covers them all.
 */
export function useTrainingProgress() {
  const supabase = useMemo(() => createClient(), [])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [userId, setUserId] = useState<string | null>(null)
  const [stakeId, setStakeId] = useState<string | null>(null)
  const [role, setRole] = useState<string | null>(null)
  const [completedIds, setCompletedIds] = useState<Set<string>>(() => new Set())
  const [savingIds, setSavingIds] = useState<Set<string>>(() => new Set())
  const [canSave, setCanSave] = useState(true)
  const busy = useRef<Set<string>>(new Set())

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser()
        if (cancelled) return
        if (!user) {
          setCanSave(false)
          return
        }
        setUserId(user.id)

        const [profileRes, progressRes] = await Promise.all([
          supabase.from("users").select("role, stake_id").eq("id", user.id).maybeSingle(),
          supabase.from(TABLE).select("lesson_id, status").eq("user_id", user.id),
        ])
        if (cancelled) return

        setRole((profileRes.data?.role as string | undefined) ?? null)
        setStakeId((profileRes.data?.stake_id as string | undefined) ?? null)

        if (progressRes.error) {
          console.error("[training-progress] load", progressRes.error)
          setCanSave(false)
          setError(
            isMissingTable(progressRes.error.message || "")
              ? "Check-offs cannot be saved yet. Please tell the stake clerk."
              : "Your check-offs could not be loaded. Refresh the page to try again."
          )
          return
        }
        const done = new Set<string>()
        for (const row of progressRes.data ?? []) {
          if (row.status === "completed") done.add(row.lesson_id as string)
        }
        setCompletedIds(done)
      } catch (err) {
        console.error("[training-progress] load", err)
        if (!cancelled) {
          setCanSave(false)
          setError("Your check-offs could not be loaded. Refresh the page to try again.")
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [supabase])

  /** Check an item off, or clear its check mark. Saves right away. */
  const toggle = useCallback(
    async (curriculumKey: CurriculumKey, lessonId: string) => {
      if (!userId || !canSave) return
      if (busy.current.has(lessonId)) return
      busy.current.add(lessonId)

      const wasDone = completedIds.has(lessonId)
      const apply = (done: boolean) =>
        setCompletedIds((prev) => {
          const next = new Set(prev)
          if (done) next.add(lessonId)
          else next.delete(lessonId)
          return next
        })
      const markSaving = (saving: boolean) =>
        setSavingIds((prev) => {
          const next = new Set(prev)
          if (saving) next.add(lessonId)
          else next.delete(lessonId)
          return next
        })

      setError(null)
      apply(!wasDone)
      markSaving(true)
      try {
        const result = wasDone
          ? await supabase.from(TABLE).delete().eq("user_id", userId).eq("lesson_id", lessonId)
          : await supabase.from(TABLE).upsert(
              {
                user_id: userId,
                stake_id: stakeId,
                curriculum_key: curriculumKey,
                lesson_id: lessonId,
                status: "completed",
                completed_at: new Date().toISOString(),
              },
              { onConflict: "user_id,curriculum_key,lesson_id" }
            )
        if (result.error) throw result.error
      } catch (err) {
        console.error("[training-progress] save", err)
        apply(wasDone)
        setError("That did not save. Check your connection and try again.")
      } finally {
        busy.current.delete(lessonId)
        markSaving(false)
      }
    },
    [userId, stakeId, canSave, completedIds, supabase]
  )

  return { loading, error, role, completedIds, savingIds, canSave, toggle }
}

export type TrainingProgress = ReturnType<typeof useTrainingProgress>
