'use server'

import { createClient } from '@/lib/supabase/server'
import { getIdentity, isUuid, logActivity, superAdminActor } from '@/lib/server/access'

// Teacher-to-class/subject assignments. SECURITY: these decide what each
// teacher may edit, and used to be browser writes with the public key (a
// teacher could assign themselves any subject in any school). Now the
// signed-in admin of that school, or the super admin, only.

type Result = { success: boolean; error?: string }
const LOGIN_AGAIN = 'Please log in as the school admin again.'

async function adminActor(schoolId: string): Promise<string | null> {
  const id = await getIdentity()
  if (id.adminSchoolId === schoolId) return 'School admin'
  if (id.superAdmin) return superAdminActor(id)
  return null
}

/** Assign a teacher to a class (subjectId null = class teacher, all subjects). */
export async function addTeacherAssignment(
  schoolId: string,
  teacherId: string,
  classId: string,
  subjectId: string | null,
): Promise<Result> {
  if (!isUuid(schoolId) || !isUuid(teacherId) || !isUuid(classId) || (subjectId !== null && !isUuid(subjectId))) {
    return { success: false, error: 'Choose a teacher and class' }
  }
  const actor = await adminActor(schoolId)
  if (!actor) return { success: false, error: LOGIN_AGAIN }

  const supabase = await createClient()
  const [{ data: teacher }, { data: cls }, subjectRes] = await Promise.all([
    supabase.from('teacher_accounts').select('id, first_name, last_name').eq('id', teacherId).eq('school_id', schoolId).maybeSingle(),
    supabase.from('classes').select('id, name').eq('id', classId).eq('school_id', schoolId).maybeSingle(),
    subjectId ? supabase.from('subjects').select('id, name, class_id').eq('id', subjectId).maybeSingle() : Promise.resolve({ data: null }),
  ])
  if (!teacher) return { success: false, error: 'Teacher not found in this school' }
  if (!cls) return { success: false, error: 'Class not found in this school' }
  const subject = subjectRes.data as { id: string; name: string; class_id: string } | null
  if (subjectId && (!subject || subject.class_id !== classId)) return { success: false, error: 'Subject not found in that class' }

  // Re-activate a removed assignment instead of failing on the unique key.
  let existingQuery = supabase
    .from('teacher_assignments')
    .select('id, is_active')
    .eq('user_id', teacherId)
    .eq('class_id', classId)
    .eq('school_id', schoolId)
  existingQuery = subjectId ? existingQuery.eq('subject_id', subjectId) : existingQuery.is('subject_id', null)
  const { data: existing } = await existingQuery.limit(1)
  if (existing && existing.length > 0) {
    if (existing[0].is_active) return { success: false, error: 'This teacher is already assigned to this class/subject' }
    const { error } = await supabase.from('teacher_assignments').update({ is_active: true }).eq('id', existing[0].id)
    if (error) return { success: false, error: 'Failed to add assignment' }
  } else {
    const { error } = await supabase.from('teacher_assignments').insert({
      school_id: schoolId,
      user_id: teacherId,
      class_id: classId,
      subject_id: subjectId,
      is_active: true,
    })
    if (error) {
      return { success: false, error: error.code === '23505' ? 'This teacher is already assigned to this class/subject' : 'Failed to add assignment' }
    }
  }
  const who = `${teacher.first_name || ''} ${teacher.last_name || ''}`.trim() || 'Teacher'
  await logActivity({ schoolId, classId, action: 'teacher_assigned', details: `Assigned ${who} to ${cls.name}${subject ? ` - ${subject.name}` : ' (class teacher, all subjects)'}`, actor })
  return { success: true }
}

/** Remove one assignment: delete it, or (as the old Assignments widget did) mark it inactive. */
export async function removeTeacherAssignment(assignmentId: string, mode: "delete" | "deactivate" = "delete"): Promise<Result> {
  if (!isUuid(assignmentId)) return { success: false, error: 'Assignment not found' }
  const supabase = await createClient()
  const { data: row } = await supabase
    .from('teacher_assignments')
    .select('id, school_id, class_id, user_id, subject_id')
    .eq('id', assignmentId)
    .maybeSingle()
  if (!row) return { success: false, error: 'Assignment not found' }
  const actor = await adminActor(row.school_id)
  if (!actor) return { success: false, error: LOGIN_AGAIN }
  const { error } = mode === "deactivate"
    ? await supabase.from('teacher_assignments').update({ is_active: false }).eq('id', assignmentId)
    : await supabase.from('teacher_assignments').delete().eq('id', assignmentId)
  if (error) return { success: false, error: 'Failed to remove assignment' }
  await logActivity({ schoolId: row.school_id, classId: row.class_id, action: 'teacher_unassigned', details: `Removed assignment ${assignmentId} (teacher ${row.user_id})`, actor })
  return { success: true }
}

/** Remove all of a teacher's assignments in a school (before deleting the teacher). */
export async function removeAllTeacherAssignments(schoolId: string, teacherId: string): Promise<Result> {
  if (!isUuid(schoolId) || !isUuid(teacherId)) return { success: false, error: 'Teacher not found' }
  const actor = await adminActor(schoolId)
  if (!actor) return { success: false, error: LOGIN_AGAIN }
  const supabase = await createClient()
  const { error } = await supabase.from('teacher_assignments').delete().eq('user_id', teacherId).eq('school_id', schoolId)
  if (error) return { success: false, error: 'Failed to remove assignments' }
  return { success: true }
}
