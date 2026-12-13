'use server'

import { createClient } from '@/lib/supabase/server'
import { genderCode } from '@/lib/gender'
import { getClassAccess, isUuid, logActivity } from '@/lib/server/access'
import { localMobile } from '@/lib/phone-import'

/**
 * Moves one learner to another class (stream) of the same school.
 * Replaces the old /api/learners/promote route, which let anyone move any
 * learner into any class (no login check, no school check).
 *
 * Allowed for the school admin or a teacher with full access to the
 * learner's CURRENT class (class teacher / class login). The target class
 * must belong to the same school.
 */
export async function transferLearner(
  learnerId: string,
  targetClassId: string,
): Promise<{ success: boolean; error?: string; learner?: { id: string; name: string; class_id: string } }> {
  if (!isUuid(learnerId) || !isUuid(targetClassId)) return { success: false, error: 'Invalid learner or class' }

  const supabase = await createClient()
  const { data: learner } = await supabase
    .from('learners')
    .select('id, name, class_id')
    .eq('id', learnerId)
    .maybeSingle()
  if (!learner?.class_id) return { success: false, error: 'Learner not found' }
  if (learner.class_id === targetClassId) return { success: false, error: 'The learner is already in that class' }

  const access = await getClassAccess(learner.class_id)
  if (!access || !access.allSubjects) {
    return { success: false, error: 'Only the class teacher or the school admin can transfer learners. Please log in again.' }
  }
  if (!access.schoolActive) return { success: false, error: 'This school account is locked.' }

  const { data: target } = await supabase
    .from('classes')
    .select('id, name, school_id')
    .eq('id', targetClassId)
    .maybeSingle()
  if (!target || target.school_id !== access.schoolId) return { success: false, error: 'Target class not found in this school' }

  const moved = await recordedMove(access.schoolId, [learner.id], target.id, access.actor)
  if (!moved.ok) return { success: false, error: moved.error }
  const updated = { id: learner.id, name: learner.name, class_id: target.id }

  await logActivity({
    schoolId: access.schoolId,
    classId: learner.class_id,
    action: 'learner_transferred',
    details: `Moved ${learner.name} from ${access.className} to ${target.name}`,
    actor: access.actor,
  })
  return { success: true, learner: updated }
}

// ---------------------------------------------------------------------------
// Learner register (dashboard Learners page). SECURITY: these used to be
// browser writes with the public key, so anyone could add, edit or delete
// learners in any school. Adding/editing needs access to the class (as
// before); deleting or moving learners needs full class access (class
// teacher, a class-password login in a normal school, or the admin), since
// deleting a learner also deletes their marks.

export interface LearnerInput {
  name: string
  admission_number?: string | null
  gender?: string | null
  parent_phone?: string | null
  birth_cert_number?: string | null
}

const MAX_IMPORT = 500

function cleanText(v: unknown, max: number): string | null {
  if (v === null || v === undefined) return null
  if (typeof v !== 'string') return null
  const t = v.trim().replace(/\s+/g, ' ')
  return t ? t.slice(0, max) : null
}

function cleanLearner(input: LearnerInput): { ok: true; row: Required<LearnerInput> } | { ok: false; error: string } {
  const name = cleanText(input?.name, 150)
  if (!name) return { ok: false, error: 'Learner name is required' }
  const gender = genderCode(input.gender)
  if (input.gender && !gender) return { ok: false, error: `Invalid gender for ${name} (use M or F)` }
  return {
    ok: true,
    row: {
      name,
      admission_number: cleanText(input.admission_number, 50),
      gender,
      parent_phone: cleanText(input.parent_phone, 40),
      birth_cert_number: cleanText(input.birth_cert_number, 50),
    },
  }
}

async function classAccessOrError(classId: string, needFull: boolean) {
  const access = await getClassAccess(classId)
  if (!access) return { error: 'Your login has expired. Please log in again.' as const }
  if (!access.schoolActive) return { error: 'This school account is locked.' as const }
  if (needFull && !access.allSubjects) return { error: 'Only the class teacher or the school admin can do this.' as const }
  return { access }
}

