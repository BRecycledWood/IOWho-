// Holds an invite token while a signed-out person signs up or signs in, so
// they land back on the invite afterwards.
let token: string | null = null

export const pendingInvite = {
  set(t: string) {
    token = t
  },
  take(): string | null {
    const t = token
    token = null
    return t
  },
}
