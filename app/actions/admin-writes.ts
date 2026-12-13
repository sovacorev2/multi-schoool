'use server'

import { createClient } from '@/lib/supabase/server'
import { hashPassword } from '@/lib/server/passwords'
import { getIdentity, isUuid, logActivity, superAdminActor } from '@/lib/server/access'

// Admin writes to classes and teacher accounts, done server-side with the
// service-role client (those tables are RLS-locked to the browser).
//
// SECURITY: every action here checks that the caller holds a signed admin
// login for the school that owns the row (or is the super admin). These
// used to run with NO check at all: anyone could rename or delete any
// school's classes (deleting a class cascades to its learners and marks)
// or edit/delete any teacher account.

type Result = { success: boolean; error?: string }

export interface ClassUpdate {
  name?: string
  display_order?: number
  teacher_name?: string | null
  password?: string | null
}

export interface TeacherUpdate {
  first_name?: string
  last_name?: string
  email?: string
  phone_number?: string | null
  max_periods_per_day?: number | null
  email_sent?: boolean
}

const NOT_AUTHORIZED = 'Please log in as the school admin again.'

/** The admin's school if they may manage rows of `schoolId`. */
async function canManageSchool(schoolId: string | null | undefined): Promise<{ ok: boolean; actor: string }> {
  if (!schoolId) return { ok: false, actor: '' }
  const id = await getIdentity()
  if (id.adminSchoolId === schoolId) return { ok: true, actor: 'School admin' }
  if (id.superAdmin) return { ok: true, actor: superAdminActor(id) }
  return { ok: false, actor: '' }
}

function cleanText(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null
  const t = v.trim().replace(/\s+/g, ' ')
  return t.length > 0 && t.length <= max ? t : null
}

export async function updateClass(classId: string, fields: ClassUpdate): Promise<Result> {
  if (!isUuid(classId)) return { success: false, error: 'Class not found' }
  const supabase = await createClient()
  const { data: current } = await supabase.from('classes').select('school_id, name').eq('id', classId).single()
  if (!current) return { success: false, error: 'Class not found' }
  const auth = await canManageSchool(current.school_id)
  if (!auth.ok) return { success: false, error: NOT_AUTHORIZED }

  const update: Record<string, unknown> = {}

  if (fields.name !== undefined) {
    const name = cleanText(fields.name, 100)
    if (!name) return { success: false, error: 'Class name cannot be empty' }
    const { data: clash } = await supabase
      .from('classes')
      .select('id')
      .eq('school_id', current.school_id)
      .ilike('name', name)
      .neq('id', classId)
      .limit(1)
    if (clash && clash.length > 0) return { success: false, error: `A class named "${name}" already exists` }
    update.name = name
  }
  if (fields.display_order !== undefined) {
    if (!Number.isInteger(fields.display_order) || fields.display_order < 0 || fields.display_order > 10000) {
      return { success: false, error: 'Invalid display order' }
    }
    update.display_order = fields.display_order
  }
  if (fields.teacher_name !== undefined) {
    update.teacher_name = fields.teacher_name === null ? null : cleanText(fields.teacher_name, 150)
  }
  if (fields.password !== undefined) {
    if (fields.password === null) {
      update.password = null
    } else {
      const pw = typeof fields.password === 'string' ? fields.password.trim() : ''
      if (pw.length < 4 || pw.length > 200) return { success: false, error: 'Password must be at least 4 characters' }
      update.password = await hashPassword(pw)
    }
  }
  if (Object.keys(update).length === 0) return { success: true }

  const { data, error } = await supabase.from('classes').update(update).eq('id', classId).select('id')
  if (error) return { success: false, error: 'Could not update the class' }
  if (!data || data.length === 0) return { success: false, error: 'Class not found' }
  return { success: true }
}

