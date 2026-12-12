'use server'

// KJSEA / KPSEA results: every read and write goes through here, using the
// service-role client, after checking a SIGNED login (lib/auth-cookies.ts)
// for the right school and class. The browser has no access to the
// national_exam_* tables at all (scripts/025).

import { createClient } from '@/lib/supabase/server'
import { getServerIdentity } from '@/app/actions/auth'
import { getClassAccess } from '@/lib/server/access'
import { nationalExamScope } from '@/lib/national-exam-access'
import {
  NATIONAL_EXAMS,
  examForClassName,
  isNationalExamCode,
  isValidLearningArea,
  learningAreasForSubject,
  type NationalExamCode,
} from '@/lib/national-exams'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_ENTRIES_PER_SAVE = 3000
const MAX_ASSESSMENT_NUMBER_LENGTH = 40

type Fail = { ok: false; error: string }

export interface SheetLearner {
  /** learner id, or "candidate:<id>" for a learner whose record was deleted */
  id: string
  name: string
  admissionNumber: string | null
  /** false once the learner has moved out of this class (e.g. promoted) */
  inClass: boolean
  editable: boolean
  assessmentNumber: string | null
  points: Record<string, number>
  /** parent's phone, only sent to the class teacher / admin (for WhatsApp results) */
  parentPhone: string | null
}

export interface NationalExamSheet {
  ok: true
  schoolName: string
  className: string
  exam: NationalExamCode
  year: number
  canEdit: boolean
  /** learning areas this login may edit (all of them for the class teacher / admin) */
  editableAreas: string[]
  /** may set assessment numbers (and send results to parents) */
  canEditNumbers: boolean
  /** the school has WhatsApp results switched on */
  whatsappEnabled: boolean
  /** streams of this grade in the school (combined marklist when more than one) */
  streamCount: number
  lastUpdatedBy: string | null
  lastUpdatedAt: string | null
  learners: SheetLearner[]
}

export interface NationalExamClassSummary {
  classId: string
  className: string
  exam: NationalExamCode
  learnersInClass: number
  candidatesWithResults: number
}

export interface EntryInput {
  learnerId: string
  subjectCode?: string
  points?: number | null
  assessmentNumber?: string | null
}

function validYear(year: unknown): year is number {
  const max = new Date().getFullYear() + 1
  return typeof year === 'number' && Number.isInteger(year) && year >= 2022 && year <= max
}

interface Access {
  allowed: boolean
  enteredBy: string
  reason?: string
  /** learning-area codes this login may edit */
  areas: string[]
  /** may set assessment numbers (class teacher / admin) */
  canEditNumbers: boolean
}

const DENIED = (reason: string): Access => ({ allowed: false, enteredBy: '', reason, areas: [], canEditNumbers: false })

/**
 * Who may see/enter national results for a class (lib/national-exam-access.ts):
 *  - the school admin and the class teacher: every learning area
 *  - a subject teacher: only the learning areas of their own subjects
 * Uses the same login rules as marks entry, including the school's PIN setting.
 */
async function checkAccess(schoolId: string, classId: string, exam: NationalExamCode): Promise<Access> {
  const access = await getClassAccess(classId)
  if (!access || access.schoolId !== schoolId) return DENIED('Your login has expired. Please log in again.')
  const allAreas = NATIONAL_EXAMS[exam].learningAreas.map((a) => a.code)

  const supabase = await createClient()
  let isClassTeacher = false
  if (access.role !== 'admin' && access.teacherId) {
    const { data } = await supabase
      .from('teacher_assignments')
      .select('id')
      .eq('user_id', access.teacherId)
      .eq('class_id', classId)
      .eq('school_id', schoolId)
      .eq('is_active', true)
      .is('subject_id', null)
      .limit(1)
    isClassTeacher = !!data && data.length > 0
  }

  if (nationalExamScope({ role: access.role, pinManaged: access.pinManaged, isClassTeacher }) === 'all') {
    return { allowed: true, enteredBy: access.role === 'admin' ? 'School admin' : access.actor, areas: allAreas, canEditNumbers: true }
  }

  // Subject teacher: the learning areas of the subjects assigned to them here.
  const subjectIds = [...access.subjectIds]
  const { data: subjects } = subjectIds.length
    ? await supabase.from('subjects').select('id, name').eq('class_id', classId).in('id', subjectIds)
    : { data: [] as { id: string; name: string }[] }
  const own = new Set<string>()
  for (const s of subjects || []) for (const code of learningAreasForSubject(exam, s.name as string)) own.add(code)
  const areas = allAreas.filter((c) => own.has(c))
  if (areas.length === 0) {
    const names = (subjects || []).map((s) => s.name as string).join(', ')
    return DENIED(
      access.role === 'class' && !access.teacherId
        ? 'Log in with your own teacher PIN to enter results for your subjects.'
        : names
          ? `Your subjects in this class (${names}) do not match a ${exam} learning area. The class teacher or the school admin can enter these results.`
          : `You have no subjects assigned in this class. The class teacher or the school admin can enter ${exam} results.`
    )
  }
  return { allowed: true, enteredBy: access.actor, areas, canEditNumbers: false }
}

