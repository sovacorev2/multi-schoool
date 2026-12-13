// What a parent sees. SERVER ONLY, and only after findLink() and
// phoneIsKnown() said yes. Every read here is limited to released exams.

import { createClient } from '@/lib/supabase/server'
import { fetchAllRows } from '@/lib/fetch-all-rows'
import { classInGrade, fetchGradeRanking, getGradeName } from '@/lib/grade-ranking'
import { getLevelByTotal, getSubjectLevelPoints, isBandedPositionSchool } from '@/lib/grading-utils'
import { rankClass, usesPointsEntry, type ScoreRow } from '@/lib/class-results'
import { NATIONAL_EXAMS, isNationalExamCode, levelForPoints, summarizeLearner, type NationalExamCode } from '@/lib/national-exams'
import { newestFirst } from '@/lib/parent-portal'
import { childProgress, type Progress, type SubjectScore } from '@/lib/parent-progress'
import type { ParentLink } from '@/lib/server/parent-links'
import { buildTermHistory, type HistoryExam } from '@/lib/term-history'

const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] : v) ?? null

export interface ParentExam {
  sessionId: string
  classId: string
  className: string
  exam: string
  examTypeId: string
  term: string
  year: number
  order: number | null
  releasedAt: string
  /** average as a percentage, and the overall level */
  average: number
  level: string
}

export interface NationalResult {
  exam: NationalExamCode
  title: string
  year: number
  className: string
  assessmentNumber: string | null
  areas: { name: string; level: string; label: string; points: number }[]
  totalPoints: number
  maxTotal: number
  /** the most one learning area can score */
  maxPoints: number
  level: string
}

/** The exams released for this child, newest first. */
export async function releasedExams(link: ParentLink): Promise<ParentExam[]> {
  const supabase = await createClient()
  type Row = ScoreRow & { subjects: any; sessions: any }
  const marks = await fetchAllRows<Row>((from, to) =>
    supabase
      .from('marks')
      .select(`learner_id, subject_id, score, subjects ( class_id ),
        sessions!inner ( id, class_id, exam_type_id, term, year, released_at, exam_types ( name, display_order ), classes:class_id ( name, school_id ) )`)
      .eq('learner_id', link.learner.id)
      .not('sessions.released_at', 'is', null)
      .order('id')
      .range(from, to) as any)

  const bySession = new Map<string, Row[]>()
  for (const m of marks) {
    const s = one(m.sessions) as any
    // The marklist counts only subjects of the class, in exams of this school.
    if (!s?.released_at || !s.exam_type_id || one(s.classes as any)?.school_id !== link.school.id || one(m.subjects)?.class_id !== s.class_id) continue
    bySession.set(s.id, [...(bySession.get(s.id) ?? []), m])
  }
  const exams: ParentExam[] = []
  for (const [sessionId, rows] of bySession) {
    const s = one(rows[0].sessions) as any
    const className = one(s.classes as any)!.name as string
    const [r] = rankClass({
      learners: [{ id: link.learner.id }], subjects: rows.map((m) => ({ id: m.subject_id })), marks: rows,
      className, schoolName: link.school.name, pointsEntry: usesPointsEntry(link.school.code, className),
    })
    if (!r) continue
    const type = one(s.exam_types as any) as { name: string; display_order: number | null } | null
    exams.push({
      sessionId, classId: s.class_id, className, exam: type?.name || 'Exam', examTypeId: s.exam_type_id, term: s.term, year: s.year,
      order: type?.display_order ?? null, releasedAt: s.released_at, average: r.average,
      level: getLevelByTotal(r.total, r.subjectsWithMarks, className, link.school.name)?.level || '-',
    })
  }
  return newestFirst(exams)
}

export interface ExamDetail {
  subjects: { id: string; name: string; standard_code: string | null }[]
  marks: Record<string, number | null>
  lines: SubjectScore[]
  /** the most one subject can score: 100, or 4 where the school enters points */
  outOf: number
  total: number
  average: number
  level: string
  /** null when the school hides positions */
  position: { rank: number; of: number } | null
  /** null when hidden, when there is one class only, or until every class of the grade is released */
  overall: { rank: number; of: number; gradeName: string } | null
}

