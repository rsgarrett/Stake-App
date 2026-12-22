import { NextRequest, NextResponse } from "next/server"
import { requireElevatedLeader } from "@/lib/auth/require-elevated-leader"
import { createAdminClient } from "@/lib/supabase/admin"
import {
  isAssistantExecSecCalling,
  isHighCouncilCalling,
  officeSlugForCallingName,
  pickAssistantExecSecSeatSlug,
  pickHighCouncilSeatSlug,
  samePersonName,
  type SeatPickRow,
} from "@/lib/settings/calling-office-map"
import {
  clearUserFromStakeRoster,
  seatUserOnRoster,
  userHasOtherRosterSeats,
} from "@/lib/settings/roster-login"
import {
  releaseCallingHolder,
  syncCallingHolderOnComplete,
} from "@/lib/callings/calling-holders"
import {
  claimUrlForToken,
  createSeatClaimToken,
  resolveAppOrigin,
} from "@/lib/settings/seat-claim"
import {
  STAKE_PRESIDENT_GUARD_MESSAGE,
  STAKE_PRESIDENT_ROLE,
  actorMayChangePresidentSeat,
  isPresidentGuardError,
  isPresidentSeatSlug,
  isProtectedPresidentLogin,
  loadPresidentGuardState,
  type PresidentGuardState,
} from "@/lib/auth/stake-president-guard"

async function findUserByName(
  admin: ReturnType<typeof createAdminClient>,
  stakeId: string,
  personName: string
) {
  const name = personName.trim()
  if (!name) return null

  const { data } = await admin
    .from("users")
    .select("id, role, full_name, email")
    .eq("stake_id", stakeId)
    .ilike("full_name", name)
    .limit(1)
    .maybeSingle()
  return data
}

async function loadPresidentLoginNames(
  admin: ReturnType<typeof createAdminClient>,
  stakeId: string,
  state: PresidentGuardState
): Promise<string[]> {
  const ids = new Set(state.presidentRoleUserIds)
  if (state.holderUserId) ids.add(state.holderUserId)
  if (ids.size === 0) return state.holderPersonName ? [state.holderPersonName] : []
  const { data, error } = await admin
    .from("users")
    .select("id, full_name")
    .eq("stake_id", stakeId)
    .in("id", Array.from(ids))
  if (error) throw error
  const names = (data ?? []).map((row) => String(row.full_name ?? "").trim()).filter(Boolean)
  if (state.holderPersonName?.trim()) names.push(state.holderPersonName.trim())
  return names
}

function namesMatchPresident(personName: string | null | undefined, presidentNames: string[]): boolean {
  return presidentNames.some((name) => samePersonName(name, personName))
}

async function callingTouchesPresidentLoginOrSeat(
  admin: ReturnType<typeof createAdminClient>,
  stakeId: string,
  state: PresidentGuardState,
  opts: {
    officeSlug: string | null
    personName: string
    replacesPersonName?: string | null
    rosterRows: RosterSeatRow[]
  }
): Promise<boolean> {
  if (isPresidentSeatSlug(opts.officeSlug)) return true
  const presidentSeat = opts.rosterRows.find((row) => isPresidentSeatSlug(row.office_slug))
  if (presidentSeat && isProtectedPresidentLogin(state, presidentSeat.assigned_user_id)) {
    if (opts.officeSlug && opts.officeSlug === presidentSeat.office_slug) return true
  }

  const presidentNames = await loadPresidentLoginNames(admin, stakeId, state)
  if (namesMatchPresident(opts.personName, presidentNames)) return true
  if (namesMatchPresident(opts.replacesPersonName, presidentNames)) return true

  const namedUsers = await Promise.all([
    findUserByName(admin, stakeId, opts.personName),
    opts.replacesPersonName ? findUserByName(admin, stakeId, opts.replacesPersonName) : Promise.resolve(null),
  ])
  return namedUsers.some((user) => user && isProtectedPresidentLogin(state, user.id, user.role))
}

