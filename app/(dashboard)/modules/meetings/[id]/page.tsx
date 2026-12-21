"use client"

import { useState, useEffect, useCallback, useRef } from "react"
import { useParams, useRouter, useSearchParams } from "next/navigation"
import { createClient } from "@/lib/supabase/client"
import { ensureRealtimeAuth } from "@/lib/supabase/realtime-auth"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { AutosaveBadge } from "@/components/ui/autosave-badge"
import { useAutosave } from "@/lib/hooks/use-autosave"
import Link from "next/link"
import {
  ArrowLeft, Plus, Trash2, Clock, FileText, ListOrdered,
  User, MapPin, ChevronDown, ChevronUp, Music,
  BookOpen, CheckCircle2, Users, MessageSquare, CalendarDays, ClipboardList,
  RefreshCw, Radio,
} from "lucide-react"
import {
  getFieldTypeForTitle, getSubItemPlaceholder, getTemplateForMeetingType,
  isCouncilMeetingType, isPreReadSection, MEMBER_NEEDS_PRIVACY_HINT,
  type AgendaFieldType,
} from "@/lib/meetings/agenda-field-config"
import { BeforeTheMeeting } from "@/components/meetings/before-the-meeting"
import { AssignmentList } from "@/components/assignments/assignment-list"
import { useTableAvailable } from "@/lib/live/use-table-available"
import { useCurrentPerson } from "@/lib/people/use-current-person"
import { findPersonByName } from "@/lib/people/name-match"
import { meetingSeriesKey } from "@/lib/assignments/assignments"
import { canManageStakeMeetings } from "@/lib/meetings/meeting-permissions"
import { useAgendaPeople } from "@/lib/meetings/use-agenda-people"
import {
  assignOpeningRotation,
  isRotatingOpeningTitle,
  pickNextInRotation,
  rotationPoolForMeeting,
  type RotationHistoryEntry,
} from "@/lib/meetings/opening-rotation"
import {
  findCurriculumSegment,
  nextCurriculumSegment,
  segmentTopicText,
  usesHandbookCurriculum,
} from "@/lib/meetings/handbook-training-curriculum"
import { setAgendaReturn } from "@/lib/navigation/agenda-return"
import { AgendaPager, pagerDateLabel } from "@/components/meetings/agenda-pager"
import { CollaborativeTextarea } from "@/components/collab/collaborative-textarea"
import { CollaborativeInput } from "@/components/collab/collaborative-input"
import { meetingCollabRoom, useSupabaseYDoc } from "@/lib/collab/use-supabase-y-doc"
import { applyTextChange } from "@/lib/collab/apply-text-change"

interface Meeting {
  id: string
  title: string
  meeting_type: string
  scheduled_date: string
  end_date?: string | null
  location?: string | null
  description?: string | null
  recurrence_type?: string | null
  source_type?: string | null
  color?: string | null
  presiding?: string | null
  conducting?: string | null
}

interface AgendaItem {
  id: string
  meeting_id: string
  item_order: number
  title: string
  description?: string | null
  assigned_to?: string | null
  presenter?: string | null
  duration_minutes?: number | null
  notes?: string | null
}

interface Minutes {
  id: string
  meeting_id: string
  content: string
  created_by: string
  created_at: string
  updated_at: string
}

type Tab = "details" | "agenda" | "minutes"

const inputClass = "w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm bg-white text-gray-900 focus:outline-none focus:ring-indigo-500 focus:border-indigo-500"

const MINISTERING_TYPES = new Set([
  "bishopric_ministering", "eq_ministering", "rs_ministering", "thursday_ministering",
])

const NO_AGENDA_TYPES = new Set([
  "general_conference",
])

const ASSIGNMENT_TYPES = new Set([
  "ward_visit", "teaching",
])

type SimpleMeetingMode = "ministering" | "no_agenda" | "assignments" | null

function getSimpleMode(meetingType: string | undefined): SimpleMeetingMode {
  if (!meetingType) return null
  const mt = meetingType.toLowerCase()
  if (MINISTERING_TYPES.has(mt) || mt.includes("ministering")) return "ministering"
  if (NO_AGENDA_TYPES.has(mt)) return "no_agenda"
  if (ASSIGNMENT_TYPES.has(mt)) return "assignments"
  return null
}

const FIELD_ICONS: Partial<Record<AgendaFieldType, typeof User>> = {
  person: User,
  hymn: Music,
  trainer: BookOpen,
  sub_items: ListOrdered,
  calendar: CalendarDays,
  action_items: ClipboardList,
  agenda_submissions: FileText,
  callings_link: Users,
  notes: MessageSquare,
  person_notes: User,
}

const ACTION_ITEM_STATUSES = ["Assigned", "In Progress", "Completed"] as const

/** Calendar rows are stored one-per-line in `description`, with the three
 *  columns tab-separated: `date<TAB>time<TAB>event`. Tabs can't be typed into
 *  the inputs, so they're a safe delimiter and no schema change is needed. */
const CALENDAR_COL_SEP = "\t"
interface CalendarRow {
  date: string
  time: string
  event: string
}
function parseCalendarRows(raw: string | null | undefined): CalendarRow[] {
  if (!raw) return []
  return raw.split("\n").map((line) => {
    const parts = line.split(CALENDAR_COL_SEP)
    // Legacy free-text rows (no tabs) fall into the event column.
    if (parts.length === 1) return { date: "", time: "", event: parts[0] }
    return { date: parts[0] ?? "", time: parts[1] ?? "", event: parts[2] ?? "" }
  })
}
function serializeCalendarRows(rows: CalendarRow[]): string {
  return rows
    .map((r) => [r.date, r.time, r.event].join(CALENDAR_COL_SEP))
    .join("\n")
}

/** Action-item rows are stored one-per-line in `description`, tab-separated as
 *  `assignment<TAB>assignedTo<TAB>status`. Same delimiter rationale as calendar. */
interface ActionRow {
  assignment: string
  assignedTo: string
  status: string
}
function parseActionRows(raw: string | null | undefined): ActionRow[] {
  if (!raw) return []
  return raw.split("\n").map((line) => {
    const parts = line.split(CALENDAR_COL_SEP)
    // Legacy free-text rows (no tabs) fall into the assignment column.
    if (parts.length === 1) return { assignment: parts[0], assignedTo: "", status: "" }
    return { assignment: parts[0] ?? "", assignedTo: parts[1] ?? "", status: parts[2] ?? "" }
  })
}
function serializeActionRows(rows: ActionRow[]): string {
  return rows
    .map((r) => [r.assignment, r.assignedTo, r.status].join(CALENDAR_COL_SEP))
    .join("\n")
}

/** Submitted agenda rows: `agendaItem<TAB>submittedBy` per line in `description`. */
interface SubmissionRow {
  agendaItem: string
  submittedBy: string
}
function escapeSubmissionField(value: string): string {
  return value.replace(/\r\n/g, "\n").replace(/\n/g, "\\n").replace(/\t/g, "\\t")
}
function unescapeSubmissionField(value: string): string {
  return value.replace(/\\n/g, "\n").replace(/\\t/g, "\t")
}
function parseSubmissionRows(raw: string | null | undefined): SubmissionRow[] {
  if (!raw) return []
  return raw.split("\n").map((line) => {
    const parts = line.split(CALENDAR_COL_SEP)
    if (parts.length === 1) {
      return { agendaItem: unescapeSubmissionField(parts[0]), submittedBy: "" }
    }
    return {
      agendaItem: unescapeSubmissionField(parts[0] ?? ""),
      submittedBy: unescapeSubmissionField(parts[1] ?? ""),
    }
  })
}
function serializeSubmissionRows(rows: SubmissionRow[]): string {
  return rows
    .map((r) =>
      [escapeSubmissionField(r.agendaItem), escapeSubmissionField(r.submittedBy)].join(CALENDAR_COL_SEP)
    )
    .join("\n")
}
function submissionTextareaRows(text: string): number {
  const lines = text.split("\n").length
  return Math.max(3, Math.min(lines + 1, 20))
}

function isWardAndMemberNeedsTitle(title: string): boolean {
  const lower = title.toLowerCase()
  return lower.includes("ward") && lower.includes("member") && lower.includes("need")
}

function isAddAgendaItemTitle(title: string): boolean {
  return title.toLowerCase().includes("add agenda item")
}