/** Marks and position in one released exam. Null if this child has no marks in it. */
export async function examDetail(link: ParentLink, exam: ParentExam): Promise<ExamDetail | null> {
  const supabase = await createClient()
  const [subjects, marks] = await Promise.all([
    supabase.from('subjects').select('id, name, standard_code').eq('class_id', exam.classId).order('sort_order').order('name'),
    fetchAllRows<ScoreRow>((from, to) =>
      supabase.from('marks').select('learner_id, subject_id, score').eq('session_id', exam.sessionId).order('id').range(from, to)),
  ])
  if (subjects.error) throw new Error(subjects.error.message)
  const list = (subjects.data || []) as ExamDetail['subjects']
  const schoolName = link.school.name
  const ranked = rankClass({
    learners: [...new Set(marks.map((m) => m.learner_id))].map((id) => ({ id })),
    subjects: list, marks, className: exam.className, schoolName, pointsEntry: usesPointsEntry(link.school.code, exam.className),
  })
  const mine = ranked.find((r) => r.learner.id === link.learner.id)
  if (!mine) return null
  return {
    subjects: list,
    marks: mine.marks,
    lines: list.flatMap((s) => {
      const score = mine.marks[s.id]
      return score === null ? [] : [{ name: s.name, code: s.standard_code, score, level: getSubjectLevelPoints(score, exam.className, schoolName)?.level || '-' }]
    }),
    outOf: usesPointsEntry(link.school.code, exam.className) ? 4 : 100,
    total: mine.total,
    average: mine.average,
    level: exam.level,
    position: link.school.positions ? { rank: mine.rank, of: ranked.length } : null,
    overall: link.school.positions ? await gradePosition(link, exam) : null,
  }
}

/** How this exam compares with the child's exam before it. */
export async function examProgress(link: ParentLink, exam: ParentExam, detail: ExamDetail, before: ParentExam | null): Promise<Progress> {
  const now = { average: detail.average, subjects: detail.lines }
  // Marks out of 4 and marks out of 100 cannot be compared.
  const points = (e: ParentExam) => usesPointsEntry(link.school.code, e.className)
  if (!before || points(before) !== points(exam)) return childProgress(now, null)
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('marks').select('score, subjects!inner ( name, standard_code, class_id )')
    .eq('session_id', before.sessionId).eq('learner_id', link.learner.id).eq('subjects.class_id', before.classId).order('id')
  if (error) throw new Error(error.message)
  const subjects = (data || []).flatMap((m): SubjectScore[] => {
    const s = one(m.subjects as any) as { name: string; standard_code: string | null } | null
    return !s || m.score === null || Number.isNaN(Number(m.score)) ? [] : [{ name: s.name, code: s.standard_code, score: Number(m.score), level: '' }]
  })
  return childProgress(now, { average: before.average, subjects }, detail.outOf)
}

export interface ParentNote {
  body: string
  from: 'teacher' | 'school'
}

/** The messages written for this exam: about this child first, then to the class. */
export async function examNotes(link: ParentLink, exam: ParentExam): Promise<ParentNote[]> {
  const supabase = await createClient()
  const [own, cls] = await Promise.all([
    supabase.from('parent_learner_notes').select('body, signed_as').eq('session_id', exam.sessionId).eq('learner_id', link.learner.id).maybeSingle(),
    supabase.from('parent_class_notes').select('body, signed_as').eq('session_id', exam.sessionId).maybeSingle(),
  ])
  // The results matter more than the message, so a problem here is only noted.
  // It is also what happens before migration 038 has run.
  const failed = own.error || cls.error
  if (failed) console.error('[parent-portal] messages:', failed.message)
  return [own.data, cls.data].flatMap((n): ParentNote[] => (n ? [{ body: n.body, from: n.signed_as === 'school' ? 'school' : 'teacher' }] : []))
}

