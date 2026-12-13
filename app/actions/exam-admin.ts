'use server'

import { createClient } from '@/lib/supabase/server'
import { getIdentity, isUuid, logActivity, superAdminActor } from '@/lib/server/access'

// Exam sessions, exam types, deadlines and per-subject deadline extensions,
// managed by the school admin. SECURITY: these used to be browser writes
// with the public key (anyone could unlock exams, move deadlines or delete
// a session with all its marks). Now: the signed-in admin of that school,
// or the ShuleTech super admin.

type Result = { success: boolean; error?: string }
const LOGIN_AGAIN = 'Please log in as the school admin again.'

async function adminActor(schoolId: string | null | undefined): Promise<string | null> {
  if (!schoolId) return null
  const id = await getIdentity()
  if (id.adminSchoolId === schoolId) return 'School admin'
  if (id.superAdmin) return superAdminActor(id)
  return null
}

interface SessionInfo {
  id: string
  class_id: string
  schoolId: string
  label: string
}

async function loadSession(sessionId: string): Promise<SessionInfo | null> {
  if (!isUuid(sessionId)) return null
  const supabase = await createClient()
  const { data } = await supabase
    .from('sessions')
    .select('id, class_id, term, year, exam_types ( name ), classes:class_id ( name, school_id )')
    .eq('id', sessionId)
    .maybeSingle()
  if (!data) return null
  const cls = (Array.isArray(data.classes) ? data.classes[0] : data.classes) as { name?: string; school_id?: string } | null
  const exam = (Array.isArray(data.exam_types) ? data.exam_types[0] : data.exam_types) as { name?: string } | null
  if (!cls?.school_id) return null
  return {
    id: data.id,
    class_id: data.class_id,
    schoolId: cls.school_id,
    label: `${cls.name || 'Class'} - ${exam?.name || 'Exam'} ${data.term} ${data.year}`,
  }
}

/** Lock or unlock an exam session. */
export async function setSessionLock(sessionId: string, locked: boolean): Promise<Result> {
  const s = await loadSession(sessionId)
  if (!s) return { success: false, error: 'Exam session not found' }
  const actor = await adminActor(s.schoolId)
  if (!actor) return { success: false, error: LOGIN_AGAIN }
  const supabase = await createClient()
  const { error } = await supabase
    .from('sessions')
    .update(locked
      ? { is_locked: true, locked_at: new Date().toISOString(), locked_by: 'Admin' }
      : { is_locked: false, locked_at: null, locked_by: null })
    .eq('id', s.id)
  if (error) return { success: false, error: 'Could not update the exam lock' }
  await logActivity({ schoolId: s.schoolId, classId: s.class_id, action: locked ? 'exam_locked' : 'exam_unlocked', details: `${locked ? 'Locked' : 'Unlocked'} exam: ${s.label}`, actor })
  return { success: true }
}

function parseDeadline(iso: string | null): { ok: true; value: string | null } | { ok: false } {
  if (iso === null) return { ok: true, value: null }
  if (typeof iso !== 'string') return { ok: false }
  const t = new Date(iso).getTime()
  if (!Number.isFinite(t)) return { ok: false }
  return { ok: true, value: new Date(t).toISOString() }
}

/** Set (ISO date) or clear (null) a session's marks-entry deadline. */
export async function setSessionDeadline(sessionId: string, deadlineIso: string | null): Promise<Result> {
  const d = parseDeadline(deadlineIso)
  if (!d.ok) return { success: false, error: 'Enter a valid date and time' }
  const s = await loadSession(sessionId)
  if (!s) return { success: false, error: 'Exam session not found' }
  const actor = await adminActor(s.schoolId)
  if (!actor) return { success: false, error: LOGIN_AGAIN }
  const supabase = await createClient()
  const { error } = await supabase.from('sessions').update({ deadline_datetime: d.value }).eq('id', s.id)
  if (error) return { success: false, error: 'Could not save the deadline' }
  await logActivity({ schoolId: s.schoolId, classId: s.class_id, action: 'deadline_set', details: d.value ? `Set deadline ${d.value} for ${s.label}` : `Cleared deadline for ${s.label}`, actor })
  return { success: true }
}

async function deleteSessionRows(sessionIds: string[]): Promise<boolean> {
  if (sessionIds.length === 0) return true
  const supabase = await createClient()
  // audit_logs may not exist in every database; ignore its errors.
  await supabase.from('audit_logs').delete().in('session_id', sessionIds)
  const { error: marksErr } = await supabase.from('marks').delete().in('session_id', sessionIds)
  if (marksErr) return false
  const { error } = await supabase.from('sessions').delete().in('id', sessionIds)
  return !error
}

/** Delete an exam session and every mark entered for it. */
export async function deleteExamSession(sessionId: string): Promise<Result> {
  const s = await loadSession(sessionId)
  if (!s) return { success: false, error: 'Exam session not found' }
  const actor = await adminActor(s.schoolId)
  if (!actor) return { success: false, error: LOGIN_AGAIN }
  if (!(await deleteSessionRows([s.id]))) return { success: false, error: 'Could not delete the session' }
  await logActivity({ schoolId: s.schoolId, classId: s.class_id, action: 'session_deleted', details: `Deleted exam session: ${s.label}`, actor })
  return { success: true }
}

// ---- Exam types ----------------------------------------------------------

function cleanExamName(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const t = v.trim().replace(/\s+/g, ' ')
  return t && t.length <= 80 ? t : null
}

