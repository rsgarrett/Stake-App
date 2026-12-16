import type { Metadata } from "next"

export const metadata: Metadata = {
  title: "Book an appointment",
  description: "Choose an open time to meet with a member of the stake presidency.",
  robots: { index: false, follow: false },
}

export default function BookLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
