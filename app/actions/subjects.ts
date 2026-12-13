'use server'

import { createClient } from '@/lib/supabase/server'
import { canEditSubject, getClassAccess, isUuid, logActivity, type ClassAccess } from '@/lib/server/access'
import { loadSchoolSubjects } from '@/lib/server/school-subjects'
import { isStandardCode, OTHER, standardLabel, subjectKey, subjectLevel, suggestCode, type SubjectRow } from '@/lib/standard-subjects'

// Class subjects (dashboard Subjects page). SECURITY: used to be browser
// writes with the public key. Same rules as the page showed: adding a
// subject needs full class access; renaming/deleting needs access to that
// subject (a subject teacher's own subject, or full class access). Teachers add
// subjects from the standard list; only the school admin may add one that is
// not on it.

function cleanSubjectName(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const t = v.trim().replace(/\s+/g, ' ').toUpperCase()
  return t && t.length <= 80 ? t : null
}

type AddResult = { success: boolean; error?: string; subjects?: SubjectRow[] }

async function accessToAdd(classId: string): Promise<{ access: ClassAccess } | { error: string }> {
  if (!isUuid(classId)) return { error: 'Class not found' }
  const access = await getClassAccess(classId)
  if (!access) return { error: 'Your login has expired. Please log in again.' }
  if (!access.schoolActive) return { error: 'This school account is locked.' }
  if (!access.allSubjects) return { error: 'Only the class teacher or the school admin can add subjects.' }
  return { access }
}

async function insertSubjects(access: ClassAccess, items: { name: string; code: string | null }[]): Promise<AddResult> {
  // A new subject takes the place it already has in the school's order.
  const school = await loadSchoolSubjects(access.schoolId)
  if (!school) return { success: false, error: 'Could not read the subjects of this school. Please try again.' }
  const level = subjectLevel(access.className)
  const levelClasses = new Set(school.classes.filter((c) => subjectLevel(c.name) === level).map((c) => c.id))
  const orderOf = (item: { name: string; code: string | null }) => school.rows.find((r) =>
    levelClasses.has(r.class_id) && typeof r.sort_order === 'number'
    && (item.code && item.code !== OTHER ? r.standard_code === item.code : subjectKey(r.name) === item.name))?.sort_order ?? null

  const inClass = school.rows.filter((r) => r.class_id === access.classId)
  for (const item of items) {
    const same = inClass.find((r) => subjectKey(r.name) === item.name)
    if (same) return { success: false, error: `${item.name} already exists in this class` }
    if (!item.code || item.code === OTHER) continue
    const twin = inClass.find((r) => (r.standard_code ?? suggestCode(r.name)) === item.code)
    if (twin) return { success: false, error: `${standardLabel(item.code, level)} is already in this class as ${twin.name}` }
  }

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('subjects')
    .insert(items.map((i) => ({ name: i.name, class_id: access.classId, is_custom: true, standard_code: i.code, sort_order: orderOf(i) })))
    .select()
  if (error || !data) {
    return { success: false, error: error?.code === '23505' ? 'One of these subjects already exists in this class. Refresh the page and try again.' : 'Could not add the subjects' }
  }
  await logActivity({
    schoolId: access.schoolId, classId: access.classId, action: 'subject_added',
    details: `Added ${items.length === 1 ? 'subject' : 'subjects'} ${items.map((i) => i.name).join(', ')}`, actor: access.actor,
  })
  return { success: true, subjects: data as SubjectRow[] }
}

/** Add subjects ticked on the standard list, each with the name the school uses for it. */
export async function addStandardSubjects(classId: string, picked: { code: string; name: string }[]): Promise<AddResult> {
  const r = await accessToAdd(classId)
  if ('error' in r) return { success: false, error: r.error }
  if (!Array.isArray(picked) || picked.length === 0) return { success: false, error: 'Tick at least one subject' }
  if (picked.length > 30 || picked.some((p) => !isStandardCode(p?.code))) return { success: false, error: 'Choose subjects from the list' }
  const items = picked.map((p) => ({ code: p.code, name: cleanSubjectName(p.name) ?? '' }))
  const empty = items.find((i) => !i.name)
  if (empty) return { success: false, error: `Enter a name for ${standardLabel(empty.code, subjectLevel(r.access.className))}` }
  if (new Set(items.map((i) => i.code)).size < items.length) return { success: false, error: 'The same subject was ticked twice' }
  if (new Set(items.map((i) => i.name)).size < items.length) return { success: false, error: 'Two subjects have the same name' }
  return insertSubjects(r.access, items)
}

/** Add a subject that is not on the standard list. School admin only. */
export async function addOtherSubject(classId: string, name: string): Promise<AddResult> {
  const r = await accessToAdd(classId)
  if ('error' in r) return { success: false, error: r.error }
  if (r.access.role !== 'admin') return { success: false, error: 'Only the school admin can add a subject that is not on the list.' }
  const clean = cleanSubjectName(name)
  if (!clean) return { success: false, error: 'Enter a subject name' }
  // A name that looks like a standard subject waits for the admin to confirm it.
  return insertSubjects(r.access, [{ name: clean, code: suggestCode(clean) ? null : OTHER }])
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
