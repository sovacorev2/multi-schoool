'use server'

import { createClient } from '@/lib/supabase/server'
import { TERMS } from '@/app/admin-portal/_shared/utils'
import { hashPassword } from '@/lib/server/passwords'
import { getIdentity, isUuid, logActivity } from '@/lib/server/access'

export interface CreatedClass {
  id: string
  name: string
  code: string | null
  display_order: number
  teacher_name: string | null
  school_id: string
  created_at: string
}

// The app's existing default class password. Stored hashed; admins should
// change it (see Access & Passwords).
const DEFAULT_CLASS_PASSWORD = 'welcome'

/** Creates a class (with the default password) and its per-term sessions.
 * SECURITY: used to run for anyone, in any school. Now the signed-in admin
 * of that school (or the super admin) only. */
export async function createClass(schoolId: string, name: string, displayOrder: number): Promise<{ success: boolean; error?: string; class?: CreatedClass }> {
  if (!isUuid(schoolId)) return { success: false, error: 'School not found' }
  const id = await getIdentity()
  if (id.adminSchoolId !== schoolId && !id.superAdmin) {
    return { success: false, error: 'Please log in as the school admin again.' }
  }
  const cleanName = typeof name === 'string' ? name.trim().replace(/\s+/g, ' ') : ''
  if (!cleanName || cleanName.length > 100) return { success: false, error: 'Enter a class name' }
  if (!Number.isInteger(displayOrder) || displayOrder < 0 || displayOrder > 10000) {
    return { success: false, error: 'Invalid display order' }
  }

  const supabase = await createClient()
  const { data: clash } = await supabase.from('classes').select('id').eq('school_id', schoolId).ilike('name', cleanName).limit(1)
  if (clash && clash.length > 0) return { success: false, error: `A class named "${cleanName}" already exists` }

  const { data, error } = await supabase
    .from('classes')
    .insert({ name: cleanName, school_id: schoolId, password: await hashPassword(DEFAULT_CLASS_PASSWORD), display_order: displayOrder })
    .select('id, name, code, display_order, teacher_name, school_id, created_at')
    .single()

  if (error || !data) {
    return { success: false, error: 'Failed to create class' }
  }

  const currentYear = new Date().getFullYear()
  const sessionsToInsert = TERMS.map((term) => ({
    class_id: data.id, year: currentYear, term, is_active: true, school_id: schoolId,
  }))
  await supabase.from('sessions').insert(sessionsToInsert)

  await logActivity({ schoolId, classId: data.id, action: 'class_created', details: `Created class ${cleanName}`, actor: id.adminSchoolId === schoolId ? 'School admin' : 'ShuleTech super admin' })
  return { success: true, class: data as CreatedClass }
}
