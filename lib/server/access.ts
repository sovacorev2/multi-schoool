// Server-side authorization for the whole app. SERVER ONLY: import from
// server actions / route handlers, never from client components.
//
// Identity comes ONLY from signed cookies (lib/auth-cookies.ts). Anything
// the browser stores (localStorage flags, ?adminBypass=true, teacher ids)
// is a UI hint and is never trusted here.
//
// The rules mirror what the UI already allowed, now enforced:
//  * School admin (admin_auth for that school): everything in that school.
//  * PIN teacher (teacher_pin_auth): classes they are assigned to. In a
//    PIN-managed school (schools.feature_pin_management) only their assigned
//    subjects, or every subject if they are the class teacher (an assignment
//    with no subject). In other schools, every subject of an assigned class.
//  * Class-password login (teacher_auth for that class): every subject of
//    that class, except in PIN-managed schools, where the teacher matched at
//    login is held to their own assignments (same as the marks page).
// "Class management" (adding subjects, deleting or moving learners) needs
// all-subject access to the class: a class teacher, or the admin.

import { cookies } from 'next/headers'
import { createClient } from '@/lib/supabase/server'
import { readSignedValue } from '@/lib/auth-cookies'
import { resolveSuperAdmin, type SuperAdmin } from '@/lib/server/staff'

export interface Identity {
  adminSchoolId: string | null
  superAdmin: boolean
  /** who the super admin is; null if nobody is logged in as one */
  staff: SuperAdmin | null
  classLogin: { classId: string; schoolId: string | null; teacherId: string | null } | null
  pinTeacher: { teacherId: string; schoolId: string; name: string } | null
}

export async function getIdentity(): Promise<Identity> {
  const store = await cookies()
  const admin = readSignedValue(store.get('admin_auth')?.value)
  const cls = readSignedValue(store.get('teacher_auth')?.value)
  const pin = readSignedValue(store.get('teacher_pin_auth')?.value)
  const staff = await resolveSuperAdmin(readSignedValue(store.get('super_admin_auth')?.value))
  return {
    // A teacher login on this browser outranks an older admin login (least
    // privilege); logging in again as admin clears the teacher login.
    adminSchoolId: admin?.role === 'admin' && !cls && !pin ? admin.schoolId : null,
    superAdmin: staff !== null,
    staff,
    classLogin: cls?.role === 'class' ? { classId: cls.classId, schoolId: cls.schoolId, teacherId: cls.teacherId ?? null } : null,
    pinTeacher: pin?.role === 'teacher' ? { teacherId: pin.teacherId, schoolId: pin.schoolId, name: pin.name } : null,
  }
}

/** The name recorded for something a super admin did. */
export function superAdminActor(id: Identity): string {
  return id.staff?.name ? `${id.staff.name} (ShuleTech)` : 'ShuleTech super admin'
}

/** The name to record if the user is this school's admin (or a super admin), else null. */
export async function schoolAdminActor(schoolId: string): Promise<string | null> {
  if (!isUuid(schoolId)) return null
  const id = await getIdentity()
  if (id.adminSchoolId === schoolId) return 'School admin'
  return id.superAdmin ? superAdminActor(id) : null
}

export interface ClassAccess {
  classId: string
  className: string
  schoolId: string
  schoolActive: boolean
  /** the school uses teacher PINs (feature_pin_management) */
  pinManaged: boolean
  role: 'admin' | 'class' | 'teacher'
  /** Name recorded in audit logs. Never a PIN. */
  actor: string
  teacherId: string | null
  /** true: every subject of the class (class teacher / admin / non-PIN school) */
  allSubjects: boolean
  /** subjects this user may edit when allSubjects is false */
  subjectIds: Set<string>
}

async function assignmentsFor(teacherId: string, schoolId: string, classId: string) {
  const supabase = await createClient()
  const { data } = await supabase
    .from('teacher_assignments')
    .select('subject_id')
    .eq('user_id', teacherId)
    .eq('school_id', schoolId)
    .eq('class_id', classId)
    .eq('is_active', true)
  return data || []
}

