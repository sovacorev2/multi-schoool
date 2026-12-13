// What the staff screens for messages and reminders need to know about one
// exam. SERVER ONLY.

import { createClient } from '@/lib/supabase/server'
import { fetchAllRows } from '@/lib/fetch-all-rows'
import { getClassAccess, isUuid, type ClassAccess } from '@/lib/server/access'
import { portalSettings } from '@/lib/server/parent-links'
import { examTitle } from '@/lib/parent-portal'

const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] : v) ?? null

export interface StaffExam {
  id: string
  title: string
  releasedAt: string | null
}

/** The exam, if this login is the class teacher or the admin and parent pages are on. */
export async function examForStaff(sessionId: unknown): Promise<{ ok: true; access: ClassAccess; exam: StaffExam } | { ok: false; error: string }> {
  if (!isUuid(sessionId)) return { ok: false, error: 'Exam not found' }
  const supabase = await createClient()
  const { data } = await supabase.from('sessions').select('id, class_id, term, year, exam_types ( name )').eq('id', sessionId).maybeSingle()
  if (!data) return { ok: false, error: 'Exam not found' }
  const access = await getClassAccess(data.class_id)
  if (!access) return { ok: false, error: 'Please log in again.' }
  if (!access.allSubjects) return { ok: false, error: 'Only the class teacher or the school admin can do this.' }
  if (!(await portalSettings(access.schoolId)).on) return { ok: false, error: 'Parent pages are not switched on for this school.' }
  const { data: release, error } = await supabase.from('sessions').select('released_at').eq('id', sessionId).single()
  if (error) return { ok: false, error: 'Could not check the exam. Please try again.' }
  const name = (one(data.exam_types as any) as { name?: string } | null)?.name || 'Exam'
  return { ok: true, access, exam: { id: sessionId, title: examTitle({ exam: name, term: data.term, year: data.year }), releasedAt: release.released_at } }
}

export interface ExamLearner {
  id: string
  name: string
  parent_phone: string | null
  status: string | null
}

/** Everyone with marks in the exam who has not left, including learners who moved up since. */
export async function learnersInExam(sessionId: string): Promise<ExamLearner[]> {
  const supabase = await createClient()
  const marks = await fetchAllRows<{ learner_id: string }>((from, to) =>
    supabase.from('marks').select('learner_id').eq('session_id', sessionId).order('id').range(from, to))
  const ids = [...new Set(marks.map((m) => m.learner_id))]
  const out: ExamLearner[] = []
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await supabase.from('learners').select('id, name, parent_phone, status').in('id', ids.slice(i, i + 100))
    if (error) throw new Error(error.message)
    out.push(...((data || []) as ExamLearner[]))
  }
  return out.filter((l) => l.status !== 'left').sort((a, b) => a.name.localeCompare(b.name))
}
