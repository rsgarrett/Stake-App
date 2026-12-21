"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import type { SetStateAction } from "react"
import { flushSync } from "react-dom"
import Link from "next/link"
import { ArrowLeft, Check, Copy, ExternalLink, Mail, Printer } from "lucide-react"
import { createClient } from "@/lib/supabase/client"
import { safeQuery } from "@/lib/utils/safe-query"
import { Button, buttonVariants } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { useLiveRows } from "@/lib/live/use-live-rows"
import {
  HANDBOOK_CALLINGS_URL,
  HANDBOOK_ORDINANCES_URL,
  SHEET_FOOTNOTE,
  STAKE_GROUP,
  buildBusinessSheet,
  formatSunday,
  groupSheetText,
  groupTitle,
  upcomingSundays,
  wardGroups,
  wordingFor,
  type BusinessItem,
  type BusinessSheetRow,
  type GroupSheet,
  type Pronoun,
  type SheetLine,
} from "@/lib/callings/sustaining-wording"

/** What the presenter changed on this screen. Kept on this device only; nothing is saved to the tracker. */
interface ItemChoice {
  include?: boolean
  pronoun?: Pronoun
  group?: string
}

const selectClass =
  "min-h-[44px] rounded-md border border-gray-300 bg-white px-2 text-base text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 sm:text-sm lg:[@media(pointer:fine)]:min-h-[36px]"

/**
 * Printing shows only the chosen sheet: the app's menu, header and the rest
 * of this page are hidden, and the app's one-screen-tall frame is released so
 * the sheet starts at the top of the paper.
 */
const PRINT_CSS = `
.business-sheet-print { display: none; }
@media print {
  @page { size: letter; margin: 0.75in; }
  .app-print-chrome,
  .app-shell > :not(.app-shell-content),
  .app-shell-content > :not(main) { display: none !important; }
  .app-shell, .app-shell-content, .app-shell-content > main {
    display: block !important;
    height: auto !important;
    max-height: none !important;
    overflow: visible !important;
    background: #fff !important;
  }
  body { background: #fff !important; }
  body * { visibility: hidden !important; }
  .business-sheet-screen { display: none !important; }
  .business-sheet-print { display: block !important; color: #000; font-size: 13pt; line-height: 1.5; }
  .business-sheet-print, .business-sheet-print * { visibility: visible !important; }
  .business-sheet-print h1 { font-size: 18pt; font-weight: 700; margin: 0; }
  .business-sheet-print h2 { font-size: 13pt; font-weight: 700; margin: 18pt 0 6pt; text-transform: uppercase; letter-spacing: 0.04em; }
  .business-sheet-print .sheet-date { margin: 2pt 0 0; font-size: 12pt; }
  .business-sheet-print ol { margin: 0; padding-left: 20pt; list-style: decimal; }
  .business-sheet-print li { margin: 0 0 10pt; break-inside: avoid; }
  .business-sheet-print .sheet-footnote { margin-top: 20pt; padding-top: 8pt; border-top: 1px solid #999; font-size: 9.5pt; line-height: 1.35; color: #333; }
}
`

function PrintSheet({ sheet, sunday, stakeName }: { sheet: GroupSheet; sunday: string; stakeName: string | null }) {
  return (
    <div>
      <h1>{sheet.title} business for sacrament meeting</h1>
      <p className="sheet-date">
        {formatSunday(sunday)}
        {stakeName ? ` · ${stakeName}` : ""}
      </p>
      {sheet.releases.length > 0 ? (
        <>
          <h2>Releases</h2>
          <ol>
            {sheet.releases.map((line) => (
              <li key={line.item.id}>{line.text}</li>
            ))}
          </ol>
        </>
      ) : null}
      {sheet.sustainings.length > 0 ? (
        <>
          <h2>Sustainings</h2>
          <ol>
            {sheet.sustainings.map((line) => (
              <li key={line.item.id}>{line.text}</li>
            ))}
          </ol>
        </>
      ) : null}
      <p className="sheet-footnote">{SHEET_FOOTNOTE}</p>
    </div>
  )
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // Older browsers, or clipboard access not allowed: copy through a hidden text box.
    try {
      const box = document.createElement("textarea")
      box.value = text
      box.setAttribute("readonly", "")
      box.style.position = "fixed"
      box.style.opacity = "0"
      document.body.appendChild(box)
      box.select()
      const ok = document.execCommand("copy")
      document.body.removeChild(box)
      return ok
    } catch {
      return false
    }
  }
}

