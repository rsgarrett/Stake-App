import type { SupabaseClient } from "@supabase/supabase-js"

export interface StakeContext {
  userId: string
  stakeId: string
}

/** The signed-in leader and their stake, or null when either is missing. */
export async function loadStakeContext(supabase: SupabaseClient): Promise<StakeContext | null> {
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return null
  const { data: profile } = await supabase.from("users").select("stake_id").eq("id", user.id).maybeSingle()
  if (!profile?.stake_id) return null
  return { userId: user.id, stakeId: profile.stake_id as string }
}

export interface PresidencyMember {
  /** App login for this seat, when one is assigned. */
  userId: string | null
  /** How the member is referred to, e.g. "President Garrett". */
  name: string
  office: "stake_president" | "first_counselor" | "second_counselor"
}

const PRESIDENCY_OFFICES = ["stake_president", "first_counselor", "second_counselor"] as const

function presidentTitle(fullName: string): string {
  const trimmed = fullName.trim().replace(/\s+/g, " ")
  if (/^president\b/i.test(trimmed)) return trimmed
  const words = trimmed.split(" ")
  return `President ${words[words.length - 1]}`
}

/**
 * The stake president and his counselors, from the permissions roster
 * (falling back to app logins with those roles). Used to choose who meets
 * with a leader and who is conducting an open time.
 */
export async function loadPresidencyMembers(
  supabase: SupabaseClient,
  stakeId: string
): Promise<PresidencyMember[]> {
  const members: PresidencyMember[] = []
  try {
    const [{ data: seats }, { data: users }] = await Promise.all([
      supabase
        .from("stake_permission_roster")
        .select("office_slug, assigned_user_id, person_name")
        .eq("stake_id", stakeId)
        .in("office_slug", [...PRESIDENCY_OFFICES]),
      supabase.from("users").select("id, full_name, role").eq("stake_id", stakeId),
    ])
    const userById = new Map((users ?? []).map((u) => [u.id as string, u]))
    for (const office of PRESIDENCY_OFFICES) {
      const seat = (seats ?? []).find((s) => s.office_slug === office)
      if (!seat) continue
      const login = seat.assigned_user_id ? userById.get(seat.assigned_user_id as string) : null
      const fullName = String(seat.person_name ?? "").trim() || String(login?.full_name ?? "").trim()
      if (!fullName) continue
      members.push({
        userId: (seat.assigned_user_id as string | null) ?? null,
        name: presidentTitle(fullName),
        office,
      })
    }
    if (members.length === 0) {
      for (const u of users ?? []) {
        const fullName = String(u.full_name ?? "").trim()
        if (!fullName) continue
        if (u.role === "stake_president") {
          members.unshift({ userId: u.id as string, name: presidentTitle(fullName), office: "stake_president" })
        } else if (u.role === "counselor") {
          members.push({ userId: u.id as string, name: presidentTitle(fullName), office: "first_counselor" })
        }
      }
    }
  } catch (err) {
    console.warn("Could not load the stake presidency list:", err)
  }
  return members
}
