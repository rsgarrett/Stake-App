import type { SupabaseClient } from "@supabase/supabase-js"

export const STAKE_PRESIDENT_GUARD_MESSAGE =
  "Only the stake president can change the stake president seat or login."

export const STAKE_PRESIDENT_OFFICE_SLUG = "stake_president"
export const STAKE_PRESIDENT_ROLE = "stake_president"

export type PresidentGuardState = {
  stakeId: string
  seatId: string | null
  holderUserId: string | null
  holderPersonName: string | null
  presidentRoleUserIds: Set<string>
}

export type PresidentGuardLoad =
  | { ok: true; state: PresidentGuardState }
  | { ok: false }

export class PresidentGuardError extends Error {
  readonly status = 403
  constructor(message = STAKE_PRESIDENT_GUARD_MESSAGE) {
    super(message)
    this.name = "PresidentGuardError"
  }
}

export function isPresidentGuardError(err: unknown): err is PresidentGuardError {
  return err instanceof PresidentGuardError
}

/** Load the current president seat and every stake_president-role login. Fail closed. */
export async function loadPresidentGuardState(
  admin: SupabaseClient,
  stakeId: string
): Promise<PresidentGuardLoad> {
  if (!stakeId) return { ok: false }

  const { data: seat, error: seatErr } = await admin
    .from("stake_permission_roster")
    .select("id, assigned_user_id, person_name")
    .eq("stake_id", stakeId)
    .eq("office_slug", STAKE_PRESIDENT_OFFICE_SLUG)
    .maybeSingle()
  if (seatErr) return { ok: false }

  const { data: roleUsers, error: usersErr } = await admin
    .from("users")
    .select("id, role")
    .eq("stake_id", stakeId)
    .eq("role", STAKE_PRESIDENT_ROLE)
  if (usersErr) return { ok: false }

  const presidentRoleUserIds = new Set<string>()
  for (const row of roleUsers ?? []) {
    if (row?.id) presidentRoleUserIds.add(String(row.id))
  }

  return {
    ok: true,
    state: {
      stakeId,
      seatId: seat?.id ? String(seat.id) : null,
      holderUserId: seat?.assigned_user_id ? String(seat.assigned_user_id) : null,
      holderPersonName: seat?.person_name ? String(seat.person_name) : null,
      presidentRoleUserIds,
    },
  }
}

export function actorIsCurrentSeatHolder(
  state: PresidentGuardState,
  actorUserId: string | null | undefined
): boolean {
  return Boolean(actorUserId && state.holderUserId && actorUserId === state.holderUserId)
}

export function actorHasPresidentRole(
  state: PresidentGuardState,
  actorUserId: string | null | undefined
): boolean {
  return Boolean(actorUserId && state.presidentRoleUserIds.has(actorUserId))
}

/**
 * Current seat holder may change the president seat or login.
 * If the seat is empty, a login that still has the stake_president role may act
 * (claim-link recovery / seating). Anyone else is refused.
 */
export function actorMayChangePresidentSeat(
  state: PresidentGuardState,
  actorUserId: string | null | undefined
): boolean {
  if (actorIsCurrentSeatHolder(state, actorUserId)) return true
  if (!state.holderUserId && actorHasPresidentRole(state, actorUserId)) return true
  return false
}

/** An outgoing president may unseat or demote his own login after handing the seat on. */
export function actorMayStepDownOwnPresidentLogin(
  actorUserId: string | null | undefined,
  targetUserId: string | null | undefined
): boolean {
  return Boolean(actorUserId && targetUserId && actorUserId === targetUserId)
}

export function isProtectedPresidentLogin(
  state: PresidentGuardState,
  userId: string | null | undefined,
  role?: string | null
): boolean {
  if (!userId) return false
  if (state.holderUserId && userId === state.holderUserId) return true
  if (state.presidentRoleUserIds.has(userId)) return true
  if (role === STAKE_PRESIDENT_ROLE) return true
  return false
}

export function isPresidentSeatSlug(officeSlug: string | null | undefined): boolean {
  return officeSlug === STAKE_PRESIDENT_OFFICE_SLUG
}

export function requirePresidentGuardState(load: PresidentGuardLoad): PresidentGuardState {
  if (!load.ok) throw new PresidentGuardError()
  return load.state
}

export function assertActorMayChangePresidentSeat(
  state: PresidentGuardState,
  actorUserId: string | null | undefined
): void {
  if (!actorMayChangePresidentSeat(state, actorUserId)) {
    throw new PresidentGuardError()
  }
}

export async function loadAndRequirePresidentGuard(
  admin: SupabaseClient,
  stakeId: string
): Promise<PresidentGuardState> {
  return requirePresidentGuardState(await loadPresidentGuardState(admin, stakeId))
}

/** Refuse when this login is the president seat holder or has the president role. */
export async function assertActorMayMutateLogin(
  admin: SupabaseClient,
  opts: {
    stakeId: string
    actorUserId: string
    targetUserId: string
    targetRole?: string | null
  }
): Promise<PresidentGuardState> {
  const state = await loadAndRequirePresidentGuard(admin, opts.stakeId)
  if (isProtectedPresidentLogin(state, opts.targetUserId, opts.targetRole)) {
    assertActorMayChangePresidentSeat(state, opts.actorUserId)
  }
  return state
}

export async function assertActorMayMutateSeat(
  admin: SupabaseClient,
  opts: {
    stakeId: string
    actorUserId: string
    officeSlug?: string | null
    assignedUserId?: string | null
    assignedRole?: string | null
    targetUserId?: string | null
    targetRole?: string | null
  }
): Promise<PresidentGuardState> {
  const state = await loadAndRequirePresidentGuard(admin, opts.stakeId)
  const touchesPresident =
    isPresidentSeatSlug(opts.officeSlug) ||
    isProtectedPresidentLogin(state, opts.assignedUserId, opts.assignedRole) ||
    isProtectedPresidentLogin(state, opts.targetUserId, opts.targetRole)
  if (touchesPresident) {
    assertActorMayChangePresidentSeat(state, opts.actorUserId)
  }
  return state
}

/**
 * President-seat claim links only work if created by the current holder, or,
 * when the seat is empty, by a login that still has the stake_president role.
 */
export async function assertPresidentClaimTokenAllowed(
  admin: SupabaseClient,
  opts: {
    stakeId: string
    officeSlug: string | null | undefined
    createdBy: string | null | undefined
  }
): Promise<void> {
  if (!isPresidentSeatSlug(opts.officeSlug)) return

  const state = await loadAndRequirePresidentGuard(admin, opts.stakeId)
  if (!opts.createdBy) throw new PresidentGuardError()

  const { data: creator, error } = await admin
    .from("users")
    .select("id, role, stake_id")
    .eq("id", opts.createdBy)
    .maybeSingle()
  if (error || !creator) throw new PresidentGuardError()
  if (creator.stake_id !== opts.stakeId) throw new PresidentGuardError()

  if (state.holderUserId) {
    if (opts.createdBy !== state.holderUserId) throw new PresidentGuardError()
    return
  }

  if (creator.role !== STAKE_PRESIDENT_ROLE) throw new PresidentGuardError()
}
