// Rules for ShuleTech staff (super admin) accounts that both the pages and the
// server use. No secrets here.

export const STAFF_DOMAIN = 'shuletechsolutions.co.ke'
export const MIN_STAFF_PASSWORD = 10
/** bcrypt ignores everything after 72 bytes, so longer is refused. */
export const MAX_STAFF_PASSWORD = 72
export const LINK_HOURS = 48

const STAFF_EMAIL_RE = /^[a-z0-9][a-z0-9._%+-]*@shuletechsolutions\.co\.ke$/

/** The address in lower case, or null unless it is a ShuleTech address. */
export function cleanStaffEmail(v: unknown): string | null {
  if (typeof v !== 'string' || v.length > 200) return null
  const email = v.trim().toLowerCase()
  return STAFF_EMAIL_RE.test(email) ? email : null
}

/** What is wrong with a new password, or null if it is fine. */
export function staffPasswordProblem(v: unknown): string | null {
  if (typeof v !== 'string' || v.length < MIN_STAFF_PASSWORD) return `Use at least ${MIN_STAFF_PASSWORD} characters`
  if (new TextEncoder().encode(v).length > MAX_STAFF_PASSWORD) return `Use at most ${MAX_STAFF_PASSWORD} characters`
  if (new Set(v).size < 4 || /shuletech|password|welcome/i.test(v)) return 'That password is too easy to guess. Choose another.'
  return null
}

export interface StaffMember {
  id: string
  email: string
  name: string
  role: 'owner' | 'staff'
  status: 'invited' | 'active' | 'suspended'
  last_login_at: string | null
}

export interface SuperAdminSession {
  loggedIn: boolean
  /** null when logged in with the shared password */
  name: string | null
  isOwner: boolean
  /** the old shared password still works */
  sharedPasswordOn: boolean
}