async function cleanClassIds(schoolId: string, ids: unknown): Promise<string[] | null | 'invalid'> {
  if (ids === null || ids === undefined) return null
  if (!Array.isArray(ids) || ids.length > 500 || !ids.every(isUuid)) return 'invalid'
  if (ids.length === 0) return null
  const unique = [...new Set(ids as string[])]
  const supabase = await createClient()
  const { data } = await supabase.from('classes').select('id').eq('school_id', schoolId).in('id', unique)
  if ((data || []).length !== unique.length) return 'invalid'
  return unique
}

export async function createExamType(schoolId: string, name: string, allowedClassIds: string[] | null): Promise<{ success: boolean; error?: string; examType?: any }> {
  if (!isUuid(schoolId)) return { success: false, error: 'School not found' }
  const actor = await adminActor(schoolId)
  if (!actor) return { success: false, error: LOGIN_AGAIN }
  const clean = cleanExamName(name)
  if (!clean) return { success: false, error: 'Enter an exam type name' }
  const classIds = await cleanClassIds(schoolId, allowedClassIds)
  if (classIds === 'invalid') return { success: false, error: 'Invalid class selection' }
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('exam_types')
    .insert({ name: clean, school_id: schoolId, allowed_class_ids: classIds })
    .select()
    .single()
  if (error || !data) return { success: false, error: error?.code === '23505' ? `"${clean}" already exists` : 'Could not add the exam type' }
  await logActivity({ schoolId, action: 'exam_type_created', details: `Added exam type "${clean}"`, actor })
  return { success: true, examType: data }
}

export async function updateExamType(examTypeId: string, name: string, allowedClassIds: string[] | null): Promise<Result> {
  if (!isUuid(examTypeId)) return { success: false, error: 'Exam type not found' }
  const supabase = await createClient()
  const { data: et } = await supabase.from('exam_types').select('id, school_id').eq('id', examTypeId).maybeSingle()
  if (!et) return { success: false, error: 'Exam type not found' }
  const actor = await adminActor(et.school_id)
  if (!actor) return { success: false, error: LOGIN_AGAIN }
  const clean = cleanExamName(name)
  if (!clean) return { success: false, error: 'Exam type name cannot be empty' }
  const classIds = await cleanClassIds(et.school_id, allowedClassIds)
  if (classIds === 'invalid') return { success: false, error: 'Invalid class selection' }
  const { error } = await supabase.from('exam_types').update({ name: clean, allowed_class_ids: classIds }).eq('id', examTypeId)
  if (error) return { success: false, error: error.code === '23505' ? `"${clean}" already exists` : 'Could not update the exam type' }
  await logActivity({ schoolId: et.school_id, action: 'exam_type_renamed', details: `Updated exam type "${clean}" (classes: ${classIds ? classIds.length : 'all'})`, actor })
  return { success: true }
}

/** Delete an exam type with all its sessions and their marks. */
export async function deleteExamType(examTypeId: string): Promise<Result> {
  if (!isUuid(examTypeId)) return { success: false, error: 'Exam type not found' }
  const supabase = await createClient()
  const { data: et } = await supabase.from('exam_types').select('id, name, school_id').eq('id', examTypeId).maybeSingle()
  if (!et) return { success: false, error: 'Exam type not found' }
  const actor = await adminActor(et.school_id)
  if (!actor) return { success: false, error: LOGIN_AGAIN }

  const { data: sessions } = await supabase.from('sessions').select('id').eq('exam_type_id', examTypeId)
  if (!(await deleteSessionRows((sessions || []).map((s) => s.id as string)))) {
    return { success: false, error: 'Could not delete the exam sessions of this exam type' }
  }
  // Table may not exist in every database; ignore its errors.
  await supabase.from('analytics_sessions').delete().eq('exam_type_id', examTypeId)
  const { error } = await supabase.from('exam_types').delete().eq('id', examTypeId).eq('school_id', et.school_id)
  if (error) return { success: false, error: 'Could not delete the exam type' }
  await logActivity({ schoolId: et.school_id, action: 'exam_type_deleted', details: `Deleted exam type "${et.name}" and ${(sessions || []).length} session(s)`, actor })
  return { success: true }
}

// ---- Per-subject deadline extensions --------------------------------------

/** Give one subject of a session its own deadline (ISO), or remove it (null). */
export async function setSubjectDeadlineOverride(sessionId: string, subjectId: string, deadlineIso: string | null): Promise<Result> {
  if (!isUuid(subjectId)) return { success: false, error: 'Subject not found' }
  const d = parseDeadline(deadlineIso)
  if (!d.ok) return { success: false, error: 'Enter a valid date and time' }
  const s = await loadSession(sessionId)
  if (!s) return { success: false, error: 'Exam session not found' }
  const actor = await adminActor(s.schoolId)
  if (!actor) return { success: false, error: LOGIN_AGAIN }
  const supabase = await createClient()
  const { data: subject } = await supabase.from('subjects').select('id, name, class_id').eq('id', subjectId).maybeSingle()
  if (!subject || subject.class_id !== s.class_id) return { success: false, error: 'Subject not found in this class' }

  const { error } = d.value
    ? await supabase
        .from('teacher_deadline_overrides')
        .upsert({ session_id: s.id, subject_id: subjectId, deadline_datetime: d.value, set_by: actor, updated_at: new Date().toISOString() }, { onConflict: 'session_id,subject_id' })
    : await supabase.from('teacher_deadline_overrides').delete().eq('session_id', s.id).eq('subject_id', subjectId)
  if (error) return { success: false, error: 'Could not save the deadline extension' }
  await logActivity({
    schoolId: s.schoolId,
    classId: s.class_id,
    action: d.value ? 'subject_deadline_extended' : 'subject_deadline_cleared',
    details: d.value ? `Extended ${subject.name} deadline to ${d.value} for ${s.label}` : `Removed ${subject.name} deadline extension for ${s.label}`,
    actor,
  })
  return { success: true }
}
