import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { hashClaimToken } from "@/lib/settings/seat-claim"
import { STAKE_PRESIDENT_GUARD_MESSAGE } from "@/lib/auth/stake-president-guard"
import { MockSupabase, type Row } from "./mock-supabase"

const STAKE = "stake-1"
const PRESIDENT_ID = "user-president"
const COUNSELOR_ID = "user-counselor"
const CLERK_ID = "user-clerk"
const EXEC_ID = "user-exec"
const CLERK_HOLDER_ID = "user-clerk-holder"
const SUCCESSOR_ID = "user-successor"

const PRESIDENT_SEAT = "seat-president"
const CLERK_SEAT = "seat-clerk"

type Actor = { userId: string; role: string }

const actors: Record<string, Actor> = {
  president: { userId: PRESIDENT_ID, role: "stake_president" },
  counselor: { userId: COUNSELOR_ID, role: "counselor" },
  clerk: { userId: CLERK_ID, role: "clerk" },
  exec: { userId: EXEC_ID, role: "executive_secretary" },
}

let db: MockSupabase
let currentActor: Actor = actors.counselor

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => db,
}))

vi.mock("@/lib/auth/require-elevated-leader", () => ({
  requireElevatedLeader: async () => ({
    ok: true,
    ctx: {
      supabase: db,
      userId: currentActor.userId,
      stakeId: STAKE,
      role: currentActor.role,
    },
  }),
}))

function seedDb(overrides?: { presidentSeatEmpty?: boolean; presidentRoleOnEmpty?: boolean }): MockSupabase {
  const presidentSeatEmpty = overrides?.presidentSeatEmpty === true
  const users: Row[] = [
    {
      id: PRESIDENT_ID,
      email: "president@example.test",
      full_name: "Pat President",
      role: presidentSeatEmpty && !overrides?.presidentRoleOnEmpty ? "viewer" : "stake_president",
      stake_id: STAKE,
    },
    {
      id: COUNSELOR_ID,
      email: "counselor@example.test",
      full_name: "Casey Counselor",
      role: "counselor",
      stake_id: STAKE,
    },
    {
      id: CLERK_ID,
      email: "clerk-admin@example.test",
      full_name: "Chris Clerkadmin",
      role: "clerk",
      stake_id: STAKE,
    },
    {
      id: EXEC_ID,
      email: "exec@example.test",
      full_name: "Eden Exec",
      role: "executive_secretary",
      stake_id: STAKE,
    },
    {
      id: CLERK_HOLDER_ID,
      email: "seat-clerk@example.test",
      full_name: "Sidney Clerk",
      role: "clerk",
      stake_id: STAKE,
    },
    {
      id: SUCCESSOR_ID,
      email: "successor@example.test",
      full_name: "Sam Successor",
      role: "counselor",
      stake_id: STAKE,
    },
  ]

  if (presidentSeatEmpty && overrides?.presidentRoleOnEmpty) {
    users[0].role = "stake_president"
  }

  return new MockSupabase({
    users,
    stake_permission_roster: [
      {
        id: PRESIDENT_SEAT,
        stake_id: STAKE,
        office_slug: "stake_president",
        assigned_user_id: presidentSeatEmpty ? null : PRESIDENT_ID,
        person_name: "Pat President",
        sort_order: 1,
      },
      {
        id: CLERK_SEAT,
        stake_id: STAKE,
        office_slug: "stake_clerk",
        assigned_user_id: CLERK_HOLDER_ID,
        person_name: "Sidney Clerk",
        sort_order: 4,
      },
    ],
    seat_claim_tokens: [],
    callings: [],
    calling_role_map: [{ calling_name: "Stake Clerk", app_role: "clerk" }],
    high_council_members: [],
    stake_calling_holders: [],
  })
}

