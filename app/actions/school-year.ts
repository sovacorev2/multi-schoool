'use server'

import { createClient } from '@/lib/supabase/server'
import { getClassAccess, getIdentity, isUuid, logActivity, superAdminActor } from '@/lib/server/access'
import { currentSchoolYear } from '@/lib/server/school-year'
import { loadClassPromotions } from '@/lib/server/promotions'
import { sortClassesByLevel } from '@/lib/class-sort-utils'
import { pendingClasses, pendingText, type PendingClass } from '@/lib/promotion'
import { canStartYear, looksWronglyDated, promotionYear } from '@/lib/school-year'

const LOGIN_AGAIN = 'Please log in as the school admin again.'

async function adminActor(schoolId: string): Promise<string | null> {
  if (!isUuid(schoolId)) return null
  const id = await getIdentity()
  if (id.adminSchoolId === schoolId) return 'School admin'
  if (id.superAdmin) return superAdminActor(id)
  return null
}

/** Classes not promoted at the end of `academicYear`, or null when that cannot be checked. */
async function notPromoted(schoolId: string, academicYear: number): Promise<PendingClass[] | null> {
  try {
    const { classes } = await loadClassPromotions(await createClient(), schoolId, academicYear)
    return pendingClasses(sortClassesByLevel(classes))
  } catch (err) {
    console.error('[notPromoted]', err)
    return null
  }
}

export interface SchoolYearStatus {
  current: number
  next: number
  /** the date allows starting `next` */
  canStart: boolean
  /** classes whose learners were not promoted at the end of `current` */
  pending: PendingClass[]
}

export async function getSchoolYearStatus(schoolId: string): Promise<SchoolYearStatus | null> {
  if (!(await adminActor(schoolId))) return null
  const current = await currentSchoolYear(schoolId)
  if (current === null) return null
  const pending = await notPromoted(schoolId, current)
  if (pending === null) return null
  return { current, next: current + 1, canStart: canStartYear(current + 1), pending }
}

/** The years this login may create exams for in the class, newest first. */
export async function getExamYears(classId: string): Promise<number[] | null> {
  if (!isUuid(classId)) return null
  const access = await getClassAccess(classId)
  if (!access) return null
  const current = await currentSchoolYear(access.schoolId)
  if (current === null) return null
  return access.role === 'admin' ? [current, current - 1, current - 2] : [current]
}

/**
 * Open the next school year: from then on teachers can create its exams.
 * Nothing is moved or deleted. With classes not promoted the admin has to say so,
 * because new marks would go in under the learners' old classes.
 */
export async function startSchoolYear(
  schoolId: string,
  year: number,
  withoutPromotion = false,
): Promise<{ success: boolean; error?: string }> {
  const actor = await adminActor(schoolId)
  if (!actor) return { success: false, error: LOGIN_AGAIN }
  const current = await currentSchoolYear(schoolId)
  if (current === null) return { success: false, error: 'Could not check the school year. Please try again.' }
  if (year === current) return { success: true }
  if (year !== current + 1) return { success: false, error: `The next school year to start is ${current + 1}` }
  if (!canStartYear(year)) return { success: false, error: `${year} can be started from October ${year - 1}` }

  const pending = await notPromoted(schoolId, current)
  if (pending === null) return { success: false, error: 'Could not check the promotions. Please try again.' }
  if (pending.length > 0 && withoutPromotion !== true) return { success: false, error: `Not promoted yet: ${pendingText(pending)}. Promote them first.` }

  const supabase = await createClient()
  const { error } = await supabase.from('school_years').insert({ school_id: schoolId, year, started_by: actor })
  // 23505: another admin tab started it at the same moment.
  if (error && error.code !== '23505') {
    console.error('[startSchoolYear]', error.message)
    return { success: false, error: `Could not start ${year}. Please try again.` }
  }
  if (!error) {
    await logActivity({ schoolId, action: 'school_year_started', details: `Started school year ${year}${pending.length === 0 ? '' : `. Not promoted: ${pendingText(pending)}`}`, actor })
  }
  return { success: true }
}

export interface YearExam {
  id: string
  className: string
  exam: string
  term: string
  year: number
  isLocked: boolean
}

export interface IncompleteExam extends YearExam {
  learnersSat: number
  subjectsEmpty: number
  subjectsPartial: number
}

export interface YearChecklist {
  /** the year being closed */
  year: number
  currentYear: number
  /** classes not promoted at the end of `year` */
  pending: PendingClass[]
  examCount: number
  openExamCount: number
  incomplete: IncompleteExam[]
  wronglyDated: YearExam[]
}

type SessionRow = {
  id: string; term: string; year: number; is_locked: boolean | null; created_at: string
  exam_types: { name: string } | { name: string }[] | null
  classes: { name: string } | { name: string }[] | null
}
const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? v[0] ?? null : v)

