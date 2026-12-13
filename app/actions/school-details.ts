'use server'

import { createClient } from '@/lib/supabase/server'
import { getIdentity, isSuperAdmin, isUuid } from '@/lib/server/access'
import { getMySchoolId } from '@/lib/server/my-school'
import { PUBLIC_SCHOOL_COLUMNS } from '@/lib/school-fields'

// School details a browser can no longer read directly (migration 031).

export interface SchoolContact {
  email: string | null
  phone: string | null
  address: string | null
}

/** Contact details printed on reports: any login of that school. */
export async function getSchoolContact(schoolId: string): Promise<SchoolContact | null> {
  if (!isUuid(schoolId) || (await getMySchoolId()) !== schoolId) return null
  const supabase = await createClient()
  const { data } = await supabase.from('schools').select('email, phone, address').eq('id', schoolId).maybeSingle()
  return data
}

/** The school record behind the Admin Portal (Settings edits these fields). */
export async function getSchoolForAdmin(schoolId: string): Promise<Record<string, unknown> | null> {
  if (!isUuid(schoolId) || (await getIdentity()).adminSchoolId !== schoolId) return null
  const supabase = await createClient()
  const { data } = await supabase.from('schools').select(`${PUBLIC_SCHOOL_COLUMNS}, email, phone, address`).eq('id', schoolId).maybeSingle()
  if (!data) return null
  // Read apart, so the Admin Portal still opens if migration 037 has not run.
  const { data: parents } = await supabase.from('schools').select('feature_parent_portal').eq('id', schoolId).maybeSingle()
  return { ...(data as unknown as Record<string, unknown>), feature_parent_portal: parents?.feature_parent_portal === true }
}

/**
 * The amount on the "Payment Required" screen. Public on purpose: a locked
 * school cannot log in, so it pays from that screen. Answers only for a
 * school that is locked.
 */
export async function getLockedSchoolAmount(schoolId: string): Promise<number | null> {
  if (!isUuid(schoolId)) return null
  const supabase = await createClient()
  const { data } = await supabase.from('schools').select('payment_amount').eq('id', schoolId).eq('is_active', false).maybeSingle()
  return data?.payment_amount ?? null
}

/** Super admin: every school with every field. */
export async function listSchoolsForSuperAdmin(): Promise<{ success: boolean; error?: string; schools: any[] }> {
  if (!(await isSuperAdmin())) return { success: false, error: 'Please log in as the super admin again.', schools: [] }
  const supabase = await createClient()
  const { data, error } = await supabase.from('schools').select('*').order('name')
  if (error) return { success: false, error: 'Could not load the schools', schools: [] }
  return { success: true, schools: data || [] }
}