async function loadClass(schoolId: string, classId: string) {
  const supabase = await createClient()
  const { data } = await supabase
    .from('classes')
    .select('id, name, school_id, schools:school_id ( name, is_active, feature_whatsapp_reports )')
    .eq('id', classId)
    .eq('school_id', schoolId)
    .maybeSingle()
  if (!data) return null
  const school = (Array.isArray(data.schools) ? data.schools[0] : data.schools) as { name: string; is_active: boolean | null; feature_whatsapp_reports: boolean | null } | null
  return {
    id: data.id as string,
    name: data.name as string,
    schoolName: school?.name ?? '',
    schoolActive: school?.is_active !== false,
    whatsappEnabled: school?.feature_whatsapp_reports === true,
  }
}

type LearnerLite = { id: string; name: string; admission_number: string | null; class_id: string; parent_phone: string | null }

/**
 * The class's learners for an exam year: current learners who were already
 * in the class that year, plus learners promoted or completed out of it at
 * the end of that year (results are released after the promotion).
 * Learners who only joined the class later are left out.
 */
async function examCohort(
  supabase: Awaited<ReturnType<typeof createClient>>,
  classId: string,
  year: number,
): Promise<{ data: LearnerLite[] | null; error: { message: string } | null }> {
  const [current, history] = await Promise.all([
    supabase
      .from('learners')
      .select('id, name, admission_number, class_id, parent_phone')
      .eq('class_id', classId)
      .eq('status', 'active')
      .or(`class_since_year.is.null,class_since_year.lte.${year}`)
      .order('name'),
    supabase
      .from('learner_class_history')
      .select('learner_id, promotion_batches!inner(kind)')
      .eq('from_class_id', classId)
      .eq('academic_year', year)
      .eq('undone', false)
      .eq('promotion_batches.kind', 'promotion'),
  ])
  if (current.error || history.error) return { data: null, error: current.error || history.error }
  const rows = (current.data || []) as LearnerLite[]
  const have = new Set(rows.map((l) => l.id))
  const movedIds = [...new Set((history.data || []).map((h) => h.learner_id as string))].filter((id) => !have.has(id))
  for (let i = 0; i < movedIds.length; i += 150) {
    const { data, error } = await supabase.from('learners').select('id, name, admission_number, class_id, parent_phone').in('id', movedIds.slice(i, i + 150))
    if (error) return { data: null, error }
    rows.push(...((data || []) as LearnerLite[]))
  }
  return { data: rows, error: null }
}

/** Classes in the school that sit a national exam, with entry progress. Admin only. */
export async function listNationalExamClasses(
  schoolId: string,
  year: number
): Promise<{ ok: true; classes: NationalExamClassSummary[] } | Fail> {
  if (!UUID_RE.test(schoolId) || !validYear(year)) return { ok: false, error: 'Invalid request' }
  const id = await getServerIdentity()
  if (id.adminSchoolId !== schoolId) return { ok: false, error: 'Please log in as the school admin again.' }

  const supabase = await createClient()
  const { data: classes, error } = await supabase
    .from('classes')
    .select('id, name, display_order')
    .eq('school_id', schoolId)
    .order('display_order')
  if (error) return { ok: false, error: 'Could not load classes' }

  const examClasses = (classes || [])
    .map((c) => ({ id: c.id as string, name: c.name as string, exam: examForClassName(c.name as string) }))
    .filter((c): c is { id: string; name: string; exam: NationalExamCode } => c.exam !== null)
  if (examClasses.length === 0) return { ok: true, classes: [] }

  const classIds = examClasses.map((c) => c.id)
  // Exact per-class counts: a plain select would silently cap at the API's
  // 1000-row default for a large multi-stream school.
  // Learners who sat the exam that year: current learners who were already
  // in the class, plus those promoted or completed at the end of that year.
  const learnerCounts = await Promise.all(
    examClasses.map(async (c) => {
      const [inClass, movedOn] = await Promise.all([
        supabase
          .from('learners')
          .select('id', { count: 'exact', head: true })
          .eq('class_id', c.id)
          .eq('status', 'active')
          .or(`class_since_year.is.null,class_since_year.lte.${year}`),
        supabase
          .from('learner_class_history')
          .select('id, promotion_batches!inner(kind)', { count: 'exact', head: true })
          .eq('from_class_id', c.id)
          .eq('academic_year', year)
          .eq('undone', false)
          .eq('promotion_batches.kind', 'promotion'),
      ])
      return (inClass.count ?? 0) + (movedOn.count ?? 0)
    })
  )
  const [{ data: candidates }] = await Promise.all([
    supabase
      .from('national_exam_candidates')
      .select('class_id, exam, national_exam_results ( id )')
      .eq('school_id', schoolId)
      .eq('year', year)
      .in('class_id', classIds),
  ])

  return {
    ok: true,
    classes: examClasses.map((c, i) => ({
      classId: c.id,
      className: c.name,
      exam: c.exam,
      learnersInClass: learnerCounts[i],
      candidatesWithResults: (candidates || []).filter(
        (k) => k.class_id === c.id && k.exam === c.exam && Array.isArray(k.national_exam_results) && k.national_exam_results.length > 0
      ).length,
    })),
  }
}