export default function SundayBusinessSheetPage() {
  const supabase = createClient()
  const [rows, setRows] = useState<BusinessSheetRow[]>([])
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [stakeName, setStakeName] = useState<string | null>(null)
  const [sundays] = useState(() => upcomingSundays(8))
  const [sunday, setSunday] = useState(sundays[0])
  const [choices, setChoices] = useState<Record<string, ItemChoice>>({})
  const [stakeInWards, setStakeInWards] = useState(false)
  const [printGroup, setPrintGroup] = useState<string | null>(null)
  const [copiedGroup, setCopiedGroup] = useState<string | null>(null)

  // Reads only. The sheet stays current while the tracker changes, but nothing here saves to it.
  const applyRows = useCallback((update: SetStateAction<BusinessSheetRow[]>) => {
    setLoadFailed(false)
    setRows(update)
  }, [])
  useLiveRows<BusinessSheetRow>({
    table: "callings",
    enabled: !loading,
    setRows: applyRows,
    order: { column: "created_at", ascending: false },
  })

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const { data, error } = await safeQuery(
        supabase.from("callings").select("*").order("created_at", { ascending: false })
      )
      if (cancelled) return
      setRows((data as BusinessSheetRow[] | null) || [])
      // Never show "nothing to present" when the tracker simply could not be read.
      setLoadFailed(Boolean(error))
      setLoading(false)
    })()
    ;(async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser()
        if (!user) return
        const { data: me } = await supabase.from("users").select("stake_id").eq("id", user.id).maybeSingle()
        if (!me?.stake_id) return
        const { data: stake } = await supabase.from("stakes").select("name").eq("id", me.stake_id).maybeSingle()
        if (!cancelled && stake?.name) setStakeName(stake.name)
      } catch {
        // The stake name is only a heading on the printed sheet.
      }
    })()
    return () => {
      cancelled = true
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const sheet = useMemo(() => buildBusinessSheet(rows), [rows])

  const choose = (id: string, change: ItemChoice) =>
    setChoices((prev) => ({ ...prev, [id]: { ...prev[id], ...change } }))

  const groupOf = (item: BusinessItem) => choices[item.id]?.group ?? item.group
  const pronounOf = (item: BusinessItem) => choices[item.id]?.pronoun ?? item.pronoun
  const included = (item: BusinessItem) => choices[item.id]?.include !== false

  const wards = wardGroups(sheet.items, sheet.items.map(groupOf))
  const itemsIn = (group: string) => sheet.items.filter((item) => groupOf(item) === group)
  const stakeItems = itemsIn(STAKE_GROUP)
  const showStakeGroup = stakeItems.length > 0

  /** What will be read in one group: its own items, plus stake business when that is switched on. */
  const sheetFor = (group: string): GroupSheet => {
    const own = itemsIn(group)
    const all = group !== STAKE_GROUP && stakeInWards ? [...stakeItems, ...own] : own
    const lines: SheetLine[] = all.filter(included).map((item) => ({ item, text: wordingFor(item, pronounOf(item)) }))
    return {
      group,
      title: groupTitle(group),
      releases: lines.filter((line) => line.item.kind === "release"),
      sustainings: lines.filter((line) => line.item.kind !== "release"),
    }
  }

  const print = (group: string) => {
    // The sheet to print must be on the page before the print window opens.
    flushSync(() => setPrintGroup(group))
    window.print()
  }

  const copy = async (group: string) => {
    const ok = await copyText(groupSheetText(sheetFor(group), sunday, stakeName))
    if (!ok) {
      alert("Could not copy. Use Print or Email instead.")
      return
    }
    setCopiedGroup(group)
    window.setTimeout(() => setCopiedGroup((current) => (current === group ? null : current)), 2000)
  }

  const mailto = (group: string) => {
    const s = sheetFor(group)
    const subject = `${s.title} business for sacrament meeting, ${formatSunday(sunday)}`
    const body = groupSheetText(s, sunday, stakeName).replace(/\n/g, "\r\n")
    return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
  }

  if (loading) return <div className="p-6 text-center py-12 text-gray-500">Loading...</div>

  const groupSelectOptions = [STAKE_GROUP, ...wards]

  const renderItem = (item: BusinessItem, editable: boolean) => {
    const on = included(item)
    return (
      <li key={item.id} className="rounded-md border border-gray-200 bg-white p-3">
        {editable ? (
          <label className="flex min-h-[44px] cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              checked={on}
              onChange={(e) => choose(item.id, { include: e.target.checked })}
              className="mt-0.5 h-5 w-5 shrink-0 rounded border-gray-300 text-indigo-600"
              aria-label={`Include ${item.personName} on this sheet`}
            />
            <span className={`min-w-0 break-words text-sm leading-relaxed ${on ? "text-gray-900" : "text-gray-400 line-through"}`}>
              {wordingFor(item, pronounOf(item))}
            </span>
          </label>
        ) : (
          <p className={`break-words text-sm leading-relaxed ${on ? "text-gray-900" : "text-gray-400 line-through"}`}>
            {wordingFor(item, pronounOf(item))}
          </p>
        )}
        {editable && !on ? <p className="mt-1 pl-8 text-xs text-gray-500">Left off this sheet.</p> : null}
        {editable
          ? item.notes.map((note) => (
              <p key={note} className="mt-1 pl-8 text-xs text-amber-700">
                {note}
              </p>
            ))
          : null}
        {editable ? (
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 pl-8">
            {item.kind !== "ordination" ? (
              <label className="flex items-center gap-2 text-xs text-gray-600">
                Wording
                <select
                  value={pronounOf(item)}
                  onChange={(e) => choose(item.id, { pronoun: e.target.value as Pronoun })}
                  className={selectClass}
                >
                  <option value="either">{item.kind === "release" ? "his or her" : "him or her"}</option>
                  <option value="him">{item.kind === "release" ? "his" : "him"}</option>
                  <option value="her">her</option>
                </select>
              </label>
            ) : null}
            <label className="flex items-center gap-2 text-xs text-gray-600">
              Present in
              <select
                value={groupOf(item)}
                onChange={(e) => choose(item.id, { group: e.target.value })}
                className={selectClass}
              >
                {groupSelectOptions.map((g) => (
                  <option key={g} value={g}>
                    {groupTitle(g)}
                  </option>
                ))}
              </select>
            </label>
          </div>
        ) : null}
      </li>
    )
  }

  const renderGroup = (group: string) => {
    const own = itemsIn(group)
    const shared = group !== STAKE_GROUP && stakeInWards ? stakeItems : []
    const s = sheetFor(group)
    const count = s.releases.length + s.sustainings.length
    const title = groupTitle(group)
    const href = count > 0 ? mailto(group) : ""
    const ownReleases = own.filter((item) => item.kind === "release")
    const ownSustainings = own.filter((item) => item.kind !== "release")
    return (
      <Card key={group}>
        <CardHeader className="p-4 pb-3 sm:p-6 sm:pb-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <CardTitle className="flex items-center gap-2 text-lg">
              {title}
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-bold ${
                  count > 0 ? "bg-indigo-100 text-indigo-700" : "bg-gray-100 text-gray-500"
                }`}
              >
                {count}
              </span>
            </CardTitle>
            {count > 0 ? (
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" className="h-11 sm:h-10" onClick={() => print(group)}>
                  <Printer className="mr-2 h-4 w-4" />
                  Print
                </Button>
                <Button type="button" variant="outline" className="h-11 sm:h-10" onClick={() => void copy(group)}>
                  {copiedGroup === group ? <Check className="mr-2 h-4 w-4" /> : <Copy className="mr-2 h-4 w-4" />}
                  {copiedGroup === group ? "Copied" : "Copy text"}
                </Button>
                <a href={href} className={buttonVariants({ variant: "outline", className: "h-11 sm:h-10" })}>
                  <Mail className="mr-2 h-4 w-4" />
                  Email
                </a>
              </div>
            ) : null}
          </div>
          {count > 0 && href.length > 1800 ? (
            <p className="text-xs text-gray-500">
              This sheet is long. If your mail program leaves part of it out, use Copy text and paste it into the email.
            </p>
          ) : null}
        </CardHeader>
        <CardContent className="p-4 pt-0 sm:p-6 sm:pt-0">
          {group === STAKE_GROUP ? (
            <p className="mb-3 text-xs text-gray-600">
              Stake callings are normally sustained in stake conference. When someone needs to begin serving before the
              next conference, the sustaining is presented in each ward&apos;s sacrament meeting by a member of the stake
              presidency or high council (notes to the Chart of Callings, General Handbook 30.8).
            </p>
          ) : null}
          {own.length === 0 && shared.length === 0 ? (
            <p className="py-2 text-sm text-gray-500">
              Nothing to present {group === STAKE_GROUP ? "for the stake" : `in the ${title}`} this Sunday.
            </p>
          ) : (
            <div className="space-y-4">
              {shared.length > 0 ? (
                <div>
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
                    Stake business (change it under Stake)
                  </h3>
                  <ul className="space-y-2">{shared.map((item) => renderItem(item, false))}</ul>
                </div>
              ) : null}
              {ownReleases.length > 0 ? (
                <div>
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Releases</h3>
                  <ul className="space-y-2">{ownReleases.map((item) => renderItem(item, true))}</ul>
                </div>
              ) : null}
              {ownSustainings.length > 0 ? (
                <div>
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Sustainings</h3>
                  <ul className="space-y-2">{ownSustainings.map((item) => renderItem(item, true))}</ul>
                </div>
              ) : null}
              {own.length === 0 ? (
                <p className="text-sm text-gray-500">Nothing else to present in the {title} this Sunday.</p>
              ) : null}
            </div>
          )}
        </CardContent>
      </Card>
    )
  }

  return (
    <>
      {/* A fixed stylesheet written above; set as raw text so the selectors are not escaped. */}
      <style dangerouslySetInnerHTML={{ __html: PRINT_CSS }} />

      <div className="business-sheet-screen p-4 sm:p-6">
        <div className="mb-6">
          <Link
            href="/modules/leadership"
            className="tap-target mb-1 inline-flex items-center text-sm text-indigo-600 hover:underline"
          >
            <ArrowLeft className="mr-1 h-4 w-4" />
            Back to Calling Tracker
          </Link>
          <h1 className="text-2xl font-bold text-gray-900 sm:text-3xl">Sunday business sheet</h1>
          <p className="mt-1 text-sm text-gray-600 sm:text-base">
            Releases and sustainings that are ready to be presented in sacrament meeting, ward by ward, written out to
            read aloud. They come from the &ldquo;Ward / Stake Sustained&rdquo; list on the calling tracker.
          </p>
        </div>

        {loadFailed ? (
          <div className="mb-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            The calling tracker could not be read just now, so this sheet may be incomplete. Check your connection and
            reload the page.
          </div>
        ) : null}

        <Card className="mb-5">
          <CardContent className="space-y-4 p-4 sm:p-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
              <label className="block min-w-0">
                <span className="mb-1 block text-sm font-medium text-gray-700">Sunday</span>
                <select
                  value={sunday}
                  onChange={(e) => setSunday(e.target.value)}
                  className="min-h-[44px] w-full rounded-md border border-gray-300 bg-white px-3 text-base text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 sm:w-auto sm:text-sm"
                >
                  {sundays.map((iso) => (
                    <option key={iso} value={iso}>
                      {formatSunday(iso)}
                    </option>
                  ))}
                </select>
              </label>
              <Link
                href="/modules/leadership"
                className={buttonVariants({ variant: "outline", className: "h-11 self-start sm:h-10 sm:self-auto" })}
              >
                Record sustainings on the tracker
              </Link>
            </div>
            <label className="flex min-h-[44px] cursor-pointer items-start gap-3">
              <input
                type="checkbox"
                checked={stakeInWards}
                onChange={(e) => setStakeInWards(e.target.checked)}
                className="mt-0.5 h-5 w-5 shrink-0 rounded border-gray-300 text-indigo-600"
              />
              <span className="text-sm text-gray-700">
                Add stake business to every ward&apos;s sheet
                <span className="block text-xs text-gray-500">
                  Use this when stake callings are being presented in sacrament meetings rather than in stake conference.
                </span>
              </span>
            </label>
            <div className="space-y-1 border-t pt-3 text-xs text-gray-600">
              <p>
                Wording follows the General Handbook:{" "}
                <a
                  href={HANDBOOK_CALLINGS_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center text-indigo-600 hover:underline"
                >
                  30.3 Sustaining Members in Callings and 30.6 Releasing Members from Callings
                  <ExternalLink className="ml-1 h-3 w-3" />
                </a>
                , and for ordinations{" "}
                <a
                  href={HANDBOOK_ORDINANCES_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center text-indigo-600 hover:underline"
                >
                  18.10.3
                  <ExternalLink className="ml-1 h-3 w-3" />
                </a>
                . Releases are announced first. The Handbook says a leader &ldquo;may use wording like&rdquo; this, so
                adapt it as needed.
              </p>
              <p>
                Uncheck anything that has already been presented or should wait. Changes on this page affect only what
                you print, copy or email; they are not saved, and nothing here changes the tracker.
              </p>
              <p>
                These names are confidential until they are presented. Send a sheet only to the person who will present
                it.
              </p>
            </div>
          </CardContent>
        </Card>

        <div className="space-y-4">
          {showStakeGroup ? renderGroup(STAKE_GROUP) : null}
          {wards.map((ward) => renderGroup(ward))}
        </div>

        {sheet.notPresented.length > 0 ? (
          <div className="mt-5 rounded-lg border border-gray-200 bg-white px-4 py-3 text-sm text-gray-700">
            <p className="font-medium text-gray-900">Not on these sheets</p>
            <p className="mt-1 text-xs text-gray-600">
              Assignments are not presented for a sustaining vote, so these cards from the same tracker list are left
              off:
            </p>
            <ul className="mt-2 list-disc space-y-0.5 pl-5 text-sm">
              {sheet.notPresented.map((entry) => (
                <li key={entry.id}>
                  {entry.personName}
                  {entry.position ? `, ${entry.position}` : ""}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>

      <div className="business-sheet-print">
        {printGroup ? <PrintSheet sheet={sheetFor(printGroup)} sunday={sunday} stakeName={stakeName} /> : null}
      </div>
    </>
  )
}
