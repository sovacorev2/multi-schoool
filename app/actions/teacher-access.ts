'use server'

import { createClient } from '@/lib/supabase/server'
import { getIdentity, isUuid } from '@/lib/server/access'

/**
 * CRITICAL: Get teacher's allowed classes and subjects from database
 * This enforces subject restrictions - teachers can ONLY access assigned subjects
 *
 * ACTUAL DATABASE SCHEMA (verified live):
 *   teacher_assignments: id, school_id, user_id (TEACHER), class_id, subject_id (nullable), assigned_at, is_active, created_at
 *   subjects:            id, class_id, name, is_custom, created_at, school_id
 *   classes:             id, name, code, display_order, teacher_name, password, created_at, school_id
 */
export async function getTeacherAssignedClasses(teacherId: string) {
  // SECURITY: only your own assignments (from your signed PIN login). This
  // used to return any teacher's classes for any id the browser sent.
  const id = await getIdentity()
  if (!isUuid(teacherId) || id.pinTeacher?.teacherId !== teacherId) {
    return { success: false, error: 'Your login has expired. Please log in again.', loginExpired: true, classes: [] as any[] }
  }

  const supabase = await createClient()

  // Get all assignments for this teacher.
  // NOTE: teacher column is `user_id`, subject label column is `name`.
  const { data: assignments, error } = await supabase
    .from('teacher_assignments')
    .select(`
      id,
      user_id,
      class_id,
      subject_id,
      classes:class_id ( id, name, school_id ),
      subjects:subject_id ( id, name )
    `)
    .eq('user_id', teacherId)
    .eq('school_id', id.pinTeacher.schoolId)
    .eq('is_active', true)

  if (error) {
    console.error('[v0] Error fetching assignments:', error.message)
    return { success: false, error: error.message, classes: [] }
  }

  console.log(`[v0] Found ${assignments?.length || 0} assignments`)

  // Group by class
  const classMap = new Map<string, any>()

  assignments?.forEach((assignment: any) => {
    const classId = assignment.class_id
    const classInfo = assignment.classes as any

    if (!classMap.has(classId)) {
      classMap.set(classId, {
        id: classId,
        name: classInfo?.name || 'Unknown',
        schoolId: classInfo?.school_id,
        subjects: [],
        isClassTeacher: false,
        allSubjects: [], // Track which subject IDs this teacher can edit
      })
    }

    const cls = classMap.get(classId)

    // subject_id = NULL means this teacher is the class teacher (can edit all subjects)
    if (!assignment.subject_id) {
      cls.isClassTeacher = true
      console.log(`[v0] ${teacherId} is CLASS TEACHER for ${classInfo?.name}`)
    } else {
      // Subject-specific assignment
      const subjectInfo = assignment.subjects as any
      if (subjectInfo && !cls.subjects.find((s: any) => s.id === subjectInfo.id)) {
        cls.subjects.push({
          id: subjectInfo.id,
          name: subjectInfo.name,
        })
        cls.allSubjects.push(subjectInfo.id)
        console.log(`[v0] ${teacherId} assigned to ${subjectInfo.name} in ${classInfo?.name}`)
      }
    }
  })

  const classes = Array.from(classMap.values())

  console.log(`[v0] Teacher has access to ${classes.length} classes`)
  classes.forEach((c: any) => {
    console.log(`  - ${c.name}: ${c.isClassTeacher ? 'CLASS TEACHER' : c.subjects.length + ' subjects'}`)
  })

  return { success: true, classes }
}
