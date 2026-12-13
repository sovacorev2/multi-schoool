'use server'

// Staff side of the parent pages: releasing exams, and the links themselves.
// The school admin and anyone with full access to the class (the class
// teacher) may release and replace links. Other teachers of the class can send
// results, so they get the links that go into the messages, nothing more.

import { createClient } from '@/lib/supabase/server'
import { getClassAccess, getIdentity, isUuid, logActivity, schoolAdminActor, superAdminActor } from '@/lib/server/access'
import { ensureLinks, portalSettings, readLinks, replaceLink, type LinkLearner } from '@/lib/server/parent-links'
import { fetchAllRows } from '@/lib/fetch-all-rows'
import { isNationalExamCode, whatsappNumber } from '@/lib/national-exams'
import { examTitle, linkPath, MAX_WRONG_TRIES } from '@/lib/parent-portal'

type Result = { success: boolean; error?: string }
const LOGIN_AGAIN = 'Please log in again.'
const NOT_ALLOWED = 'Only the class teacher or the school admin can do this.'
const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] : v) ?? null

export interface Release {
  /** parent pages are switched on for this school */
  on: boolean
  releasedAt: string | null
  releasedBy: string | null
  canRelease: boolean
  /** learner id to the path of their page; empty until released */
  links: Record<string, string>
}
const OFF: Release = { on: false, releasedAt: null, releasedBy: null, canRelease: false, links: {} }

const LINK_COLUMNS = 'id, parent_phone, status'

async function learnersByIds(ids: string[]): Promise<LinkLearner[]> {
  const supabase = await createClient()
  const out: LinkLearner[] = []
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await supabase.from('learners').select(LINK_COLUMNS).in('id', ids.slice(i, i + 100))
    if (error) throw new Error(error.message)
    out.push(...((data || []) as LinkLearner[]))
  }
  return out
}

/** Is this exam released, and the links to put in its messages. */
export async function getExamRelease(sessionId: string): Promise<Release> {
  if (!isUuid(sessionId)) return OFF
  const supabase = await createClient()
  const { data: session } = await supabase.from('sessions').select('id, class_id').eq('id', sessionId).maybeSingle()
  if (!session) return OFF
  const access = await getClassAccess(session.class_id)
  if (!access || !(await portalSettings(access.schoolId)).on) return OFF

  try {
    const { data: row, error } = await supabase.from('sessions').select('released_at, released_by').eq('id', sessionId).single()
    if (error) throw new Error(error.message)
    let links: Record<string, string> = {}
    if (row.released_at) {
      // Whoever sat it, including learners who have moved up since.
      const marks = await fetchAllRows<{ learner_id: string }>((from, to) =>
        supabase.from('marks').select('learner_id').eq('session_id', sessionId).order('id').range(from, to))
      links = await ensureLinks(await learnersByIds([...new Set(marks.map((m) => m.learner_id))]), access.actor)
    }
    return { on: true, releasedAt: row.released_at, releasedBy: row.released_by, canRelease: access.allSubjects, links }
  } catch (err) {
    console.error('[getExamRelease]', err)
    return { ...OFF, on: true }
  }
}

