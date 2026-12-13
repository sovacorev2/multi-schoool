// The year a school is in. SERVER ONLY.

import { createClient } from '@/lib/supabase/server'

/**
 * The latest year the school's admin has started (school_years, migration
 * 032). A school registered since then has no row and is in the year it was
 * registered. Returns null when it could not be read: callers must refuse.
 */
export async function currentSchoolYear(schoolId: string): Promise<number | null> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('school_years')
    .select('year')
    .eq('school_id', schoolId)
    .order('year', { ascending: false })
    .limit(1)
  if (error) {
    console.error('[currentSchoolYear]', error.message)
    return null
  }
  if (data && data.length > 0) return data[0].year as number
  const { data: school, error: schoolError } = await supabase.from('schools').select('created_at').eq('id', schoolId).maybeSingle()
  if (schoolError || !school?.created_at) return null
  return new Date(school.created_at as string).getFullYear()
}