function isNotesColumnError(err: unknown): boolean {
  const msg =
    err && typeof err === "object" && "message" in err
      ? String((err as { message: unknown }).message)
      : String(err ?? "")
  return /notes['"]?\s+column|column\s+['"]?notes/i.test(msg)
}

function fieldIcon(ft: AgendaFieldType) {
  const Icon = FIELD_ICONS[ft]
  return Icon ? <Icon className="h-3.5 w-3.5 text-gray-400 shrink-0" /> : null
}

/** Per-section meeting notes — skip on prayers and vision/goal headers. */
function shouldShowItemNotes(title: string, meetingType?: string): boolean {
  const lower = title.toLowerCase()
  const ft = getFieldTypeForTitle(title, meetingType)
  if (ft === "person" && lower.includes("prayer")) return false
  if (ft === "readonly") return false
  if (lower.includes("stake vision") || lower.includes("goal review")) return false
  if (lower.includes("vision / goal") || lower.includes("vision/goal")) return false
  return true
}

/** Template hint text — skip on vision/goal so it isn't stacked under the title. */
function shouldShowSectionHint(title: string, meetingType?: string): boolean {
  const lower = title.toLowerCase()
  if (lower.includes("stake vision") || lower.includes("goal review")) return false
  if (lower.includes("vision / goal") || lower.includes("vision/goal")) return false
  if (getFieldTypeForTitle(title, meetingType) === "readonly") return false
  return true
}

export default function MeetingDetailPage() {
  // Key by meeting id so pager navigation ([id] → [id]) remounts with clean state.
  const params = useParams()
  return <MeetingDetailPageInner key={String(params.id)} />
}

function MeetingDetailPageInner() {
  const params = useParams()
  const router = useRouter()
  const searchParams = useSearchParams()
  const meetingId = params.id as string
  const initialTab = (searchParams.get("tab") as Tab) || "details"

  const [meeting, setMeeting] = useState<Meeting | null>(null)
  const [agendaItems, setAgendaItems] = useState<AgendaItem[]>([])
  const [minutes, setMinutes] = useState<Minutes | null>(null)
  const [activeTab, setActiveTab] = useState<Tab>(initialTab)
  const [loading, setLoading] = useState(true)

  // Pending agenda edits keyed by item id. Mirrored to localStorage so a
  // failed save (or a refresh / crash) does not lose what the user typed.
  const editingItemsStorageKey = `stake-app:meeting-edits:${meetingId}`
  const [editingItems, setEditingItems] = useState<Record<string, Partial<AgendaItem>>>(() => {
    if (typeof window === "undefined") return {}
    try {
      const raw = window.localStorage.getItem(`stake-app:meeting-edits:${meetingId}`)
      return raw ? (JSON.parse(raw) as Record<string, Partial<AgendaItem>>) : {}
    } catch {
      return {}
    }
  })
  const [subItemInputs, setSubItemInputs] = useState<Record<string, string>>({})

  useEffect(() => {
    if (typeof window === "undefined") return
    try {
      if (Object.keys(editingItems).length === 0) {
        window.localStorage.removeItem(editingItemsStorageKey)
      } else {
        window.localStorage.setItem(editingItemsStorageKey, JSON.stringify(editingItems))
      }
    } catch {
      // Quota exceeded or storage disabled — fall back to in-memory only.
    }
  }, [editingItems, editingItemsStorageKey])

  const [newAgendaTitle, setNewAgendaTitle] = useState("")
  const [newAgendaAssigned, setNewAgendaAssigned] = useState("")
  const [newAgendaDuration, setNewAgendaDuration] = useState("")
  const [newAgendaDesc, setNewAgendaDesc] = useState("")

  const [minutesContent, setMinutesContent] = useState("")

  const [userMeetingRole, setUserMeetingRole] = useState<string | null>(null)
  const meetingWriteAllowed = canManageStakeMeetings(userMeetingRole)
  const [viewer, setViewer] = useState<{ id: string; name: string } | null>(null)
  const [livePeers, setLivePeers] = useState<{ id: string; name: string }[]>([])
  const { people: agendaPeople } = useAgendaPeople()
  // Shared assignment list (one list across meetings). Until its table exists,
  // action items keep working the old way, typed into each agenda.
  const assignmentsAvailable = useTableAvailable("assignments") === true
  const { me: currentPerson, logins: stakeLogins } = useCurrentPerson()
  const [movingLegacyRows, setMovingLegacyRows] = useState(false)
  const [seededTemplateForMeetingId, setSeededTemplateForMeetingId] = useState<string | null>(null)
  const [carryNotice, setCarryNotice] = useState<string | null>(null)
  const [carryingOver, setCarryingOver] = useState(false)
  const [notesColumnMissing, setNotesColumnMissing] = useState(false)
  const notesColumnAvailableRef = useRef<boolean | null>(null)
  const calendarReorderAttempted = useRef<string | null>(null)
  const addAgendaItemAttempted = useRef<string | null>(null)
  const visitDirtyRef = useRef(false)
  const minutesContentRef = useRef("")
  const minutesRef = useRef<Minutes | null>(null)
  const editingItemsRef = useRef(editingItems)
  editingItemsRef.current = editingItems
  const viewerRef = useRef(viewer)
  viewerRef.current = viewer
  const agendaRefreshGen = useRef(0)
  const agendaRefreshInFlight = useRef(false)
  const agendaRefreshQueued = useRef(false)
  const [editRevision, setEditRevision] = useState(0)
  const [liveStatus, setLiveStatus] = useState<"connecting" | "live" | "off">("connecting")
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null)
  const hasAgendaPending = Object.keys(editingItems).length > 0

  const supabase = createClient()
  const supabaseRef = useRef(supabase)
  supabaseRef.current = supabase

  // Previous / next meeting of the same type, for paging through agendas
  // without going back to the calendar.
  const [adjacentMeetings, setAdjacentMeetings] = useState<{
    previous: { id: string; scheduled_date: string } | null
    next: { id: string; scheduled_date: string } | null
  }>({ previous: null, next: null })

  useEffect(() => {
    if (!meeting?.id) return
    let cancelled = false
    ;(async () => {
      const sb = supabaseRef.current
      const [prevRes, nextRes] = await Promise.all([
        sb
          .from("meetings")
          .select("id, scheduled_date")
          .eq("meeting_type", meeting.meeting_type)
          .lt("scheduled_date", meeting.scheduled_date)
          .order("scheduled_date", { ascending: false })
          .limit(1)
          .maybeSingle(),
        sb
          .from("meetings")
          .select("id, scheduled_date")
          .eq("meeting_type", meeting.meeting_type)
          .gt("scheduled_date", meeting.scheduled_date)
          .order("scheduled_date", { ascending: true })
          .limit(1)
          .maybeSingle(),
      ])
      if (cancelled) return
      setAdjacentMeetings({
        previous: (prevRes.data as { id: string; scheduled_date: string } | null) ?? null,
        next: (nextRes.data as { id: string; scheduled_date: string } | null) ?? null,
      })
    })()
    return () => {
      cancelled = true
    }
  }, [meeting?.id, meeting?.meeting_type, meeting?.scheduled_date])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser()
      if (!user) {
        if (!cancelled) {
          setUserMeetingRole(null)
          setViewer(null)
        }
        return
      }
      const { data } = await supabase
        .from("users")
        .select("role, full_name")
        .eq("id", user.id)
        .maybeSingle()
      if (cancelled) return
      setUserMeetingRole(data?.role ?? null)
      const name =
        (typeof data?.full_name === "string" && data.full_name.trim()) ||
        user.email?.split("@")[0] ||
        "Someone"
      setViewer({ id: user.id, name })
    })()
    return () => {
      cancelled = true
    }
  }, [supabase])

  // Free Docs-level text collab (Yjs + Supabase Realtime, no paid add-on).
  // Wait until initial load finishes so we don't open/close rooms twice.
  const minutesCollab = useSupabaseYDoc({
    room: meetingId ? meetingCollabRoom(meetingId, "minutes") : null,
    supabase,
    userName: viewer?.name,
    enabled: Boolean(meetingId) && !loading,
  })
  const agendaCollab = useSupabaseYDoc({
    room: meetingId ? meetingCollabRoom(meetingId, "agenda") : null,
    supabase,
    userName: viewer?.name,
    enabled: Boolean(meetingId) && !loading,
  })
  const minutesYText = minutesCollab.doc?.getText("content") ?? null
  const minutesYDocRef = useRef(minutesCollab.doc)
  minutesYDocRef.current = minutesCollab.doc
  const agendaYDocRef = useRef(agendaCollab.doc)
  agendaYDocRef.current = agendaCollab.doc
  const [agendaYTick, setAgendaYTick] = useState(0)

  useEffect(() => {
    const doc = agendaCollab.doc
    if (!doc) return
    const bump = () => setAgendaYTick((n) => n + 1)
    doc.on("update", bump)
    return () => {
      doc.off("update", bump)
    }
  }, [agendaCollab.doc])

  const ySeededKeysRef = useRef<Set<string>>(new Set())
  useEffect(() => {
    const doc = agendaCollab.doc
    if (!doc || !agendaCollab.ready) return
    doc.transact(() => {
      for (const item of agendaItems) {
        for (const field of ["assigned_to", "presenter", "description"] as const) {
          const key = `${item.id}:${field}`
          if (ySeededKeysRef.current.has(key)) continue
          ySeededKeysRef.current.add(key)
          const t = doc.getText(key)
          if (t.length > 0) continue
          const overlay = editingItemsRef.current[item.id] as Partial<AgendaItem> | undefined
          const seed = String(overlay?.[field] ?? item[field] ?? "")
          if (seed) t.insert(0, seed)
        }
      }
    })
  }, [agendaCollab.doc, agendaCollab.ready, agendaItems])

  useEffect(() => { loadAll() }, [meetingId]) // eslint-disable-line react-hooks/exhaustive-deps

  const loadAll = async () => {
    setLoading(true)
    await Promise.all([loadMeeting(), loadAgenda(), loadMinutes()])
    setLoading(false)
  }

  const loadMeeting = async () => {
    const { data } = await supabase.from("meetings").select("*").eq("id", meetingId).single()
    if (data) setMeeting(data)
  }

  const loadAgenda = async () => {
    const { data } = await supabase.from("meeting_agendas").select("*").eq("meeting_id", meetingId).order("item_order", { ascending: true })
    setAgendaItems(data || [])
  }

  /**
   * Soft agenda refresh for realtime: adopt remote rows/order while keeping
   * local pending field overlays (getEditValue) so others’ edits stream in
   * while you type elsewhere — closer to Docs than freezing the whole agenda.
   */
  const refreshAgendaFromServer = useCallback(async () => {
    if (agendaRefreshInFlight.current) {
      agendaRefreshQueued.current = true
      return
    }
    agendaRefreshInFlight.current = true
    const gen = ++agendaRefreshGen.current
    try {
      const sb = supabaseRef.current
      const { data, error } = await sb
        .from("meeting_agendas")
        .select("*")
        .eq("meeting_id", meetingId)
        .order("item_order", { ascending: true })
      if (error) throw error
      if (gen !== agendaRefreshGen.current) return

      const items = (data || []) as AgendaItem[]
      setAgendaItems(items)
      setLastSyncedAt(new Date())

      const ydoc = agendaYDocRef.current
      if (ydoc) {
        ydoc.transact(() => {
          for (const item of items) {
            const overlay = editingItemsRef.current[item.id] || {}
            for (const field of ["assigned_to", "presenter", "description", "notes"] as const) {
              if (field in overlay) continue
              const key = field === "notes" ? `notes:${item.id}` : `${item.id}:${field}`
              const t = ydoc.getText(key)
              const remote = String(item[field] ?? "")
              if (t.length === 0 && remote) t.insert(0, remote)
            }
          }
        }, "remote")
      }

      // Drop overlays for deleted rows; clear fields that already match remote
      // (our save echoed back, or we typed the same value someone else saved).
      setEditingItems((prev) => {
        const remoteById = new Map(items.map((it) => [it.id, it]))
        let changed = false
        const next: Record<string, Partial<AgendaItem>> = {}
        for (const [id, edits] of Object.entries(prev)) {
          const remote = remoteById.get(id)
          if (!remote) {
            changed = true
            continue
          }
          const remaining: Record<string, unknown> = {}
          for (const [field, val] of Object.entries(edits)) {
            const remoteVal = (remote as unknown as Record<string, unknown>)[field]
            const normalizedLocal = val === "" ? null : val
            const normalizedRemote = remoteVal === "" ? null : remoteVal
            if (normalizedLocal === normalizedRemote) {
              changed = true
              continue
            }
            remaining[field] = val
          }
          if (Object.keys(remaining).length > 0) {
            if (Object.keys(remaining).length !== Object.keys(edits).length) changed = true
            next[id] = remaining as Partial<AgendaItem>
          } else {
            changed = true
          }
        }
        return changed ? next : prev
      })
    } catch (err) {
      console.error("[meeting-live] agenda refresh failed", err)
    } finally {
      agendaRefreshInFlight.current = false
      if (agendaRefreshQueued.current) {
        agendaRefreshQueued.current = false
        void refreshAgendaFromServer()
      }
    }
  }, [meetingId])

  const refreshMeetingFromServer = useCallback(async () => {
    const sb = supabaseRef.current
    const { data } = await sb.from("meetings").select("*").eq("id", meetingId).single()
    if (data) setMeeting(data as Meeting)
  }, [meetingId])

  const refreshMinutesFromServer = useCallback(async () => {
    const sb = supabaseRef.current
    const { data } = await sb
      .from("meeting_minutes")
      .select("*")
      .eq("meeting_id", meetingId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle()
    const row = (data as Minutes | null) ?? null
    const prevContent = minutesRef.current?.content ?? ""
    const localContent = minutesContentRef.current
    setMinutes(row)
    minutesRef.current = row
    // When Yjs owns the minutes editor, don't clobber local CRDT text from REST.
    if (minutesYDocRef.current) return
    if (localContent === prevContent) {
      const nextContent = row?.content ?? ""
      setMinutesContent(nextContent)
      minutesContentRef.current = nextContent
    }
  }, [meetingId])

  // Live sync while meeting together: Realtime (with auth) + presence + poll fallback.
  useEffect(() => {
    if (!meetingId) return
    const sb = supabaseRef.current
    let cancelled = false
    let agendaTimer: ReturnType<typeof setTimeout> | null = null
    let meetingTimer: ReturnType<typeof setTimeout> | null = null
    let minutesTimer: ReturnType<typeof setTimeout> | null = null
    let pollTimer: ReturnType<typeof setInterval> | null = null
    let channel: ReturnType<typeof sb.channel> | null = null

    const scheduleAgenda = () => {
      if (agendaTimer) clearTimeout(agendaTimer)
      agendaTimer = setTimeout(() => {
        if (!cancelled) void refreshAgendaFromServer()
      }, 50)
    }
    const scheduleMeeting = () => {
      if (meetingTimer) clearTimeout(meetingTimer)
      meetingTimer = setTimeout(() => {
        if (!cancelled) void refreshMeetingFromServer()
      }, 50)
    }
    const scheduleMinutes = () => {
      if (minutesTimer) clearTimeout(minutesTimer)
      minutesTimer = setTimeout(() => {
        if (!cancelled) void refreshMinutesFromServer()
      }, 50)
    }

    const pollAll = () => {
      if (cancelled) return
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return
      // Soft-merge keeps local dirty fields; always poll so others’ rows stream in.
      void refreshAgendaFromServer()
      void refreshMeetingFromServer()
      void refreshMinutesFromServer()
    }

    const syncPresence = () => {
      if (!channel || cancelled) return
      const state = channel.presenceState<{ user_id?: string; name?: string }>()
      const byId = new Map<string, string>()
      for (const metas of Object.values(state)) {
        for (const meta of metas) {
          const id = typeof meta.user_id === "string" ? meta.user_id : ""
          if (!id) continue
          const name =
            typeof meta.name === "string" && meta.name.trim() ? meta.name.trim() : "Someone"
          byId.set(id, name)
        }
      }
      const me = viewerRef.current?.id
      const peers = [...byId.entries()]
        .filter(([id]) => id !== me)
        .map(([id, name]) => ({ id, name }))
        .sort((a, b) => a.name.localeCompare(b.name))
      setLivePeers(peers)
    }

    const trackPresence = async () => {
      if (!channel || cancelled) return
      const me = viewerRef.current
      const {
        data: { session },
      } = await sb.auth.getSession()
      const presenceKey = me?.id || session?.user?.id || `anon-${meetingId}`
      try {
        await channel.track({
          user_id: me?.id || presenceKey,
          name: me?.name || "Someone",
          online_at: new Date().toISOString(),
        })
      } catch {
        // Presence is best-effort; agenda sync still works without it.
      }
    }

    ;(async () => {
      setLiveStatus("connecting")
      // Realtime websocket needs the JWT explicitly — otherwise RLS silently
      // drops postgres_changes events even when REST queries work.
      await ensureRealtimeAuth(sb)
      const { data: sessionData } = await sb.auth.getSession()
      if (cancelled) return

      const presenceKey =
        viewerRef.current?.id || sessionData.session?.user?.id || `anon-${meetingId}`

      channel = sb
        .channel(`meeting-live-${meetingId}`, {
          config: { presence: { key: presenceKey } },
        })
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "meeting_agendas",
            filter: `meeting_id=eq.${meetingId}`,
          },
          (payload) => {
            const row = payload.new as AgendaItem | null
            if (payload.eventType === "DELETE" || !row?.id) {
              scheduleAgenda()
              return
            }
            setAgendaItems((prev) => {
              const exists = prev.some((it) => it.id === row.id)
              const next = exists
                ? prev.map((it) => (it.id === row.id ? { ...it, ...row } : it))
                : [...prev, row]
              return next.slice().sort((a, b) => a.item_order - b.item_order)
            })
            setLastSyncedAt(new Date())
            scheduleAgenda()
          }
        )
        .on(
          "postgres_changes",
          {
            event: "UPDATE",
            schema: "public",
            table: "meetings",
            filter: `id=eq.${meetingId}`,
          },
          () => scheduleMeeting()
        )
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "meeting_minutes",
            filter: `meeting_id=eq.${meetingId}`,
          },
          () => scheduleMinutes()
        )
        .on("presence", { event: "sync" }, syncPresence)
        .on("presence", { event: "join" }, syncPresence)
        .on("presence", { event: "leave" }, syncPresence)
        .subscribe(async (status) => {
          if (cancelled) return
          if (status === "SUBSCRIBED") {
            setLiveStatus("live")
            await trackPresence()
            // Catch up immediately on connect (don't wait for first poll).
            pollAll()
          } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
            setLiveStatus("off")
          }
        })

      // Backup poll — Realtime is primary; this covers missed events.
      pollTimer = setInterval(pollAll, 1200)
    })()

    const onAuth = (event: string) => {
      if (event === "TOKEN_REFRESHED" || event === "SIGNED_IN") {
        void ensureRealtimeAuth(sb)
      }
    }
    const { data: authSub } = sb.auth.onAuthStateChange(onAuth)

    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void ensureRealtimeAuth(sb)
        void trackPresence()
        pollAll()
      }
    }
    const onOnline = () => {
      void ensureRealtimeAuth(sb).then(() => {
        pollAll()
        void trackPresence()
      })
    }

    document.addEventListener("visibilitychange", onVisible)
    window.addEventListener("online", onOnline)

    return () => {
      cancelled = true
      setLivePeers([])
      if (agendaTimer) clearTimeout(agendaTimer)
      if (meetingTimer) clearTimeout(meetingTimer)
      if (minutesTimer) clearTimeout(minutesTimer)
      if (pollTimer) clearInterval(pollTimer)
      authSub.subscription.unsubscribe()
      document.removeEventListener("visibilitychange", onVisible)
      window.removeEventListener("online", onOnline)
      if (channel) void sb.removeChannel(channel)
    }
  }, [
    meetingId,
    refreshAgendaFromServer,
    refreshMeetingFromServer,
    refreshMinutesFromServer,
  ])

  /** Older seeded agendas put calendar fourth; handbook order expects it first. */
  const ensureCalendarReviewFirst = useCallback(
    async (items: AgendaItem[], meetingType: string) => {
      if (items.length < 2) return
      const calIdx = items.findIndex(
        (it) => getFieldTypeForTitle(it.title, meetingType) === "calendar"
      )
      if (calIdx <= 0) return

      const reordered = [...items]
      const [calItem] = reordered.splice(calIdx, 1)
      reordered.unshift(calItem)

      const results = await Promise.all(
        reordered.map((item, idx) =>
          supabase.from("meeting_agendas").update({ item_order: idx + 1 }).eq("id", item.id)
        )
      )
      const err = results.find((r) => r.error)?.error
      if (err) {
        console.error("Could not move Calendar Review to item 1:", err)
        return
      }
      await loadAgenda()
    },
    [meetingId, supabase] // eslint-disable-line react-hooks/exhaustive-deps
  )

  useEffect(() => {
    calendarReorderAttempted.current = null
    addAgendaItemAttempted.current = null
    notesColumnAvailableRef.current = null
    setNotesColumnMissing(false)
  }, [meetingId])

  useEffect(() => {
    if (loading) return
    if (!meeting) return
    if (!meetingWriteAllowed) return
    if (agendaItems.length < 2) return
    if (calendarReorderAttempted.current === meetingId) return

    const calIdx = agendaItems.findIndex(
      (it) => getFieldTypeForTitle(it.title, meeting.meeting_type) === "calendar"
    )
    if (calIdx <= 0) {
      calendarReorderAttempted.current = meetingId
      return
    }

    calendarReorderAttempted.current = meetingId
    void ensureCalendarReviewFirst(agendaItems, meeting.meeting_type)
  }, [
    loading,
    meeting?.id,
    meeting?.meeting_type,
    agendaItems,
    meetingWriteAllowed,
    meetingId,
    ensureCalendarReviewFirst,
  ])

  /** Insert “Add Agenda Item” immediately after “Ward and Member Needs” when missing. */
  const ensureAddAgendaItemSection = useCallback(
    async (items: AgendaItem[]) => {
      const wardIdx = items.findIndex((it) => isWardAndMemberNeedsTitle(it.title))
      if (wardIdx === -1) return
      if (items.some((it) => isAddAgendaItemTitle(it.title))) return

      const insertOrder = items[wardIdx].item_order + 1
      const toShift = items.filter((it) => it.item_order >= insertOrder)
      const shiftResults = await Promise.all(
        toShift.map((it) =>
          supabase
            .from("meeting_agendas")
            .update({ item_order: it.item_order + 1 })
            .eq("id", it.id)
        )
      )
      const shiftErr = shiftResults.find((r) => r.error)?.error
      if (shiftErr) {
        console.error("Could not shift agenda items for Add Agenda Item:", shiftErr)
        return
      }

      const { error } = await supabase.from("meeting_agendas").insert({
        meeting_id: meetingId,
        title: "Add Agenda Item",
        description: null,
        item_order: insertOrder,
        duration_minutes: 5,
      })
      if (error) {
        console.error("Could not insert Add Agenda Item section:", error)
        return
      }
      await loadAgenda()
    },
    [meetingId, supabase] // eslint-disable-line react-hooks/exhaustive-deps
  )

  useEffect(() => {
    if (loading) return
    if (!meeting) return
    if (!meetingWriteAllowed) return
    if (agendaItems.length === 0) return
    if (addAgendaItemAttempted.current === meetingId) return

    const wardIdx = agendaItems.findIndex((it) => isWardAndMemberNeedsTitle(it.title))
    if (wardIdx === -1) {
      addAgendaItemAttempted.current = meetingId
      return
    }
    if (agendaItems.some((it) => isAddAgendaItemTitle(it.title))) {
      addAgendaItemAttempted.current = meetingId
      return
    }

    addAgendaItemAttempted.current = meetingId
    void ensureAddAgendaItemSection(agendaItems)
  }, [
    loading,
    meeting?.id,
    agendaItems,
    meetingWriteAllowed,
    meetingId,
    ensureAddAgendaItemSection,
  ])

  const loadMinutes = async () => {
    const { data } = await supabase
      .from("meeting_minutes")
      .select("*")
      .eq("meeting_id", meetingId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle()
    if (data) {
      setMinutes(data)
      minutesRef.current = data
      setMinutesContent(data.content || "")
      minutesContentRef.current = data.content || ""
    } else {
      setMinutes(null)
      minutesRef.current = null
    }
  }

  /**
   * Insert the handbook template's items as the meeting's agenda. Used by both
   * the silent auto-seed (on first view) and the explicit "Use template" /
   * "Reset to template" buttons.
   */
  const applyHandbookTemplate = useCallback(
    async (opts: { silent?: boolean } = {}): Promise<boolean> => {
      if (!meeting) return false
      const tmpl = getTemplateForMeetingType(meeting.meeting_type)
      if (!tmpl) return false
      const rows = tmpl.items.map((cfg, idx) => ({
        meeting_id: meetingId,
        item_order: idx + 1,
        title: cfg.title,
        description: null,
        duration_minutes: cfg.duration_minutes ?? null,
      }))
      const { error } = await supabase.from("meeting_agendas").insert(rows)
      if (error) {
        if (!opts.silent) {
          alert("Could not load handbook agenda: " + error.message)
        }
        return false
      }
      await loadAgenda()
      return true
    },
    [meeting, meetingId, supabase] // loadAgenda is stable enough; intentionally narrow deps
  )

  /**
   * Backfill: meetings scheduled before in-app templates existed have no agenda
   * rows. On first view by a user with write permission, seed the agenda from
   * the handbook template so clicking a calendar event opens a usable agenda.
   */
  useEffect(() => {
    if (loading) return
    if (!meeting) return
    if (seededTemplateForMeetingId === meetingId) return
    if (agendaItems.length > 0) return
    if (!meetingWriteAllowed) return
    if (!getTemplateForMeetingType(meeting.meeting_type)) return

    let cancelled = false
    setSeededTemplateForMeetingId(meetingId)
    ;(async () => {
      // Not silent: if RLS or anything else blocks the insert, surface the
      // exact error so we can diagnose instead of leaving the user with an
      // empty agenda and no explanation.
      await applyHandbookTemplate({ silent: false })
      if (cancelled) return
    })()
    return () => {
      cancelled = true
    }
    // Intentionally only re-run when the relevant inputs settle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, meeting?.id, meeting?.meeting_type, agendaItems.length, meetingWriteAllowed, meetingId, seededTemplateForMeetingId])

  const addAgendaItem = async () => {
    if (!newAgendaTitle.trim()) return
    const maxOrder = agendaItems.length > 0 ? Math.max(...agendaItems.map((a) => a.item_order)) : 0
    const { error } = await supabase.from("meeting_agendas").insert({
      meeting_id: meetingId,
      title: newAgendaTitle.trim(),
      description: newAgendaDesc.trim() || null,
      assigned_to: newAgendaAssigned.trim() || null,
      duration_minutes: newAgendaDuration ? parseInt(newAgendaDuration) : null,
      item_order: maxOrder + 1,
    })
    if (error) { alert("Error adding item: " + error.message); return }
    setNewAgendaTitle("")
    setNewAgendaAssigned("")
    setNewAgendaDuration("")
    setNewAgendaDesc("")
    await loadAgenda()
  }

  const deleteAgendaItem = async (id: string) => {
    const { error } = await supabase.from("meeting_agendas").delete().eq("id", id)
    if (error) alert("Error: " + error.message)
    else await loadAgenda()
  }

  /**
   * Replace the current meeting's agenda with a fresh copy from the handbook
   * template. Used when an older template was previously seeded and we want
   * the latest structure to take its place.
   */
  const resetAgendaToTemplate = async () => {
    if (!meeting) return
    if (!getTemplateForMeetingType(meeting.meeting_type)) return
    if (
      agendaItems.length > 0 &&
      !confirm(
        "Replace the current agenda with the handbook template? Any unsaved notes on existing items will be lost."
      )
    ) {
      return
    }

    if (agendaItems.length > 0) {
      const { error: delErr } = await supabase
        .from("meeting_agendas")
        .delete()
        .eq("meeting_id", meetingId)
      if (delErr) {
        alert("Error clearing agenda: " + delErr.message)
        return
      }
    }
    setEditingItems({})
    setSubItemInputs({})
    const ok = await applyHandbookTemplate()
    if (ok) setSeededTemplateForMeetingId(meetingId)
  }

  /**
   * Pull unfinished action items forward from the most recent earlier meeting
   * of the same type into this meeting's action-item section. Saves the weekly
   * busywork of retyping carry-over assignments. Merged rows are staged as
   * edits (so they autosave) and de-duplicated against what's already here.
   */
  const carryOverOpenItems = async () => {
    if (!meeting) return
    setCarryNotice(null)
    setCarryingOver(true)
    try {
      const target = agendaItems.find(
        (it) => getFieldTypeForTitle(it.title, meeting.meeting_type) === "action_items"
      )
      if (!target) {
        setCarryNotice("This agenda has no action-item section to carry into.")
        return
      }

      // Most recent earlier meeting of the same type. RLS already scopes
      // meetings to the current user's stake, so no stake filter is needed.
      const { data: prior } = await supabase
        .from("meetings")
        .select("id, scheduled_date")
        .eq("meeting_type", meeting.meeting_type)
        .lt("scheduled_date", meeting.scheduled_date)
        .order("scheduled_date", { ascending: false })
        .limit(1)
        .maybeSingle()
      if (!prior) {
        setCarryNotice("No earlier meeting of this type was found.")
        return
      }

      const { data: priorItems } = await supabase
        .from("meeting_agendas")
        .select("title, description")
        .eq("meeting_id", prior.id)

      const openRows: ActionRow[] = []
      for (const pi of priorItems ?? []) {
        if (getFieldTypeForTitle(pi.title, meeting.meeting_type) !== "action_items") continue
        for (const row of parseActionRows(pi.description)) {
          if (!row.assignment.trim()) continue
          if (row.status === "Completed") continue
          openRows.push(row)
        }
      }
      if (openRows.length === 0) {
        setCarryNotice("No open action items to carry over from the last meeting.")
        return
      }

      const key = (r: ActionRow) =>
        `${r.assignment.trim().toLowerCase()}|${r.assignedTo.trim().toLowerCase()}`
      const existing = getActionRows(target).filter((r) => r.assignment.trim())
      const seen = new Set(existing.map(key))
      const merged = [...existing]
      let added = 0
      for (const row of openRows) {
        if (seen.has(key(row))) continue
        seen.add(key(row))
        merged.push(row)
        added += 1
      }
      if (added === 0) {
        setCarryNotice("All open items are already on this agenda.")
        return
      }
      writeActionRows(target.id, merged)
      setCarryNotice(`Carried over ${added} open item${added === 1 ? "" : "s"} — review and they’ll save automatically.`)
    } finally {
      setCarryingOver(false)
    }
  }

  /**
   * Fair rotation history: every prior meeting of this type, collecting who
   * already took a prayer or handbook-training assignment (and conducting).
   * Least-recently-served wins so everyone participates over time.
   */
  const loadRotationHistory = async (): Promise<RotationHistoryEntry[]> => {
    if (!meeting) return []
    const { data: priors } = await supabase
      .from("meetings")
      .select("id, scheduled_date, conducting")
      .eq("meeting_type", meeting.meeting_type)
      .lt("scheduled_date", meeting.scheduled_date)
      .order("scheduled_date", { ascending: false })
      .limit(40)
    if (!priors?.length) return []

    const history: RotationHistoryEntry[] = []
    for (const p of priors) {
      const date = (p.scheduled_date as string).slice(0, 10)
      if ((p.conducting as string | null)?.trim()) {
        history.push({ date, name: (p.conducting as string).trim() })
      }
    }
    const ids = priors.map((p) => p.id as string)
    const { data: priorItems } = await supabase
      .from("meeting_agendas")
      .select("meeting_id, title, assigned_to")
      .in("meeting_id", ids)
    const dateById = new Map(priors.map((p) => [p.id as string, (p.scheduled_date as string).slice(0, 10)]))
    for (const item of priorItems ?? []) {
      if (!item.assigned_to?.trim()) continue
      if (!isRotatingOpeningTitle(item.title ?? "")) continue
      history.push({
        date: dateById.get(item.meeting_id as string) ?? "",
        name: item.assigned_to.trim(),
      })
    }
    return history
  }

  /**
   * Most recent handbook-training topic used in a prior meeting of this type,
   * so the section rotation picks up where the council left off.
   */
  const loadLastHandbookTopic = async (): Promise<string | null> => {
    if (!meeting) return null
    const { data: priors } = await supabase
      .from("meetings")
      .select("id, scheduled_date")
      .eq("meeting_type", meeting.meeting_type)
      .lt("scheduled_date", meeting.scheduled_date)
      .order("scheduled_date", { ascending: false })
      .limit(24)
    if (!priors?.length) return null
    const ids = priors.map((p) => p.id as string)
    const { data: priorItems } = await supabase
      .from("meeting_agendas")
      .select("meeting_id, title, description")
      .in("meeting_id", ids)
    const orderById = new Map(priors.map((p, i) => [p.id as string, i]))
    let best: { order: number; topic: string } | null = null
    for (const item of priorItems ?? []) {
      if (getFieldTypeForTitle(item.title ?? "", meeting.meeting_type) !== "trainer") continue
      const topic = (item.description as string | null)?.trim()
      if (!topic || !findCurriculumSegment(topic)) continue
      const order = orderById.get(item.meeting_id as string) ?? Number.MAX_SAFE_INTEGER
      if (!best || order < best.order) best = { order, topic }
    }
    return best?.topic ?? null
  }

  /** Conducting also rotates fairly through the same pool. */
  const rotateConducting = async () => {
    if (!meeting) return
    const pool = rotationPoolForMeeting(meeting.meeting_type, agendaPeople)
    if (pool.length === 0) return
    const history = await loadRotationHistory()
    const already = agendaItems
      .map((it) => (getEditValue(it, "assigned_to") as string) || it.assigned_to || "")
      .filter(Boolean) as string[]
    const pick = pickNextInRotation(pool, history, already)
    if (pick) {
      setConducting(pick)
      const doc = agendaYDocRef.current
      if (doc) applyTextChange(doc.getText("meta:conducting"), pick)
    }
  }

  /**
   * Fill prayer / handbook-training slots (and conducting if blank) from the
   * fair rotation. `force` reassigns every rotating slot; otherwise only empties.
   */
  const fillOpeningRotation = async (items: AgendaItem[], opts: { force?: boolean } = {}) => {
    if (!meeting) return
    const pool = rotationPoolForMeeting(meeting.meeting_type, agendaPeople)
    if (pool.length === 0) return
    const history = await loadRotationHistory()
    // Judge emptiness from live (Yjs) values — Postgres rows may lag what
    // people just typed, and rotation must never overwrite a live assignment.
    const liveText = (it: AgendaItem, field: keyof AgendaItem) =>
      String(getEditValue(it, field) ?? "").trim()
    const rotating = items
      .filter((it) => isRotatingOpeningTitle(it.title))
      .sort((a, b) => a.item_order - b.item_order)
    const currentConducting = (conducting || meeting.conducting || "").trim()
    const titlesToFill = opts.force
      ? rotating.map((it) => it.title)
      : rotating.filter((it) => !liveText(it, "assigned_to")).map((it) => it.title)
    const needsTopicFill =
      usesHandbookCurriculum(meeting.meeting_type) &&
      items.some(
        (it) =>
          getFieldTypeForTitle(it.title, meeting.meeting_type) === "trainer" &&
          !liveText(it, "description")
      )
    if (titlesToFill.length === 0 && !needsTopicFill && (currentConducting || !opts.force)) return

    const alreadyAssigned = opts.force
      ? []
      : [
          ...(currentConducting ? [currentConducting] : []),
          ...rotating.map((it) => liveText(it, "assigned_to")).filter(Boolean),
        ]
    const picks = assignOpeningRotation({
      titles: titlesToFill,
      pool,
      history,
      alreadyAssigned,
    })

    for (const item of rotating) {
      const name = picks[item.title]
      if (!name) continue
      setEditField(item.id, "assigned_to", name)
      await supabase.from("meeting_agendas").update({ assigned_to: name }).eq("id", item.id)
    }

    if (!currentConducting || opts.force) {
      const pick = pickNextInRotation(pool, history, [
        ...alreadyAssigned,
        ...Object.values(picks),
      ])
      if (pick) {
        setConducting(pick)
        const ydoc = agendaYDocRef.current
        if (ydoc) applyTextChange(ydoc.getText("meta:conducting"), pick)
        await supabase.from("meetings").update({ conducting: pick }).eq("id", meetingId)
      }
    }

    // High council / stake council agendas also rotate the handbook-training
    // topic through the stake's curriculum (next section after the last one taught).
    if (usesHandbookCurriculum(meeting.meeting_type)) {
      const trainerItems = items.filter(
        (it) => getFieldTypeForTitle(it.title, meeting.meeting_type) === "trainer"
      )
      for (const trainerItem of trainerItems) {
        const currentTopic = liveText(trainerItem, "description")
        if (currentTopic && !opts.force) continue
        const base = currentTopic || (await loadLastHandbookTopic()) || ""
        const seg = nextCurriculumSegment(base)
        setEditField(trainerItem.id, "description", segmentTopicText(seg))
        await supabase
          .from("meeting_agendas")
          .update({ description: segmentTopicText(seg) })
          .eq("id", trainerItem.id)
      }
    }
    await loadAgenda()
  }

  const [openingsFilledForMeetingId, setOpeningsFilledForMeetingId] = useState<string | null>(null)

  /**
   * Swap an item with its neighbor in the list it is displayed in (the
   * meeting agenda, or the "Before the meeting" sections), so the arrows
   * always move it one visible place.
   */
  const moveAgendaItem = async (group: AgendaItem[], index: number, direction: "up" | "down") => {
    if (direction === "up" && index === 0) return
    if (direction === "down" && index === group.length - 1) return
    const current = group[index]
    const neighbor = group[direction === "up" ? index - 1 : index + 1]
    if (!current || !neighbor) return
    await Promise.all([
      supabase.from("meeting_agendas").update({ item_order: neighbor.item_order }).eq("id", current.id),
      supabase.from("meeting_agendas").update({ item_order: current.item_order }).eq("id", neighbor.id),
    ])
    await loadAgenda()
  }

  // --- Inline editing helpers ---

  const agendaYField = (itemId: string, field: keyof AgendaItem) =>
    field === "notes" ? `notes:${itemId}` : `${itemId}:${String(field)}`

  const getEditValue = (item: AgendaItem, field: keyof AgendaItem) => {
    void agendaYTick
    const doc = agendaYDocRef.current
    if (doc && agendaCollab.ready && (field === "assigned_to" || field === "presenter" || field === "description" || field === "notes")) {
      return doc.getText(agendaYField(item.id, field)).toString()
    }
    const edits = editingItems[item.id]
    if (edits && field in edits) return edits[field] ?? ""
    return item[field] ?? ""
  }

  const setEditField = (itemId: string, field: keyof AgendaItem, value: string | number | null) => {
    const doc = agendaYDocRef.current
    if (
      doc &&
      agendaCollab.ready &&
      typeof value !== "number" &&
      (field === "assigned_to" || field === "presenter" || field === "description" || field === "notes")
    ) {
      applyTextChange(doc.getText(agendaYField(itemId, field)), value ?? "")
    }
    setEditingItems((prev) => {
      if (prev[itemId]?.[field] === value) return prev
      // Bump revision only when the overlay actually changes (avoids save thrash).
      queueMicrotask(() => setEditRevision((n) => n + 1))
      return {
        ...prev,
        [itemId]: { ...prev[itemId], [field]: value },
      }
    })
  }

  /**
   * Persist all pending agenda-item edits in one pass. Driven by the
   * `useAutosave` hook below and also called on unload by that same hook.
   */
  const persistAgendaEdits = useCallback(async () => {
    const snapshot = editingItemsRef.current
    const ids = Object.keys(snapshot)
    if (ids.length === 0) return

    const sb = supabaseRef.current

    const saveBatch = async (includeNotes: boolean) => {
      const saved: Record<string, Partial<AgendaItem>> = {}
      const results = await Promise.all(
        ids.map(async (id) => {
          const edits = snapshot[id]
          if (!edits || Object.keys(edits).length === 0) return null
          const payload: Record<string, unknown> = {}
          const savedEdits: Partial<AgendaItem> = {}
          for (const [key, val] of Object.entries(edits)) {
            if (!includeNotes && key === "notes") continue
            const doc = agendaYDocRef.current
            let live: unknown = val
            if (
              doc &&
              (key === "assigned_to" || key === "presenter" || key === "description" || key === "notes")
            ) {
              const yKey = key === "notes" ? `notes:${id}` : `${id}:${key}`
              live = doc.getText(yKey).toString()
            }
            payload[key] = live === "" ? null : live
            ;(savedEdits as Record<string, unknown>)[key] = live
          }
          if (Object.keys(payload).length === 0) return null
          saved[id] = savedEdits
          // `.select()` so RLS-blocked updates (0 rows) are detected — otherwise
          // the badge looks stuck/saving while nothing reaches other seats.
          const result = await sb
            .from("meeting_agendas")
            .update(payload)
            .eq("id", id)
            .select("id")
          if (!result.error && (!result.data || result.data.length === 0)) {
            return {
              error: {
                message:
                  "Save blocked — your login may not have meeting edit permission, or your stake profile is incomplete. Ask the stake president to confirm your seat in Settings.",
              },
            }
          }
          return result
        })
      )
      return { saved, results }
    }

    let includeNotes = notesColumnAvailableRef.current !== false
    let { saved, results } = await saveBatch(includeNotes)
    let firstError = results.find((r) => r && r.error)?.error

    if (firstError && includeNotes && isNotesColumnError(firstError)) {
      notesColumnAvailableRef.current = false
      setNotesColumnMissing(true)
      ;({ saved, results } = await saveBatch(false))
      firstError = results.find((r) => r && r.error)?.error
    } else if (!firstError && includeNotes) {
      notesColumnAvailableRef.current = true
    }

    // Notes-only edits when the notes column is unavailable would otherwise
    // stay pending forever ("Saving…" forever).
    if (notesColumnAvailableRef.current === false) {
      const notesOnlyIds = ids.filter((id) => {
        const edits = snapshot[id]
        if (!edits) return false
        const keys = Object.keys(edits)
        return keys.length > 0 && keys.every((k) => k === "notes")
      })
      if (notesOnlyIds.length > 0 && Object.keys(saved).length === 0) {
        setEditingItems((prev) => {
          const next = { ...prev }
          for (const id of notesOnlyIds) delete next[id]
          return next
        })
        throw new Error(
          "Meeting notes could not be saved — the notes column is missing. Run the agenda notes migration in Supabase, then refresh."
        )
      }
    }

    if (firstError) throw firstError

    setAgendaItems((prev) =>
      prev.map((it) => (saved[it.id] ? { ...it, ...saved[it.id] } : it))
    )

    setEditingItems((prev) => {
      const next: Record<string, Partial<AgendaItem>> = {}
      for (const [id, edits] of Object.entries(prev)) {
        const savedEdits = saved[id]
        if (!savedEdits) {
          // Drop unsaved notes when the column is known missing so we don't spin forever.
          if (notesColumnAvailableRef.current === false && edits.notes !== undefined) {
            const rest = { ...edits }
            delete rest.notes
            if (Object.keys(rest).length > 0) next[id] = rest
            continue
          }
          next[id] = edits
          continue
        }
        const remaining: Record<string, unknown> = {}
        for (const [field, val] of Object.entries(edits)) {
          if (notesColumnAvailableRef.current === false && field === "notes") continue
          if (!(field in savedEdits) || (savedEdits as Record<string, unknown>)[field] !== val) {
            remaining[field] = val
          }
        }
        if (Object.keys(remaining).length > 0) next[id] = remaining as Partial<AgendaItem>
      }
      return next
    })
  }, [])

  const agendaAutosave = useAutosave({
    hasPending: hasAgendaPending,
    save: persistAgendaEdits,
    debounceKey: editRevision,
    debounceMs: 350,
  })

  // --- Sub-item helpers (stored as newline-separated text in description) ---

  const getSubItems = (item: AgendaItem): string[] => {
    const raw = String(getEditValue(item, "description") || "")
    if (!raw.trim()) return []
    return raw.split("\n").filter((line) => line.trim() !== "")
  }

  const updateSubItems = (itemId: string, lines: string[]) => {
    setEditField(itemId, "description", lines.join("\n") || null)
  }

  const addSubItem = (item: AgendaItem, text: string) => {
    if (!text.trim()) return
    const current = getSubItems(item)
    current.push(text.trim())
    updateSubItems(item.id, current)
    setSubItemInputs((prev) => ({ ...prev, [item.id]: "" }))
  }

  const removeSubItem = (item: AgendaItem, index: number) => {
    const current = getSubItems(item)
    current.splice(index, 1)
    updateSubItems(item.id, current)
  }

  const editSubItem = (item: AgendaItem, index: number, value: string) => {
    const current = getSubItems(item)
    current[index] = value
    updateSubItems(item.id, current)
  }

  // --- Calendar rows (date / time / event), stored in `description` ---

  const getCalendarRows = (item: AgendaItem): CalendarRow[] => {
    const raw = String(getEditValue(item, "description") || "")
    return parseCalendarRows(raw)
  }

  const writeCalendarRows = (itemId: string, rows: CalendarRow[]) => {
    const serialized = serializeCalendarRows(rows)
    setEditField(itemId, "description", serialized.length > 0 ? serialized : null)
  }

  const addCalendarRow = (item: AgendaItem) => {
    writeCalendarRows(item.id, [...getCalendarRows(item), { date: "", time: "", event: "" }])
  }

  const editCalendarRow = (item: AgendaItem, index: number, patch: Partial<CalendarRow>) => {
    const rows = getCalendarRows(item)
    rows[index] = { ...rows[index], ...patch }
    writeCalendarRows(item.id, rows)
  }

  const removeCalendarRow = (item: AgendaItem, index: number) => {
    const rows = getCalendarRows(item)
    rows.splice(index, 1)
    writeCalendarRows(item.id, rows)
  }

  // --- Action-item rows (assignment / assigned-to / status), in `description` ---

  const getActionRows = (item: AgendaItem): ActionRow[] => {
    const raw = String(getEditValue(item, "description") || "")
    return parseActionRows(raw)
  }

  const writeActionRows = (itemId: string, rows: ActionRow[]) => {
    const serialized = serializeActionRows(rows)
    setEditField(itemId, "description", serialized.length > 0 ? serialized : null)
  }

  const addActionRow = (item: AgendaItem) => {
    writeActionRows(item.id, [...getActionRows(item), { assignment: "", assignedTo: "", status: "Assigned" }])
  }

  const editActionRow = (item: AgendaItem, index: number, patch: Partial<ActionRow>) => {
    const rows = getActionRows(item)
    rows[index] = { ...rows[index], ...patch }
    writeActionRows(item.id, rows)
  }

  const removeActionRow = (item: AgendaItem, index: number) => {
    const rows = getActionRows(item)
    rows.splice(index, 1)
    writeActionRows(item.id, rows)
  }

  /**
   * Action items typed into this agenda before the shared assignment list
   * existed: copy them onto the shared list (skipping any already there), then
   * clear them from the agenda so they are not kept in two places.
   */
  const moveLegacyActionRows = async (item: AgendaItem) => {
    if (!meeting || !currentPerson?.stakeId || movingLegacyRows) return
    const legacy = getActionRows(item).filter((r) => r.assignment.trim())
    if (legacy.length === 0) {
      writeActionRows(item.id, [])
      return
    }
    setMovingLegacyRows(true)
    try {
      const series = meetingSeriesKey(meeting.meeting_type)
      let existingQuery = supabase.from("assignments").select("title, assigned_to")
      existingQuery = series ? existingQuery.eq("meeting_type", series) : existingQuery.is("meeting_type", null)
      const { data: existing, error: existingError } = await existingQuery
      if (existingError) throw existingError
      const key = (title: string, who: string) => `${title.trim().toLowerCase()}|${who.trim().toLowerCase()}`
      const seen = new Set((existing ?? []).map((r) => key(r.title ?? "", r.assigned_to ?? "")))
      const toInsert = legacy
        .filter((r) => !seen.has(key(r.assignment, r.assignedTo)))
        .map((r) => {
          const status = r.status === "Completed" || r.status === "In Progress" ? r.status : "Assigned"
          return {
            stake_id: currentPerson.stakeId,
            title: r.assignment.trim(),
            assigned_to: r.assignedTo.trim(),
            assigned_user_id: findPersonByName(r.assignedTo, stakeLogins)?.userId ?? null,
            status,
            completed_at: status === "Completed" ? new Date().toISOString() : null,
            meeting_type: series,
            source_meeting_id: meeting.id,
            created_by: currentPerson.userId,
          }
        })
      if (toInsert.length > 0) {
        const { error: insertError } = await supabase.from("assignments").insert(toInsert)
        if (insertError) throw insertError
      }
      writeActionRows(item.id, [])
    } catch (err) {
      alert("Could not move these to the shared list: " + (err instanceof Error ? err.message : String(err)))
    } finally {
      setMovingLegacyRows(false)
    }
  }

  /** Action-item section backed by the shared assignment list. */
  const renderSharedAssignments = (item: AgendaItem) => {
    if (!meeting) return null
    const lower = item.title.toLowerCase()
    // "Action Item: Reports" shows what was carried in; "New Assignments" shows what is assigned today.
    const show = lower.includes("new assignment") ? "new" : lower.includes("report") ? "carried" : "all"
    const legacy = getActionRows(item).filter((r) => r.assignment.trim())
    return (
      <div className="space-y-3">
        <AssignmentList
          meetingType={meeting.meeting_type}
          sourceMeetingId={meeting.id}
          meetingDate={meeting.scheduled_date}
          show={show}
          canEdit={meetingWriteAllowed}
        />
        {legacy.length > 0 && (
          <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <p className="font-medium">Typed into this agenda earlier:</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">
              {legacy.map((r, i) => (
                <li key={i}>
                  {r.assignment}
                  {r.assignedTo ? ` — ${r.assignedTo}` : ""}
                  {r.status ? ` (${r.status})` : ""}
                </li>
              ))}
            </ul>
            {meetingWriteAllowed && (
              <Button
                size="sm"
                variant="outline"
                className="mt-2 min-h-[44px] sm:min-h-0"
                disabled={movingLegacyRows}
                onClick={() => void moveLegacyActionRows(item)}
              >
                {movingLegacyRows ? "Moving…" : "Move these to the shared list"}
              </Button>
            )}
          </div>
        )}
      </div>
    )
  }

  // --- Submitted agenda rows (agenda item / submitted by), in `description` ---

  const getSubmissionRows = (item: AgendaItem): SubmissionRow[] => {
    const raw = String(getEditValue(item, "description") || "")
    return parseSubmissionRows(raw)
  }

  const writeSubmissionRows = (itemId: string, rows: SubmissionRow[]) => {
    const serialized = serializeSubmissionRows(rows)
    setEditField(itemId, "description", serialized.length > 0 ? serialized : null)
  }

  const addSubmissionRow = (item: AgendaItem) => {
    writeSubmissionRows(item.id, [...getSubmissionRows(item), { agendaItem: "", submittedBy: "" }])
  }

  const editSubmissionRow = (item: AgendaItem, index: number, patch: Partial<SubmissionRow>) => {
    const rows = getSubmissionRows(item)
    rows[index] = { ...rows[index], ...patch }
    writeSubmissionRows(item.id, rows)
  }

  const patchSubmissionRow = (item: AgendaItem, index: number, patch: Partial<SubmissionRow>) => {
    const rows = getSubmissionRows(item)
    if (rows.length === 0) {
      writeSubmissionRows(item.id, [{ agendaItem: "", submittedBy: "", ...patch }])
      return
    }
    editSubmissionRow(item, index, patch)
  }

  const removeSubmissionRow = (item: AgendaItem, index: number) => {
    const rows = getSubmissionRows(item)
    rows.splice(index, 1)
    writeSubmissionRows(item.id, rows)
  }

  // --- Minutes (autosaved) ---

  const persistMinutes = useCallback(async () => {
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) throw new Error("Not authenticated")
    if (minutes) {
      const { data, error } = await supabase
        .from("meeting_minutes")
        .update({ content: minutesContent })
        .eq("id", minutes.id)
        .select("id")
      if (error) throw error
      if (!data?.length) {
        throw new Error("Minutes save blocked — confirm your seat has meeting edit permission.")
      }
    } else if (minutesContent.trim().length > 0) {
      const { error } = await supabase
        .from("meeting_minutes")
        .insert({ meeting_id: meetingId, content: minutesContent, created_by: user.id })
      if (error) throw error
    } else {
      return // empty + no row yet — nothing to save
    }
    await loadMinutes()
  }, [minutes, minutesContent, meetingId, supabase])

  useEffect(() => {
    minutesContentRef.current = minutesContent
  }, [minutesContent])

  useEffect(() => {
    minutesRef.current = minutes
  }, [minutes])

  const minutesAutosave = useAutosave({
    hasPending: minutesContent !== (minutes?.content ?? ""),
    save: persistMinutes,
    debounceKey: minutesContent,
    debounceMs: 800,
  })

  // --- Ministering visit names (stored in meeting.description as newline-separated) ---

  const simpleMode = meeting ? getSimpleMode(meeting.meeting_type) : null
  const isMinistering = simpleMode === "ministering"
  const isSimpleView = simpleMode !== null

  const getVisitedNames = (): string[] => {
    const raw = meeting?.description ?? ""
    if (!raw.trim()) return []
    return raw.split("\n").filter((l) => l.trim() !== "")
  }

  const [visitInput, setVisitInput] = useState("")
  const [visitNames, setVisitNames] = useState<string[]>([])
  const [visitDirty, setVisitDirty] = useState(false)

  useEffect(() => {
    visitDirtyRef.current = visitDirty
  }, [visitDirty])

  useEffect(() => {
    if (meeting && !visitDirtyRef.current) setVisitNames(getVisitedNames())
  }, [meeting?.description]) // eslint-disable-line react-hooks/exhaustive-deps

  const addVisitName = () => {
    if (!visitInput.trim()) return
    setVisitNames((prev) => [...prev, visitInput.trim()])
    setVisitInput("")
    setVisitDirty(true)
  }

  const removeVisitName = (index: number) => {
    setVisitNames((prev) => prev.filter((_, i) => i !== index))
    setVisitDirty(true)
  }

  const editVisitName = (index: number, value: string) => {
    setVisitNames((prev) => { const next = [...prev]; next[index] = value; return next })
    setVisitDirty(true)
  }

  const persistVisitNames = useCallback(async () => {
    const joined = visitNames.filter((n) => n.trim()).join("\n") || null
    const { error } = await supabase
      .from("meetings")
      .update({ description: joined })
      .eq("id", meetingId)
    if (error) throw error
    setVisitDirty(false)
    visitDirtyRef.current = false
    await loadMeeting()
  }, [visitNames, meetingId, supabase])

  // --- Presiding / Conducting (autosaved on the meetings row) ---

  const [presiding, setPresiding] = useState("")
  const [conducting, setConducting] = useState("")
  const presidingRef = useRef("")
  const conductingRef = useRef("")
  const meetingPcRef = useRef({ presiding: "", conducting: "" })
  const pcSyncedMeetingId = useRef<string | null>(null)

  useEffect(() => {
    presidingRef.current = presiding
    conductingRef.current = conducting
  }, [presiding, conducting])

  useEffect(() => {
    if (!meeting) return
    const serverP = meeting.presiding ?? ""
    const serverC = meeting.conducting ?? ""
    // First load (or switched meetings): take server values.
    if (pcSyncedMeetingId.current !== meeting.id) {
      pcSyncedMeetingId.current = meeting.id
      setPresiding(serverP)
      setConducting(serverC)
      meetingPcRef.current = { presiding: serverP, conducting: serverC }
      return
    }
    // Live/remote updates: adopt only fields the user is not mid-edit on.
    const prevServer = meetingPcRef.current
    if (presidingRef.current === prevServer.presiding) setPresiding(serverP)
    if (conductingRef.current === prevServer.conducting) setConducting(serverC)
    meetingPcRef.current = { presiding: serverP, conducting: serverC }
  }, [meeting?.id, meeting?.presiding, meeting?.conducting])

  /**
   * After the handbook template seeds empty prayer / handbook-training rows,
   * auto-assign distinct people via fair rotation (once per meeting view).
   */
  useEffect(() => {
    if (loading || !meeting || !meetingWriteAllowed) return
    // Wait for the live doc to restore — Postgres rows may lag live edits, and
    // judging emptiness from them would overwrite assignments people just typed.
    if (!agendaCollab.ready) return
    if (agendaPeople.length === 0) return
    if (openingsFilledForMeetingId === meetingId) return
    const rotating = agendaItems.filter((it) => isRotatingOpeningTitle(it.title))
    if (rotating.length === 0) return
    const needsFill =
      rotating.some((it) => !String(getEditValue(it, "assigned_to") ?? "").trim()) ||
      (usesHandbookCurriculum(meeting.meeting_type) &&
        agendaItems.some(
          (it) =>
            getFieldTypeForTitle(it.title, meeting.meeting_type) === "trainer" &&
            !String(getEditValue(it, "description") ?? "").trim()
        ))
    if (!needsFill) {
      setOpeningsFilledForMeetingId(meetingId)
      return
    }
    setOpeningsFilledForMeetingId(meetingId)
    void fillOpeningRotation(agendaItems)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, meeting?.id, meetingId, agendaItems, agendaCollab.ready, agendaPeople.length, meetingWriteAllowed, openingsFilledForMeetingId])

  const persistPresidingConducting = useCallback(async () => {
    const ydoc = agendaYDocRef.current
    const liveP = ydoc ? ydoc.getText("meta:presiding").toString() : presiding
    const liveC = ydoc ? ydoc.getText("meta:conducting").toString() : conducting
    const payload = {
      presiding: liveP.trim() || null,
      conducting: liveC.trim() || null,
    }
    const { data, error } = await supabase
      .from("meetings")
      .update(payload)
      .eq("id", meetingId)
      .select("id")
    if (error) throw error
    if (!data?.length) {
      throw new Error(
        "Save blocked — your login may not have meeting edit permission. Confirm your seat in Settings."
      )
    }
    setMeeting((prev) => (prev ? { ...prev, ...payload } : prev))
    meetingPcRef.current = {
      presiding: payload.presiding ?? "",
      conducting: payload.conducting ?? "",
    }
  }, [presiding, conducting, meetingId, supabase])

  const pcPending =
    Boolean(meeting) &&
    ((presiding ?? "") !== (meeting?.presiding ?? "") ||
      (conducting ?? "") !== (meeting?.conducting ?? ""))

  const presidingConductingAutosave = useAutosave({
    hasPending: pcPending,
    save: persistPresidingConducting,
    debounceKey: `${presiding}||${conducting}`,
    debounceMs: 600,
  })

  const visitsAutosave = useAutosave({
    hasPending: visitDirty,
    save: persistVisitNames,
    debounceKey: visitNames.join("\n"),
    debounceMs: 600,
  })

  // --- Render ---

  if (loading) return <div className="p-4 sm:p-6"><div className="text-center py-12">Loading...</div></div>
  if (!meeting) return <div className="p-4 sm:p-6"><div className="text-center py-12 text-gray-500">Meeting not found</div></div>

  // Council agendas: reports and calendar are read ahead of time ("Before the
  // meeting"); only what is left counts toward the meeting's length.
  const showBeforeTheMeeting = Boolean(meeting && isCouncilMeetingType(meeting.meeting_type))
  const preReadItems = showBeforeTheMeeting
    ? agendaItems.filter((a) => isPreReadSection(a.title, meeting?.meeting_type))
    : []
  const meetingItems = showBeforeTheMeeting
    ? agendaItems.filter((a) => !isPreReadSection(a.title, meeting?.meeting_type))
    : agendaItems
  const preReadMinutes = preReadItems.reduce((sum, a) => sum + (a.duration_minutes || 0), 0)
  const totalDuration = meetingItems.reduce((sum, a) => sum + (a.duration_minutes || 0), 0)

  /** Put a suggested topic into this agenda's council-topics section, if it has one. */
  const addTopicToAgenda = (text: string): boolean => {
    const isListSection = (a: AgendaItem) => getFieldTypeForTitle(a.title, meeting?.meeting_type) === "sub_items"
    const target =
      meetingItems.find((a) => a.title.toLowerCase().includes("council topics") && isListSection(a)) ??
      meetingItems.find((a) => a.title.toLowerCase().includes("additional items") && isListSection(a))
    if (!target) return false
    updateSubItems(target.id, [...getSubItems(target), text.trim()])
    return true
  }
  const templateConfig = getTemplateForMeetingType(meeting.meeting_type)
  const hasActionItemsSection = agendaItems.some(
    (it) => getFieldTypeForTitle(it.title, meeting.meeting_type) === "action_items"
  )

  /** One editable agenda section. `group` is the list it is shown in (for the move arrows). */
  const renderAgendaCard = (item: AgendaItem, idx: number, group: AgendaItem[], numbered: boolean) => {
      const isDirty = Boolean(editingItems[item.id] && Object.keys(editingItems[item.id]).length > 0)
      const ft = getFieldTypeForTitle(item.title, meeting?.meeting_type)
      const isReadOnly = ft === "readonly"
      const sectionHint = isWardAndMemberNeedsTitle(item.title)
        ? MEMBER_NEEDS_PRIVACY_HINT
        : templateConfig?.items.find((cfg) => cfg.title.toLowerCase() === item.title.toLowerCase())?.description

      return (
        <div
          key={item.id}
          className={`border rounded-lg transition-all ${
            isDirty ? "border-indigo-400 bg-indigo-50/40 shadow-sm" : "border-gray-200 hover:border-gray-300"
          }`}
        >
          {/* Header row */}
          <div className="flex items-center px-3 py-2.5 gap-2">
            <div className="flex flex-row sm:flex-col">
              <button type="button" onClick={() => moveAgendaItem(group, idx, "up")} disabled={idx === 0} className="tap-target inline-flex items-center justify-center text-gray-400 hover:text-gray-600 disabled:opacity-20 p-0.5" aria-label="Move agenda item up">
                <ChevronUp className="h-3.5 w-3.5" />
              </button>
              <button type="button" onClick={() => moveAgendaItem(group, idx, "down")} disabled={idx === group.length - 1} className="tap-target inline-flex items-center justify-center text-gray-400 hover:text-gray-600 disabled:opacity-20 p-0.5" aria-label="Move agenda item down">
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
            </div>

            <span className="text-sm font-bold text-indigo-400 w-6 text-right shrink-0">{numbered ? `${idx + 1}.` : ""}</span>

            <div className="flex-1 flex items-center gap-2">
              {fieldIcon(ft)}
              <span className="font-semibold text-gray-900 text-sm">{item.title}</span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {item.duration_minutes && (
                <span className="text-xs text-gray-400 flex items-center bg-gray-50 px-1.5 py-0.5 rounded">
                  <Clock className="h-3 w-3 mr-0.5" />{item.duration_minutes}m
                </span>
              )}
              <button type="button" onClick={() => deleteAgendaItem(item.id)} className="tap-target inline-flex items-center justify-center text-gray-300 hover:text-red-500 p-0.5 transition-colors" aria-label="Delete agenda item">
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {sectionHint && shouldShowSectionHint(item.title, meeting?.meeting_type) && (
            <p className="px-3 pb-2 ml-[3.25rem] -mt-1 text-xs italic text-gray-500">
              {sectionHint}
            </p>
          )}

          <div className="px-3 pb-3 ml-[3.25rem] space-y-2">
            {!isReadOnly && (
              <>
                {renderItemFields(item)}
                {renderSavedPreview(item)}
              </>
            )}
            {shouldShowItemNotes(item.title, meeting?.meeting_type) && (
              agendaCollab.doc ? (
                <CollaborativeTextarea
                  yText={agendaCollab.doc.getText(`notes:${item.id}`)}
                  seedText={item.notes || ""}
                  ready={agendaCollab.ready}
                  readOnly={!meetingWriteAllowed}
                  rows={2}
                  placeholder="Notes / minutes from the meeting…"
                  className={`${inputClass} text-sm py-1.5 bg-amber-50/40 border-amber-100 focus:bg-white${!meetingWriteAllowed ? " text-gray-700" : ""}`}
                  onPlainText={(text) => {
                    if (!meetingWriteAllowed) return
                    if ((getEditValue(item, "notes") as string) === text) return
                    setEditField(item.id, "notes", text)
                  }}
                />
              ) : meetingWriteAllowed ? (
                <textarea
                  rows={2}
                  placeholder="Notes / minutes from the meeting…"
                  value={getEditValue(item, "notes") as string}
                  onChange={(e) => setEditField(item.id, "notes", e.target.value)}
                  className={`${inputClass} text-sm py-1.5 bg-amber-50/40 border-amber-100 focus:bg-white`}
                />
              ) : (getEditValue(item, "notes") as string) ? (
                <p className="text-sm text-gray-700 whitespace-pre-wrap rounded-md bg-amber-50/40 border border-amber-100 px-3 py-2">
                  {getEditValue(item, "notes") as string}
                </p>
              ) : null
            )}
          </div>
        </div>
      )
  }

  // --- Calendar row renderer (date / time / event) ---
  const renderCalendarRows = (item: AgendaItem) => {
    const rows = getCalendarRows(item)
    return (
      <div className="space-y-1.5">
        {rows.map((row, ri) => (
          <div key={ri} className="grid grid-cols-2 sm:grid-cols-12 gap-2 items-center group">
            <input
              type="date"
              value={row.date}
              onChange={(e) => editCalendarRow(item, ri, { date: e.target.value })}
              className={`${inputClass} text-sm py-1.5 col-span-1 sm:col-span-3`}
            />
            <input
              type="text"
              placeholder="Time"
              value={row.time}
              onChange={(e) => editCalendarRow(item, ri, { time: e.target.value })}
              className={`${inputClass} text-sm py-1.5 col-span-1 sm:col-span-3`}
            />
            <input
              type="text"
              placeholder="Event"
              value={row.event}
              onChange={(e) => editCalendarRow(item, ri, { event: e.target.value })}
              className={`${inputClass} text-sm py-1.5 col-span-2 sm:col-span-5`}
            />
            <button
              onClick={() => removeCalendarRow(item, ri)}
              className="tap-target text-red-300 hover:text-red-500 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity col-span-2 sm:col-span-1 inline-flex items-center justify-end sm:justify-center p-1.5"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
        <Button variant="outline" size="sm" onClick={() => addCalendarRow(item)}>
          <Plus className="h-4 w-4 mr-1" /> Add event
        </Button>
      </div>
    )
  }

  // --- Action-item row renderer (assignment / assigned-to / status) ---
  const renderActionRows = (item: AgendaItem) => {
    const rows = getActionRows(item)
    return (
      <div className="space-y-1.5">
        {rows.map((row, ri) => (
          <div key={ri} className="grid grid-cols-2 sm:grid-cols-12 gap-2 items-center group">
            <input
              type="text"
              placeholder="Assignment"
              value={row.assignment}
              onChange={(e) => editActionRow(item, ri, { assignment: e.target.value })}
              className={`${inputClass} text-sm py-1.5 col-span-2 sm:col-span-5`}
            />
            <input
              type="text"
              list="agenda-people-list"
              placeholder="Assigned to"
              value={row.assignedTo}
              onChange={(e) => editActionRow(item, ri, { assignedTo: e.target.value })}
              className={`${inputClass} text-sm py-1.5 col-span-1 sm:col-span-4`}
            />
            <select
              value={row.status || "Assigned"}
              onChange={(e) => editActionRow(item, ri, { status: e.target.value })}
              className={`${inputClass} text-sm py-1.5 col-span-1 sm:col-span-2`}
            >
              {ACTION_ITEM_STATUSES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
            <button
              onClick={() => removeActionRow(item, ri)}
              className="tap-target text-red-300 hover:text-red-500 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity col-span-2 sm:col-span-1 inline-flex items-center justify-end sm:justify-center p-1.5"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
        <Button variant="outline" size="sm" onClick={() => addActionRow(item)}>
          <Plus className="h-4 w-4 mr-1" /> Add action item
        </Button>
      </div>
    )
  }

  // --- Submitted agenda row renderer (agenda item / submitted by) ---
  const renderAgendaSubmissionRows = (item: AgendaItem) => {
    const storedRows = getSubmissionRows(item)
    const rows = storedRows.length > 0 ? storedRows : [{ agendaItem: "", submittedBy: "" }]
    return (
      <div className="space-y-1.5">
        {rows.map((row, ri) => (
          <div key={ri} className="grid grid-cols-2 sm:grid-cols-12 gap-2 items-start group">
            <textarea
              rows={submissionTextareaRows(row.agendaItem)}
              placeholder="Agenda item"
              value={row.agendaItem}
              onChange={(e) => patchSubmissionRow(item, ri, { agendaItem: e.target.value })}
              className={`${inputClass} text-sm py-1.5 col-span-2 sm:col-span-7 resize-y min-h-[4.5rem]`}
            />
            <input
              type="text"
              list="agenda-people-list"
              placeholder="Submitted by"
              value={row.submittedBy}
              onChange={(e) => patchSubmissionRow(item, ri, { submittedBy: e.target.value })}
              className={`${inputClass} text-sm py-1.5 col-span-1 sm:col-span-4`}
            />
            <button
              onClick={() => removeSubmissionRow(item, ri)}
              className="tap-target text-red-300 hover:text-red-500 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity col-span-2 sm:col-span-1 inline-flex items-center justify-end sm:justify-center p-1.5"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
        <Button variant="outline" size="sm" onClick={() => addSubmissionRow(item)}>
          <Plus className="h-4 w-4 mr-1" /> Add submission
        </Button>
      </div>
    )
  }

  // --- Sub-item list renderer ---
  const renderSubItems = (item: AgendaItem, placeholder: string) => {
    const lines = getSubItems(item)
    const inputVal = subItemInputs[item.id] ?? ""
    return (
      <div className="space-y-1.5">
        {lines.map((line, li) => (
          <div key={li} className="flex items-center gap-2 group">
            <span className="text-xs text-gray-400 w-5 text-right shrink-0">{li + 1}.</span>
            <input
              type="text"
              value={line}
              onChange={(e) => editSubItem(item, li, e.target.value)}
              className={`${inputClass} text-sm flex-1 py-1.5`}
            />
            <button
              onClick={() => removeSubItem(item, li)}
              className="tap-target inline-flex items-center justify-center text-red-300 hover:text-red-500 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity p-1.5"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
        <div className="flex items-center gap-2 pt-0.5">
          <span className="w-5 shrink-0" />
          <input
            type="text"
            placeholder={placeholder}
            value={inputVal}
            onChange={(e) => setSubItemInputs((prev) => ({ ...prev, [item.id]: e.target.value }))}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addSubItem(item, inputVal) } }}
            onBlur={(e) => { if (e.target.value.trim()) addSubItem(item, e.target.value) }}
            className={`${inputClass} text-sm flex-1 py-1.5 border-dashed border-gray-300`}
          />
          <button
            onClick={() => addSubItem(item, inputVal)}
            disabled={!inputVal.trim()}
            className="flex items-center justify-center w-7 h-7 rounded-md bg-indigo-50 text-indigo-500 hover:bg-indigo-100 hover:text-indigo-700 disabled:opacity-30 transition-colors"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>
      </div>
    )
  }

  const rotationPool = meeting
    ? rotationPoolForMeeting(meeting.meeting_type, agendaPeople)
    : []
  const hasRotationPool = rotationPool.length > 0

  // --- Field renderer per item ---
  const renderItemFields = (item: AgendaItem) => {
    const ft = getFieldTypeForTitle(item.title, meeting?.meeting_type)
    const isDirty = Boolean(editingItems[item.id] && Object.keys(editingItems[item.id]).length > 0)

    switch (ft) {
      case "readonly":
        return null

      case "person":
        // Prayers: free-text name — no people datalist dropdown.
        return (
          <input
            type="text"
            placeholder={item.description || "Name"}
            value={getEditValue(item, "assigned_to") as string}
            onChange={(e) => setEditField(item.id, "assigned_to", e.target.value)}
            className={`${inputClass} text-sm py-1.5`}
          />
        )

      case "hymn":
        return (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="text"
              placeholder="Hymn number"
              value={getEditValue(item, "presenter") as string}
              onChange={(e) => setEditField(item.id, "presenter", e.target.value)}
              className={`${inputClass} text-sm py-1.5`}
            />
            <input
              type="text"
              placeholder="Hymn name (optional)"
              value={getEditValue(item, "description") as string}
              onChange={(e) => setEditField(item.id, "description", e.target.value)}
              className={`${inputClass} text-sm py-1.5`}
            />
          </div>
        )

      case "trainer": {
        const onCurriculum = usesHandbookCurriculum(meeting?.meeting_type)
        const topicValue = getEditValue(item, "description") as string
        return (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="text"
              placeholder="Trainer name"
              value={getEditValue(item, "assigned_to") as string}
              onChange={(e) => setEditField(item.id, "assigned_to", e.target.value)}
              className={`${inputClass} text-sm py-1.5`}
            />
            <input
              type="text"
              placeholder={onCurriculum ? "Handbook section / topic" : "Section / topic (e.g. 1.3)"}
              value={topicValue}
              onChange={(e) => setEditField(item.id, "description", e.target.value)}
              className={`${inputClass} text-sm py-1.5`}
            />
          </div>
        )
      }

      case "calendar":
        return renderCalendarRows(item)

      case "action_items":
        return assignmentsAvailable ? renderSharedAssignments(item) : renderActionRows(item)

      case "agenda_submissions":
        return renderAgendaSubmissionRows(item)

      case "callings_link":
        return (
          <Link
            href={`/modules/leadership?returnTo=${encodeURIComponent(`/modules/meetings/${meetingId}?tab=agenda`)}`}
            onClick={() => setAgendaReturn(`/modules/meetings/${meetingId}?tab=agenda`)}
            className="inline-flex items-center gap-2 rounded-md border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm font-medium text-indigo-700 hover:bg-indigo-100 transition-colors"
          >
            <Users className="h-4 w-4" />
            Open the Calling Tracker
          </Link>
        )

      case "sub_items":
        return renderSubItems(item, getSubItemPlaceholder(item.title))

      case "notes":
        return (
          <input
            type="text"
            placeholder="Notes"
            value={getEditValue(item, "description") as string}
            onChange={(e) => setEditField(item.id, "description", e.target.value)}
            className={`${inputClass} text-sm py-1.5`}
          />
        )

      case "person_notes":
        return (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="text"
              list="agenda-people-list"
              placeholder="Assigned to"
              value={getEditValue(item, "assigned_to") as string}
              onChange={(e) => setEditField(item.id, "assigned_to", e.target.value)}
              className={`${inputClass} text-sm py-1.5`}
            />
            <input
              type="text"
              placeholder="Notes"
              value={getEditValue(item, "description") as string}
              onChange={(e) => setEditField(item.id, "description", e.target.value)}
              className={`${inputClass} text-sm py-1.5`}
            />
          </div>
        )

      default:
        return (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="text"
              list="agenda-people-list"
              placeholder="Assigned to"
              value={getEditValue(item, "assigned_to") as string}
              onChange={(e) => setEditField(item.id, "assigned_to", e.target.value)}
              className={`${inputClass} text-sm py-1.5`}
            />
            <input
              type="text"
              placeholder="Notes"
              value={getEditValue(item, "description") as string}
              onChange={(e) => setEditField(item.id, "description", e.target.value)}
              className={`${inputClass} text-sm py-1.5`}
            />
          </div>
        )
    }
  }

  // --- Saved value preview ---
  const renderSavedPreview = (item: AgendaItem) => {
    const ft = getFieldTypeForTitle(item.title, meeting?.meeting_type)
    const isDirty = Boolean(editingItems[item.id] && Object.keys(editingItems[item.id]).length > 0)
    if (isDirty) return null

    // Calendar / action-item rows are fully shown by their always-on inputs.
    if (ft === "calendar" || ft === "action_items" || ft === "agenda_submissions") return null
    // Callings link has no saved value to preview.
    if (ft === "callings_link") return null

    if (ft === "sub_items") {
      const raw = String(getEditValue(item, "description") || "")
      if (!raw) return null
      const lines = raw.split("\n").filter((l) => l.trim())
      if (lines.length === 0) return null
      return (
        <div className="text-sm text-gray-600 space-y-0.5">
          {lines.map((line, i) => (
            <div key={i} className="flex items-start gap-2">
              <span className="text-gray-400 text-xs w-5 text-right shrink-0 pt-0.5">{i + 1}.</span>
              <span>{line}</span>
            </div>
          ))}
        </div>
      )
    }

    const assigned = getEditValue(item, "assigned_to") as string
    const presenter = getEditValue(item, "presenter") as string
    const description = getEditValue(item, "description") as string
    const parts: string[] = []
    if (assigned) parts.push(assigned)
    if (presenter) parts.push(presenter)
    if (ft !== "hymn" && description) parts.push(description)

    if (parts.length === 0) return null
    return (
      <p className="text-sm text-indigo-600 flex items-center gap-1.5">
        {fieldIcon(ft)}
        {parts.join(" · ")}
      </p>
    )
  }

  return (
    <div className="p-4 sm:p-6 max-w-4xl mx-auto">
      {/* Header */}
      <div className="mb-4 sm:mb-6">
        <Link href="/modules/meetings" className="text-sm text-indigo-600 hover:text-indigo-800 flex items-center mb-2">
          <ArrowLeft className="h-4 w-4 mr-1" /> Back to Meetings
        </Link>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl sm:text-3xl font-bold text-gray-900 break-words">{meeting.title}</h1>
            <p className="mt-1 text-gray-600 flex items-center gap-3 flex-wrap">
              <span className="flex items-center gap-1">
                <CalendarDays className="h-4 w-4" />
                {new Date(meeting.scheduled_date).toLocaleDateString(undefined, { weekday: "long", year: "numeric", month: "long", day: "numeric" })}
              </span>
              <span className="flex items-center gap-1">
                <Clock className="h-4 w-4" />
                {new Date(meeting.scheduled_date).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}
                {meeting.end_date && ` – ${new Date(meeting.end_date).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`}
              </span>
              {meeting.location && (
                <span className="flex items-center gap-1">
                  <MapPin className="h-4 w-4" />
                  {meeting.location}
                </span>
              )}
            </p>
          </div>
        </div>
        {(adjacentMeetings.previous || adjacentMeetings.next) && (
          <AgendaPager
            className="mt-4"
            previous={
              adjacentMeetings.previous
                ? {
                    dateLabel: pagerDateLabel(adjacentMeetings.previous.scheduled_date),
                    href: `/modules/meetings/${adjacentMeetings.previous.id}?tab=${activeTab}`,
                  }
                : null
            }
            next={
              adjacentMeetings.next
                ? {
                    dateLabel: pagerDateLabel(adjacentMeetings.next.scheduled_date),
                    href: `/modules/meetings/${adjacentMeetings.next.id}?tab=${activeTab}`,
                  }
                : null
            }
          />
        )}
      </div>

      {/* ==================== SIMPLE VIEW MODES ==================== */}
      {isSimpleView ? (
        <>
        {/* Ministering Visits — people visited list */}
        {simpleMode === "ministering" && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Users className="h-5 w-5 text-indigo-600" />
                People Visited
              </CardTitle>
              <CardDescription>
                Record who was visited during this ministering session
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-2">
                {visitNames.map((name, i) => (
                  <div key={i} className="flex items-center gap-2 group">
                    <span className="text-sm font-bold text-indigo-400 w-6 text-right shrink-0">{i + 1}.</span>
                    <div className="flex items-center gap-2 flex-1 bg-gray-50 rounded-lg px-3 py-2 border border-gray-200 group-hover:border-gray-300 transition-colors">
                      <User className="h-4 w-4 text-gray-400 shrink-0" />
                      <input
                        type="text"
                        value={name}
                        readOnly={!meetingWriteAllowed}
                        onChange={(e) => editVisitName(i, e.target.value)}
                        className="flex-1 bg-transparent text-sm text-gray-900 focus:outline-none"
                      />
                    </div>
                    {meetingWriteAllowed && (
                    <button
                      type="button"
                      onClick={() => removeVisitName(i)}
                      className="tap-target inline-flex items-center justify-center text-gray-300 hover:text-red-500 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-all p-1.5"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                    )}
                  </div>
                ))}
                {meetingWriteAllowed && (
                <div className="flex items-center gap-2 pt-1">
                  <span className="w-6 shrink-0" />
                  <div className="flex items-center gap-2 flex-1 px-3 py-2 border border-dashed border-gray-300 rounded-lg">
                    <User className="h-4 w-4 text-gray-300 shrink-0" />
                    <input
                      type="text"
                      placeholder="Add name of person visited"
                      value={visitInput}
                      onChange={(e) => setVisitInput(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addVisitName() } }}
                      className="flex-1 bg-transparent text-sm text-gray-900 placeholder-gray-400 focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={addVisitName}
                    disabled={!visitInput.trim()}
                    className="flex items-center justify-center w-8 h-8 rounded-md bg-indigo-50 text-indigo-500 hover:bg-indigo-100 hover:text-indigo-700 disabled:opacity-30 transition-colors"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
                )}
              </div>
              {(visitsAutosave.state !== "idle" || visitNames.length > 0) && (
                <div className="mt-4 pt-3 border-t flex items-center justify-between text-sm text-gray-500">
                  <div className="flex items-center">
                    {visitNames.length > 0 && (
                      <>
                        <CheckCircle2 className="h-4 w-4 mr-1.5 text-green-500" />
                        {visitNames.length} {visitNames.length === 1 ? "person" : "people"} visited
                      </>
                    )}
                  </div>
                  {meetingWriteAllowed && (
                    <AutosaveBadge
                      state={visitsAutosave.state}
                      errorMessage={visitsAutosave.errorMessage}
                      onRetry={() => void visitsAutosave.flush()}
                    />
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {/* General Conference — no agenda, just details */}
        {simpleMode === "no_agenda" && (
          <Card>
            <CardHeader><CardTitle>Details</CardTitle></CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6">
                <div><span className="text-sm text-gray-500">Title</span><p className="font-medium">{meeting.title}</p></div>
                <div><span className="text-sm text-gray-500">Type</span><p className="font-medium capitalize">{meeting.meeting_type?.replace(/_/g, " ")}</p></div>
                <div><span className="text-sm text-gray-500">Date</span><p className="font-medium">{new Date(meeting.scheduled_date).toLocaleDateString(undefined, { weekday: "long", year: "numeric", month: "long", day: "numeric" })}</p></div>
                <div><span className="text-sm text-gray-500">Location</span><p className="font-medium">{meeting.location || "—"}</p></div>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Sunday Ward Visits & Teaching Assignments — show who is assigned where */}
        {simpleMode === "assignments" && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Users className="h-5 w-5 text-indigo-600" />
                Assignments
              </CardTitle>
              <CardDescription>
                {meeting.meeting_type === "teaching"
                  ? "Who is teaching where this week"
                  : "Who is visiting which ward this week"}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {agendaItems.length > 0 ? (
                <div className="space-y-2">
                  {agendaItems.map((item, i) => (
                    <div key={item.id} className="flex items-center gap-3 bg-gray-50 rounded-lg px-4 py-3 border border-gray-200">
                      <span className="text-sm font-bold text-indigo-400 w-6 text-right shrink-0">{i + 1}.</span>
                      <User className="h-4 w-4 text-indigo-400 shrink-0" />
                      <span className="text-sm font-medium text-gray-900 flex-1">{item.title}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-gray-500 text-center py-4">No assignments recorded for this week.</p>
              )}

              {/* Topics taught — only for teaching assignments */}
              {meeting.meeting_type === "teaching" && (
                <div className="mt-6 pt-5 border-t">
                  <h3 className="text-sm font-semibold text-gray-700 flex items-center gap-2 mb-3">
                    <BookOpen className="h-4 w-4 text-purple-500" />
                    Topics Taught
                  </h3>
                  <div className="space-y-2">
                    {visitNames.map((name, i) => (
                      <div key={i} className="flex items-center gap-2 group">
                        <span className="text-sm font-bold text-purple-400 w-6 text-right shrink-0">{i + 1}.</span>
                        <div className="flex items-center gap-2 flex-1 bg-gray-50 rounded-lg px-3 py-2 border border-gray-200 group-hover:border-gray-300 transition-colors">
                          <BookOpen className="h-4 w-4 text-gray-400 shrink-0" />
                          <input
                            type="text"
                            value={name}
                            readOnly={!meetingWriteAllowed}
                            onChange={(e) => editVisitName(i, e.target.value)}
                            className="flex-1 bg-transparent text-sm text-gray-900 focus:outline-none"
                          />
                        </div>
                        {meetingWriteAllowed && (
                        <button
                          type="button"
                          onClick={() => removeVisitName(i)}
                          className="tap-target inline-flex items-center justify-center text-gray-300 hover:text-red-500 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-all p-1.5"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                        )}
                      </div>
                    ))}
                    {meetingWriteAllowed && (
                    <div className="flex items-center gap-2 pt-1">
                      <span className="w-6 shrink-0" />
                      <div className="flex items-center gap-2 flex-1 px-3 py-2 border border-dashed border-gray-300 rounded-lg">
                        <BookOpen className="h-4 w-4 text-gray-300 shrink-0" />
                        <input
                          type="text"
                          placeholder="Add topic taught"
                          value={visitInput}
                          onChange={(e) => setVisitInput(e.target.value)}
                          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addVisitName() } }}
                          className="flex-1 bg-transparent text-sm text-gray-900 placeholder-gray-400 focus:outline-none"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={addVisitName}
                        disabled={!visitInput.trim()}
                        className="flex items-center justify-center w-8 h-8 rounded-md bg-purple-50 text-purple-500 hover:bg-purple-100 hover:text-purple-700 disabled:opacity-30 transition-colors"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </div>
                    )}
                  </div>
                  {meetingWriteAllowed && visitsAutosave.state !== "idle" && (
                    <div className="flex justify-end mt-4 pt-3 border-t">
                      <AutosaveBadge
                        state={visitsAutosave.state}
                        errorMessage={visitsAutosave.errorMessage}
                        onRetry={() => void visitsAutosave.flush()}
                      />
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        )}
        </>
      ) : (
      <>

      {/* Tab Navigation */}
      <div className="flex items-center gap-3 mb-6 border-b overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">
        <div className="flex space-x-1 flex-1 min-w-0">
          {([
            { key: "details" as Tab, label: "Details", icon: FileText },
            { key: "agenda" as Tab, label: `Agenda (${agendaItems.length})`, icon: ListOrdered },
            { key: "minutes" as Tab, label: "Minutes", icon: FileText },
          ]).map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              onClick={() => setActiveTab(key)}
              className={`flex items-center shrink-0 px-3 sm:px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors ${
                activeTab === key ? "border-indigo-600 text-indigo-600" : "border-transparent text-gray-500 hover:text-gray-700"
              }`}
            >
              <Icon className="h-4 w-4 mr-2" />{label}
            </button>
          ))}
        </div>
        <div className="shrink-0 mb-px flex items-center gap-2">
          {livePeers.length > 0 ? (
            <span
              className="inline-flex items-center gap-1 max-w-[12rem] sm:max-w-xs truncate text-[11px] text-gray-600"
              title={livePeers.map((p) => p.name).join(", ")}
            >
              <Users className="h-3 w-3 shrink-0 text-emerald-600" aria-hidden />
              <span className="truncate">
                {livePeers.length === 1
                  ? `${livePeers[0].name} here`
                  : `${livePeers.length} others here`}
              </span>
            </span>
          ) : null}
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
              liveStatus === "live"
                ? "bg-emerald-50 text-emerald-700"
                : liveStatus === "connecting"
                  ? "bg-amber-50 text-amber-700"
                  : "bg-sky-50 text-sky-700"
            }`}
            title={
              liveStatus === "live"
                ? livePeers.length > 0
                  ? `Live with ${livePeers.map((p) => p.name).join(", ")} — agenda typing appears as they type`
                  : "Live sync on — others see your agenda edits as you type"
                : liveStatus === "connecting"
                  ? "Connecting live updates…"
                  : "Using backup sync (~1.2s). Hard refresh both browsers if the Live badge stays off."
            }
          >
            <Radio className="h-3 w-3" aria-hidden />
            {liveStatus === "live" ? "Live" : liveStatus === "connecting" ? "Connecting" : "Syncing"}
            {lastSyncedAt ? (
              <span className="font-normal opacity-80">
                ·{" "}
                {lastSyncedAt.toLocaleTimeString(undefined, {
                  hour: "numeric",
                  minute: "2-digit",
                  second: "2-digit",
                })}
              </span>
            ) : null}
          </span>
        </div>
      </div>

      {/* Details Tab */}
      {activeTab === "details" && (
        <div className="space-y-6">
          <Card>
            <CardHeader><CardTitle>Meeting Details</CardTitle></CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6">
                <div><span className="text-sm text-gray-500">Title</span><p className="font-medium">{meeting.title}</p></div>
                <div><span className="text-sm text-gray-500">Type</span><p className="font-medium capitalize">{meeting.meeting_type?.replace(/_/g, " ")}</p></div>
                <div><span className="text-sm text-gray-500">Start</span><p className="font-medium">{new Date(meeting.scheduled_date).toLocaleString()}</p></div>
                <div><span className="text-sm text-gray-500">End</span><p className="font-medium">{meeting.end_date ? new Date(meeting.end_date).toLocaleString() : "—"}</p></div>
                <div><span className="text-sm text-gray-500">Location</span><p className="font-medium">{meeting.location || "—"}</p></div>
                <div><span className="text-sm text-gray-500">Recurrence</span><p className="font-medium capitalize">{meeting.recurrence_type || "None"}</p></div>
              </div>
              {meeting.description && (
                <div className="mt-4 pt-4 border-t">
                  <span className="text-sm text-gray-500">Description</span>
                  <p className="mt-1 text-gray-900 whitespace-pre-wrap">{meeting.description}</p>
                </div>
              )}
            </CardContent>
          </Card>

          {agendaItems.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base flex items-center">
                  <ListOrdered className="h-4 w-4 mr-2 text-indigo-600" />
                  Agenda Overview
                </CardTitle>
                <CardDescription>
                  {meetingWriteAllowed
                    ? "Click the Agenda tab to edit items"
                    : "Your account can view this meeting; schedule changes require stake leadership"}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-2">
                  {meetingItems.map((item, idx) => (
                    <div key={item.id} className="flex items-center space-x-3 py-2 border-b border-gray-100 last:border-0">
                      <span className="text-xs font-bold text-gray-400 w-6 text-right">{idx + 1}.</span>
                      <div className="flex-1">
                        <span className="text-sm font-medium text-gray-900">{item.title}</span>
                      </div>
                      {(item.presenter || item.assigned_to) && (
                        <span className="text-xs text-indigo-600 flex items-center">
                          <User className="h-3 w-3 mr-1" />
                          {item.presenter || item.assigned_to}
                        </span>
                      )}
                      {item.duration_minutes && (
                        <span className="text-xs text-gray-400 flex items-center">
                          <Clock className="h-3 w-3 mr-1" />
                          {item.duration_minutes}m
                        </span>
                      )}
                    </div>
                  ))}
                </div>
                {totalDuration > 0 && (
                  <div className="mt-3 pt-2 border-t text-sm text-gray-500 flex items-center">
                    <Clock className="h-4 w-4 mr-1" /> Total: {totalDuration} minutes
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {/* Agenda Tab */}
      {activeTab === "agenda" &&
        (!meetingWriteAllowed ? (
          <div className="space-y-6">
          {showBeforeTheMeeting && meeting && (
            <BeforeTheMeeting
              meeting={meeting}
              canManage={meetingWriteAllowed}
              preReadMinutes={preReadMinutes}
              onAddTopicToAgenda={meetingWriteAllowed ? addTopicToAgenda : undefined}
            >
              {preReadItems.length > 0
                ? preReadItems.map((item) => {
                    const lines = String(item.description || "")
                      .split("\n")
                      .map((l) => l.split("\t").filter(Boolean).join(" — "))
                      .filter((l) => l.trim())
                    return (
                      <div key={item.id} className="rounded-md border border-indigo-100 bg-white px-3 py-2 text-sm">
                        <p className="font-medium text-gray-900">{item.title}</p>
                        {lines.length > 0 ? (
                          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-gray-700">
                            {lines.map((l, i) => (
                              <li key={i}>{l}</li>
                            ))}
                          </ul>
                        ) : (
                          <p className="mt-0.5 text-xs text-gray-500">Nothing entered yet.</p>
                        )}
                      </div>
                    )
                  })
                : null}
            </BeforeTheMeeting>
          )}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ListOrdered className="h-4 w-4 text-indigo-600" />
                Agenda
              </CardTitle>
              <CardDescription>View only — contact stake leadership to request changes.</CardDescription>
            </CardHeader>
            <CardContent>
              {meetingItems.length === 0 ? (
                <p className="text-gray-500 text-center py-8">No agenda items.</p>
              ) : (
                <div className="space-y-2">
                  {meetingItems.map((item, idx) => (
                    <div
                      key={item.id}
                      className="flex items-center space-x-3 py-2 border-b border-gray-100 last:border-0"
                    >
                      <span className="text-xs font-bold text-gray-400 w-6 text-right">{idx + 1}.</span>
                      <div className="flex-1 min-w-0">
                        <span className="text-sm font-medium text-gray-900">{item.title}</span>
                      </div>
                      {(item.presenter || item.assigned_to) && (
                        <span className="text-xs text-indigo-600 flex items-center shrink-0">
                          <User className="h-3 w-3 mr-1" />
                          {item.presenter || item.assigned_to}
                        </span>
                      )}
                      {item.duration_minutes ? (
                        <span className="text-xs text-gray-400 flex items-center shrink-0">
                          <Clock className="h-3 w-3 mr-1" />
                          {item.duration_minutes}m
                        </span>
                      ) : null}
                    </div>
                  ))}
                  {totalDuration > 0 && (
                    <div className="mt-3 pt-2 border-t text-sm text-gray-500 flex items-center">
                      <Clock className="h-4 w-4 mr-1" /> Total: {totalDuration} minutes
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
          </div>
        ) : (
        <div className="space-y-6">
          {/* Shared autocomplete source for every person / assigned-to field. */}
          <datalist id="agenda-people-list">
            {agendaPeople.map((p) => (
              <option key={p.name} value={p.name}>
                {p.role}
              </option>
            ))}
          </datalist>
          {/* Presiding / Conducting header for structured meetings */}
          {templateConfig && (templateConfig.presiding_field || templateConfig.conducting_field) && (
            <Card>
              <CardContent className="pt-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                  {templateConfig.presiding_field && (
                    <div>
                      <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">Presiding</label>
                      <CollaborativeInput
                        yText={agendaCollab.doc?.getText("meta:presiding") ?? null}
                        seedText={meeting.presiding || presiding}
                        ready={agendaCollab.ready}
                        readOnly={!meetingWriteAllowed}
                        list="agenda-people-list"
                        placeholder="Who is presiding?"
                        className={`${inputClass} text-sm py-1.5`}
                        onPlainText={(text) => setPresiding(text)}
                      />
                    </div>
                  )}
                  {templateConfig.conducting_field && (
                    <div>
                      <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">Conducting</label>
                      <div className="flex items-center gap-2">
                        <CollaborativeInput
                          yText={agendaCollab.doc?.getText("meta:conducting") ?? null}
                          seedText={meeting.conducting || conducting}
                          ready={agendaCollab.ready}
                          readOnly={!meetingWriteAllowed}
                          list="agenda-people-list"
                          placeholder="Who is conducting?"
                          className={`${inputClass} text-sm py-1.5`}
                          onPlainText={(text) => setConducting(text)}
                        />
                        {meetingWriteAllowed && hasRotationPool && (
                          <button
                            type="button"
                            onClick={() => void rotateConducting()}
                            title="Suggest the next person in the conducting rotation"
                            className="shrink-0 inline-flex items-center justify-center h-8 w-8 rounded-md border border-gray-200 text-gray-400 hover:text-indigo-600 hover:border-indigo-300 transition-colors"
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
                {meetingWriteAllowed && (
                  <div className="mt-3 flex justify-end">
                    <AutosaveBadge
                      state={presidingConductingAutosave.state}
                      errorMessage={presidingConductingAutosave.errorMessage}
                      onRetry={() => void presidingConductingAutosave.flush()}
                    />
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {showBeforeTheMeeting && meeting && (
            <BeforeTheMeeting
              meeting={meeting}
              canManage={meetingWriteAllowed}
              preReadMinutes={preReadMinutes}
              onAddTopicToAgenda={meetingWriteAllowed ? addTopicToAgenda : undefined}
            >
              {preReadItems.length > 0
                ? preReadItems.map((item, idx) => renderAgendaCard(item, idx, preReadItems, false))
                : null}
            </BeforeTheMeeting>
          )}

          <Card>
            <CardHeader>
              <CardTitle className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <span className="flex items-center gap-2 flex-wrap">
                  Agenda
                  {templateConfig && (
                    <span className="text-xs font-normal text-gray-400 bg-gray-100 px-2 py-0.5 rounded-full">
                      {templateConfig.label}
                    </span>
                  )}
                </span>
                <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                  {totalDuration > 0 && (
                    <span className="text-sm font-normal text-gray-500 flex items-center">
                      <Clock className="h-4 w-4 mr-1" /> {totalDuration} min
                    </span>
                  )}
                  {meetingWriteAllowed && (
                    <AutosaveBadge
                      state={agendaAutosave.state}
                      errorMessage={agendaAutosave.errorMessage}
                      onRetry={() => void agendaAutosave.flush()}
                    />
                  )}
                  {meetingWriteAllowed && hasActionItemsSection && !assignmentsAvailable && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void carryOverOpenItems()}
                      disabled={carryingOver}
                      title="Pull unfinished action items from the most recent earlier meeting of this type"
                    >
                      <ClipboardList className="h-4 w-4 mr-1.5" />
                      {carryingOver ? "Carrying over…" : "Carry over open items"}
                    </Button>
                  )}
                  {meetingWriteAllowed && hasRotationPool && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        const topicNote = usesHandbookCurriculum(meeting?.meeting_type)
                          ? " The handbook training topic will also advance to the next section in the training plan."
                          : ""
                        if (
                          !confirm(
                            "Reassign opening prayer, handbook training, closing prayer, and conducting using fair rotation (least recently assigned)?" +
                              topicNote
                          )
                        ) {
                          return
                        }
                        setOpeningsFilledForMeetingId(meetingId)
                        void fillOpeningRotation(agendaItems, { force: true })
                      }}
                      title="Reassign prayers and handbook training so everyone participates over time"
                    >
                      <RefreshCw className="h-4 w-4 mr-1.5" />
                      Rotate openings
                    </Button>
                  )}
                  {meetingWriteAllowed && templateConfig && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={resetAgendaToTemplate}
                      title="Replace the current agenda with the handbook template"
                    >
                      Reset to template
                    </Button>
                  )}
                </div>
              </CardTitle>
              {carryNotice && (
                <p className="mt-2 text-sm text-indigo-700 bg-indigo-50 border border-indigo-100 rounded-md px-3 py-2">
                  {carryNotice}
                </p>
              )}
              {notesColumnMissing && (
                <p className="mt-2 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
                  Section notes are not saved yet — run migration{" "}
                  <code className="text-xs bg-amber-100 px-1 rounded">070_agenda_item_notes.sql</code>{" "}
                  in Supabase to enable them. Other agenda edits still save normally.
                </p>
              )}
            </CardHeader>
            <CardContent>
              {agendaItems.length === 0 ? (
                <div className="py-8 text-center">
                  {templateConfig && meetingWriteAllowed ? (
                    <>
                      <p className="text-gray-600 mb-3">
                        No agenda items yet. Load the handbook agenda for this meeting type to get started.
                      </p>
                      <Button onClick={resetAgendaToTemplate}>
                        <FileText className="h-4 w-4 mr-2" />
                        Use {templateConfig.label} template
                      </Button>
                      <p className="text-xs text-gray-400 mt-3">
                        You can edit, reorder, or delete any item afterwards.
                      </p>
                    </>
                  ) : (
                    <p className="text-gray-500">
                      No agenda items yet{meetingWriteAllowed ? ". Add one below." : "."}
                    </p>
                  )}
                </div>
              ) : (
                <div className="space-y-2">
                  {meetingItems.length === 0 && (
                    <p className="py-4 text-center text-sm text-gray-500">
                      Everything on this agenda is read before the meeting. Add the topics to counsel about below.
                    </p>
                  )}
                  {meetingItems.map((item, idx) => renderAgendaCard(item, idx, meetingItems, true))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Add agenda item */}
          <Card>
            <CardHeader><CardTitle className="text-base">Add Agenda Item</CardTitle></CardHeader>
            <CardContent>
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <input type="text" placeholder="Agenda item title *" value={newAgendaTitle} onChange={(e) => setNewAgendaTitle(e.target.value)} className={inputClass} />
                  </div>
                  <input type="number" placeholder="Minutes" value={newAgendaDuration} onChange={(e) => setNewAgendaDuration(e.target.value)} className={inputClass} min="1" />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input type="text" list="agenda-people-list" placeholder="Assigned to (optional)" value={newAgendaAssigned} onChange={(e) => setNewAgendaAssigned(e.target.value)} className={inputClass} />
                  <input type="text" placeholder="Description (optional)" value={newAgendaDesc} onChange={(e) => setNewAgendaDesc(e.target.value)} className={inputClass} />
                </div>
                <Button onClick={addAgendaItem} disabled={!newAgendaTitle.trim()} className="w-full sm:w-auto">
                  <Plus className="h-4 w-4 mr-2" /> Add Item
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
        ))}

      {/* Minutes Tab */}
      {activeTab === "minutes" && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center justify-between gap-3">
              <span>Meeting Minutes</span>
              <div className="flex items-center gap-2">
                {minutesCollab.peers.length > 0 ? (
                  <span
                    className="text-[11px] font-normal text-emerald-700 truncate max-w-[10rem]"
                    title={minutesCollab.peers.map((p) => p.name).join(", ")}
                  >
                    {minutesCollab.peers.length === 1
                      ? `${minutesCollab.peers[0].name} typing live`
                      : `${minutesCollab.peers.length} others live`}
                  </span>
                ) : null}
                {meetingWriteAllowed && (
                  <AutosaveBadge
                    state={minutesAutosave.state}
                    errorMessage={minutesAutosave.errorMessage}
                    onRetry={() => void minutesAutosave.flush()}
                  />
                )}
              </div>
            </CardTitle>
            <CardDescription>
              Live collaborative minutes (Docs-style).{" "}
              {minutes
                ? `Archive copy last saved ${new Date(minutes.updated_at).toLocaleString()}.`
                : "Changes merge as people type; a backup copy saves automatically."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {minutesYText ? (
              <CollaborativeTextarea
                yText={minutesYText}
                seedText={minutes?.content || ""}
                ready={minutesCollab.ready}
                readOnly={!meetingWriteAllowed}
                rows={16}
                className={`${inputClass}${!meetingWriteAllowed ? " bg-gray-50 text-gray-700" : ""}`}
                placeholder={"Record meeting minutes here...\n\nDiscussion Items:\n- ...\n\nAction Items:\n- [ ] ...\n\nDecisions Made:\n- ..."}
                onPlainText={(text) => {
                  setMinutesContent(text)
                  minutesContentRef.current = text
                }}
              />
            ) : (
              <textarea
                rows={16}
                value={minutesContent}
                readOnly={!meetingWriteAllowed}
                onChange={(e) => meetingWriteAllowed && setMinutesContent(e.target.value)}
                className={`${inputClass}${!meetingWriteAllowed ? " bg-gray-50 text-gray-700" : ""}`}
                placeholder={"Record meeting minutes here...\n\nDiscussion Items:\n- ...\n\nAction Items:\n- [ ] ...\n\nDecisions Made:\n- ..."}
              />
            )}
          </CardContent>
        </Card>
      )}

      </>
      )}

      {/* Bottom pager — move to the neighboring agenda without scrolling back up */}
      {(adjacentMeetings.previous || adjacentMeetings.next) && (
        <AgendaPager
          className="mt-6"
          previous={
            adjacentMeetings.previous
              ? {
                  dateLabel: pagerDateLabel(adjacentMeetings.previous.scheduled_date),
                  href: `/modules/meetings/${adjacentMeetings.previous.id}?tab=${activeTab}`,
                }
              : null
          }
          next={
            adjacentMeetings.next
              ? {
                  dateLabel: pagerDateLabel(adjacentMeetings.next.scheduled_date),
                  href: `/modules/meetings/${adjacentMeetings.next.id}?tab=${activeTab}`,
                }
              : null
          }
        />
      )}
    </div>
  )
}