/** Show exams to parents, or take them back. All or nothing. */
export async function setExamsReleased(sessionIds: string[], released: boolean): Promise<Result> {
  if (!Array.isArray(sessionIds) || sessionIds.length === 0 || sessionIds.length > 200 || !sessionIds.every(isUuid) || typeof released !== 'boolean') {
    return { success: false, error: 'Choose an exam' }
  }
  const ids = [...new Set(sessionIds)]
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('sessions').select('id, class_id, term, year, exam_types ( name ), classes:class_id ( name, school_id )').in('id', ids)
  if (error || (data || []).length !== ids.length) return { success: false, error: 'Exam not found' }
  const exams = data!.map((s) => {
    const cls = one(s.classes as any) as { name: string; school_id: string } | null
    return {
      id: s.id as string, classId: s.class_id as string, className: cls?.name ?? '', schoolId: cls?.school_id ?? '',
      title: examTitle({ exam: (one(s.exam_types as any) as { name?: string } | null)?.name || 'Exam', term: s.term, year: s.year }),
    }
  })
  const schoolId = exams[0].schoolId
  if (exams.some((e) => e.schoolId !== schoolId)) return { success: false, error: 'Choose exams of one school' }

  let actor = await schoolAdminActor(schoolId)
  if (!actor) {
    for (const classId of new Set(exams.map((e) => e.classId))) {
      const access = await getClassAccess(classId)
      if (!access) return { success: false, error: LOGIN_AGAIN }
      if (!access.allSubjects) return { success: false, error: NOT_ALLOWED }
      actor = access.actor
    }
  }
  if (!(await portalSettings(schoolId)).on) return { success: false, error: 'Parent pages are not switched on for this school.' }

  if (released) {
    const counts = await Promise.all(exams.map(async (e) => {
      const { count, error } = await supabase.from('marks').select('id', { count: 'exact', head: true }).eq('session_id', e.id)
      return error ? null : count ?? 0
    }))
    if (counts.includes(null)) return { success: false, error: 'Could not check the marks. Please try again.' }
    const empty = exams.filter((_, i) => counts[i] === 0)
    if (empty.length > 0) return { success: false, error: `No marks have been entered yet for ${empty.map((e) => e.className).join(', ')}.` }
  }

  const { error: saveError } = await supabase
    .from('sessions')
    .update(released ? { released_at: new Date().toISOString(), released_by: actor } : { released_at: null, released_by: null })
    .in('id', ids)
  if (saveError) return { success: false, error: 'Could not save. Please try again.' }
  await Promise.all(exams.map((e) => logActivity({
    schoolId, classId: e.classId, action: released ? 'exam_released' : 'exam_release_undone', actor: actor!,
    details: `${released ? 'Released to parents' : 'Took back from parents'}: ${e.className}, ${e.title}`,
  })))
  return { success: true }
}

// ---- KJSEA and KPSEA -------------------------------------------------------

const validNational = (classId: unknown, exam: unknown, year: unknown) =>
  isUuid(classId) && isNationalExamCode(exam) && Number.isInteger(year)

export async function getNationalRelease(classId: string, exam: string, year: number): Promise<Release> {
  if (!validNational(classId, exam, year)) return OFF
  const access = await getClassAccess(classId)
  if (!access || !(await portalSettings(access.schoolId)).on) return OFF
  const supabase = await createClient()
  try {
    const { data: row, error } = await supabase
      .from('national_exam_releases').select('released_at, released_by').eq('class_id', classId).eq('exam', exam).eq('year', year).maybeSingle()
    if (error) throw new Error(error.message)
    let links: Record<string, string> = {}
    if (row) {
      const { data, error } = await supabase
        .from('national_exam_candidates').select('learner_id').eq('class_id', classId).eq('exam', exam).eq('year', year).not('learner_id', 'is', null)
      if (error) throw new Error(error.message)
      links = await ensureLinks(await learnersByIds((data || []).map((c) => c.learner_id as string)), access.actor)
    }
    return { on: true, releasedAt: row?.released_at ?? null, releasedBy: row?.released_by ?? null, canRelease: access.allSubjects, links }
  } catch (err) {
    console.error('[getNationalRelease]', err)
    return { ...OFF, on: true }
  }
}