function jsonRequest(url: string, body: unknown) {
  return new NextRequest(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
}

async function readJson(res: Response) {
  return { status: res.status, body: (await res.json()) as Record<string, unknown> }
}

function noPrivilegeWrites() {
  expect(db.writesFor("users")).toEqual([])
  expect(db.writesFor("stake_permission_roster")).toEqual([])
  expect(db.writesFor("seat_claim_tokens")).toEqual([])
  expect(db.authWriteCount()).toBe(0)
}

beforeEach(() => {
  db = seedDb()
  currentActor = actors.counselor
})

describe("reset-access", () => {
  it.each(["counselor", "clerk", "exec"] as const)(
    "refuses %s resetting the president login with no writes",
    async (who) => {
      currentActor = actors[who]
      const { POST } = await import("@/app/api/admin/users/reset-access/route")
      const res = await POST(jsonRequest("http://localhost/api/admin/users/reset-access", { userId: PRESIDENT_ID }))
      const payload = await readJson(res)
      expect(payload.status).toBe(403)
      expect(payload.body.error).toBe(STAKE_PRESIDENT_GUARD_MESSAGE)
      noPrivilegeWrites()
    }
  )

  it("refuses self-reset", async () => {
    currentActor = actors.president
    const { POST } = await import("@/app/api/admin/users/reset-access/route")
    const res = await POST(jsonRequest("http://localhost/api/admin/users/reset-access", { userId: PRESIDENT_ID }))
    const payload = await readJson(res)
    expect(payload.status).toBe(400)
    noPrivilegeWrites()
  })

  it("lets the president reset another login", async () => {
    currentActor = actors.president
    const { POST } = await import("@/app/api/admin/users/reset-access/route")
    const res = await POST(
      jsonRequest("http://localhost/api/admin/users/reset-access", { userId: CLERK_HOLDER_ID, mode: "password" })
    )
    const payload = await readJson(res)
    expect(payload.status).toBe(200)
    expect(db.authCalls.some((c) => c.op === "updateUserById")).toBe(true)
  })

  it("still lets a counselor reset an ordinary seat login", async () => {
    currentActor = actors.counselor
    const { POST } = await import("@/app/api/admin/users/reset-access/route")
    const res = await POST(
      jsonRequest("http://localhost/api/admin/users/reset-access", { userId: CLERK_HOLDER_ID, mode: "password" })
    )
    expect(res.status).toBe(200)
  })

  it("refuses when the president lookup fails", async () => {
    currentActor = actors.counselor
    db.failTables.add("stake_permission_roster")
    const { POST } = await import("@/app/api/admin/users/reset-access/route")
    const res = await POST(
      jsonRequest("http://localhost/api/admin/users/reset-access", { userId: CLERK_HOLDER_ID, mode: "password" })
    )
    const payload = await readJson(res)
    expect(payload.status).toBe(403)
    expect(db.authWriteCount()).toBe(0)
  })
})

describe("revoke", () => {
  it.each(["counselor", "clerk", "exec"] as const)(
    "refuses %s revoking the president login with no writes",
    async (who) => {
      currentActor = actors[who]
      const { POST } = await import("@/app/api/admin/users/revoke/route")
      const res = await POST(jsonRequest("http://localhost/api/admin/users/revoke", { userId: PRESIDENT_ID }))
      const payload = await readJson(res)
      expect(payload.status).toBe(403)
      expect(payload.body.error).toBe(STAKE_PRESIDENT_GUARD_MESSAGE)
      noPrivilegeWrites()
    }
  )

  it("refuses self-revoke", async () => {
    currentActor = actors.president
    const { POST } = await import("@/app/api/admin/users/revoke/route")
    const res = await POST(jsonRequest("http://localhost/api/admin/users/revoke", { userId: PRESIDENT_ID }))
    expect(res.status).toBe(400)
    noPrivilegeWrites()
  })

  it("lets a counselor revoke an ordinary seat login", async () => {
    currentActor = actors.counselor
    const { POST } = await import("@/app/api/admin/users/revoke/route")
    const res = await POST(jsonRequest("http://localhost/api/admin/users/revoke", { userId: CLERK_HOLDER_ID }))
    expect(res.status).toBe(200)
    expect(db.authCalls.some((c) => c.op === "deleteUser")).toBe(true)
  })
})

describe("provision", () => {
  it.each(["counselor", "clerk", "exec"] as const)(
    "refuses %s provisioning the president seat with no writes",
    async (who) => {
      currentActor = actors[who]
      const { POST } = await import("@/app/api/admin/users/provision/route")
      const res = await POST(
        jsonRequest("http://localhost/api/admin/users/provision", {
          email: "new-president@example.test",
          fullName: "New President",
          rosterRowId: PRESIDENT_SEAT,
          password: "password1",
        })
      )
      const payload = await readJson(res)
      expect(payload.status).toBe(403)
      expect(payload.body.error).toBe(STAKE_PRESIDENT_GUARD_MESSAGE)
      noPrivilegeWrites()
    }
  )

  it("refuses changing an existing president login role", async () => {
    currentActor = actors.clerk
    const { POST } = await import("@/app/api/admin/users/provision/route")
    const res = await POST(
      jsonRequest("http://localhost/api/admin/users/provision", {
        email: "president@example.test",
        fullName: "Pat President",
        rosterRowId: CLERK_SEAT,
      })
    )
    expect(res.status).toBe(403)
    noPrivilegeWrites()
  })

  it("lets a counselor provision an ordinary seat", async () => {
    currentActor = actors.counselor
    db.tables.stake_permission_roster = db.tables.stake_permission_roster.map((row) =>
      row.id === CLERK_SEAT ? { ...row, assigned_user_id: null } : row
    )
    const { POST } = await import("@/app/api/admin/users/provision/route")
    const res = await POST(
      jsonRequest("http://localhost/api/admin/users/provision", {
        email: "new-clerk@example.test",
        fullName: "New Clerk",
        rosterRowId: CLERK_SEAT,
        password: "password1",
        revokePrevious: false,
      })
    )
    expect(res.status).toBe(200)
    expect(db.authCalls.some((c) => c.op === "createUser")).toBe(true)
  })

  it("lets the president provision a successor without deleting his own login first", async () => {
    currentActor = actors.president
    const { POST } = await import("@/app/api/admin/users/provision/route")
    const res = await POST(
      jsonRequest("http://localhost/api/admin/users/provision", {
        email: "successor-login@example.test",
        fullName: "Sam Successor",
        rosterRowId: PRESIDENT_SEAT,
        password: "password1",
        revokePrevious: true,
      })
    )
    expect(res.status).toBe(200)
    expect(db.authCalls.some((c) => c.op === "deleteUser" && c.args[0] === PRESIDENT_ID)).toBe(false)
  })
})

describe("claim links", () => {
  it.each(["counselor", "clerk", "exec"] as const)(
    "refuses %s creating a president-seat claim link",
    async (who) => {
      db = seedDb({ presidentSeatEmpty: true, presidentRoleOnEmpty: true })
      currentActor = actors[who]
      const { POST } = await import("@/app/api/admin/seats/claim-link/route")
      const res = await POST(
        jsonRequest("http://localhost/api/admin/seats/claim-link", {
          rosterRowId: PRESIDENT_SEAT,
          personName: "Pat President",
        })
      )
      const payload = await readJson(res)
      expect(payload.status).toBe(403)
      expect(db.writesFor("seat_claim_tokens")).toEqual([])
    }
  )

  it("lets a stake_president-role login create a claim link when the seat is empty", async () => {
    db = seedDb({ presidentSeatEmpty: true, presidentRoleOnEmpty: true })
    currentActor = actors.president
    const { POST } = await import("@/app/api/admin/seats/claim-link/route")
    const res = await POST(
      jsonRequest("http://localhost/api/admin/seats/claim-link", {
        rosterRowId: PRESIDENT_SEAT,
        personName: "Pat President",
      })
    )
    expect(res.status).toBe(200)
    expect(db.writesFor("seat_claim_tokens").some((w) => w.op === "insert")).toBe(true)
  })

  it("lets a counselor create a claim link for an ordinary empty seat", async () => {
    currentActor = actors.counselor
    db.tables.stake_permission_roster = db.tables.stake_permission_roster.map((row) =>
      row.id === CLERK_SEAT ? { ...row, assigned_user_id: null } : row
    )
    const { POST } = await import("@/app/api/admin/seats/claim-link/route")
    const res = await POST(
      jsonRequest("http://localhost/api/admin/seats/claim-link", {
        rosterRowId: CLERK_SEAT,
        personName: "Sidney Clerk",
      })
    )
    expect(res.status).toBe(200)
  })

  it("refuses previewing an invalid president claim token", async () => {
    db = seedDb({ presidentSeatEmpty: true, presidentRoleOnEmpty: true })
    const rawToken = "invalid-president-preview"
    db.tables.seat_claim_tokens = [
      {
        id: "token-preview",
        stake_id: STAKE,
        roster_row_id: PRESIDENT_SEAT,
        person_name: "Pat President",
        token_hash: hashClaimToken(rawToken),
        expires_at: new Date(Date.now() + 86400000).toISOString(),
        used_at: null,
        created_by: COUNSELOR_ID,
      },
    ]
    const { GET } = await import("@/app/api/seats/claim/route")
    const res = await GET(new NextRequest(`http://localhost/api/seats/claim?token=${rawToken}`))
    expect(res.status).toBe(403)
    expect(db.authCalls.some((c) => c.op === "createUser")).toBe(false)
  })

  it("refuses redeeming an invalid president claim token before account creation", async () => {
    db = seedDb({ presidentSeatEmpty: true, presidentRoleOnEmpty: true })
    const rawToken = "invalid-president-token"
    db.tables.seat_claim_tokens = [
      {
        id: "token-1",
        stake_id: STAKE,
        roster_row_id: PRESIDENT_SEAT,
        person_name: "Pat President",
        token_hash: hashClaimToken(rawToken),
        expires_at: new Date(Date.now() + 86400000).toISOString(),
        used_at: null,
        created_by: COUNSELOR_ID,
      },
    ]
    const { POST } = await import("@/app/api/seats/claim/route")
    const res = await POST(
      jsonRequest("http://localhost/api/seats/claim", {
        token: rawToken,
        email: "claimed@example.test",
        password: "password1",
      })
    )
    const payload = await readJson(res)
    expect(payload.status).toBe(403)
    expect(payload.body.error).toBe(STAKE_PRESIDENT_GUARD_MESSAGE)
    expect(db.authCalls.some((c) => c.op === "createUser")).toBe(false)
    expect(db.writesFor("users")).toEqual([])
  })

  it("lets a valid president claim token create the account", async () => {
    db = seedDb({ presidentSeatEmpty: true, presidentRoleOnEmpty: true })
    const rawToken = "valid-president-token"
    db.tables.seat_claim_tokens = [
      {
        id: "token-2",
        stake_id: STAKE,
        roster_row_id: PRESIDENT_SEAT,
        person_name: "Pat President",
        token_hash: hashClaimToken(rawToken),
        expires_at: new Date(Date.now() + 86400000).toISOString(),
        used_at: null,
        created_by: PRESIDENT_ID,
      },
    ]
    const { POST } = await import("@/app/api/seats/claim/route")
    const res = await POST(
      jsonRequest("http://localhost/api/seats/claim", {
        token: rawToken,
        email: "claimed-president@example.test",
        password: "password1",
      })
    )
    expect(res.status).toBe(200)
    expect(db.authCalls.some((c) => c.op === "createUser")).toBe(true)
  })
})

describe("sync-role", () => {
  it.each(["counselor", "clerk", "exec"] as const)(
    "refuses %s syncing a stake president calling with no writes",
    async (who) => {
      currentActor = actors[who]
      db.tables.callings = [
        {
          id: "calling-pres",
          type: "Calling",
          person_name: "Sam Successor",
          calling_name: "Stake President",
          organization: "Stake",
          replaces_person_name: "Pat President",
          ward: "Stake",
          stake_id: STAKE,
        },
      ]
      const { POST } = await import("@/app/api/callings/sync-role/route")
      const res = await POST(jsonRequest("http://localhost/api/callings/sync-role", { callingId: "calling-pres" }))
      const payload = await readJson(res)
      expect(payload.status).toBe(403)
      expect(payload.body.error).toBe(STAKE_PRESIDENT_GUARD_MESSAGE)
      expect(db.writesFor("users")).toEqual([])
      expect(db.writesFor("stake_permission_roster")).toEqual([])
      expect(db.authWriteCount()).toBe(0)
    }
  )

  it("lets a counselor sync an ordinary clerk calling", async () => {
    currentActor = actors.counselor
    db.tables.callings = [
      {
        id: "calling-clerk",
        type: "Calling",
        person_name: "Sidney Clerk",
        calling_name: "Stake Clerk",
        organization: "Stake",
        replaces_person_name: null,
        ward: "Stake",
        stake_id: STAKE,
      },
    ]
    const { POST } = await import("@/app/api/callings/sync-role/route")
    const res = await POST(jsonRequest("http://localhost/api/callings/sync-role", { callingId: "calling-clerk" }))
    expect(res.status).toBe(200)
  })

  it("lets the president sync a stake president calling", async () => {
    currentActor = actors.president
    db.tables.callings = [
      {
        id: "calling-pres-ok",
        type: "Calling",
        person_name: "Sam Successor",
        calling_name: "Stake President",
        organization: "Stake",
        replaces_person_name: "Pat President",
        ward: "Stake",
        stake_id: STAKE,
      },
    ]
    const { POST } = await import("@/app/api/callings/sync-role/route")
    const res = await POST(jsonRequest("http://localhost/api/callings/sync-role", { callingId: "calling-pres-ok" }))
    expect(res.status).toBe(200)
    expect(db.authCalls.some((c) => c.op === "deleteUser" && c.args[0] === PRESIDENT_ID)).toBe(false)
  })
})

describe("handover helpers", () => {
  it("keeps the outgoing president login and allows stepping down after the seat moves", async () => {
    const { shouldKeepOwnLoginOnHandover, canManagePresidentSeat } = await import(
      "@/lib/settings/president-handover"
    )
    expect(shouldKeepOwnLoginOnHandover(PRESIDENT_ID, PRESIDENT_ID)).toBe(true)
    expect(shouldKeepOwnLoginOnHandover(CLERK_HOLDER_ID, PRESIDENT_ID)).toBe(false)
    expect(
      canManagePresidentSeat({
        myUserId: PRESIDENT_ID,
        myRole: "stake_president",
        presidentHolderUserId: PRESIDENT_ID,
      })
    ).toBe(true)
    expect(
      canManagePresidentSeat({
        myUserId: COUNSELOR_ID,
        myRole: "counselor",
        presidentHolderUserId: PRESIDENT_ID,
      })
    ).toBe(false)
  })
})
