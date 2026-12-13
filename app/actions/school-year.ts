'use server'

import { createClient } from '@/lib/supabase/server'
import { getClassAccess, getIdentity, isUuid, logActivity } from '@/lib/server/access'
import { currentSchoolYear } from '@/lib/server/school-year'
import { canStartYear } from '@/lib/school-year'

async function adminActor(schoolId: string): Promise<string | null> {
  if (!isUuid(schoolId)) return null
  const id = await getIdentity()
  if (id.adminSchoolId === schoolId) return 'School admin'
  if (id.superAdmin) return 'ShuleTech super admin'
  return null
}

async function hasPromoted(schoolId: string, academicYear: number): Promise<boolean | null> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('promotion_batches')
    .select('id')
    .eq('school_id', schoolId)
    .eq('kind', 'promotion')
    .eq('academic_year', academicYear)
    .is('undone_at', null)
    .limit(1)
  return error ? null : (data || []).length > 0
}

export interface SchoolYearStatus {
  current: number
  next: number
  /** the date allows starting `next` */
  canStart: boolean
  /** learners were promoted at the end of `current` */
  promoted: boolean
}

export async function getSchoolYearStatus(schoolId: string): Promise<SchoolYearStatus | null> {
  if (!(await adminActor(schoolId))) return null
  const current = await currentSchoolYear(schoolId)
  if (current === null) return null
  const promoted = await hasPromoted(schoolId, current)
  if (promoted === null) return null
  return { current, next: current + 1, canStart: canStartYear(current + 1), promoted }
}

/** The year the class's school is in, for anyone who can open the class. */
export async function getClassSchoolYear(classId: string): Promise<number | null> {
  if (!isUuid(classId)) return null
  const access = await getClassAccess(classId)
  return access ? currentSchoolYear(access.schoolId) : null
}

/**
 * Open the next school year: from then on teachers can create its exams.
 * Nothing is moved or deleted. Without a promotion the admin has to say so,
 * because new marks would go in under the learners' old classes.
 */
export async function startSchoolYear(
  schoolId: string,
  year: number,
  withoutPromotion = false,
): Promise<{ success: boolean; error?: string }> {
  const actor = await adminActor(schoolId)
  if (!actor) return { success: false, error: 'Please log in as the school admin again.' }
  const current = await currentSchoolYear(schoolId)
  if (current === null) return { success: false, error: 'Could not check the school year. Please try again.' }
  if (year === current) return { success: true }
  if (year !== current + 1) return { success: false, error: `The next school year to start is ${current + 1}` }
  if (!canStartYear(year)) return { success: false, error: `${year} can be started from October ${year - 1}` }

  const promoted = await hasPromoted(schoolId, current)
  if (promoted === null) return { success: false, error: 'Could not check the promotions. Please try again.' }
  if (!promoted && withoutPromotion !== true) return { success: false, error: `Promote the learners at the end of ${current} first` }

  const supabase = await createClient()
  const { error } = await supabase.from('school_years').insert({ school_id: schoolId, year, started_by: actor })
  // 23505: another admin tab started it at the same moment.
  if (error && error.code !== '23505') {
    console.error('[startSchoolYear]', error.message)
    return { success: false, error: `Could not start ${year}. Please try again.` }
  }
  if (!error) {
    await logActivity({ schoolId, action: 'school_year_started', details: `Started school year ${year}${promoted ? '' : ' without promoting learners'}`, actor })
  }
  return { success: true }
}
