export type Row = Record<string, unknown>

export type WriteRecord = {
  table: string
  op: "insert" | "update" | "upsert" | "delete"
  payload?: unknown
  filters: Record<string, unknown>
}

type Filter = { type: "eq" | "neq" | "ilike" | "in" | "is"; column: string; value: unknown }

function matchIlike(actual: unknown, pattern: unknown): boolean {
  const value = String(actual ?? "")
  const raw = String(pattern ?? "")
  const escaped = raw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*").replace(/_/g, ".")
  return new RegExp(`^${escaped}$`, "i").test(value)
}

function rowMatches(row: Row, filters: Filter[]): boolean {
  return filters.every((filter) => {
    const actual = row[filter.column]
    if (filter.type === "eq") return actual === filter.value
    if (filter.type === "neq") return actual !== filter.value
    if (filter.type === "is") return actual === filter.value
    if (filter.type === "in") return Array.isArray(filter.value) && filter.value.includes(actual)
    if (filter.type === "ilike") return matchIlike(actual, filter.value)
    return false
  })
}

export class MockSupabase {
  tables: Record<string, Row[]>
  writes: WriteRecord[] = []
  authCalls: { op: string; args: unknown[] }[] = []
  failTables = new Set<string>()
  nextUserId = "new-user-1"

  constructor(seed?: Record<string, Row[]>) {
    this.tables = {
      users: [],
      stake_permission_roster: [],
      seat_claim_tokens: [],
      callings: [],
      calling_role_map: [],
      high_council_members: [],
      stake_calling_holders: [],
      ...seed,
    }
  }

  writesFor(table: string): WriteRecord[] {
    return this.writes.filter((w) => w.table === table)
  }

  authWriteCount(): number {
    return this.authCalls.filter((c) =>
      ["createUser", "inviteUserByEmail", "deleteUser", "updateUserById", "generateLink"].includes(c.op)
    ).length
  }

  from(table: string) {
    return new MockQuery(this, table)
  }

  auth = {
    admin: {
      updateUserById: async (...args: unknown[]) => {
        this.authCalls.push({ op: "updateUserById", args })
        return { data: { user: { id: args[0] } }, error: null }
      },
      generateLink: async (...args: unknown[]) => {
        this.authCalls.push({ op: "generateLink", args })
        const opts = args[0] as { options?: { redirectTo?: string } }
        return {
          data: {
            properties: {
              action_link: "https://example.test/recover",
              redirect_to: opts.options?.redirectTo ?? "",
            },
          },
          error: null,
        }
      },
      deleteUser: async (...args: unknown[]) => {
        this.authCalls.push({ op: "deleteUser", args })
        const id = String(args[0])
        this.tables.users = this.tables.users.filter((u) => u.id !== id)
        return { data: { user: { id } }, error: null }
      },
      createUser: async (...args: unknown[]) => {
        this.authCalls.push({ op: "createUser", args })
        const payload = args[0] as { email?: string }
        const id = this.nextUserId
        return { data: { user: { id, email: payload.email } }, error: null }
      },
      inviteUserByEmail: async (...args: unknown[]) => {
        this.authCalls.push({ op: "inviteUserByEmail", args })
        return { data: { user: { id: this.nextUserId, email: args[0] } }, error: null }
      },
      listUsers: async (...args: unknown[]) => {
        this.authCalls.push({ op: "listUsers", args })
        return { data: { users: [] }, error: null }
      },
    },
  }
}

class MockQuery {
  private filters: Filter[] = []
  private op: "select" | "insert" | "update" | "upsert" | "delete" = "select"
  private payload: unknown
  private limitCount: number | null = null
  private wantSingle = false
  private wantMaybeSingle = false

  constructor(
    private db: MockSupabase,
    private table: string
  ) {}

  select(_columns?: string) {
    if (this.op === "select") this.op = "select"
    return this
  }

  insert(payload: unknown) {
    this.op = "insert"
    this.payload = payload
    return this
  }

  update(payload: unknown) {
    this.op = "update"
    this.payload = payload
    return this
  }

  upsert(payload: unknown) {
    this.op = "upsert"
    this.payload = payload
    return this
  }

  delete() {
    this.op = "delete"
    return this
  }

  eq(column: string, value: unknown) {
    this.filters.push({ type: "eq", column, value })
    return this
  }

  neq(column: string, value: unknown) {
    this.filters.push({ type: "neq", column, value })
    return this
  }

  ilike(column: string, value: unknown) {
    this.filters.push({ type: "ilike", column, value })
    return this
  }

  in(column: string, value: unknown) {
    this.filters.push({ type: "in", column, value })
    return this
  }

  is(column: string, value: unknown) {
    this.filters.push({ type: "is", column, value })
    return this
  }

  limit(count: number) {
    this.limitCount = count
    return this
  }

  order() {
    return this
  }

  single() {
    this.wantSingle = true
    return this.execute()
  }

  maybeSingle() {
    this.wantMaybeSingle = true
    return this.execute()
  }

  then<TResult1 = unknown, TResult2 = never>(
    onfulfilled?: ((value: unknown) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ) {
    return this.execute().then(onfulfilled, onrejected)
  }

  private rows(): Row[] {
    return this.db.tables[this.table] ?? []
  }

  private async execute(): Promise<{ data: unknown; error: { message: string } | null }> {
    if (this.db.failTables.has(this.table)) {
      return { data: null, error: { message: `lookup failed for ${this.table}` } }
    }

    const matched = this.rows().filter((row) => rowMatches(row, this.filters))
    const limited = this.limitCount != null ? matched.slice(0, this.limitCount) : matched

    if (this.op === "select") {
      if (this.wantSingle) {
        if (limited.length !== 1) return { data: null, error: { message: "not found" } }
        return { data: limited[0], error: null }
      }
      if (this.wantMaybeSingle) {
        return { data: limited[0] ?? null, error: null }
      }
      return { data: limited, error: null }
    }

    const filterMap: Record<string, unknown> = {}
    for (const filter of this.filters) filterMap[filter.column] = filter.value
    this.db.writes.push({ table: this.table, op: this.op, payload: this.payload, filters: filterMap })

    if (this.op === "insert") {
      const rows = Array.isArray(this.payload) ? this.payload : [this.payload]
      for (const row of rows as Row[]) {
        this.db.tables[this.table] = [...this.rows(), { ...row }]
      }
      return { data: rows, error: null }
    }

    if (this.op === "upsert") {
      const row = this.payload as Row
      const idx = this.rows().findIndex((existing) => existing.id === row.id)
      if (idx >= 0) this.db.tables[this.table][idx] = { ...this.rows()[idx], ...row }
      else this.db.tables[this.table] = [...this.rows(), { ...row }]
      return { data: row, error: null }
    }

    if (this.op === "update") {
      this.db.tables[this.table] = this.rows().map((row) =>
        rowMatches(row, this.filters) ? { ...row, ...(this.payload as Row) } : row
      )
      return { data: matched, error: null }
    }

    this.db.tables[this.table] = this.rows().filter((row) => !rowMatches(row, this.filters))
    return { data: matched, error: null }
  }
}
