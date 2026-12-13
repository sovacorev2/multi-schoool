'use server'

import { createClient } from '@/lib/supabase/server'
import { getIdentity, isUuid, logActivity, superAdminActor } from '@/lib/server/access'
import { OTHER, subjectKey, suggestCode } from '@/lib/standard-subjects'

// Timetable writes (admin portal Timetable page). SECURITY: the page used to
// write the timetable tables with the public key, so anyone could change or
// wipe any school's timetable. Every write now goes through here:
//  * only the signed-in admin of that school (or the super admin);
//  * every row is forced to that school (school_id is set here, never taken
//    from the browser), and updates/deletes only match that school's rows;
//  * class, subject and teacher ids must belong to that school.

const TABLES = ['timetable_settings', 'timetable_breaks', 'timetable_blocked_windows', 'timetable_entries'] as const
type TTTable = (typeof TABLES)[number]

type Value = string | number | boolean | null
type Row = Record<string, Value>

export type TTRequest =
  | { op: 'insert'; table: TTTable; rows: Row[] }
  | { op: 'update'; table: TTTable; id: string; values: Row }
  | {
      op: 'delete'
      table: TTTable
      match: {
        id?: string
        ids?: string[]
        class_id?: string | null
        class_ids?: string[]
        category?: string
        after_period_number?: number
        term?: string
        year?: number
      }
    }

export interface TTResult {
  data: any[] | null
  error: { message: string } | null
}

const PROTECTED = new Set(['id', 'school_id', 'created_at', 'updated_at'])
const MAX_ROWS = 5000

function fail(message: string): TTResult {
  return { data: null, error: { message } }
}

function cleanRow(input: unknown): Row | string {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return 'Invalid row'
  const out: Row = {}
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (PROTECTED.has(k)) continue
    if (!/^[a-z_]{1,60}$/.test(k)) return `Invalid field ${k}`
    if (v === null || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) out[k] = v as Value
    else if (typeof v === 'string' && v.length <= 200) out[k] = v
    else if (v === undefined) continue
    else return `Invalid value for ${k}`
  }
  return out
}

/** Every class/subject/teacher id referenced must belong to the school. */
async function checkReferences(schoolId: string, rows: Row[]): Promise<string | null> {
  const ids = (key: string) => [...new Set(rows.map((r) => r[key]).filter((v) => v !== null && v !== undefined))]
  const classIds = ids('class_id')
  const subjectIds = ids('subject_id')
  const teacherIds = ids('teacher_id')
  if (![...classIds, ...subjectIds, ...teacherIds].every(isUuid)) return 'Invalid class, subject or teacher'
  const supabase = await createClient()
  if (classIds.length) {
    const { data } = await supabase.from('classes').select('id').eq('school_id', schoolId).in('id', classIds as string[])
    if ((data || []).length !== classIds.length) return 'Class not found in this school'
  }
  if (subjectIds.length) {
    const { data } = await supabase.from('subjects').select('id, classes:class_id ( school_id )').in('id', subjectIds as string[])
    const ok = (data || []).filter((s: any) => (Array.isArray(s.classes) ? s.classes[0] : s.classes)?.school_id === schoolId)
    if (ok.length !== subjectIds.length) return 'Subject not found in this school'
  }
  if (teacherIds.length) {
    const { data } = await supabase.from('teacher_accounts').select('id').eq('school_id', schoolId).in('id', teacherIds as string[])
    if ((data || []).length !== teacherIds.length) return 'Teacher not found in this school'
  }
  return null
}

