/** Helpers for Settings roster handover of the stake president seat. */

export function isOwnLogin(userId: string | null | undefined, myUserId: string | null | undefined): boolean {
  return Boolean(userId && myUserId && userId === myUserId)
}

/** After the president reassigns his own seat, keep his login and step down. */
export function shouldKeepOwnLoginOnHandover(
  previousId: string | null | undefined,
  myUserId: string | null | undefined
): boolean {
  return isOwnLogin(previousId, myUserId)
}

export function canManagePresidentSeat(opts: {
  myUserId: string | null
  myRole: string | null
  presidentHolderUserId: string | null
}): boolean {
  if (opts.myUserId && opts.presidentHolderUserId && opts.myUserId === opts.presidentHolderUserId) {
    return true
  }
  if (!opts.presidentHolderUserId && opts.myRole === "stake_president") return true
  return false
}
