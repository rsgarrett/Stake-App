import type { SupabaseClient } from "@supabase/supabase-js"

const REFRESH_SKEW_MS = 30_000

/**
 * supabase-js 2.105 applies the user JWT to Realtime on SIGNED_IN and
 * TOKEN_REFRESHED, but not on INITIAL_SESSION. Cookie sessions restored on
 * first paint therefore leave Realtime on the anon key. Broadcast then falls
 * back to POST /realtime/v1/api/broadcast and the private-channel RLS
 * policies reject it with 401.
 */
export async function ensureRealtimeAuth(
  supabase: SupabaseClient
): Promise<string | null> {
  const { data } = await supabase.auth.getSession()
  let session = data.session
  const expiresAtMs = session?.expires_at ? session.expires_at * 1000 : 0
  if (session?.access_token && expiresAtMs && expiresAtMs < Date.now() + REFRESH_SKEW_MS) {
    const refreshed = await supabase.auth.refreshSession()
    session = refreshed.data.session ?? session
  }
  const token = session?.access_token ?? null
  if (token) await supabase.realtime.setAuth(token)
  return token
}

/** Keep Realtime JWT in sync for the lifetime of the browser client. */
export function bindRealtimeAuth(supabase: SupabaseClient) {
  void ensureRealtimeAuth(supabase)
  supabase.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_OUT") {
      void supabase.realtime.setAuth()
      return
    }
    if (session?.access_token) {
      void supabase.realtime.setAuth(session.access_token)
    }
  })
}