/** Same rule as the results messages, and only once no other class of the grade is still waiting. */
async function gradePosition(link: ParentLink, exam: ParentExam): Promise<ExamDetail['overall']> {
  if (isBandedPositionSchool(link.school.name)) return null
  const supabase = await createClient()
  const gradeName = getGradeName(exam.className)
  const { data, error } = await supabase
    .from('sessions').select('id, released_at, classes:class_id!inner ( name, school_id )')
    .eq('classes.school_id', link.school.id).eq('exam_type_id', exam.examTypeId).eq('term', exam.term).eq('year', exam.year)
  if (error) throw new Error(error.message)
  const waiting = (data || []).filter((s) => !s.released_at && classInGrade((one(s.classes as any) as any)?.name ?? '', gradeName)).map((s) => s.id as string)
  if (waiting.length > 0) {
    const { count, error } = await supabase.from('marks').select('id', { count: 'exact', head: true }).in('session_id', waiting)
    if (error || (count ?? 0) > 0) return null
  }
  const ranking = await fetchGradeRanking(supabase, link.school.id, exam.className, { exam_type_id: exam.examTypeId, term: exam.term, year: exam.year })
  const rank = ranking?.byLearner[link.learner.id]
  return ranking && ranking.classCount > 1 && rank ? { rank, of: ranking.totalInGrade, gradeName } : null
}

/** KJSEA and KPSEA results released for this child. Never a position. */
export async function nationalResults(link: ParentLink): Promise<NationalResult[]> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('national_exam_candidates')
    .select('exam, year, class_id, class_name, assessment_number, national_exam_results ( subject_code, points )')
    .eq('learner_id', link.learner.id).eq('school_id', link.school.id)
  if (error) throw new Error(error.message)
  const classIds = [...new Set((data || []).map((c) => c.class_id as string | null).filter((id): id is string => !!id))]
  if (classIds.length === 0) return []
  const { data: released, error: relError } = await supabase.from('national_exam_releases').select('class_id, exam, year').in('class_id', classIds)
  if (relError) throw new Error(relError.message)

  const out: NationalResult[] = []
  for (const c of data || []) {
    if (!isNationalExamCode(c.exam) || !(released || []).some((r) => r.class_id === c.class_id && r.exam === c.exam && r.year === c.year)) continue
    const exam = c.exam
    const points = Object.fromEntries(((c.national_exam_results || []) as { subject_code: string; points: number }[]).map((r) => [r.subject_code, r.points]))
    const sum = summarizeLearner(exam, points)
    if (sum.areasEntered === 0) continue
    out.push({
      exam, title: NATIONAL_EXAMS[exam].name, year: c.year, className: c.class_name, assessmentNumber: c.assessment_number ?? null,
      areas: NATIONAL_EXAMS[exam].learningAreas.flatMap((a) => {
        const level = levelForPoints(exam, points[a.code])
        return level ? [{ name: a.name, level: level.level, label: level.label, points: level.points }] : []
      }),
      totalPoints: sum.totalPoints, maxTotal: sum.maxTotal, maxPoints: NATIONAL_EXAMS[exam].maxPoints, level: sum.overallLevel?.level ?? '-',
    })
  }
  return out.sort((a, b) => b.year - a.year)
}

export interface ReportExtras {
  termHistory: Record<string, HistoryExam[]>
  teacherName: string | null
  initials: Record<string, string>
}

/** The graph, class teacher and teachers' initials printed on a report card. */
export async function reportExtras(link: ParentLink, exam: ParentExam): Promise<ReportExtras> {
  const supabase = await createClient()
  const [history, cls, assigned] = await Promise.all([
    fetchAllRows<any>((from, to) =>
      supabase.from('marks')
        .select('learner_id, score, sessions!inner(year, term, exam_type_id, released_at, exam_types(name, display_order))')
        .eq('learner_id', link.learner.id).eq('sessions.year', exam.year).not('sessions.released_at', 'is', null)
        .order('id').range(from, to)),
    supabase.from('classes').select('teacher_name').eq('id', exam.classId).maybeSingle(),
    supabase.from('teacher_assignments').select('subject_id, user_id').eq('class_id', exam.classId).eq('is_active', true).not('subject_id', 'is', null),
  ])
  const teacherIds = [...new Set((assigned.data || []).map((a) => a.user_id as string))]
  const { data: teachers } = teacherIds.length
    ? await supabase.from('teacher_accounts_public').select('id, first_name, last_name').in('id', teacherIds)
    : { data: [] }
  const letters = new Map((teachers || []).map((t) => [t.id, `${(t.first_name || '').trim().charAt(0)}${(t.last_name || '').trim().charAt(0)}`.toUpperCase()]))
  return {
    termHistory: buildTermHistory(history),
    teacherName: cls.data?.teacher_name ?? null,
    initials: Object.fromEntries((assigned.data || []).filter((a) => letters.has(a.user_id)).map((a) => [a.subject_id as string, letters.get(a.user_id)!])),
  }
}
