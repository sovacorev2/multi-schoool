'use server'

import { createClient } from '@/lib/supabase/server'
import { getClassAccess, getIdentity, isUuid } from '@/lib/server/access'

// Reading the activity (audit) log. SECURITY: pages used to read
// activity_logs with the public key, some across ALL schools, and old rows
// carry teacher PINs. Now: the school's admin (or the super admin) reads
// its own school's log. A teacher signed in to a class may read only the
// "promote_students" entries of their school (the Learners page uses them
// for the "recently promoted" badges).

export interface ActivityLogRow {
  id: string
  school_id: string | null
  class_id: string | null
  action: string
  details: string | null
  performed_by: string | null
  created_at: string
}

export async function getActivityLogs(
  schoolId: string,
  opts: { limit?: number; action?: string; sinceDays?: number; viaClassId?: string; detailsContains?: string } = {},
): Promise<ActivityLogRow[]> {
  if (!isUuid(schoolId)) return []
  const id = await getIdentity()
  let allowed = id.adminSchoolId === schoolId || id.superAdmin
  if (!allowed && opts.action === 'promote_students' && opts.viaClassId) {
    const access = await getClassAccess(opts.viaClassId)
    allowed = !!access && access.schoolId === schoolId
  }
  if (!allowed) return []

  const limit = Math.min(Math.max(Math.trunc(opts.limit ?? 100), 1), 500)
  const supabase = await createClient()
  let q = supabase
    .from('activity_logs')
    .select('id, school_id, class_id, action, details, performed_by, created_at')
    .eq('school_id', schoolId)
  if (opts.action && /^[a-z_]{1,60}$/.test(opts.action)) q = q.eq('action', opts.action)
  if (opts.sinceDays && opts.sinceDays > 0 && opts.sinceDays <= 366) {
    q = q.gte('created_at', new Date(Date.now() - opts.sinceDays * 86_400_000).toISOString())
  }
  if (opts.detailsContains && opts.detailsContains.length <= 120) {
    // Escape LIKE wildcards in the user-supplied text.
    q = q.ilike('details', `%${opts.detailsContains.replace(/[\\%_]/g, (m) => `\\${m}`)}%`)
  }
  const { data, error } = await q.order('created_at', { ascending: false }).limit(limit)
  if (error) {
    console.error('[getActivityLogs]', error.message)
    return []
  }
  return (data || []) as ActivityLogRow[]
}
