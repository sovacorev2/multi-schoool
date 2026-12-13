'use server'

import { createClient } from '@/lib/supabase/server'
import { canEditSubject, getClassAccess, isUuid, logActivity } from '@/lib/server/access'
import { currentSchoolYear } from '@/lib/server/school-year'
import { pastYearMessage, yearNotStartedMessage } from '@/lib/school-year'
import { clientIp, consumeQuota } from '@/lib/server/rate-limit'

// Marks entry and exam sessions, written on the server.
// SECURITY: these writes used to go straight from the browser with the
// public (anon) key, so anyone could change any school's marks. Now every
// write checks the signed login, the class, the subject assignment and the
// lock/deadline rules the marks page already showed.

const MAX_ENTRIES = 3000

export interface MarkEntry {
  learnerId: string
  subjectId: string
  /** null removes the mark (the teacher cleared the box) */
  score: number | null
}

interface SessionRow {
  id: string
  class_id: string
  exam_type_id: string | null
  term: string
  year: number
  is_locked: boolean | null
  deadline_datetime: string | null
}

function sessionOpen(s: SessionRow, now: number): boolean {
  if (s.is_locked) return false
  if (s.deadline_datetime && new Date(s.deadline_datetime).getTime() < now) return false
  return true
}

/**
 * Save (insert, update or clear) marks for one exam session.
 * Same rules as the marks page: a subject is editable when the session is
 * open (not locked, deadline not passed), or when the admin granted that
 * subject a deadline extension that has not expired yet.
 */
export async function saveMarks(
  sessionId: string,
  entries: MarkEntry[],
): Promise<{ success: boolean; saved?: number; error?: string }> {
  if (!isUuid(sessionId)) return { success: false, error: 'Exam session not found' }
  if (!Array.isArray(entries) || entries.length > MAX_ENTRIES) return { success: false, error: 'Too many marks in one save' }
  if (entries.length === 0) return { success: true, saved: 0 }

  const clean: MarkEntry[] = []
  for (const e of entries) {
    if (!e || !isUuid(e.learnerId) || !isUuid(e.subjectId)) return { success: false, error: 'Invalid mark entry' }
    if (e.score === null) {
      clean.push({ learnerId: e.learnerId, subjectId: e.subjectId, score: null })
      continue
    }
    const score = typeof e.score === 'number' ? e.score : Number.NaN
    if (!Number.isFinite(score) || score < 0 || score > 100) return { success: false, error: 'Marks must be between 0 and 100' }
    clean.push({ learnerId: e.learnerId, subjectId: e.subjectId, score })
  }

  const supabase = await createClient()
  const { data: session } = await supabase
    .from('sessions')
    .select('id, class_id, exam_type_id, term, year, is_locked, deadline_datetime')
    .eq('id', sessionId)
    .maybeSingle<SessionRow>()
  if (!session) return { success: false, error: 'Exam session not found' }

  const access = await getClassAccess(session.class_id)
  if (!access) return { success: false, error: 'Your login has expired. Please log in again.' }
  if (!access.schoolActive) return { success: false, error: 'This school account is locked.' }

  const subjectIds = [...new Set(clean.map((e) => e.subjectId))]
  const learnerIds = [...new Set(clean.map((e) => e.learnerId))]

  for (const sid of subjectIds) {
    if (!canEditSubject(access, sid)) return { success: false, error: 'You are not assigned to one of these subjects.' }
  }

  const [{ data: subjects }, { data: learners }, { data: overrides }] = await Promise.all([
    supabase.from('subjects').select('id').eq('class_id', session.class_id).in('id', subjectIds),
    supabase.from('learners').select('id, classes:class_id ( school_id )').in('id', learnerIds),
    supabase.from('teacher_deadline_overrides').select('subject_id, deadline_datetime').eq('session_id', sessionId).in('subject_id', subjectIds),
  ])
  if ((subjects || []).length !== subjectIds.length) return { success: false, error: 'A subject does not belong to this class.' }
  const sameSchool = (learners || []).filter((l: any) => {
    const c = Array.isArray(l.classes) ? l.classes[0] : l.classes
    return c?.school_id === access.schoolId
  })
  if (sameSchool.length !== learnerIds.length) return { success: false, error: 'A learner was not found in this school.' }

  const now = Date.now()
  const open = sessionOpen(session, now)
  const overrideBySubject = new Map((overrides || []).map((o: any) => [o.subject_id as string, o.deadline_datetime as string]))
  for (const sid of subjectIds) {
    const override = overrideBySubject.get(sid)
    const editable = override ? new Date(override).getTime() >= now : open
    if (!editable) return { success: false, error: 'This exam is locked or its deadline has passed.' }
  }

  const rows = clean.filter((e) => e.score !== null).map((e) => ({
    session_id: session.id,
    learner_id: e.learnerId,
    subject_id: e.subjectId,
    score: e.score,
    year: session.year,
    term: session.term,
    exam_type_id: session.exam_type_id || null,
  }))
  if (rows.length > 0) {
    const { error } = await supabase.from('marks').upsert(rows, { onConflict: 'session_id,learner_id,subject_id' })
    if (error) {
      console.error('[saveMarks]', error.message)
      return { success: false, error: 'Could not save marks. Please try again.' }
    }
  }

  // Cleared marks: one delete per subject, limited to this exam session.
  const clearedBySubject = new Map<string, string[]>()
  for (const e of clean) {
    if (e.score === null) clearedBySubject.set(e.subjectId, [...(clearedBySubject.get(e.subjectId) ?? []), e.learnerId])
  }
  for (const [subjectId, cleared] of clearedBySubject) {
    const { error } = await supabase
      .from('marks')
      .delete()
      .eq('session_id', session.id)
      .eq('subject_id', subjectId)
      .in('learner_id', cleared)
    if (error) {
      console.error('[saveMarks] clear', error.message)
      return { success: false, error: 'Could not clear a mark. Please try again.' }
    }
  }
  return { success: true, saved: clean.length }
}

