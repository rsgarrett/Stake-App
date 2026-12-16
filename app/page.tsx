import { redirect } from "next/navigation"

/** The home screen is "My Week"; signed-out visitors are sent to sign in by the middleware. */
export default function Home() {
  redirect("/dashboard")
}
