'use server'

import { getClassAccess, isUuid } from '@/lib/server/access'

export interface MyClassAccess {
  allowed: boolean
  role: 'admin' | 'class' | 'teacher' | null
  /** may edit every subject / manage learners, subjects and sessions */
  allSubjects: boolean
  /** editable subject ids when allSubjects is false */
  subjectIds: string[]
  schoolActive: boolean
  actor: string | null
}

/**
 * What the signed-in user may do in a class, decided on the server from
 * signed cookies. The dashboard uses this instead of browser flags
 * (localStorage, ?adminBypass=true), which anyone could set.
 */
export async function getMyClassAccess(classId: string): Promise<MyClassAccess> {
  const denied: MyClassAccess = { allowed: false, role: null, allSubjects: false, subjectIds: [], schoolActive: true, actor: null }
  if (!isUuid(classId)) return denied
  const access = await getClassAccess(classId)
  if (!access) return denied
  return {
    allowed: true,
    role: access.role,
    allSubjects: access.allSubjects,
    subjectIds: [...access.subjectIds],
    schoolActive: access.schoolActive,
    actor: access.actor,
  }
}