/** Everything the New School Year page shows. */
export async function getYearChecklist(schoolId: string): Promise<{ ok: true; data: YearChecklist } | { ok: false; error: string }> {
  if (!(await adminActor(schoolId))) return { ok: false, error: LOGIN_AGAIN }
  const year = promotionYear()
  const failed = { ok: false as const, error: 'Could not load the school year. Please try again.' }
  const supabase = await createClient()

  // Paged: a big school can have more than the API's 1000-row limit.
  const sessions: SessionRow[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from('sessions')
      .select('id, term, year, is_locked, created_at, exam_types ( name ), classes:class_id!inner ( name, school_id )')
      .eq('classes.school_id', schoolId)
      .not('exam_type_id', 'is', null)
      .order('id')
      .range(from, from + 999)
    if (error) { console.error('[getYearChecklist] exams:', error.message); return failed }
    sessions.push(...((data || []) as unknown as SessionRow[]))
    if (!data || data.length < 1000) break
  }

  const [currentYear, pending, progress, started] = await Promise.all([
    currentSchoolYear(schoolId),
    notPromoted(schoolId, year),
    supabase.rpc('school_exam_progress', { p_school_id: schoolId, p_year: year }).range(0, 999),
    supabase.from('school_years').select('year, started_at').eq('school_id', schoolId),
  ])
  if (currentYear === null || pending === null || progress.error || started.error) {
    console.error('[getYearChecklist]', progress.error?.message || started.error?.message || 'school year')
    return failed
  }

  const toExam = (s: SessionRow): YearExam => ({
    id: s.id, className: one(s.classes)?.name || 'Class', exam: one(s.exam_types)?.name || 'Exam',
    term: s.term, year: s.year, isLocked: !!s.is_locked,
  })
  const byClass = (a: YearExam, b: YearExam) =>
    a.term.localeCompare(b.term) || a.exam.localeCompare(b.exam) || a.className.localeCompare(b.className, undefined, { numeric: true })
  const byId = new Map(sessions.map((s) => [s.id, s]))
  const startedAt = new Map((started.data || []).map((r) => [r.year as number, r.started_at as string]))
  const closing = sessions.filter((s) => s.year === year)

  const incomplete: IncompleteExam[] = []
  for (const p of (progress.data || []) as { session_id: string; learners_sat: number; subjects_empty: number; subjects_partial: number }[]) {
    const s = byId.get(p.session_id)
    if (!s || (p.learners_sat > 0 && p.subjects_empty === 0 && p.subjects_partial === 0)) continue
    incomplete.push({ ...toExam(s), learnersSat: p.learners_sat, subjectsEmpty: p.subjects_empty, subjectsPartial: p.subjects_partial })
  }
  return {
    ok: true,
    data: {
      year, currentYear, pending,
      examCount: closing.length,
      openExamCount: closing.filter((s) => !s.is_locked).length,
      incomplete: incomplete.sort(byClass),
      wronglyDated: sessions.filter((s) => looksWronglyDated(s, startedAt.get(s.year))).map(toExam).sort(byClass),
    },
  }
}

/** Lock every exam of the year being closed. The admin can unlock each one on the Overview page. */
export async function lockYearExams(schoolId: string, year: number): Promise<{ success: boolean; error?: string; locked?: number }> {
  const actor = await adminActor(schoolId)
  if (!actor) return { success: false, error: LOGIN_AGAIN }
  if (year !== promotionYear()) return { success: false, error: 'Refresh the page and try again.' }
  const supabase = await createClient()
  const { data: classes, error: classError } = await supabase.from('classes').select('id').eq('school_id', schoolId)
  if (classError) return { success: false, error: 'Could not load the classes' }
  const { error, count } = await supabase
    .from('sessions')
    .update({ is_locked: true, locked_at: new Date().toISOString(), locked_by: 'Admin' }, { count: 'exact' })
    .in('class_id', (classes || []).map((c) => c.id as string))
    .eq('year', year)
    .not('exam_type_id', 'is', null)
    .or('is_locked.is.null,is_locked.eq.false')
  if (error) {
    console.error('[lockYearExams]', error.message)
    return { success: false, error: 'Could not lock the exams. Please try again.' }
  }
  await logActivity({ schoolId, action: 'year_exams_locked', details: `Locked ${count ?? 0} exams of ${year}`, actor })
  return { success: true, locked: count ?? 0 }
}

/** Move an exam saved under the wrong year, with all its marks, to the right one. */
export async function correctExamYear(schoolId: string, sessionId: string, year: number): Promise<{ success: boolean; error?: string }> {
  const actor = await adminActor(schoolId)
  if (!actor) return { success: false, error: LOGIN_AGAIN }
  if (!isUuid(sessionId) || !Number.isInteger(year)) return { success: false, error: 'Choose an exam and a year' }
  const current = await currentSchoolYear(schoolId)
  if (current === null) return { success: false, error: 'Could not check the school year. Please try again.' }
  if (year > current || year < current - 3) return { success: false, error: `Choose a year from ${current - 3} to ${current}` }

  const supabase = await createClient()
  const { data, error } = await supabase.rpc('set_exam_year', { p_school_id: schoolId, p_session_id: sessionId, p_year: year })
  if (error) {
    console.error('[correctExamYear]', error.message)
    // P0001: our own message (see migration 033).
    return { success: false, error: error.code === 'P0001' ? error.message : 'Could not change the year. Nothing was changed.' }
  }
  await logActivity({ schoolId, action: 'exam_year_corrected', details: `Moved an exam and its ${data} marks to ${year}`, actor })
  return { success: true }
}