async function revokeReleasedPerson(
  admin: ReturnType<typeof createAdminClient>,
  stakeId: string,
  personName: string,
  actorUserId: string,
  excludeRowId?: string
) {
  const oldUser = await findUserByName(admin, stakeId, personName)
  if (!oldUser) return `No login found for released person '${personName}'.`

  const stateLoad = await loadPresidentGuardState(admin, stakeId)
  if (!stateLoad.ok) {
    throw new Error(STAKE_PRESIDENT_GUARD_MESSAGE)
  }
  if (
    isProtectedPresidentLogin(stateLoad.state, oldUser.id, oldUser.role) &&
    oldUser.id !== actorUserId &&
    !actorMayChangePresidentSeat(stateLoad.state, actorUserId)
  ) {
    throw new Error(STAKE_PRESIDENT_GUARD_MESSAGE)
  }

  const stillElsewhere = await userHasOtherRosterSeats(admin, stakeId, oldUser.id, excludeRowId)
  await clearUserFromStakeRoster(admin, stakeId, oldUser.id, actorUserId)

  if (oldUser.id === actorUserId) {
    return `Removed '${personName}' from roster seat(s); login kept.`
  }

  if (stillElsewhere) {
    await admin.from("users").update({ role: "viewer" }).eq("id", oldUser.id)
    return `Removed '${personName}' from roster seat(s); login kept as viewer (other seat held).`
  }

  const { error } = await admin.auth.admin.deleteUser(oldUser.id)
  if (error) throw error
  return `Removed login for '${personName}' (released from calling).`
}

interface RosterSeatRow extends SeatPickRow {
  id: string
  stake_id: string
}

/** Loads roster seats incl. `person_name`; falls back pre-migration-072 (names then unavailable). */
async function loadRosterSeats(
  admin: ReturnType<typeof createAdminClient>,
  stakeId: string
): Promise<{ rows: RosterSeatRow[]; personNamesAvailable: boolean }> {
  const withNames = await admin
    .from("stake_permission_roster")
    .select("id, office_slug, assigned_user_id, stake_id, person_name")
    .eq("stake_id", stakeId)
  if (!withNames.error) {
    return { rows: (withNames.data ?? []) as RosterSeatRow[], personNamesAvailable: true }
  }
  const basic = await admin
    .from("stake_permission_roster")
    .select("id, office_slug, assigned_user_id, stake_id")
    .eq("stake_id", stakeId)
  return { rows: (basic.data ?? []) as RosterSeatRow[], personNamesAvailable: false }
}

/** Writes the new holder's name on the seat and clears the released holder's name elsewhere. */
async function syncSeatHolderNames(
  admin: ReturnType<typeof createAdminClient>,
  rosterRows: RosterSeatRow[],
  seatRowId: string | null,
  newPersonName: string,
  replacesPersonName: string | null,
  actorUserId: string,
  state: PresidentGuardState
): Promise<string[]> {
  const notes: string[] = []
  const refusePresidentSeatWrite = (officeSlug: string | null | undefined) => {
    if (isPresidentSeatSlug(officeSlug) && !actorMayChangePresidentSeat(state, actorUserId)) {
      throw new Error(STAKE_PRESIDENT_GUARD_MESSAGE)
    }
  }
  if (seatRowId) {
    const target = rosterRows.find((r) => r.id === seatRowId)
    refusePresidentSeatWrite(target?.office_slug)
    const { error } = await admin
      .from("stake_permission_roster")
      .update({ person_name: newPersonName })
      .eq("id", seatRowId)
    if (error) throw error
    notes.push(`Seat now shows '${newPersonName}' as the calling holder.`)
  }
  if (replacesPersonName) {
    const stale = rosterRows.filter(
      (r) => r.id !== seatRowId && samePersonName(r.person_name, replacesPersonName)
    )
    for (const r of stale) {
      refusePresidentSeatWrite(r.office_slug)
      const { error } = await admin
        .from("stake_permission_roster")
        .update({ person_name: null })
        .eq("id", r.id)
      if (error) throw error
      notes.push(`Cleared '${replacesPersonName}' from the ${r.office_slug} seat.`)
    }
  }
  return notes
}