type Supa = Awaited<ReturnType<typeof createClient>>
type CandidateRow = {
  id: string
  learner_id: string | null
  learner_name: string
  assessment_number: string | null
  entered_by: string | null
  updated_at: string
  national_exam_results: { subject_code: string; points: number }[] | null
}

/** The results sheet rows of one class (who sat the exam, with their points). */
async function buildSheetRows(
  supabase: Supa,
  schoolId: string,
  classId: string,
  exam: NationalExamCode,
  year: number,
  withPhones: boolean,
): Promise<{ rows: SheetLearner[]; latest: CandidateRow | null } | null> {
  const [{ data: learners, error: lErr }, { data: candidates, error: cErr }] = await Promise.all([
    examCohort(supabase, classId, year),
    supabase
      .from('national_exam_candidates')
      .select('id, learner_id, learner_name, class_id, assessment_number, entered_by, updated_at, national_exam_results ( subject_code, points )')
      .eq('school_id', schoolId)
      .eq('exam', exam)
      .eq('year', year)
      .eq('class_id', classId),
  ])
  if (lErr || cErr) {
    console.error('[national-exams] load failed', lErr?.message, cErr?.message)
    return null
  }

  const candidateRows = (candidates || []) as CandidateRow[]
  const byLearner = new Map(candidateRows.filter((c) => c.learner_id).map((c) => [c.learner_id as string, c]))
  const toPoints = (c?: CandidateRow) =>
    Object.fromEntries((c?.national_exam_results || []).map((r) => [r.subject_code, r.points])) as Record<string, number>

  const rows: SheetLearner[] = (learners || []).map((l) => {
    const c = byLearner.get(l.id)
    return {
      id: l.id,
      name: l.name,
      admissionNumber: l.admission_number ?? null,
      inClass: l.class_id === classId,
      editable: true,
      assessmentNumber: c?.assessment_number ?? null,
      points: toPoints(c),
      parentPhone: withPhones ? l.parent_phone ?? null : null,
    }
  })

  // Candidates recorded under this class who are no longer in it (promoted,
  // transferred, or deleted). They stay on the results sheet.
  const inClass = new Set((learners || []).map((l) => l.id))
  for (const c of candidateRows) {
    if (c.learner_id && inClass.has(c.learner_id)) continue
    rows.push({
      id: c.learner_id ?? `candidate:${c.id}`,
      name: c.learner_name,
      admissionNumber: null,
      inClass: false,
      editable: !!c.learner_id,
      assessmentNumber: c.assessment_number,
      points: toPoints(c),
      parentPhone: null,
    })
  }
  rows.sort((a, b) => a.name.localeCompare(b.name))

  const latest = candidateRows.reduce<CandidateRow | null>((acc, c) => (!acc || c.updated_at > acc.updated_at ? c : acc), null)
  return { rows, latest }
}

/** Every class of the school that sits this exam (the streams of the grade). */
async function gradeStreams(supabase: Supa, schoolId: string, exam: NationalExamCode): Promise<{ id: string; name: string }[]> {
  const { data } = await supabase.from('classes').select('id, name, display_order').eq('school_id', schoolId).order('display_order')
  return (data || [])
    .filter((c) => examForClassName(c.name as string) === exam)
    .map((c) => ({ id: c.id as string, name: c.name as string }))
}

