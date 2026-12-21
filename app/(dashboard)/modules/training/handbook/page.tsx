import { BookOpen, ChevronRight } from "lucide-react"
import { Card } from "@/components/ui/card"
import { ChurchWebLink } from "@/components/church-web-link"
import { BackToTraining } from "@/components/training/training-ui"
import {
  HANDBOOK_CHAPTERS,
  HANDBOOK_UPDATES,
  LIFE_HELP_ABUSE,
  LINKS,
  PROTECTING_CHILDREN_TRAINING,
  handbookChapter,
  type HandbookChapterNumber,
} from "@/lib/training/curricula/shared-links"
import type { ResourceLink } from "@/lib/training/regimen-types"

const START_HERE: ResourceLink[] = [
  { label: "General Handbook (full contents)", href: LINKS.handbook },
  HANDBOOK_UPDATES,
]

const CHAPTERS: ResourceLink[] = (Object.keys(HANDBOOK_CHAPTERS) as unknown as string[])
  .map((key) => Number(key) as HandbookChapterNumber)
  .sort((a, b) => a - b)
  .map((chapter) => handbookChapter(chapter))

const PROTECTION: ResourceLink[] = [PROTECTING_CHILDREN_TRAINING, LIFE_HELP_ABUSE]

function LinkList({ title, links }: { title: string; links: ResourceLink[] }) {
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold text-gray-900">{title}</h2>
      <Card className="divide-y divide-gray-100 overflow-hidden">
        {links.map((link) => (
          <ChurchWebLink
            key={link.href + link.label}
            href={link.href}
            className="flex min-h-[48px] items-center gap-3 px-4 py-3 hover:bg-gray-50 sm:px-5"
          >
            <BookOpen className="h-4 w-4 shrink-0 text-indigo-600" aria-hidden />
            <span className="min-w-0 flex-1 break-words text-sm font-medium text-gray-900">{link.label}</span>
            <ChevronRight className="h-4 w-4 shrink-0 text-gray-400" aria-hidden />
          </ChurchWebLink>
        ))}
      </Card>
    </section>
  )
}

/** Quick links to the General Handbook. The text itself is read on ChurchofJesusChrist.org. */
export default function HandbookPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6 p-4 sm:p-6">
      <BackToTraining />
      <header>
        <h1 className="text-2xl font-bold text-gray-900 sm:text-3xl">General Handbook</h1>
        <p className="mt-2 text-gray-600">
          Quick links to the Handbook on ChurchofJesusChrist.org. These are the chapters the training
          tracks point to.
        </p>
      </header>
      <LinkList title="Start here" links={START_HERE} />
      <LinkList title="Chapters we use most" links={CHAPTERS} />
      <LinkList title="Protecting children and youth" links={PROTECTION} />
    </div>
  )
}
