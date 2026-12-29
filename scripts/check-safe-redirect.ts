import { safeInternalPath } from "../lib/auth/safe-redirect"

const cases: Array<[string | null, string]> = [
  ["/dashboard", "/dashboard"],
  ["/modules/meetings?tab=agenda", "/modules/meetings?tab=agenda"],
  ["/modules/meetings/day/2026-12-22?foo=1&bar=2", "/modules/meetings/day/2026-12-22?foo=1&bar=2"],
  ["/", "/"],
  [null, "/dashboard"],
  ["", "/dashboard"],
  ["https://evil.example/phish", "/dashboard"],
  ["http://evil.example", "/dashboard"],
  ["//evil.example", "/dashboard"],
  ["//evil.example/login", "/dashboard"],
  ["/\\evil.example", "/dashboard"],
  ["\\\\evil.example", "/dashboard"],
  ["\\/\\/evil.example", "/dashboard"],
  ["/@evil.example", "/dashboard"],
  ["@evil.example", "/dashboard"],
  ["https://stake-app-zeta.vercel.app.evil.example", "/dashboard"],
  ["https://stake-app-zeta.vercel.app@evil.example", "/dashboard"],
  ["/\\@evil.example", "/dashboard"],
  ["/%2f%2fevil.example", "/dashboard"],
  ["/%2F%2Fevil.example/login", "/dashboard"],
  ["/%5cevil.example", "/dashboard"],
  ["/%5C%5Cevil.example", "/dashboard"],
  ["/%40evil.example", "/dashboard"],
  ["/login?next=https://evil.example", "/login?next=https://evil.example"],
  ["javascript:alert(1)", "/dashboard"],
  [" /dashboard", "/dashboard"],
  ["/dashboard ", "/dashboard"],
  ["%2Fdashboard", "/dashboard"],
  ["/foo/../settings", "/settings"],
  ["/settings?email=a@example.com", "/settings?email=a@example.com"],
]

let failed = 0
for (const [input, expected] of cases) {
  const actual = safeInternalPath(input)
  if (actual !== expected) {
    failed += 1
    console.error(
      `FAIL input=${JSON.stringify(input)} expected=${JSON.stringify(expected)} actual=${JSON.stringify(actual)}`
    )
  } else {
    console.log(`ok   ${JSON.stringify(input)} -> ${JSON.stringify(actual)}`)
  }
}

if (failed) {
  console.error(`\n${failed} redirect case(s) failed`)
  process.exit(1)
}
console.log(`\n${cases.length} redirect cases passed`)