export async function getNationalExamSheet(input: {
  schoolId: string
  classId: string
  exam: string
  year: number
}): Promise<NationalExamSheet | Fail> {
  const { schoolId, classId, exam, year } = input
  if (!UUID_RE.test(schoolId) || !UUID_RE.test(classId) || !isNationalExamCode(exam) || !validYear(year)) {
    return { ok: false, error: 'Invalid request' }
  }

  const access = await checkAccess(schoolId, classId, exam)
  if (!access.allowed) return { ok: false, error: access.reason || 'Not authorized' }

  const cls = await loadClass(schoolId, classId)
  if (!cls) return { ok: false, error: 'Class not found' }

  const supabase = await createClient()
  const built = await buildSheetRows(supabase, schoolId, classId, exam, year, access.canEditNumbers)
  if (!built) return { ok: false, error: 'Could not load results. Please try again.' }
  const { rows, latest } = built
  const streamCount = (await gradeStreams(supabase, schoolId, exam)).length

  return {
    ok: true,
    schoolName: cls.schoolName,
    className: cls.name,
    exam,
    year,
    canEdit: cls.schoolActive,
    editableAreas: access.areas,
    canEditNumbers: access.canEditNumbers,
    whatsappEnabled: cls.whatsappEnabled,
    streamCount,
    lastUpdatedBy: latest?.entered_by ?? null,
    lastUpdatedAt: latest?.updated_at ?? null,
    learners: rows,
  }
}

export async function saveNationalExamEntries(input: {
  schoolId: string
  classId: string
  exam: string
  year: number
  entries: EntryInput[]
}): Promise<{ ok: true; changed: number } | Fail> {
  const { schoolId, classId, exam, year, entries } = input
  if (!UUID_RE.test(schoolId) || !UUID_RE.test(classId) || !isNationalExamCode(exam) || !validYear(year)) {
    return { ok: false, error: 'Invalid request' }
  }
  if (!Array.isArray(entries) || entries.length === 0) return { ok: true, changed: 0 }
  if (entries.length > MAX_ENTRIES_PER_SAVE) return { ok: false, error: 'Too many changes in one save' }

  const maxPoints = NATIONAL_EXAMS[exam].maxPoints

  // Validate every entry, and de-duplicate (last value for a cell wins) so
  // the database never sees the same cell twice in one statement.
  const results = new Map<string, { learner_id: string; subject_code: string; points: number | null }>()
  const numbers = new Map<string, { learner_id: string; assessment_number: string | null }>()
  for (const e of entries) {
    if (!e || typeof e.learnerId !== 'string' || !UUID_RE.test(e.learnerId)) {
      return { ok: false, error: 'Invalid learner in request' }
    }
    if (e.subjectCode !== undefined) {
      if (typeof e.subjectCode !== 'string' || !isValidLearningArea(exam, e.subjectCode)) {
        return { ok: false, error: `Unknown learning area for ${exam}` }
      }
      const p = e.points
      if (p !== null && !(typeof p === 'number' && Number.isInteger(p) && p >= 1 && p <= maxPoints)) {
        return { ok: false, error: `${exam} points must be whole numbers from 1 to ${maxPoints}` }
      }
      results.set(`${e.learnerId}|${e.subjectCode}`, { learner_id: e.learnerId, subject_code: e.subjectCode, points: p ?? null })
    }
    if (e.assessmentNumber !== undefined) {
      const n = e.assessmentNumber === null ? null : String(e.assessmentNumber).trim()
      if (n !== null && n.length > MAX_ASSESSMENT_NUMBER_LENGTH) {
        return { ok: false, error: 'Assessment number is too long' }
      }
      numbers.set(e.learnerId, { learner_id: e.learnerId, assessment_number: n || null })
    }
  }

  const access = await checkAccess(schoolId, classId, exam)
  if (!access.allowed) return { ok: false, error: access.reason || 'Not authorized' }
  // A subject teacher may only change their own learning areas.
  const allowedAreas = new Set(access.areas)
  for (const r of results.values()) {
    if (!allowedAreas.has(r.subject_code)) {
      const names = NATIONAL_EXAMS[exam].learningAreas.filter((a) => allowedAreas.has(a.code)).map((a) => a.name).join(', ')
      return { ok: false, error: `You can only enter results for: ${names}` }
    }
  }
  if (numbers.size > 0 && !access.canEditNumbers) {
    return { ok: false, error: 'Only the class teacher or the school admin can change assessment numbers.' }
  }

  const cls = await loadClass(schoolId, classId)
  if (!cls) return { ok: false, error: 'Class not found' }
  if (!cls.schoolActive) return { ok: false, error: 'This school account is locked. Contact ShuleTech support.' }

  const payload = [...numbers.values(), ...results.values()]
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('save_national_exam_entries', {
    p_school_id: schoolId,
    p_class_id: classId,
    p_exam: exam,
    p_year: year,
    p_entered_by: access.enteredBy,
    p_entries: payload,
  })
  if (error) {
    console.error('[national-exams] save failed', error.message)
    // Messages raised by the function itself are safe and useful to show.
    const known = /do not belong to this class|whole numbers|Class not found/.exec(error.message)
    return { ok: false, error: known ? error.message : 'Could not save. Please try again.' }
  }

  const changed = typeof data === 'number' ? data : 0
  if (changed > 0) {
    // Audit trail. Never log PINs.
    const { error: logError } = await supabase.from('activity_logs').insert({
      school_id: schoolId,
      class_id: classId,
      action: 'national_exam_results_saved',
      details: `${exam} ${year}: ${changed} change(s) for ${cls.name}`,
      performed_by: access.enteredBy,
    })
    if (logError) console.error('[national-exams] activity log failed', logError.message)
  }

  return { ok: true, changed }
}