/** One audit entry when a teacher presses Save (autosave does not log). */
export async function logMarksSubmitted(sessionId: string): Promise<void> {
  if (!isUuid(sessionId)) return
  const supabase = await createClient()
  const { data: session } = await supabase
    .from('sessions')
    .select('class_id, term, year, exam_types ( name )')
    .eq('id', sessionId)
    .maybeSingle()
  if (!session) return
  const access = await getClassAccess(session.class_id)
  if (!access) return
  const exam = (Array.isArray(session.exam_types) ? session.exam_types[0] : session.exam_types) as { name?: string } | null
  await logActivity({
    schoolId: access.schoolId,
    classId: access.classId,
    action: 'marks_submitted',
    details: `Saved marks for ${access.className} - ${exam?.name || 'Exam'} ${session.term} ${session.year}`,
    actor: access.actor,
  })
}

const TERMS = new Set(['Term 1', 'Term 2', 'Term 3'])

/** Create an exam session for a class (anyone who can open the class, as before). */
export async function createExamSession(
  classId: string,
  examTypeId: string,
  term: string,
  year: number,
): Promise<{ success: boolean; error?: string; session?: any }> {
  if (!isUuid(classId) || !isUuid(examTypeId)) return { success: false, error: 'Choose a class and exam type' }
  if (!TERMS.has(term)) return { success: false, error: 'Choose a term' }
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return { success: false, error: 'Choose a valid year' }

  const access = await getClassAccess(classId)
  if (!access) return { success: false, error: 'Your login has expired. Please log in again.' }
  if (!access.schoolActive) return { success: false, error: 'This school account is locked.' }

  const schoolYear = await currentSchoolYear(access.schoolId)
  if (schoolYear === null) return { success: false, error: 'Could not check the school year. Please try again.' }
  if (year > schoolYear) return { success: false, error: yearNotStartedMessage(year) }
  if (year < schoolYear && access.role !== 'admin') return { success: false, error: pastYearMessage(year, schoolYear) }

  const supabase = await createClient()
  const { data: examType } = await supabase.from('exam_types').select('id, name, school_id').eq('id', examTypeId).maybeSingle()
  if (!examType || (examType.school_id && examType.school_id !== access.schoolId)) {
    return { success: false, error: 'Exam type not found' }
  }

  const { data, error } = await supabase
    .from('sessions')
    .insert({ class_id: classId, school_id: access.schoolId, exam_type_id: examTypeId, term, year, is_locked: false })
    .select('*, exam_types(*)')
    .single()
  if (error || !data) {
    return { success: false, error: error?.code === '23505' ? 'This session already exists!' : 'Could not create the session' }
  }
  await logActivity({
    schoolId: access.schoolId,
    classId,
    action: 'session_created',
    details: `Created session: ${examType.name} - ${term} ${year} for ${access.className}`,
    actor: access.actor,
  })
  return { success: true, session: data }
}

/**
 * Lock this class's sessions whose deadline has passed. The marks page calls
 * it on load; the server decides which sessions are expired.
 */
