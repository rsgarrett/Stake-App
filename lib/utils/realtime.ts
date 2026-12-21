"use client"

import { createClient } from "@/lib/supabase/client"
import { ensureRealtimeAuth } from "@/lib/supabase/realtime-auth"
import { useEffect } from "react"

export function useRealtimeSubscription<T>(
  table: string,
  filter?: string,
  callback?: (payload: any) => void
) {
  const supabase = createClient()

  useEffect(() => {
    let cancelled = false
    let channel: ReturnType<typeof supabase.channel> | null = null
    ;(async () => {
      await ensureRealtimeAuth(supabase)
      if (cancelled) return
      channel = supabase
        .channel(`${table}_changes`)
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: table,
            filter: filter,
          },
          (payload) => {
            if (callback) {
              callback(payload)
            }
          }
        )
        .subscribe()
    })()

    return () => {
      cancelled = true
      if (channel) supabase.removeChannel(channel)
    }
  }, [table, filter, callback])
}

export function subscribeToTable<T>(
  supabase: ReturnType<typeof createClient>,
  table: string,
  filter: string | undefined,
  callback: (payload: any) => void
) {
  let cancelled = false
  let channel: ReturnType<typeof supabase.channel> | null = null
  void ensureRealtimeAuth(supabase).then(() => {
    if (cancelled) return
    channel = supabase
      .channel(`${table}_changes`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: table,
          filter: filter,
        },
        callback
      )
      .subscribe()
  })

  return () => {
    cancelled = true
    if (channel) supabase.removeChannel(channel)
  }
}


