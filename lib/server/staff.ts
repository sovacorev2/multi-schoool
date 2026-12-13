// Is this super admin login still good? SERVER ONLY.
//
// A signed cookie alone is not enough: a suspended person would stay in until
// it expired. So every request that carries one is checked against
// staff_accounts (scripts/035). Any doubt, such as a database error, means
// "not logged in".

import { createHash } from 'crypto'
import { createClient } from '@/lib/supabase/server'
import type { AuthPayload } from '@/lib/auth-cookies'

export interface SuperAdmin {
  /** null for the shared password */
  staffId: string | null
  name: string | null
  isOwner: boolean
}

/** PostgREST / Postgres codes for "there is no such table". */
const NO_TABLE = new Set(['42P01', 'PGRST205'])

/** The shared password works until the owner turns it off. Before scripts/035
 * has been run (or after it is undone) there are no personal logins, so it is
 * the only way in. */
export async function isSharedPasswordOn(): Promise<boolean> {
  const supabase = await createClient()
  const { data, error } = await supabase.from('staff_accounts').select('shared_password_off_at').eq('role', 'owner').limit(1)
  if (error) {
    if (NO_TABLE.has(error.code)) return true
    console.error('[staff] could not check the shared password setting:', error.message)
    return false
  }
  return !data?.[0]?.shared_password_off_at
}

export async function resolveSuperAdmin(payload: AuthPayload | null): Promise<SuperAdmin | null> {
  if (payload?.role !== 'super_admin') return null
  if (!payload.staffId) {
    return (await isSharedPasswordOn()) ? { staffId: null, name: null, isOwner: false } : null
  }
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('staff_accounts')
    .select('id, name, role, status, session_key')
    .eq('id', payload.staffId)
    .maybeSingle()
  if (error) console.error('[staff] could not check a login:', error.message)
  if (!data || data.status !== 'active' || !payload.key || data.session_key !== payload.key) return null
  return { staffId: data.id, name: data.name, isOwner: data.role === 'owner' }
}

/** Only the hash of an emailed link is stored, so reading the table does not
 * let anyone use one. */
export function hashLinkToken(token: string): string {
  return createHash('sha256').update(`staff-link-v1.${token}`).digest('hex')
}