export async function timetableWrite(schoolId: string, req: TTRequest): Promise<TTResult> {
  if (!isUuid(schoolId)) return fail('School not found')
  const id = await getIdentity()
  if (id.adminSchoolId !== schoolId && !id.superAdmin) return fail('Please log in as the school admin again.')
  if (!req || !TABLES.includes(req.table)) return fail('Invalid request')
  const supabase = await createClient()

  if (req.op === 'insert') {
    if (!Array.isArray(req.rows) || req.rows.length === 0) return { data: [], error: null }
    if (req.rows.length > MAX_ROWS) return fail('Too many rows')
    const rows: Row[] = []
    for (const r of req.rows) {
      const c = cleanRow(r)
      if (typeof c === 'string') return fail(c)
      rows.push({ ...c, school_id: schoolId })
    }
    const refErr = await checkReferences(schoolId, rows)
    if (refErr) return fail(refErr)
    const { data, error } = await supabase.from(req.table).insert(rows).select('*')
    if (error) return fail(error.code === '23505' ? 'That slot or teacher is already taken' : error.message)
    if (req.table === 'timetable_entries' && rows.length > 20) {
      await logActivity({ schoolId, action: 'timetable_generated', details: `Saved ${rows.length} timetable entries`, actor: id.adminSchoolId === schoolId ? 'School admin' : superAdminActor(id) })
    }
    return { data: data || [], error: null }
  }

  if (req.op === 'update') {
    if (!isUuid(req.id)) return fail('Not found')
    const c = cleanRow(req.values)
    if (typeof c === 'string') return fail(c)
    if (Object.keys(c).length === 0) return { data: [], error: null }
    const refErr = await checkReferences(schoolId, [c])
    if (refErr) return fail(refErr)
    const { data, error } = await supabase.from(req.table).update(c).eq('id', req.id).eq('school_id', schoolId).select('*')
    if (error) return fail(error.message)
    return { data: data || [], error: null }
  }

  if (req.op === 'delete') {
    const m = req.match || {}
    let q = supabase.from(req.table).delete().eq('school_id', schoolId)
    let filters = 0
    if (m.id !== undefined) {
      if (!isUuid(m.id)) return fail('Not found')
      q = q.eq('id', m.id); filters++
    }
    if (m.ids !== undefined) {
      if (!Array.isArray(m.ids) || m.ids.length > MAX_ROWS || !m.ids.every(isUuid)) return fail('Invalid ids')
      if (m.ids.length === 0) return { data: [], error: null }
      q = q.in('id', m.ids); filters++
    }
    if (m.class_id !== undefined) {
      if (m.class_id === null) q = q.is('class_id', null)
      else if (isUuid(m.class_id)) q = q.eq('class_id', m.class_id)
      else return fail('Invalid class')
      filters++
    }
    if (m.class_ids !== undefined) {
      if (!Array.isArray(m.class_ids) || m.class_ids.length > 1000 || !m.class_ids.every(isUuid)) return fail('Invalid classes')
      if (m.class_ids.length === 0) return { data: [], error: null }
      q = q.in('class_id', m.class_ids); filters++
    }
    if (m.category !== undefined) {
      if (typeof m.category !== 'string' || m.category.length > 60) return fail('Invalid category')
      q = q.eq('category', m.category); filters++
    }
    if (m.after_period_number !== undefined) {
      if (!Number.isInteger(m.after_period_number)) return fail('Invalid period')
      q = q.eq('after_period_number', m.after_period_number); filters++
    }
    if (m.term !== undefined) {
      if (typeof m.term !== 'string' || m.term.length > 20) return fail('Invalid term')
      q = q.eq('term', m.term); filters++
    }
    if (m.year !== undefined) {
      if (!Number.isInteger(m.year)) return fail('Invalid year')
      q = q.eq('year', m.year); filters++
    }
    // Never "delete everything for the school" by accident.
    if (filters === 0) return fail('Nothing selected to delete')
    const { error } = await q
    if (error) return fail(error.message)
    return { data: [], error: null }
  }

  return fail('Invalid request')
}

/** Periods per week for a subject (timetable generator input). */
export async function setSubjectPeriods(schoolId: string, subjectId: string, periods: number): Promise<{ error: { message: string } | null }> {
  if (!isUuid(schoolId) || !isUuid(subjectId)) return { error: { message: 'Subject not found' } }
  if (!Number.isInteger(periods) || periods < 0 || periods > 60) return { error: { message: 'Enter 0 to 60 periods' } }
  const id = await getIdentity()
  if (id.adminSchoolId !== schoolId && !id.superAdmin) return { error: { message: 'Please log in as the school admin again.' } }
  const refErr = await checkReferences(schoolId, [{ subject_id: subjectId }])
  if (refErr) return { error: { message: refErr } }
  const supabase = await createClient()
  const { error } = await supabase.from('subjects').update({ periods_per_week: periods }).eq('id', subjectId)
  return { error: error ? { message: error.message } : null }
}

/**
 * A custom subject added from the timetable editor (school admin only). Like
 * every typed name, it waits on the Subjects page to be confirmed if it looks
 * like one from the standard list.
 */
export async function addTimetableSubject(schoolId: string, classId: string, name: string): Promise<{ data: any | null; error: { message: string } | null }> {
  if (!isUuid(schoolId) || !isUuid(classId)) return { data: null, error: { message: 'Class not found' } }
  const id = await getIdentity()
  if (id.adminSchoolId !== schoolId && !id.superAdmin) return { data: null, error: { message: 'Please log in as the school admin again.' } }
  const clean = typeof name === 'string' ? subjectKey(name) : ''
  if (!clean || clean.length > 80) return { data: null, error: { message: 'Enter a subject name' } }
  const refErr = await checkReferences(schoolId, [{ class_id: classId }])
  if (refErr) return { data: null, error: { message: refErr } }
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('subjects')
    .insert({ class_id: classId, name: clean, is_custom: true, periods_per_week: 0, standard_code: suggestCode(clean) ? null : OTHER })
    .select('id, class_id, name, periods_per_week')
    .single()
  return { data: data || null, error: error ? { message: error.code === '23505' ? `${clean} already exists in this class` : error.message } : null }
}