export async function deleteClass(classId: string): Promise<Result> {
  if (!isUuid(classId)) return { success: false, error: 'Class not found' }
  const supabase = await createClient()
  const { data: current } = await supabase.from('classes').select('school_id, name').eq('id', classId).single()
  if (!current) return { success: false, error: 'Class not found' }
  const auth = await canManageSchool(current.school_id)
  if (!auth.ok) return { success: false, error: NOT_AUTHORIZED }

  const { data, error } = await supabase.from('classes').delete().eq('id', classId).select('id')
  if (error) return { success: false, error: 'Could not delete the class' }
  if (!data || data.length === 0) return { success: false, error: 'Class not found' }
  await logActivity({
    schoolId: current.school_id,
    action: 'class_deleted',
    details: `Deleted class ${current.name} (and its learners and marks)`,
    actor: auth.actor,
  })
  return { success: true }
}

async function teacherSchool(teacherId: string): Promise<string | null> {
  const supabase = await createClient()
  const { data } = await supabase.from('teacher_accounts').select('school_id').eq('id', teacherId).single()
  return data?.school_id ?? null
}

export async function updateTeacherAccount(teacherId: string, fields: TeacherUpdate, schoolId?: string): Promise<Result> {
  if (!isUuid(teacherId)) return { success: false, error: 'Teacher not found' }
  const owner = await teacherSchool(teacherId)
  if (!owner || (schoolId && schoolId !== owner)) return { success: false, error: 'Teacher not found' }
  const auth = await canManageSchool(owner)
  if (!auth.ok) return { success: false, error: NOT_AUTHORIZED }

  const update: Record<string, unknown> = {}
  if (fields.first_name !== undefined) {
    const v = cleanText(fields.first_name, 100)
    if (!v) return { success: false, error: 'First name is required' }
    update.first_name = v
  }
  if (fields.last_name !== undefined) update.last_name = cleanText(fields.last_name, 100) ?? ''
  if (fields.email !== undefined) {
    const v = typeof fields.email === 'string' ? fields.email.trim().toLowerCase() : ''
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) || v.length > 200) return { success: false, error: 'Enter a valid email address' }
    update.email = v
  }
  if (fields.phone_number !== undefined) {
    update.phone_number = fields.phone_number === null ? null : cleanText(fields.phone_number, 30)
  }
  if (fields.max_periods_per_day !== undefined) {
    const v = fields.max_periods_per_day
    if (v !== null && !(Number.isInteger(v) && v >= 0 && v <= 20)) return { success: false, error: 'Invalid periods per day' }
    update.max_periods_per_day = v
  }
  if (fields.email_sent !== undefined) update.email_sent = fields.email_sent === true
  if (Object.keys(update).length === 0) return { success: true }

  const supabase = await createClient()
  const { data, error } = await supabase.from('teacher_accounts').update(update).eq('id', teacherId).eq('school_id', owner).select('id')
  if (error) return { success: false, error: error.message.includes('unique') ? 'This email is already registered' : 'Could not update the teacher' }
  if (!data || data.length === 0) return { success: false, error: 'Teacher not found' }
  return { success: true }
}

export async function deleteTeacherAccount(teacherId: string, schoolId?: string): Promise<Result> {
  if (!isUuid(teacherId)) return { success: false, error: 'Teacher not found' }
  const owner = await teacherSchool(teacherId)
  if (!owner || (schoolId && schoolId !== owner)) return { success: false, error: 'Teacher not found' }
  const auth = await canManageSchool(owner)
  if (!auth.ok) return { success: false, error: NOT_AUTHORIZED }

  const supabase = await createClient()
  const { data, error } = await supabase.from('teacher_accounts').delete().eq('id', teacherId).eq('school_id', owner).select('id')
  if (error) return { success: false, error: 'Could not delete the teacher' }
  if (!data || data.length === 0) return { success: false, error: 'Teacher not found' }
  await logActivity({ schoolId: owner, action: 'teacher_deleted', details: `Deleted teacher account ${teacherId}`, actor: auth.actor })
  return { success: true }
}
