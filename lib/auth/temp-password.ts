import { randomInt } from "crypto"

const TEMP_PASSWORD_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789"

/** Cryptographically secure temporary password for admin-provisioned logins. */
export function generateTempPassword(length = 12): string {
  let out = ""
  for (let i = 0; i < length; i += 1) {
    out += TEMP_PASSWORD_CHARS[randomInt(TEMP_PASSWORD_CHARS.length)]
  }
  return out
}
