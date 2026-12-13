'use server'

// Admin Portal > Completed Learners. School admin or super admin only.
// Read only: the promotion (app/actions/promotion.ts) is what completes a
// learner, and its history (migration 028) says in which year and class.

import { createClient } from '@/lib/supabase/server'
import { getIdentity, isUuid } from '@/lib/server/access'
import { fetchAllRows } from '@/lib/fetch-all-rows'
import { rankClass, usesPointsEntry, type ScoreRow } from '@/lib/class-results'
import { groupCompleted, type CompletedClass, type CompletedLearner } from '@/lib/completed-learners'
import { getLevelByTotal } from '@/lib/grading-utils'
import { isNationalExamCode, summarizeLearner } from '@/lib/national-exams'
import { newestFirst } from '@/lib/parent-portal'

type Supabase = Awaited<ReturnType<typeof createClient>>
const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] : v) ?? null
const chunks = <T,>(list: T[], size = 100): T[][] =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size))

export interface CompletedData {
  /** years with completed learners, newest first */
  years: number[]
  year: number | null
  classes: CompletedClass[]
}

interface HistoryRow {
  learner_id: string
  academic_year: number
  from_class_id: string | null
  from_class_name: string | null
}

interface LearnerRow {
  id: string
  name: string
  admission_number: string | null
  gender: string | null
  parent_phone: string | null
}

export async function getCompletedLearners(
  schoolId: string,
  wantedYear?: number,
): Promise<{ ok: true; data: CompletedData } | { ok: false; error: string }> {
  if (!isUuid(schoolId)) return { ok: false, error: 'School not found' }
  const id = await getIdentity()
  if (id.adminSchoolId !== schoolId && !id.superAdmin) return { ok: false, error: 'Please log in as the school admin again.' }
  try {
    const supabase = await createClient()
    const [school, history] = await Promise.all([
      supabase.from('schools').select('name, code').eq('id', schoolId).single(),
      fetchAllRows<HistoryRow>((from, to) =>
        supabase
          .from('learner_class_history').select('learner_id, academic_year, from_class_id, from_class_name')
          .eq('school_id', schoolId).eq('to_status', 'completed').eq('undone', false).order('id').range(from, to)),
    ])
    if (school.error) throw new Error(school.error.message)

    const years = [...new Set(history.map((h) => h.academic_year))].sort((a, b) => b - a)
    if (years.length === 0) return { ok: true, data: { years, year: null, classes: [] } }
    const year = wantedYear !== undefined && years.includes(wantedYear) ? wantedYear : years[0]
    // One row per learner, whatever the history holds.
    const rows = [...new Map(history.filter((h) => h.academic_year === year).map((h) => [h.learner_id, h])).values()]
    const ids = rows.map((h) => h.learner_id)

    const [learners, national, results] = await Promise.all([
      loadLearners(supabase, ids),
      loadNational(supabase, schoolId, ids, year),
      loadLastExams(supabase, rows, year, school.data),
    ])
    const list = rows.flatMap((h): CompletedLearner[] => {
      const l = learners.get(h.learner_id)
      return l ? [{
        id: l.id, name: l.name, admissionNumber: l.admission_number, gender: l.gender, parentPhone: l.parent_phone,
        className: h.from_class_name || 'No class', average: results.byLearner.get(l.id)?.average ?? null,
        level: results.byLearner.get(l.id)?.level ?? null, national: national.get(l.id) ?? null,
      }] : []
    })
    return { ok: true, data: { years, year, classes: groupCompleted(list, results.exams) } }
  } catch (err) {
    console.error('[getCompletedLearners]', err)
    return { ok: false, error: 'Could not load the learners. Please try again.' }
  }
}

/** Only those still completed: one brought back to a class since is not listed. */
async function loadLearners(supabase: Supabase, ids: string[]): Promise<Map<string, LearnerRow>> {
  const pages = await Promise.all(chunks(ids).map(async (part) => {
    const { data, error } = await supabase
      .from('learners').select('id, name, admission_number, gender, parent_phone').in('id', part).eq('status', 'completed')
    if (error) throw new Error(error.message)
    return (data || []) as LearnerRow[]
  }))
  return new Map(pages.flat().map((l) => [l.id, l]))
}

async function loadNational(supabase: Supabase, schoolId: string, ids: string[], year: number): Promise<Map<string, CompletedLearner['national']>> {
  const out = new Map<string, CompletedLearner['national']>()
  await Promise.all(chunks(ids, 50).map(async (part) => {
    const { data, error } = await supabase
      .from('national_exam_candidates').select('learner_id, exam, national_exam_results ( subject_code, points )')
      .eq('school_id', schoolId).eq('year', year).in('learner_id', part)
    if (error) throw new Error(error.message)
    for (const c of data || []) {
      if (!isNationalExamCode(c.exam)) continue
      const points = Object.fromEntries(((c.national_exam_results || []) as { subject_code: string; points: number }[]).map((r) => [r.subject_code, r.points]))
      const sum = summarizeLearner(c.exam, points)
      if (sum.areasEntered > 0) out.set(c.learner_id, { exam: c.exam, points: sum.totalPoints, outOf: sum.maxTotal, level: sum.overallLevel?.level ?? '-' })
    }
  }))
  return out
}

/** Each class's last exam with marks that year, worked out as on the marklist. */
async function loadLastExams(supabase: Supabase, rows: HistoryRow[], year: number, school: { name: string; code: string }) {
  const byLearner = new Map<string, { average: number; level: string | null }>()
  const exams: Record<string, string> = {}
  const classes = new Map(rows.flatMap((h) => (h.from_class_id && h.from_class_name ? [[h.from_class_id, h.from_class_name] as const] : [])))
  await Promise.all([...classes].map(async ([classId, className]) => {
    const [sessions, subjects] = await Promise.all([
      supabase.from('sessions').select('id, term, year, exam_types ( name, display_order )').eq('class_id', classId).eq('year', year).not('exam_type_id', 'is', null),
      supabase.from('subjects').select('id').eq('class_id', classId),
    ])
    if (sessions.error || subjects.error) throw new Error(sessions.error?.message || subjects.error?.message)
    const ordered = newestFirst((sessions.data || []).map((s) => {
      const type = one(s.exam_types as { name: string; display_order: number | null }[] | { name: string; display_order: number | null } | null)
      return { id: s.id as string, term: s.term as string, year: s.year as number, exam: type?.name || 'Exam', order: type?.display_order ?? null }
    }))
    const finished = rows.filter((h) => h.from_class_id === classId).map((h) => ({ id: h.learner_id }))
    for (const s of ordered) {
      const marks = await fetchAllRows<ScoreRow>((from, to) =>
        supabase.from('marks').select('learner_id, subject_id, score').eq('session_id', s.id).order('id').range(from, to))
      const ranked = rankClass({
        learners: finished, subjects: subjects.data || [], marks, className, schoolName: school.name, pointsEntry: usesPointsEntry(school.code, className),
      })
      if (ranked.length === 0) continue
      exams[className] = `${s.exam}, ${s.term}`
      for (const r of ranked) {
        byLearner.set(r.learner.id, { average: r.average, level: getLevelByTotal(r.total, r.subjectsWithMarks, className, school.name)?.level ?? null })
      }
      return
    }
  }))
  return { byLearner, exams }
}