/** Add one or more learners to a class (single add and CSV import). */
export async function addLearners(classId: string, inputs: LearnerInput[]): Promise<{ success: boolean; error?: string; learners?: any[] }> {
  if (!isUuid(classId)) return { success: false, error: 'Class not found' }
  if (!Array.isArray(inputs) || inputs.length === 0) return { success: false, error: 'No learners to add' }
  if (inputs.length > MAX_IMPORT) return { success: false, error: `Import at most ${MAX_IMPORT} learners at a time` }
  const r = await classAccessOrError(classId, false)
  if ('error' in r) return { success: false, error: r.error }

  const rows = []
  for (const input of inputs) {
    const c = cleanLearner(input)
    if (!c.ok) return { success: false, error: c.error }
    // In this class from this year on (past exams of the class do not list them)
    rows.push({ ...c.row, class_id: classId, school_id: r.access.schoolId, class_since_year: new Date().getFullYear() })
  }
  const supabase = await createClient()
  const { data, error } = await supabase.from('learners').insert(rows).select()
  if (error) {
    console.error('[addLearners]', error.message)
    return { success: false, error: 'Could not save the learner(s). Check the details and try again.' }
  }
  await logActivity({
    schoolId: r.access.schoolId,
    classId,
    action: 'learners_added',
    details: rows.length === 1 ? `Added learner ${rows[0].name}` : `Added ${rows.length} learners`,
    actor: r.access.actor,
  })
  return { success: true, learners: data || [] }
}

async function learnersInClass(ids: string[], classId: string) {
  const supabase = await createClient()
  const { data } = await supabase.from('learners').select('id, name, class_id').in('id', ids)
  return (data || []).filter((l) => l.class_id === classId)
}

/** Edit a learner's details. Only fields that are passed change. */
export async function updateLearner(
  learnerId: string,
  fields: Partial<LearnerInput>,
): Promise<{ success: boolean; error?: string }> {
  if (!isUuid(learnerId)) return { success: false, error: 'Learner not found' }
  const supabase = await createClient()
  const { data: learner } = await supabase.from('learners').select('id, name, class_id').eq('id', learnerId).maybeSingle()
  if (!learner) return { success: false, error: 'Learner not found' }
  const r = await classAccessOrError(learner.class_id, false)
  if ('error' in r) return { success: false, error: r.error }

  const update: Record<string, string | null> = {}
  if (fields.name !== undefined) {
    const name = cleanText(fields.name, 150)
    if (!name) return { success: false, error: 'Learner name is required' }
    update.name = name
  }
  if (fields.gender !== undefined) {
    const g = genderCode(fields.gender)
    if (fields.gender && !g) return { success: false, error: 'Gender must be M or F' }
    update.gender = g
  }
  if (fields.admission_number !== undefined) update.admission_number = cleanText(fields.admission_number, 50)
  if (fields.parent_phone !== undefined) update.parent_phone = cleanText(fields.parent_phone, 40)
  if (fields.birth_cert_number !== undefined) update.birth_cert_number = cleanText(fields.birth_cert_number, 50)
  if (Object.keys(update).length === 0) return { success: true }

  const { error } = await supabase.from('learners').update(update).eq('id', learnerId)
  if (error) {
    console.error('[updateLearner]', error.message)
    return { success: false, error: 'Could not update the learner' }
  }
  return { success: true }
}

/** Save parent phone numbers for learners of one class (file import). Numbers
 * that are already saved stay unless `replace` is set. Never adds a learner. */
export async function importParentPhones(
  classId: string,
  entries: { learnerId: string; phone: string }[],
  replace: boolean,
): Promise<{ success: true; saved: string[] } | { success: false; error: string }> {
  if (!isUuid(classId)) return { success: false, error: 'Class not found' }
  if (!Array.isArray(entries) || entries.length === 0) return { success: false, error: 'There are no numbers to save' }
  if (entries.length > MAX_IMPORT) return { success: false, error: `Import at most ${MAX_IMPORT} numbers at a time` }
  const r = await classAccessOrError(classId, false)
  if ('error' in r) return { success: false, error: r.error ?? 'Please log in again.' }

  const phones = new Map<string, string>()
  for (const e of entries) {
    const phone = typeof e?.phone === 'string' ? localMobile(e.phone) : null
    if (!isUuid(e?.learnerId) || !phone) return { success: false, error: 'One of the phone numbers is not right. Choose the file again.' }
    phones.set(e.learnerId, phone)
  }

  const supabase = await createClient()
  const { data: learners, error } = await supabase
    .from('learners').select('id, parent_phone').eq('class_id', classId).in('id', [...phones.keys()])
  if (error) return { success: false, error: 'Could not read the class list' }
  const due = (learners || []).filter((l) => replace === true || !l.parent_phone?.trim())

  const saved: string[] = []
  for (let i = 0; i < due.length; i += 20) {
    await Promise.all(due.slice(i, i + 20).map(async (l) => {
      const { error } = await supabase.from('learners').update({ parent_phone: phones.get(l.id) }).eq('id', l.id).eq('class_id', classId)
      if (error) console.error('[importParentPhones]', error.message)
      else saved.push(l.id)
    }))
  }
  if (saved.length > 0) {
    await logActivity({
      schoolId: r.access.schoolId,
      classId,
      action: 'parent_phones_imported',
      details: `Imported ${saved.length} parent phone ${saved.length === 1 ? 'number' : 'numbers'}`,
      actor: r.access.actor,
    })
  }
  return { success: true, saved }
}