/** Marks a person released on the High Council communications roster (no-op if not on it). */
async function releaseFromHcRoster(
  admin: ReturnType<typeof createAdminClient>,
  stakeId: string,
  personName: string
): Promise<string[]> {
  const { data: released } = await admin
    .from("high_council_members")
    .update({ status: "released", released_date: new Date().toISOString().slice(0, 10) })
    .eq("stake_id", stakeId)
    .eq("status", "active")
    .ilike("member_name", personName.trim())
    .select("id")
  return released?.length ? [`Marked '${personName}' released on the HC roster.`] : []
}

function isMissingSuccessionColumn(error: { message?: string } | null): boolean {
  return /replaced_member_id/i.test(error?.message ?? "")
}

/** Keeps the High Council communications roster in step with completed HC callings/releases. */
async function syncHighCouncilRoster(
  admin: ReturnType<typeof createAdminClient>,
  stakeId: string,
  newPersonName: string,
  replacesPersonName: string | null
): Promise<string[]> {
  const notes: string[] = []
  const today = new Date().toISOString().slice(0, 10)

  // Predecessor row id — links the seat's report history to the new holder.
  let predecessorId: string | null = null
  if (replacesPersonName) {
    const { data: predecessor } = await admin
      .from("high_council_members")
      .select("id")
      .eq("stake_id", stakeId)
      .ilike("member_name", replacesPersonName.trim())
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle()
    predecessorId = predecessor?.id ?? null
    notes.push(...(await releaseFromHcRoster(admin, stakeId, replacesPersonName)))
  }

  const { data: existing } = await admin
    .from("high_council_members")
    .select("id, status")
    .eq("stake_id", stakeId)
    .ilike("member_name", newPersonName.trim())
    .limit(1)
    .maybeSingle()

  const successionPatch =
    predecessorId && predecessorId !== existing?.id ? { replaced_member_id: predecessorId } : {}

  let successionLinked = false

  if (existing) {
    const patch: Record<string, unknown> = { ...successionPatch }
    if (existing.status !== "active") {
      Object.assign(patch, { status: "active", called_date: today, released_date: null })
    }
    if (Object.keys(patch).length > 0) {
      let { error } = await admin.from("high_council_members").update(patch).eq("id", existing.id)
      if (error && isMissingSuccessionColumn(error)) {
        delete patch.replaced_member_id
        notes.push("Seat history link not saved — run migration 073_hc_member_succession.sql.")
        if (Object.keys(patch).length > 0) {
          ;({ error } = await admin.from("high_council_members").update(patch).eq("id", existing.id))
        } else {
          error = null
        }
      }
      if (!error) {
        successionLinked = "replaced_member_id" in patch
        if (existing.status !== "active") notes.push(`Reactivated '${newPersonName}' on the HC roster.`)
      }
    }
  } else {
    const baseRow = {
      stake_id: stakeId,
      member_name: newPersonName.trim(),
      status: "active",
      called_date: today,
    }
    const withSuccession = Object.keys(successionPatch).length > 0
    let { error } = await admin
      .from("high_council_members")
      .insert({ ...baseRow, ...successionPatch })
    let insertedWithSuccession = withSuccession
    if (error && isMissingSuccessionColumn(error)) {
      notes.push("Seat history link not saved — run migration 073_hc_member_succession.sql.")
      insertedWithSuccession = false
      ;({ error } = await admin.from("high_council_members").insert(baseRow))
    }
    if (!error) {
      notes.push(`Added '${newPersonName}' to the HC roster.`)
      successionLinked = insertedWithSuccession
    }
  }

  if (successionLinked) {
    notes.push(`Linked ${newPersonName}'s seat history to ${replacesPersonName}.`)
  }
  return notes
}

