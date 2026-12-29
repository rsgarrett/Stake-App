const FALLBACK_PATH = "/dashboard"

/**
 * Accept only same-site relative paths for post-auth redirects.
 * Rejects protocol-relative URLs, backslash tricks, and userinfo/@host forms.
 */
export function safeInternalPath(
  raw: string | null | undefined,
  fallback: string = FALLBACK_PATH
): string {
  if (raw == null) return fallback

  const trimmed = String(raw).trim()
  if (!trimmed) return fallback

  const decoded = decodeRepeatedly(trimmed)
  if (decoded == null) return fallback

  if (!isSafeRelativePath(trimmed) || !isSafeRelativePath(decoded)) {
    return fallback
  }

  try {
    const base = "https://stake.invalid"
    const url = new URL(trimmed, base)
    if (url.origin !== base) return fallback
    if (url.username || url.password) return fallback
    if (url.protocol !== "https:") return fallback

    const path = `${url.pathname}${url.search}${url.hash}`
    if (!isSafeRelativePath(path)) return fallback
    return path
  } catch {
    return fallback
  }
}

function decodeRepeatedly(value: string): string | null {
  let current = value
  for (let i = 0; i < 3; i += 1) {
    try {
      const next = decodeURIComponent(current)
      if (next === current) return current
      current = next
    } catch {
      return null
    }
  }
  return current
}

function isSafeRelativePath(value: string): boolean {
  if (!value.startsWith("/")) return false
  if (value.startsWith("//") || value.startsWith("/\\")) return false
  if (value.includes("\\")) return false
  if (/[\u0000-\u001F\u007F]/.test(value)) return false
  // `@` or `://` in the path (before ?) can become an open redirect when joined to an origin.
  const pathOnly = value.split(/[?#]/, 1)[0] ?? value
  if (pathOnly.includes("@") || pathOnly.includes("://")) return false
  return true
}
