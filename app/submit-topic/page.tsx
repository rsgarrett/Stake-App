"use client"

import { Suspense, useState } from "react"
import { useSearchParams } from "next/navigation"
import { CheckCircle2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { isTopicCouncil, TOPIC_COUNCILS, TOPIC_OUTCOMES } from "@/lib/meetings/topic-submissions"

const inputClass =
  "w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm bg-white text-gray-900 placeholder-gray-500 focus:outline-none focus:ring-indigo-500 focus:border-indigo-500 text-base sm:text-sm min-h-[44px]"

/**
 * Public page (no login) where a council member suggests something for the
 * council to counsel about. Suggestions go to the stake presidency, who decide
 * what goes on the agenda.
 */
function SubmitTopicForm() {
  const params = useSearchParams()
  const fromLink = params.get("council") ?? ""
  const [council, setCouncil] = useState(isTopicCouncil(fromLink) ? fromLink : "")
  const [topic, setTopic] = useState("")
  const [outcome, setOutcome] = useState("Counsel")
  const [background, setBackground] = useState("")
  const [name, setName] = useState("")
  const [website, setWebsite] = useState("")
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSending(true)
    setError(null)
    try {
      const res = await fetch("/api/topics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ council, topic, outcome, background, name, company_website: website }),
      })
      const json = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) throw new Error(json.error || "Could not send your suggestion. Please try again.")
      setDone(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send your suggestion. Please try again.")
    } finally {
      setSending(false)
    }
  }

  if (done) {
    return (
      <Card>
        <CardContent className="py-10 text-center">
          <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" />
          <h2 className="mt-3 text-lg font-semibold text-gray-900">Thank you</h2>
          <p className="mt-1 text-sm text-gray-600">
            The stake presidency will see your suggestion when they plan the agenda.
          </p>
          <Button
            variant="outline"
            className="mt-5 min-h-[44px]"
            onClick={() => {
              setTopic("")
              setBackground("")
              setDone(false)
            }}
          >
            Suggest another topic
          </Button>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Suggest a council topic</CardTitle>
        <CardDescription>
          What should the council counsel about? Sending it ahead of time lets everyone come prepared.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="space-y-4">
          <div>
            <label htmlFor="council" className="mb-1 block text-sm font-medium text-gray-700">
              Which council?
            </label>
            <select
              id="council"
              required
              value={council}
              onChange={(e) => setCouncil(e.target.value)}
              className={inputClass}
            >
              <option value="">Choose one…</option>
              {TOPIC_COUNCILS.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="topic" className="mb-1 block text-sm font-medium text-gray-700">
              Topic
            </label>
            <textarea
              id="topic"
              required
              rows={2}
              maxLength={500}
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="For example: helping new members find a calling in their first month"
              className={inputClass}
            />
            <p className="mt-1 text-xs text-gray-500">
              Keep it general. Please do not include members&apos; names or personal circumstances.
            </p>
          </div>

          <div>
            <label htmlFor="outcome" className="mb-1 block text-sm font-medium text-gray-700">
              What are you hoping for?
            </label>
            <select id="outcome" value={outcome} onChange={(e) => setOutcome(e.target.value)} className={inputClass}>
              {TOPIC_OUTCOMES.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="background" className="mb-1 block text-sm font-medium text-gray-700">
              Anything the council should read first? <span className="font-normal text-gray-500">(optional)</span>
            </label>
            <textarea
              id="background"
              rows={3}
              maxLength={2000}
              value={background}
              onChange={(e) => setBackground(e.target.value)}
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor="name" className="mb-1 block text-sm font-medium text-gray-700">
              Your name
            </label>
            <input
              id="name"
              required
              maxLength={120}
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={inputClass}
            />
          </div>

          {/* Left empty by people; filled in by automated spam. */}
          <div className="hidden" aria-hidden="true">
            <label htmlFor="company_website">Website</label>
            <input
              id="company_website"
              tabIndex={-1}
              autoComplete="off"
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
            />
          </div>

          {error && (
            <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </p>
          )}

          <Button type="submit" disabled={sending} className="min-h-[44px] w-full sm:w-auto">
            {sending ? "Sending…" : "Send suggestion"}
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}

export default function SubmitTopicPage() {
  return (
    <main className="min-h-screen bg-gray-50 px-4 py-8 sm:py-12">
      <div className="mx-auto max-w-xl">
        <Suspense fallback={null}>
          <SubmitTopicForm />
        </Suspense>
      </div>
    </main>
  )
}