export async function lockExpiredSessions(classId: string): Promise<{ lockedIds: string[]; lockedAt: string | null }> {
  if (!isUuid(classId)) return { lockedIds: [], lockedAt: null }
  const access = await getClassAccess(classId)
  if (!access) return { lockedIds: [], lockedAt: null }

  const supabase = await createClient()
  const nowIso = new Date().toISOString()
  const { data, error } = await supabase
    .from('sessions')
    .update({ is_locked: true, locked_at: nowIso, locked_by: 'System - Deadline' })
    .eq('class_id', classId)
    .eq('is_locked', false)
    .not('deadline_datetime', 'is', null)
    .lt('deadline_datetime', nowIso)
    .select('id, term, year, deadline_datetime, exam_types ( name )')
  if (error) {
    console.error('[lockExpiredSessions]', error.message)
    return { lockedIds: [], lockedAt: null }
  }
  for (const s of data || []) {
    const exam = (Array.isArray(s.exam_types) ? s.exam_types[0] : s.exam_types) as { name?: string } | null
    await logActivity({
      schoolId: access.schoolId,
      classId,
      action: 'deadline_auto_locked',
      details: `Session auto-locked: ${exam?.name || 'Exam'} - Deadline: ${s.deadline_datetime}`,
      actor: 'System',
    })
  }
  return { lockedIds: (data || []).map((s) => s.id as string), lockedAt: nowIso }
}

/**
 * Find or create the exam session for a class, exam type, term and year.
 * The class picker calls this BEFORE the teacher logs in (it always did),
 * so it stays open to the public but can only create an empty session for
 * a real class with an exam type of the same school that applies to that
 * class, in the year the school is in, and it is rate limited per IP.
 */
export async function ensureExamSession(
  classId: string,
  examTypeId: string,
  term: string,
  year: number,
): Promise<{ success: boolean; error?: string; session?: any; created?: boolean; wrongYear?: boolean }> {
  if (!isUuid(classId) || !isUuid(examTypeId)) return { success: false, error: 'Choose a class and exam type' }
  if (!TERMS.has(term)) return { success: false, error: 'Choose a term' }
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return { success: false, error: 'Choose a valid year' }

  const supabase = await createClient()
  const { data: existing } = await supabase
    .from('sessions')
    .select('*, exam_types(*)')
    .eq('class_id', classId)
    .eq('exam_type_id', examTypeId)
    .eq('term', term)
    .eq('year', year)
    .limit(1)
  if (existing && existing.length > 0) return { success: true, session: existing[0], created: false }

  const ip = await clientIp()
  if (!(await consumeQuota(`ensure-session:${ip}`, 30))) return { success: false, error: 'Too many requests. Please wait a few minutes.' }

  const [{ data: cls }, { data: examType }] = await Promise.all([
    supabase.from('classes').select('id, name, school_id').eq('id', classId).maybeSingle(),
    supabase.from('exam_types').select('id, name, school_id, allowed_class_ids').eq('id', examTypeId).maybeSingle(),
  ])
  if (!cls || !examType) return { success: false, error: 'Class or exam type not found' }
  if (examType.school_id && examType.school_id !== cls.school_id) return { success: false, error: 'Exam type not found' }
  const allowed = examType.allowed_class_ids
  if (Array.isArray(allowed) && allowed.length > 0 && !allowed.includes(classId)) return { success: false, error: 'This exam is not set for that class' }

  const schoolYear = await currentSchoolYear(cls.school_id)
  if (schoolYear === null) return { success: false, error: 'Could not check the school year. Please try again.' }
  if (year !== schoolYear) {
    return { success: false, wrongYear: true, error: year > schoolYear ? yearNotStartedMessage(year) : pastYearMessage(year, schoolYear) }
  }

  const { data, error } = await supabase
    .from('sessions')
    .insert({ class_id: classId, school_id: cls.school_id, exam_type_id: examTypeId, term, year, is_locked: false })
    .select('*, exam_types(*)')
    .single()
  if (error || !data) {
    // Created by someone else at the same moment: return theirs.
    const { data: again } = await supabase
      .from('sessions').select('*, exam_types(*)')
      .eq('class_id', classId).eq('exam_type_id', examTypeId).eq('term', term).eq('year', year).limit(1)
    if (again && again.length > 0) return { success: true, session: again[0], created: false }
    return { success: false, error: 'Could not create the exam session' }
  }
  await logActivity({
    schoolId: cls.school_id,
    classId,
    action: 'session_auto_created',
    details: `Auto-created session: ${examType.name} - ${term} ${year} for ${cls.name}`,
    actor: `${cls.name} class picker`,
  })
  return { success: true, session: data, created: true }
}