/** What the current user may do in a class, or null if nothing. */
export async function getClassAccess(classId: string): Promise<ClassAccess | null> {
  if (!isUuid(classId)) return null
  const supabase = await createClient()
  const { data: cls } = await supabase
    .from('classes')
    .select('id, name, school_id, schools:school_id ( is_active, feature_pin_management )')
    .eq('id', classId)
    .maybeSingle()
  if (!cls || !cls.school_id) return null
  const school = (Array.isArray(cls.schools) ? cls.schools[0] : cls.schools) as
    | { is_active: boolean | null; feature_pin_management: boolean | null }
    | null
  const schoolId = cls.school_id as string
  const base = {
    classId,
    className: cls.name as string,
    schoolId,
    schoolActive: school?.is_active !== false,
    pinManaged: school?.feature_pin_management === true,
  }
  const pinManaged = base.pinManaged
  const id = await getIdentity()

  if (id.adminSchoolId === schoolId) {
    return { ...base, role: 'admin', actor: 'School admin', teacherId: null, allSubjects: true, subjectIds: new Set() }
  }

  // PIN teacher of this school with an assignment in this class.
  if (id.pinTeacher && id.pinTeacher.schoolId === schoolId) {
    const rows = await assignmentsFor(id.pinTeacher.teacherId, schoolId, classId)
    if (rows.length > 0) {
      const isClassTeacher = rows.some((r) => !r.subject_id)
      return {
        ...base,
        role: 'teacher',
        actor: id.pinTeacher.name,
        teacherId: id.pinTeacher.teacherId,
        allSubjects: !pinManaged || isClassTeacher,
        subjectIds: new Set(rows.map((r) => r.subject_id).filter((s): s is string => !!s)),
      }
    }
  }

  // Class-password login for this exact class.
  if (id.classLogin && id.classLogin.classId === classId && (id.classLogin.schoolId === null || id.classLogin.schoolId === schoolId)) {
    if (!pinManaged) {
      return { ...base, role: 'class', actor: `${base.className} class login`, teacherId: id.classLogin.teacherId, allSubjects: true, subjectIds: new Set() }
    }
    const rows = id.classLogin.teacherId ? await assignmentsFor(id.classLogin.teacherId, schoolId, classId) : []
    return {
      ...base,
      role: 'class',
      actor: `${base.className} class login`,
      teacherId: id.classLogin.teacherId,
      allSubjects: rows.some((r) => !r.subject_id),
      subjectIds: new Set(rows.map((r) => r.subject_id).filter((s): s is string => !!s)),
    }
  }

  return null
}

export function canEditSubject(access: ClassAccess, subjectId: string): boolean {
  return access.allSubjects || access.subjectIds.has(subjectId)
}

/** The admin of this school (or null). */
export async function getSchoolAdmin(schoolId: string): Promise<{ schoolId: string; actor: string } | null> {
  if (!isUuid(schoolId)) return null
  const id = await getIdentity()
  return id.adminSchoolId === schoolId ? { schoolId, actor: 'School admin' } : null
}

export async function isSuperAdmin(): Promise<boolean> {
  return (await getIdentity()).superAdmin
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export function isUuid(v: unknown): v is string {
  return typeof v === 'string' && UUID_RE.test(v)
}

/** Write an audit entry. Records a name, never a PIN. Best effort. */
export async function logActivity(entry: {
  schoolId: string | null
  classId?: string | null
  action: string
  details: string
  actor: string
}): Promise<void> {
  const supabase = await createClient()
  const { error } = await supabase.from('activity_logs').insert({
    school_id: entry.schoolId,
    class_id: entry.classId ?? null,
    action: entry.action.slice(0, 100),
    details: entry.details.slice(0, 2000),
    performed_by: entry.actor.slice(0, 200),
  })
  if (error) console.error('[audit] could not write activity log:', error.message)
}