export async function setNationalReleased(classId: string, exam: string, year: number, released: boolean): Promise<Result> {
  if (!validNational(classId, exam, year) || typeof released !== 'boolean') return { success: false, error: 'Choose an exam' }
  const access = await getClassAccess(classId)
  if (!access) return { success: false, error: LOGIN_AGAIN }
  if (!access.allSubjects) return { success: false, error: NOT_ALLOWED }
  if (!(await portalSettings(access.schoolId)).on) return { success: false, error: 'Parent pages are not switched on for this school.' }
  const supabase = await createClient()
  const { error } = released
    ? await supabase.from('national_exam_releases')
        .upsert({ class_id: classId, exam, year, released_by: access.actor, released_at: new Date().toISOString() }, { onConflict: 'class_id,exam,year' })
    : await supabase.from('national_exam_releases').delete().eq('class_id', classId).eq('exam', exam).eq('year', year)
  if (error) return { success: false, error: 'Could not save. Please try again.' }
  await logActivity({
    schoolId: access.schoolId, classId, action: released ? 'exam_released' : 'exam_release_undone', actor: access.actor,
    details: `${released ? 'Released to parents' : 'Took back from parents'}: ${access.className}, ${exam} ${year}`,
  })
  return { success: true }
}

// ---- Links of a class -------------------------------------------------------

export interface ClassLink {
  learnerId: string
  name: string
  phone: string | null
  /** none: no usable phone number. blocked: too many wrong tries */
  state: 'none' | 'ready' | 'opened' | 'blocked'
  lastOpenedAt: string | null
  path: string | null
}

async function fullAccess(classId: string) {
  if (!isUuid(classId)) return { error: 'Class not found' as string }
  const access = await getClassAccess(classId)
  if (!access) return { error: LOGIN_AGAIN }
  if (!access.allSubjects) return { error: NOT_ALLOWED }
  if (!(await portalSettings(access.schoolId)).on) return { error: 'Parent pages are not switched on for this school.' }
  return { access }
}

export async function listClassLinks(classId: string): Promise<{ ok: true; links: ClassLink[] } | { ok: false; error: string }> {
  const r = await fullAccess(classId)
  if (!r.access) return { ok: false, error: r.error! }
  const supabase = await createClient()
  try {
    const { data, error } = await supabase
      .from('learners').select(`${LINK_COLUMNS}, name`).eq('class_id', classId).neq('status', 'left').order('name').limit(1000)
    if (error) throw new Error(error.message)
    const learners = (data || []) as (LinkLearner & { name: string })[]
    const paths = await ensureLinks(learners, r.access.actor)
    const rows = await readLinks(Object.keys(paths))
    return {
      ok: true,
      links: learners.map((l) => {
        const row = paths[l.id] ? rows.get(l.id) : undefined
        return {
          learnerId: l.id, name: l.name, phone: l.parent_phone?.trim() || null, path: paths[l.id] ?? null, lastOpenedAt: row?.last_opened_at ?? null,
          state: !row ? 'none' : row.wrong_tries >= MAX_WRONG_TRIES ? 'blocked' : row.last_opened_at ? 'opened' : 'ready',
        }
      }),
    }
  } catch (err) {
    console.error('[listClassLinks]', err)
    return { ok: false, error: 'Could not load the links. Please try again.' }
  }
}

/** Cancels a learner's link and makes a new one. */
export async function renewLink(learnerId: string): Promise<Result & { path?: string }> {
  if (!isUuid(learnerId)) return { success: false, error: 'Learner not found' }
  const supabase = await createClient()
  const { data: learner } = await supabase.from('learners').select('id, name, class_id, parent_phone, status').eq('id', learnerId).maybeSingle()
  if (!learner) return { success: false, error: 'Learner not found' }
  const r = await fullAccess(learner.class_id)
  if (!r.access) return { success: false, error: r.error }
  const phone = whatsappNumber(learner.parent_phone)
  if (!phone || learner.status === 'left') return { success: false, error: 'This learner has no usable parent phone number.' }
  try {
    await replaceLink(learner.id, phone, r.access.actor)
    const row = (await readLinks([learner.id])).get(learner.id)
    await logActivity({
      schoolId: r.access.schoolId, classId: learner.class_id, action: 'parent_link_replaced', actor: r.access.actor,
      details: `Made a new parent link for ${learner.name}; the old one no longer works`,
    })
    return { success: true, path: row ? linkPath(row.token) : undefined }
  } catch (err) {
    console.error('[renewLink]', err)
    return { success: false, error: 'Could not make a new link. Please try again.' }
  }
}

