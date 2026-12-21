"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { createClient } from "@/lib/supabase/client"
import { Button, buttonVariants } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ArrowLeft, Plus, Search, Trash2 } from "lucide-react"
import { useLiveRows } from "@/lib/live/use-live-rows"

interface Holder {
  id: string
  organization: string | null
  calling_name: string
  person_name: string
  ward: string | null
  status: "active" | "released"
  called_date: string | null
}

const inputClass =
  "w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm bg-white text-gray-900 placeholder-gray-500 focus:outline-none focus:ring-indigo-500 focus:border-indigo-500 text-sm"

export default function CallingRosterPage() {
  const supabase = createClient()
  const [holders, setHolders] = useState<Holder[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [migrationNeeded, setMigrationNeeded] = useState(false)
  const [stakeId, setStakeId] = useState<string | null>(null)
  const [search, setSearch] = useState("")
  const [form, setForm] = useState({
    person_name: "",
    calling_name: "",
    organization: "",
    ward: "",
  })
  const [saving, setSaving] = useState(false)

  useLiveRows<Holder>({
    table: "stake_calling_holders",
    eq: { status: "active" },
    enabled: !loading && !migrationNeeded,
    order: { column: "organization", ascending: true },
    setRows: setHolders,
  })

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    const { data: auth } = await supabase.auth.getUser()
    if (!auth.user) {
      setError("Sign in required.")
      setLoading(false)
      return
    }
    const { data: profile } = await supabase
      .from("users")
      .select("stake_id")
      .eq("id", auth.user.id)
      .single()
    setStakeId(profile?.stake_id ?? null)

    const { data, error: loadErr } = await supabase
      .from("stake_calling_holders")
      .select("id, organization, calling_name, person_name, ward, status, called_date")
      .eq("status", "active")
      .order("organization")
      .order("calling_name")
      .order("person_name")

    if (loadErr) {
      if (/stake_calling_holders|schema cache/i.test(loadErr.message)) {
        setMigrationNeeded(true)
        setHolders([])
      } else {
        setError(loadErr.message)
      }
    } else {
      setHolders((data ?? []) as Holder[])
    }
    setLoading(false)
  }, [supabase])

  useEffect(() => {
    void load()
  }, [load])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return holders
    return holders.filter(
      (h) =>
        h.person_name.toLowerCase().includes(q) ||
        h.calling_name.toLowerCase().includes(q) ||
        (h.organization ?? "").toLowerCase().includes(q) ||
        (h.ward ?? "").toLowerCase().includes(q)
    )
  }, [holders, search])

  const grouped = useMemo(() => {
    const map = new Map<string, Map<string, Holder[]>>()
    for (const h of filtered) {
      const org = h.organization || "Unassigned"
      if (!map.has(org)) map.set(org, new Map())
      const byCalling = map.get(org)!
      const list = byCalling.get(h.calling_name) ?? []
      list.push(h)
      byCalling.set(h.calling_name, list)
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  }, [filtered])

  const addHolder = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!stakeId) {
      setError("No stake on your profile.")
      return
    }
    if (!form.person_name.trim() || !form.calling_name.trim()) {
      setError("Person name and calling are required.")
      return
    }
    setSaving(true)
    setError(null)
    const { error: insertErr } = await supabase.from("stake_calling_holders").insert({
      stake_id: stakeId,
      person_name: form.person_name.trim(),
      calling_name: form.calling_name.trim(),
      organization: form.organization.trim() || null,
      ward: form.ward.trim() || null,
      status: "active",
      called_date: new Date().toISOString().slice(0, 10),
    })
    setSaving(false)
    if (insertErr) {
      setError(insertErr.message)
      return
    }
    setForm({ person_name: "", calling_name: "", organization: "", ward: "" })
    await load()
  }

  const releaseHolder = async (h: Holder) => {
    if (!confirm(`Mark ${h.person_name} released from ${h.calling_name}?`)) return
    const { error: updErr } = await supabase
      .from("stake_calling_holders")
      .update({
        status: "released",
        released_date: new Date().toISOString().slice(0, 10),
        updated_at: new Date().toISOString(),
      })
      .eq("id", h.id)
    if (updErr) {
      setError(updErr.message)
      return
    }
    await load()
  }

  return (
    <div className="p-4 sm:p-6 max-w-3xl mx-auto">
      <Link
        href="/modules/leadership"
        className="tap-target inline-flex items-center text-sm text-indigo-600 hover:underline mb-3"
      >
        <ArrowLeft className="h-4 w-4 mr-1" />
        Back to Calling Tracker
      </Link>
      <h1 className="text-2xl sm:text-3xl font-bold text-gray-900">Stake calling roster</h1>
      <p className="mt-1 text-sm text-gray-600 mb-4">
        Who currently holds each stake calling (High Priests Quorum and Stake President are not
        tracked). The Replaces dropdown only shows people listed here for the selected calling.
      </p>

      <div className="mb-4 flex flex-wrap items-center gap-3 text-sm text-gray-600">
        <span className="font-medium text-gray-900">{holders.length} active</span>
        <span>·</span>
        <Link href="/modules/leadership/recommend" className="text-indigo-600 hover:underline">
          Submit a name
        </Link>
      </div>

      {migrationNeeded ? (
        <div className="mb-6 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Run <code className="font-mono text-xs">074_stake_calling_holders.sql</code> in the
          Supabase SQL editor to enable this roster.
        </div>
      ) : null}

      {error ? (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      ) : null}

      <div className="relative mb-5 max-w-sm">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search name, calling, org, ward…"
          className={`${inputClass} pl-10`}
        />
      </div>

      <Card className="mb-6">
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Add current holder</CardTitle>
          <CardDescription>
            Use this for corrections. Completing a calling in the tracker updates the roster
            automatically.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={addHolder} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Person name *</label>
                <input
                  className={inputClass}
                  value={form.person_name}
                  onChange={(e) => setForm({ ...form, person_name: e.target.value })}
                  placeholder="Full name"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Calling *</label>
                <input
                  className={inputClass}
                  value={form.calling_name}
                  onChange={(e) => setForm({ ...form, calling_name: e.target.value })}
                  placeholder="e.g. High Councilor"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Organization</label>
                <input
                  className={inputClass}
                  value={form.organization}
                  onChange={(e) => setForm({ ...form, organization: e.target.value })}
                  placeholder="e.g. High Council"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Ward</label>
                <input
                  className={inputClass}
                  value={form.ward}
                  onChange={(e) => setForm({ ...form, ward: e.target.value })}
                  placeholder="e.g. 18th"
                />
              </div>
            </div>
            <Button type="submit" disabled={saving || migrationNeeded} size="sm">
              <Plus className="h-4 w-4 mr-1" />
              {saving ? "Saving…" : "Add to roster"}
            </Button>
          </form>
        </CardContent>
      </Card>

      {loading ? (
        <p className="text-sm text-gray-500">Loading…</p>
      ) : grouped.length === 0 ? (
        <p className="text-sm text-gray-500">
          {search ? "No matches." : "No active holders yet. Add people above."}
        </p>
      ) : (
        <div className="space-y-6">
          {grouped.map(([org, byCalling]) => (
            <section key={org}>
              <h2 className="text-sm font-semibold text-gray-800 mb-2 sticky top-0 bg-gray-50/95 py-1">
                {org}
              </h2>
              <div className="space-y-3">
                {[...byCalling.entries()].map(([calling, people]) => (
                  <Card key={`${org}-${calling}`}>
                    <CardHeader className="pb-2 pt-3">
                      <CardTitle className="text-sm font-semibold flex items-center justify-between gap-2">
                        <span className="min-w-0 break-words">{calling}</span>
                        <span className="text-xs font-normal text-gray-500 shrink-0">
                          {people.length}
                        </span>
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="pt-0 divide-y">
                      {people.map((h) => (
                        <div key={h.id} className="flex items-center gap-2 py-2">
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium text-gray-900 truncate">
                              {h.person_name}
                            </p>
                            {h.ward ? (
                              <p className="text-xs text-gray-500">{h.ward}</p>
                            ) : null}
                          </div>
                          <button
                            type="button"
                            onClick={() => releaseHolder(h)}
                            className="tap-target inline-flex items-center justify-center text-gray-300 hover:text-red-500 shrink-0 p-1"
                            title="Mark released"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      ))}
                    </CardContent>
                  </Card>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      <div className="mt-6">
        <Link href="/modules/leadership/recommend" className={buttonVariants({ variant: "outline" })}>
          Submit a name
        </Link>
      </div>
    </div>
  )
}
