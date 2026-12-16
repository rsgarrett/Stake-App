"use client"

import { useEffect, useState } from "react"
import { createClient } from "@/lib/supabase/client"

/** Someone who can sign in, with the name their seat is known by. */
export interface StakeLogin {
  userId: string
  name: string
  role: string | null
}

export interface CurrentPerson {
  userId: string
  stakeId: string | null
  role: string | null
  /** Name used on agendas and assignments (roster seat name, else profile name). */
  name: string | null
  email: string | null
}

export interface CurrentPersonState {
  loading: boolean
  me: CurrentPerson | null
  /** Everyone with a login, so a typed name can be linked to their account. */
  logins: StakeLogin[]
}

let cached: { me: CurrentPerson | null; logins: StakeLogin[] } | null = null

/**
 * Who is signed in, plus the stake's logins. Loaded once per page visit and
 * shared between the components that need it.
 */
export function useCurrentPerson(): CurrentPersonState {
  const [state, setState] = useState<CurrentPersonState>(() =>
    cached ? { loading: false, ...cached } : { loading: true, me: null, logins: [] }
  )

  useEffect(() => {
    if (cached) return
    let cancelled = false
    ;(async () => {
      const supabase = createClient()
      const {
        data: { user },
      } = await supabase.auth.getUser()
      if (!user) {
        if (!cancelled) setState({ loading: false, me: null, logins: [] })
        return
      }

      const { data: profile } = await supabase
        .from("users")
        .select("id, role, stake_id, full_name, email")
        .eq("id", user.id)
        .maybeSingle()
      const stakeId = (profile?.stake_id as string | null) ?? null

      const [{ data: roster }, { data: users }] = await Promise.all([
        stakeId
          ? supabase
              .from("stake_permission_roster")
              .select("assigned_user_id, person_name, sort_order")
              .eq("stake_id", stakeId)
              .order("sort_order")
          : Promise.resolve({ data: [] as { assigned_user_id: string | null; person_name: string | null }[] }),
        stakeId
          ? supabase.from("users").select("id, full_name, role").eq("stake_id", stakeId)
          : Promise.resolve({ data: [] as { id: string; full_name: string | null; role: string | null }[] }),
      ])

      const seatNameByUser = new Map<string, string>()
      for (const seat of roster ?? []) {
        const name = (seat.person_name ?? "").trim()
        if (seat.assigned_user_id && name && !seatNameByUser.has(seat.assigned_user_id)) {
          seatNameByUser.set(seat.assigned_user_id, name)
        }
      }

      const logins: StakeLogin[] = []
      for (const u of users ?? []) {
        const name = (seatNameByUser.get(u.id) || u.full_name || "").trim()
        if (name) logins.push({ userId: u.id, name, role: u.role ?? null })
      }

      const me: CurrentPerson = {
        userId: user.id,
        stakeId,
        role: (profile?.role as string | null) ?? null,
        name:
          (seatNameByUser.get(user.id) || (profile?.full_name as string | null) || "").trim() || null,
        email: (profile?.email as string | null) ?? user.email ?? null,
      }

      cached = { me, logins }
      if (!cancelled) setState({ loading: false, me, logins })
    })()
    return () => {
      cancelled = true
    }
  }, [])

  return state
}