export interface NationalExamCombined {
  ok: true
  schoolName: string
  exam: NationalExamCode
  year: number
  streams: { classId: string; className: string; learners: SheetLearner[] }[]
}

/**
 * Every stream of the grade together (combined marklist). For the school
 * admin and the class teacher of a stream of that grade; read only, and
 * without parent phone numbers.
 */
export async function getNationalExamCombined(input: {
  schoolId: string
  classId: string
  exam: string
  year: number
}): Promise<NationalExamCombined | Fail> {
  const { schoolId, classId, exam, year } = input
  if (!UUID_RE.test(schoolId) || !UUID_RE.test(classId) || !isNationalExamCode(exam) || !validYear(year)) {
    return { ok: false, error: 'Invalid request' }
  }
  const access = await checkAccess(schoolId, classId, exam)
  if (!access.allowed) return { ok: false, error: access.reason || 'Not authorized' }
  if (!access.canEditNumbers) return { ok: false, error: 'The combined results are for the class teacher and the school admin.' }

  const cls = await loadClass(schoolId, classId)
  if (!cls) return { ok: false, error: 'Class not found' }

  const supabase = await createClient()
  const streams = await gradeStreams(supabase, schoolId, exam)
  const built = await Promise.all(streams.map((c) => buildSheetRows(supabase, schoolId, c.id, exam, year, false)))
  if (built.some((b) => !b)) return { ok: false, error: 'Could not load results. Please try again.' }
  return {
    ok: true,
    schoolName: cls.schoolName,
    exam,
    year,
    streams: streams.map((c, i) => ({ classId: c.id, className: c.name, learners: built[i]!.rows })),
  }
}

/**
 * Removes the KJSEA/KPSEA results left behind by a learner whose record was
 * deleted (rows shown as "Learner record deleted"). Class teacher and school
 * admin only. Only ever touches a candidate with no learner record.
 */
export async function removeDeletedLearnerResults(input: {
  schoolId: string
  classId: string
  exam: string
  year: number
  candidateId: string
}): Promise<{ ok: true } | Fail> {
  const { schoolId, classId, exam, year, candidateId } = input
  if (!UUID_RE.test(schoolId) || !UUID_RE.test(classId) || !UUID_RE.test(candidateId) || !isNationalExamCode(exam) || !validYear(year)) {
    return { ok: false, error: 'Invalid request' }
  }
  const access = await checkAccess(schoolId, classId, exam)
  if (!access.allowed) return { ok: false, error: access.reason || 'Not authorized' }
  if (!access.canEditNumbers) return { ok: false, error: 'Only the class teacher or the school admin can remove results.' }

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('national_exam_candidates')
    .delete()
    .eq('id', candidateId)
    .eq('school_id', schoolId)
    .eq('class_id', classId)
    .eq('exam', exam)
    .eq('year', year)
    .is('learner_id', null)
    .select('learner_name')
  if (error) {
    console.error('[national-exams] remove deleted learner failed', error.message)
    return { ok: false, error: 'Could not remove. Please try again.' }
  }
  if (!data || data.length === 0) return { ok: false, error: 'Already removed, or the learner still exists.' }

  const { error: logError } = await supabase.from('activity_logs').insert({
    school_id: schoolId,
    class_id: classId,
    action: 'national_exam_results_removed',
    details: `${exam} ${year}: removed results of deleted learner ${data[0].learner_name}`,
    performed_by: access.enteredBy,
  })
  if (logError) console.error('[national-exams] activity log failed', logError.message)
  return { ok: true }
}