// ---- Admin Portal > Parents -------------------------------------------------

export interface ReleaseExam {
  sessionId: string
  className: string
  exam: string
  term: string
  year: number
  releasedAt: string | null
  releasedBy: string | null
  learnersSat: number
  /** subjects with no marks, or marks missing for some learners */
  subjectsUnfinished: number
}

export interface ParentsPage {
  positions: boolean
  years: number[]
  year: number
  exams: ReleaseExam[]
  classes: { id: string; name: string }[]
}

export async function getParentsPage(schoolId: string, wantedYear?: number): Promise<{ ok: true; data: ParentsPage } | { ok: false; error: string }> {
  if (!(await schoolAdminActor(schoolId))) return { ok: false, error: 'Please log in as the school admin again.' }
  const settings = await portalSettings(schoolId)
  if (!settings.on) return { ok: false, error: 'Parent pages are not switched on for this school. Please contact ShuleTech.' }
  const supabase = await createClient()
  try {
    type Row = { id: string; term: string; year: number; released_at: string | null; released_by: string | null; exam_types: any; classes: any }
    const [sessions, classes] = await Promise.all([
      fetchAllRows<Row>((from, to) => supabase
        .from('sessions').select('id, term, year, released_at, released_by, exam_types ( name ), classes:class_id!inner ( name, school_id )')
        .eq('classes.school_id', schoolId).not('exam_type_id', 'is', null).order('id').range(from, to)),
      supabase.from('classes').select('id, name').eq('school_id', schoolId).order('display_order'),
    ])
    if (classes.error) throw new Error(classes.error.message)
    const years = [...new Set(sessions.map((s) => s.year))].sort((a, b) => b - a)
    const thisYear = new Date().getFullYear()
    const year = wantedYear && years.includes(wantedYear) ? wantedYear : years.includes(thisYear) ? thisYear : years[0] ?? thisYear
    const { data: progress, error } = await supabase.rpc('school_exam_progress', { p_school_id: schoolId, p_year: year }).range(0, 999)
    if (error) throw new Error(error.message)
    const done = new Map(((progress || []) as { session_id: string; learners_sat: number; subjects_empty: number; subjects_partial: number }[]).map((p) => [p.session_id, p]))
    return {
      ok: true,
      data: {
        positions: settings.positions, years, year, classes: (classes.data || []) as { id: string; name: string }[],
        exams: sessions.filter((s) => s.year === year).map((s) => {
          const p = done.get(s.id)
          return {
            sessionId: s.id, className: one(s.classes)?.name || 'Class', exam: one(s.exam_types)?.name || 'Exam', term: s.term, year: s.year,
            releasedAt: s.released_at, releasedBy: s.released_by,
            learnersSat: p?.learners_sat ?? 0, subjectsUnfinished: (p?.subjects_empty ?? 0) + (p?.subjects_partial ?? 0),
          }
        }).filter((e) => e.learnersSat > 0 || e.releasedAt),
      },
    }
  } catch (err) {
    console.error('[getParentsPage]', err)
    return { ok: false, error: 'Could not load the exams. Please refresh the page.' }
  }
}

/** Show or hide positions on this school's parent pages. */
export async function setParentPositions(schoolId: string, show: boolean): Promise<Result> {
  if (!isUuid(schoolId) || typeof show !== 'boolean') return { success: false, error: 'School not found' }
  const id = await getIdentity()
  if (id.adminSchoolId !== schoolId && !id.superAdmin) return { success: false, error: 'Please log in as the school admin again.' }
  const supabase = await createClient()
  const { error } = await supabase.from('schools').update({ parent_positions: show }).eq('id', schoolId)
  if (error) return { success: false, error: 'Could not save. Please try again.' }
  await logActivity({
    schoolId, action: 'school_settings_updated', actor: id.adminSchoolId === schoolId ? 'School admin' : superAdminActor(id),
    details: `${show ? 'Showed' : 'Hid'} positions on the parent pages`,
  })
  return { success: true }
}
