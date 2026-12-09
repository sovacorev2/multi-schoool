'use server'

import { createClient } from '@/lib/supabase/server'
import { canEditSubject, getClassAccess, isUuid, logActivity } from '@/lib/server/access'

// Class subjects (dashboard Subjects page). SECURITY: used to be browser
// writes with the public key. Same rules as the page showed: adding a
// subject needs full class access; renaming/deleting needs access to that
// subject (a subject teacher's own subject, or full class access).

function cleanSubjectName(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const t = v.trim().replace(/\s+/g, ' ').toUpperCase()
  return t && t.length <= 80 ? t : null
}

export async function addSubject(classId: string, name: string): Promise<{ success: boolean; error?: string; subject?: any }> {
  if (!isUuid(classId)) return { success: false, error: 'Class not found' }
  const clean = cleanSubjectName(name)
  if (!clean) return { success: false, error: 'Enter a subject name' }
  const access = await getClassAccess(classId)
  if (!access) return { success: false, error: 'Your login has expired. Please log in again.' }
  if (!access.schoolActive) return { success: false, error: 'This school account is locked.' }
  if (!access.allSubjects) return { success: false, error: 'Only the class teacher or the school admin can add subjects.' }

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('subjects')
    .insert({ name: clean, class_id: classId, is_custom: true })
    .select()
    .single()
  if (error || !data) {
    return { success: false, error: error?.code === '23505' ? `${clean} already exists in this class` : 'Could not add the subject' }
  }
  await logActivity({ schoolId: access.schoolId, classId, action: 'subject_added', details: `Added subject ${clean}`, actor: access.actor })
  return { success: true, subject: data }
}

async function subjectWithAccess(subjectId: string) {
  if (!isUuid(subjectId)) return { error: 'Subject not found' }
  const supabase = await createClient()
  const { data: subject } = await supabase.from('subjects').select('id, name, class_id').eq('id', subjectId).maybeSingle()
  if (!subject) return { error: 'Subject not found' }
  const access = await getClassAccess(subject.class_id)
  if (!access) return { error: 'Your login has expired. Please log in again.' }
  if (!access.schoolActive) return { error: 'This school account is locked.' }
  if (!canEditSubject(access, subject.id)) return { error: 'You are not assigned to this subject.' }
  return { subject, access }
}

export async function renameSubject(subjectId: string, name: string): Promise<{ success: boolean; error?: string }> {
  const clean = cleanSubjectName(name)
  if (!clean) return { success: false, error: 'Enter a subject name' }
  const r = await subjectWithAccess(subjectId)
  if ('error' in r) return { success: false, error: r.error }
  const supabase = await createClient()
  const { error } = await supabase.from('subjects').update({ name: clean }).eq('id', subjectId)
  if (error) return { success: false, error: error.code === '23505' ? `${clean} already exists in this class` : 'Could not rename the subject' }
  await logActivity({ schoolId: r.access.schoolId, classId: r.subject.class_id, action: 'subject_renamed', details: `Renamed subject ${r.subject.name} to ${clean}`, actor: r.access.actor })
  return { success: true }
}

export async function deleteSubject(subjectId: string): Promise<{ success: boolean; error?: string }> {
  const r = await subjectWithAccess(subjectId)
  if ('error' in r) return { success: false, error: r.error }
  const supabase = await createClient()
  const { error } = await supabase.from('subjects').delete().eq('id', subjectId)
  if (error) return { success: false, error: 'Could not delete the subject' }
  await logActivity({ schoolId: r.access.schoolId, classId: r.subject.class_id, action: 'subject_deleted', details: `Deleted subject ${r.subject.name}`, actor: r.access.actor })
  return { success: true }
}
