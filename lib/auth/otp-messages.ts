export const CODE_LENGTH = 6
export const RESEND_COOLDOWN_SECONDS = 60

export const ADMIN_LINK_HELP =
  "If a code does not arrive, ask a stake administrator for a new sign-in link from Settings."

export const CODE_REQUEST_NOTE =
  `If that email has a seat, a 6-digit code is on its way. Check spam or junk. ${ADMIN_LINK_HELP}`

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

export function digitsOnly(value: string, max = CODE_LENGTH): string {
  return value.replace(/\D/g, "").slice(0, max)
}

/** Unknown-account OTP errors must look the same as a successful send. */
export function isObscuredAccountError(message: string): boolean {
  return /signups not allowed|user not found|unable to validate email address|otp_disabled/i.test(
    message
  )
}

export function isRateLimitError(message: string, status?: number): boolean {
  if (status === 429) return true
  return /rate limit|too many requests|only request this after|over_email_send_rate_limit|over_request_rate_limit|over_sms_send_rate_limit/i.test(
    message
  )
}

export function isInvalidOrExpiredCode(message: string): boolean {
  return /expired|otp_expired|invalid.*(token|otp|code)|token has expired|invalid login credentials/i.test(
    message
  )
}

export function friendlyCodeRequestError(message: string, status?: number): string | null {
  if (isObscuredAccountError(message)) return null
  if (isRateLimitError(message, status)) {
    return "Please wait a minute before requesting another code, then try again."
  }
  return `Could not request a code. ${ADMIN_LINK_HELP}`
}

export function friendlyCodeVerifyError(message: string, status?: number): string {
  if (isRateLimitError(message, status)) {
    return "Too many attempts. Wait a few minutes, then try again."
  }
  if (isInvalidOrExpiredCode(message) || /otp/i.test(message)) {
    return "That code is wrong or has expired. Request a new code and try again."
  }
  return "That code could not be used. Request a new code, or ask a stake administrator for a new sign-in link."
}