/** Delete a learner (and, through the database, their marks). */
export async function deleteLearner(learnerId: string): Promise<{ success: boolean; error?: string }> {
  if (!isUuid(learnerId)) return { success: false, error: 'Learner not found' }
  const supabase = await createClient()
  const { data: learner } = await supabase.from('learners').select('id, name, class_id').eq('id', learnerId).maybeSingle()
  if (!learner) return { success: false, error: 'Learner not found' }
  const r = await classAccessOrError(learner.class_id, true)
  if ('error' in r) return { success: false, error: r.error }

  // Deleting a learner removes them completely: marks go with the learner
  // (ON DELETE CASCADE), and their KJSEA/KPSEA results are removed here too,
  // so they no longer appear on the results sheet as "Learner record deleted".
  // Looked up first, removed only once the learner is really gone.
  const { data: candidates } = await supabase
    .from('national_exam_candidates')
    .select('id')
    .eq('learner_id', learnerId)
    .eq('school_id', r.access.schoolId)
  const candidateIds = (candidates || []).map((c) => c.id as string)

  const { error } = await supabase.from('learners').delete().eq('id', learnerId)
  if (error) {
    console.error('[deleteLearner]', error.message)
    return { success: false, error: 'Could not delete the learner' }
  }
  if (candidateIds.length > 0) {
    // national_exam_results rows go with their candidate (ON DELETE CASCADE).
    const { error: neErr } = await supabase.from('national_exam_candidates').delete().in('id', candidateIds)
    if (neErr) console.error('[deleteLearner] national exam results not removed:', neErr.message)
  }
  await logActivity({
    schoolId: r.access.schoolId,
    classId: learner.class_id,
    action: 'learner_deleted',
    details: `Deleted learner ${learner.name}${candidateIds.length ? ' and their KJSEA/KPSEA results' : ''}`,
    actor: r.access.actor,
  })
  return { success: true }
}

/**
 * Moves learners through the database function promote_learners (kind
 * 'transfer'): all or nothing, recorded in learner_class_history, so past
 * marklists still show them under the class they sat the exam in.
 */
async function recordedMove(schoolId: string, ids: string[], targetClassId: string, actor: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createClient()
  const { error } = await supabase.rpc('promote_learners', {
    p_school_id: schoolId,
    p_academic_year: new Date().getFullYear(),
    p_moves: ids.map((id) => ({ learner_id: id, to_class_id: targetClassId, to_status: 'active' })),
    p_actor: actor,
    p_kind: 'transfer',
  })
  if (error) {
    console.error('[learners] move failed:', error.message)
    return { ok: false, error: `Nothing was moved: ${error.message}` }
  }
  return { ok: true }
}

/** Move several learners of one class to another class of the same school. */
export async function moveLearners(
  fromClassId: string,
  learnerIds: string[],
  targetClassId: string,
): Promise<{ success: boolean; error?: string; moved?: number }> {
  if (!isUuid(fromClassId) || !isUuid(targetClassId) || fromClassId === targetClassId) return { success: false, error: 'Choose a different class' }
  if (!Array.isArray(learnerIds) || learnerIds.length === 0 || learnerIds.length > MAX_IMPORT || !learnerIds.every(isUuid)) {
    return { success: false, error: 'Select the learners to move' }
  }
  const r = await classAccessOrError(fromClassId, true)
  if ('error' in r) return { success: false, error: r.error }

  const supabase = await createClient()
  const { data: target } = await supabase.from('classes').select('id, name, school_id').eq('id', targetClassId).maybeSingle()
  if (!target || target.school_id !== r.access.schoolId) return { success: false, error: 'Target class not found in this school' }

  const ids = [...new Set(learnerIds)]
  const inClass = await learnersInClass(ids, fromClassId)
  if (inClass.length !== ids.length) return { success: false, error: 'Some learners are no longer in this class. Refresh and try again.' }

  const movedRes = await recordedMove(r.access.schoolId, ids, targetClassId, r.access.actor)
  if (!movedRes.ok) return { success: false, error: movedRes.error }
  const data = ids.map((id) => ({ id }))
  // Same details format as before: the Learners page reads these entries.
  await logActivity({
    schoolId: r.access.schoolId,
    classId: fromClassId,
    action: 'promote_students',
    details: `Promoted ${data?.length || 0} students from ${r.access.className} to ${target.name}. Learners: ${ids.join(', ')}`,
    actor: r.access.actor,
  })
  return { success: true, moved: data?.length || 0 }
}