export async function POST(req: NextRequest) {
  const auth = await requireElevatedLeader()
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status })
  }

  try {
    const { callingId } = await req.json()
    if (!callingId) {
      return NextResponse.json({ error: "callingId required" }, { status: 400 })
    }

    const admin = createAdminClient()
    const { stakeId } = auth.ctx

    const { data: calling, error: callingError } = await admin
      .from("callings")
      .select("type, person_name, calling_name, organization, replaces_person_name, ward, stake_id")
      .eq("id", callingId)
      .single()

    if (callingError || !calling) {
      return NextResponse.json({ error: "Calling not found" }, { status: 404 })
    }
    if (calling.stake_id !== stakeId) {
      return NextResponse.json({ error: "Calling is not in your stake." }, { status: 403 })
    }

    const results: string[] = []
    let officeSlug = officeSlugForCallingName(calling.calling_name)

    const { rows: rosterRows, personNamesAvailable } = await loadRosterSeats(admin, stakeId)

    const guardLoad = await loadPresidentGuardState(admin, stakeId)
    if (!guardLoad.ok) {
      return NextResponse.json({ error: STAKE_PRESIDENT_GUARD_MESSAGE }, { status: 403 })
    }
    const guardState = guardLoad.state

    if (isHighCouncilCalling(calling.calling_name)) {
      officeSlug = pickHighCouncilSeatSlug(rosterRows, calling.replaces_person_name)
    } else if (isAssistantExecSecCalling(calling.calling_name)) {
      officeSlug = pickAssistantExecSecSeatSlug(rosterRows, calling.replaces_person_name)
    }

    const touchesPresident = await callingTouchesPresidentLoginOrSeat(admin, stakeId, guardState, {
      officeSlug: calling.type === "Release" ? officeSlugForCallingName(calling.calling_name) : officeSlug,
      personName: calling.person_name,
      replacesPersonName: calling.replaces_person_name,
      rosterRows,
    })
    if (touchesPresident && !actorMayChangePresidentSeat(guardState, auth.ctx.userId)) {
      return NextResponse.json({ error: STAKE_PRESIDENT_GUARD_MESSAGE }, { status: 403 })
    }

    // Standalone release (no replacement calling): clear the person's seat,
    // HC roster entry, and login — they are not a new holder of anything.
    if (calling.type === "Release") {
      if (personNamesAvailable) {
        const cleared = await syncSeatHolderNames(
          admin,
          rosterRows,
          null,
          "",
          calling.person_name,
          auth.ctx.userId,
          guardState
        )
        results.push(
          ...(cleared.length ? cleared : [`'${calling.person_name}' did not hold a permission seat.`])
        )
      } else {
        results.push(
          "Seat holder names could not be updated — run migration 072_roster_seat_person_names.sql."
        )
      }
      results.push(
        ...(await releaseCallingHolder(
          admin,
          stakeId,
          calling.person_name,
          calling.calling_name
        ))
      )
      results.push(...(await releaseFromHcRoster(admin, stakeId, calling.person_name)))
      results.push(await revokeReleasedPerson(admin, stakeId, calling.person_name, auth.ctx.userId))
      return NextResponse.json({ success: true, results, release: true })
    }

    if (isHighCouncilCalling(calling.calling_name) && !officeSlug) {
      results.push("No high council permission seat found — add one in Settings first.")
    } else if (isAssistantExecSecCalling(calling.calling_name) && !officeSlug) {
      results.push("No assistant executive secretary seat found — check Settings roster.")
    }

    let rosterRowId: string | null = null
    if (officeSlug && rosterRows.length) {
      const row = rosterRows.find((r) => r.office_slug === officeSlug)
      rosterRowId = row?.id ?? null
    }

    if (personNamesAvailable) {
      results.push(
        ...(await syncSeatHolderNames(
          admin,
          rosterRows,
          rosterRowId,
          calling.person_name,
          calling.replaces_person_name ?? null,
          auth.ctx.userId,
          guardState
        ))
      )
    } else {
      results.push(
        "Seat holder names could not be updated — run migration 072_roster_seat_person_names.sql."
      )
    }

    if (isHighCouncilCalling(calling.calling_name)) {
      results.push(
        ...(await syncHighCouncilRoster(
          admin,
          stakeId,
          calling.person_name,
          calling.replaces_person_name ?? null
        ))
      )
    }

    results.push(
      ...(await syncCallingHolderOnComplete(admin, {
        stakeId,
        personName: calling.person_name,
        callingName: calling.calling_name,
        organization: calling.organization,
        ward: calling.ward,
        replacesPersonName: calling.replaces_person_name,
        sourceCallingId: callingId,
      }))
    )

    const releasePredecessor = async () => {
      if (!calling.replaces_person_name) return
      results.push(
        await revokeReleasedPerson(
          admin,
          stakeId,
          calling.replaces_person_name,
          auth.ctx.userId,
          rosterRowId ?? undefined
        )
      )
    }

    const newUser = await findUserByName(admin, stakeId, calling.person_name)
    if (newUser && rosterRowId) {
      const seated = await seatUserOnRoster(admin, stakeId, rosterRowId, newUser.id, auth.ctx.userId)
      results.push(`Seated ${calling.person_name} on ${seated.officeSlug} (${seated.role}).`)
      await releasePredecessor()
      if (
        isPresidentSeatSlug(seated.officeSlug) &&
        auth.ctx.userId !== newUser.id &&
        actorMayChangePresidentSeat(guardState, auth.ctx.userId)
      ) {
        await admin.from("users").update({ role: "viewer" }).eq("id", auth.ctx.userId)
      }
    } else if (newUser) {
      const { data: roleMap } = await admin
        .from("calling_role_map")
        .select("app_role")
        .eq("calling_name", calling.calling_name)
        .limit(1)
        .maybeSingle()
      if (roleMap?.app_role) {
        if (
          (roleMap.app_role === STAKE_PRESIDENT_ROLE ||
            isProtectedPresidentLogin(guardState, newUser.id, newUser.role)) &&
          !actorMayChangePresidentSeat(guardState, auth.ctx.userId)
        ) {
          return NextResponse.json({ error: STAKE_PRESIDENT_GUARD_MESSAGE }, { status: 403 })
        }
        await admin.from("users").update({ role: roleMap.app_role }).eq("id", newUser.id)
        results.push(`Updated ${calling.person_name} role to ${roleMap.app_role}.`)
      }
      await releasePredecessor()
    } else if (rosterRowId) {
      await releasePredecessor()
      const minted = await createSeatClaimToken(admin, {
        stakeId,
        rosterRowId,
        personName: calling.person_name,
        createdBy: auth.ctx.userId,
      })
      if ("error" in minted) {
        results.push(
          `No login for '${calling.person_name}' — could not create claim link (${minted.error}). Use Settings → Copy claim link.`
        )
        return NextResponse.json({ success: true, results, rosterRowId, officeSlug })
      }
      const claimUrl = claimUrlForToken(resolveAppOrigin(req.nextUrl.origin), minted.rawToken)
      results.push(
        `No login yet for '${calling.person_name}'. Send them this one-time claim link (they set their own email & password; expires in 14 days):`
      )
      results.push(claimUrl)
      return NextResponse.json({
        success: true,
        results,
        rosterRowId,
        officeSlug,
        claimUrl,
        claimExpiresAt: minted.expiresAt,
      })
    } else {
      await releasePredecessor()
      results.push(
        `No login for '${calling.person_name}' and no matching permission seat — add/check the seat in Settings, then use Copy claim link.`
      )
    }

    return NextResponse.json({ success: true, results, rosterRowId, officeSlug })
  } catch (err: unknown) {
    if (isPresidentGuardError(err) || (err instanceof Error && err.message === STAKE_PRESIDENT_GUARD_MESSAGE)) {
      return NextResponse.json({ error: STAKE_PRESIDENT_GUARD_MESSAGE }, { status: 403 })
    }
    const message = err instanceof Error ? err.message : "Internal error"
    console.error("sync-role:", err)
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
